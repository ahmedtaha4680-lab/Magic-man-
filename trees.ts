import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { heightAt, pathX, TOWER_SITES } from './world';

export interface FX {
  fire(x: number, y: number, z: number, s: number): void;
  smoke(x: number, y: number, z: number, s: number): void;
  dust(x: number, y: number, z: number, n: number): void;
}

function colorize(geo: THREE.BufferGeometry, r: number, g: number, b: number, jitter = 0.05) {
  const g2 = geo.index ? geo.toNonIndexed() : geo;
  g2.deleteAttribute('uv');
  const n = g2.attributes.position.count;
  const arr = new Float32Array(n * 3);
  const c = new THREE.Color();
  for (let i = 0; i < n; i += 3) {
    const j = (Math.random() - 0.5) * jitter * 2;
    c.setRGB(Math.max(0, r + j), Math.max(0, g + j * 1.2), Math.max(0, b + j * 0.5), THREE.SRGBColorSpace);
    for (let k = 0; k < 3; k++) {
      arr[(i + k) * 3] = c.r;
      arr[(i + k) * 3 + 1] = c.g;
      arr[(i + k) * 3 + 2] = c.b;
    }
  }
  g2.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g2;
}

function lumpy(geo: THREE.BufferGeometry, amt: number) {
  const p = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = 1 + Math.sin(x * 3.1 + y * 2.3) * Math.cos(z * 2.7 + y * 1.7) * amt;
    p.setXYZ(i, x * k, y * k, z * k);
  }
  geo.computeVertexNormals();
  return geo;
}

function buildLeafy(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const trunk = new THREE.CylinderGeometry(0.2, 0.36, 3.4, 7, 1);
  trunk.translate(0, 1.7, 0);
  parts.push(colorize(trunk, 0.36, 0.23, 0.13, 0.03));
  const blobs: [number, number, number, number, number, number, number][] = [
    [0, 4.4, 0, 1.9, 0.2, 0.46, 0.1],
    [1.2, 3.8, 0.5, 1.4, 0.24, 0.5, 0.11],
    [-1.1, 3.9, -0.5, 1.5, 0.22, 0.48, 0.1],
    [0.1, 5.6, 0.1, 1.3, 0.34, 0.6, 0.16],
    [-0.4, 4.2, 1.2, 1.2, 0.26, 0.52, 0.12],
  ];
  for (const [x, y, z, r, cr, cg, cb] of blobs) {
    const s = lumpy(new THREE.IcosahedronGeometry(r, 1), 0.14);
    s.translate(x, y, z);
    parts.push(colorize(s, cr, cg, cb, 0.035));
  }
  return mergeGeometries(parts)!;
}

function buildPine(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const trunk = new THREE.CylinderGeometry(0.15, 0.3, 2.6, 6, 1);
  trunk.translate(0, 1.3, 0);
  parts.push(colorize(trunk, 0.33, 0.21, 0.12, 0.02));
  const cones: [number, number, number][] = [
    [2.0, 2.8, 2.6],
    [1.6, 2.6, 4.0],
    [1.2, 2.4, 5.4],
    [0.8, 2.0, 6.6],
  ];
  cones.forEach(([r, h, y], i) => {
    const c = lumpy(new THREE.ConeGeometry(r, h, 8, 1), 0.06);
    c.translate(0, y, 0);
    parts.push(colorize(c, 0.12 + i * 0.03, 0.34 + i * 0.03, 0.14 + i * 0.01, 0.03));
  });
  return mergeGeometries(parts)!;
}

export class Tree {
  mesh: THREE.Mesh;
  mat: THREE.MeshStandardMaterial;
  x: number;
  z: number;
  y: number;
  s: number;
  state: 'alive' | 'burning' | 'charred' | 'falling' | 'fallen' = 'alive';
  burnT = 0;
  fallT = 0;
  axis = new THREE.Vector3();
  dir = new THREE.Vector3();
  yawQ = new THREE.Quaternion();
  private fireAcc = 0;
  height: number;

  constructor(geo: THREE.BufferGeometry, x: number, z: number, s: number, height: number) {
    this.x = x;
    this.z = z;
    this.s = s;
    this.y = heightAt(x, z);
    this.height = height * s;
    this.mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 });
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.position.set(x, this.y - 0.05, z);
    this.mesh.scale.setScalar(s);
    this.yawQ.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.random() * 6.28);
    this.mesh.quaternion.copy(this.yawQ);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
  }

  get standing() {
    return this.state === 'alive' || this.state === 'burning' || this.state === 'charred';
  }

  hitTest(p: THREE.Vector3, r: number) {
    if (!this.standing) return false;
    const dx = p.x - this.x;
    const dz = p.z - this.z;
    const rr = 0.9 * this.s + r;
    return dx * dx + dz * dz < rr * rr && p.y > this.y - 0.5 && p.y < this.y + this.height;
  }

  ignite() {
    if (this.state === 'alive') {
      this.state = 'burning';
      this.burnT = 0;
    }
  }

  fell(dx: number, dz: number) {
    if (!this.standing) return;
    const l = Math.hypot(dx, dz) || 1;
    this.dir.set(dx / l, 0, dz / l);
    this.axis.set(this.dir.z, 0, -this.dir.x);
    this.state = 'falling';
    this.fallT = 0;
  }

  update(dt: number, fx: FX) {
    if (this.state === 'burning') {
      this.burnT += dt;
      this.fireAcc += dt;
      const flick = 0.6 + Math.random() * 0.6;
      this.mat.emissive.setRGB(0.9 * flick, 0.28 * flick, 0.03);
      this.mat.emissiveIntensity = 0.55;
      while (this.fireAcc > 0.045) {
        this.fireAcc -= 0.045;
        const a = Math.random() * 6.28;
        const rr = Math.random() * 1.6 * this.s;
        fx.fire(this.x + Math.cos(a) * rr, this.y + (2.8 + Math.random() * 3.2) * this.s, this.z + Math.sin(a) * rr, this.s);
        if (Math.random() < 0.35) fx.smoke(this.x + Math.cos(a) * rr, this.y + 5.2 * this.s, this.z + Math.sin(a) * rr, this.s);
      }
      const k = Math.min(1, this.burnT / 5);
      this.mat.color.setRGB(1 - k * 0.8, 1 - k * 0.8, 1 - k * 0.8);
      if (this.burnT > 6) {
        this.state = 'charred';
        this.mat.emissiveIntensity = 0;
      }
    } else if (this.state === 'falling') {
      this.fallT += dt / 1.1;
      const e = Math.min(1, this.fallT);
      const ang = e * e * (Math.PI / 2 - 0.06);
      const q = new THREE.Quaternion().setFromAxisAngle(this.axis, ang);
      this.mesh.quaternion.copy(q.multiply(this.yawQ));
      if (this.fallT >= 1) {
        this.state = 'fallen';
        this.mat.emissiveIntensity = 0;
        const ex = this.x + this.dir.x * this.height * 0.8;
        const ez = this.z + this.dir.z * this.height * 0.8;
        fx.dust(ex, heightAt(ex, ez) + 0.4, ez, 18);
      }
    }
  }
}

export function createTrees(count: number, scene: THREE.Scene): Tree[] {
  const leafy = buildLeafy();
  const pine = buildPine();
  const trees: Tree[] = [];
  let tries = 0;
  while (trees.length < count && tries < count * 20) {
    tries++;
    const r = 13 + Math.pow(Math.random(), 0.8) * 100;
    // trees are denser at the sides so the center stays open
    const a = Math.random() * Math.PI * 2;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (z < -6 && Math.abs(x - pathX(z)) < 4) continue;
    let bad = false;
    for (const s of TOWER_SITES) if (Math.hypot(x - s.x, z - s.z) < s.flat + 4) bad = true;
    for (const t of trees) if (Math.hypot(x - t.x, z - t.z) < 3.2) bad = true;
    if (bad) continue;
    const pineTree = Math.random() < 0.3;
    const t = new Tree(pineTree ? pine : leafy, x, z, 0.8 + Math.random() * 0.8, pineTree ? 7.6 : 6.6);
    scene.add(t.mesh);
    trees.push(t);
  }
  return trees;
}
