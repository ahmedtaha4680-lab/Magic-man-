import * as THREE from 'three';
import { heightAt } from './world';
import type { FX } from './trees';

let stoneTex: THREE.CanvasTexture | null = null;
export function getStoneTexture() {
  if (stoneTex) return stoneTex;
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#a79f94';
  g.fillRect(0, 0, 256, 256);
  // mottled noise
  for (let i = 0; i < 2600; i++) {
    const v = 120 + Math.random() * 90;
    g.fillStyle = `rgba(${v},${v * 0.96},${v * 0.9},${0.12 + Math.random() * 0.2})`;
    const s = 2 + Math.random() * 12;
    g.fillRect(Math.random() * 256, Math.random() * 256, s, s * (0.5 + Math.random()));
  }
  // brick mortar lines
  g.strokeStyle = 'rgba(60,54,48,0.55)';
  g.lineWidth = 5;
  g.strokeRect(2, 2, 252, 252);
  g.lineWidth = 2;
  for (let i = 0; i < 4; i++) {
    g.beginPath();
    g.moveTo(0, 64 * i + Math.random() * 6);
    g.lineTo(256, 64 * i + Math.random() * 6);
    g.stroke();
  }
  for (let i = 0; i < 40; i++) {
    g.fillStyle = `rgba(40,70,30,${Math.random() * 0.12})`;
    g.fillRect(Math.random() * 256, 200 + Math.random() * 56, 20, 30);
  }
  stoneTex = new THREE.CanvasTexture(c);
  stoneTex.colorSpace = THREE.SRGBColorSpace;
  stoneTex.anisotropy = 4;
  stoneTex.wrapS = stoneTex.wrapT = THREE.RepeatWrapping;
  return stoneTex;
}

const _d = new THREE.Object3D();
const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();

export class Tower {
  group = new THREE.Group();
  mesh: THREE.InstancedMesh;
  n: number;
  cx: number;
  cz: number;
  R: number;
  layers: number;
  segs: number;
  layerH: number;
  thick: number;
  arc: number;
  height: number;
  state: Uint8Array; // 0 static, 1 falling, 2 rest, 3 hole(static non-removable), 4 gone (never existed)
  px: Float32Array;
  py: Float32Array;
  pz: Float32Array;
  vx: Float32Array;
  vy: Float32Array;
  vz: Float32Array;
  wx: Float32Array;
  wy: Float32Array;
  wz: Float32Array;
  delay: Float32Array;
  quats: THREE.Quaternion[] = [];
  scaleV: THREE.Vector3;
  total = 0;
  freed = 0;
  flag?: THREE.Mesh;
  private accum = 0;
  private dirty = true;

  constructor(cx: number, cz: number, R: number, layers: number, segs: number, scene: THREE.Scene) {
    this.cx = cx;
    this.cz = cz;
    this.R = R;
    this.layers = layers;
    this.segs = segs;
    this.layerH = 1.6;
    this.thick = 1.4;
    this.arc = ((2 * Math.PI * R) / segs) * 1.0;
    this.height = layers * this.layerH;
    this.n = layers * segs;
    this.state = new Uint8Array(this.n);
    this.px = new Float32Array(this.n);
    this.py = new Float32Array(this.n);
    this.pz = new Float32Array(this.n);
    this.vx = new Float32Array(this.n);
    this.vy = new Float32Array(this.n);
    this.vz = new Float32Array(this.n);
    this.wx = new Float32Array(this.n);
    this.wy = new Float32Array(this.n);
    this.wz = new Float32Array(this.n);
    this.delay = new Float32Array(this.n).fill(-1);
    this.scaleV = new THREE.Vector3(this.thick, this.layerH * 0.995, this.arc * 0.99);

    const mat = new THREE.MeshStandardMaterial({
      map: getStoneTexture(),
      roughness: 0.92,
      metalness: 0,
    });
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat, this.n);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    const col = new THREE.Color();
    const base = 0;
    for (let l = 0; l < layers; l++) {
      for (let s = 0; s < segs; s++) {
        const i = l * segs + s;
        const th = ((s + 0.5 * (l % 2)) / segs) * Math.PI * 2;
        this.px[i] = cx + Math.cos(th) * R;
        this.pz[i] = cz + Math.sin(th) * R;
        this.py[i] = base + (l + 0.5) * this.layerH;
        const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -th);
        this.quats.push(q);
        const v = 0.78 + Math.random() * 0.3;
        col.setRGB(v, v * 0.98, v * 0.94);
        // moss at the bottom, slight darkening
        if (l < 2 && Math.random() < 0.4) col.multiply(new THREE.Color(0.8, 0.95, 0.75));
        this.mesh.setColorAt(i, col);
        this.state[i] = 0;
        // top layer merlons
        if (l === layers - 1 && s % 2 === 1) this.state[i] = 4;
        // windows & doorway
        if (l === 0 && s === 0) this.state[i] = 3;
        if (l > 3 && l % 5 === 4 && s === Math.floor(segs / 3)) this.state[i] = 3;
        if (this.state[i] === 3 || this.state[i] === 4) {
          // visually removed
        } else this.total++;
      }
    }
    this.group.add(this.mesh);
    // flag
    if (layers >= 12) {
      const pole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.06, 0.08, 4, 6),
        new THREE.MeshStandardMaterial({ color: 0x4a3a2a, roughness: 0.8 }),
      );
      pole.position.set(cx, this.height + 2, cz);
      const fl = new THREE.Mesh(
        new THREE.PlaneGeometry(1.8, 1.0, 8, 1),
        new THREE.MeshStandardMaterial({ color: 0xb03060, side: THREE.DoubleSide, roughness: 0.7 }),
      );
      fl.position.set(cx + 0.95, this.height + 3.3, cz);
      this.flag = fl;
      this.group.add(pole, fl);
    }
    scene.add(this.group);
    this.writeAll();
  }

  private chunkVisible(i: number) {
    return this.state[i] === 0 || this.state[i] === 1 || this.state[i] === 2;
  }

  private writeMatrix(i: number) {
    if (!this.chunkVisible(i)) {
      _d.position.set(0, -1000, 0);
      _d.scale.setScalar(0.0001);
    } else {
      _d.position.set(this.px[i], this.py[i], this.pz[i]);
      _d.quaternion.copy(this.quats[i]);
      _d.scale.copy(this.scaleV);
    }
    _d.updateMatrix();
    this.mesh.setMatrixAt(i, _d.matrix);
  }

  private writeAll() {
    for (let i = 0; i < this.n; i++) this.writeMatrix(i);
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  get intact() {
    return 1 - this.freed / Math.max(1, this.total);
  }

  free(i: number, vx: number, vy: number, vz: number, spin = 3) {
    if (this.state[i] !== 0 && this.state[i] !== 2) return false;
    if (this.state[i] === 0) this.freed++;
    this.state[i] = 1;
    this.vx[i] = vx;
    this.vy[i] = vy;
    this.vz[i] = vz;
    this.wx[i] = (Math.random() - 0.5) * spin;
    this.wy[i] = (Math.random() - 0.5) * spin;
    this.wz[i] = (Math.random() - 0.5) * spin;
    this.dirty = true;
    return true;
  }

  // quick check whether a sphere intersects any static chunk
  collide(p: THREE.Vector3, r: number): boolean {
    if (p.y > this.height + r + 4) return false;
    const dx = p.x - this.cx;
    const dz = p.z - this.cz;
    const d = Math.hypot(dx, dz);
    if (d > this.R + this.thick + r + 1.2) return false;
    const rr = 1.0 + r;
    for (let i = 0; i < this.n; i++) {
      if (this.state[i] !== 0) continue;
      const ex = this.px[i] - p.x;
      const ey = this.py[i] - p.y;
      const ez = this.pz[i] - p.z;
      if (ex * ex + ey * ey + ez * ez < rr * rr * 1.4) return true;
    }
    return false;
  }

  // explosion: free chunks around the center
  blast(center: THREE.Vector3, radius: number, power: number, fx: FX): number {
    let count = 0;
    const R2 = (radius + 1.0) * (radius + 1.0);
    for (let i = 0; i < this.n; i++) {
      const st = this.state[i];
      if (st !== 0 && st !== 2) continue;
      const ex = this.px[i] - center.x;
      const ey = this.py[i] - center.y;
      const ez = this.pz[i] - center.z;
      const d2 = ex * ex + ey * ey + ez * ez;
      if (d2 > R2) continue;
      const d = Math.sqrt(d2) + 0.001;
      const k = (1 - d / (radius + 1.0)) * power;
      if (st === 0 && Math.random() > 0.55 + k * 0.05) continue;
      if (this.free(i, (ex / d) * k * 1.6, (ey / d) * k * 1.0 + 4 + Math.random() * 6, (ez / d) * k * 1.6, 6)) {
        count++;
        if (count % 3 === 0) fx.dust(this.px[i], this.py[i], this.pz[i], 3);
      }
    }
    return count;
  }

  freeWhere(pred: (x: number, y: number, z: number) => boolean, vx: number, vy: number, vz: number, fx: FX): number {
    let count = 0;
    for (let i = 0; i < this.n; i++) {
      if (this.state[i] !== 0) continue;
      if (!pred(this.px[i], this.py[i], this.pz[i])) continue;
      if (this.free(i, vx + (Math.random() - 0.5) * 5, vy + Math.random() * 3, vz + (Math.random() - 0.5) * 5, 5)) {
        count++;
        if (count % 2 === 0) fx.dust(this.px[i], this.py[i], this.pz[i], 3);
      }
    }
    return count;
  }

  nearestStatic(p: THREE.Vector3, maxD: number): number {
    let best = -1;
    let bd = maxD * maxD;
    for (let i = 0; i < this.n; i++) {
      if (this.state[i] !== 0) continue;
      const ex = this.px[i] - p.x;
      const ey = this.py[i] - p.y;
      const ez = this.pz[i] - p.z;
      const d = ex * ex + ey * ey + ez * ez;
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    return best;
  }

  private solid(i: number) {
    const s = this.state[i];
    return s === 0 || s === 3;
  }

  private supported(l: number, s: number): boolean {
    if (l === 0) return true;
    const segs = this.segs;
    const b = (l - 1) * segs;
    let a: number, c: number;
    if (l % 2 === 1) {
      a = s;
      c = (s + 1) % segs;
    } else {
      a = (s - 1 + segs) % segs;
      c = s;
    }
    return this.solid(b + a) || this.solid(b + c);
  }

  update(dt: number, t: number, fx: FX) {
    this.accum += dt;
    if (this.accum > 0.08) {
      const step = this.accum;
      this.accum = 0;
      for (let l = 1; l < this.layers; l++) {
        for (let s = 0; s < this.segs; s++) {
          const i = l * this.segs + s;
          if (this.state[i] !== 0) continue;
          if (this.supported(l, s)) {
            this.delay[i] = -1;
            continue;
          }
          if (this.delay[i] < 0) this.delay[i] = 0.05 + Math.random() * 0.4;
          else {
            this.delay[i] -= step;
            if (this.delay[i] <= 0) {
              const dx = this.px[i] - this.cx;
              const dz = this.pz[i] - this.cz;
              this.free(i, dx * 0.4 + (Math.random() - 0.5) * 2, 0, dz * 0.4 + (Math.random() - 0.5) * 2, 2);
              fx.dust(this.px[i], this.py[i], this.pz[i], 2);
            }
          }
        }
      }
    }
    let any = this.dirty;
    for (let i = 0; i < this.n; i++) {
      if (this.state[i] !== 1) continue;
      any = true;
      this.vy[i] -= 24 * dt;
      this.px[i] += this.vx[i] * dt;
      this.py[i] += this.vy[i] * dt;
      this.pz[i] += this.vz[i] * dt;
      const wl = Math.hypot(this.wx[i], this.wy[i], this.wz[i]);
      if (wl > 1e-4) {
        _v.set(this.wx[i] / wl, this.wy[i] / wl, this.wz[i] / wl);
        _q.setFromAxisAngle(_v, wl * dt);
        this.quats[i].premultiply(_q);
      }
      const gnd = heightAt(this.px[i], this.pz[i]) + 0.6;
      if (this.py[i] < gnd) {
        this.py[i] = gnd;
        const impact = Math.abs(this.vy[i]);
        if (impact > 4) fx.dust(this.px[i], gnd, this.pz[i], 2 + Math.floor(impact / 6));
        this.vy[i] = -this.vy[i] * 0.22;
        this.vx[i] *= 0.62;
        this.vz[i] *= 0.62;
        this.wx[i] *= 0.55;
        this.wy[i] *= 0.55;
        this.wz[i] *= 0.55;
        if (Math.hypot(this.vx[i], this.vy[i], this.vz[i]) < 1.2) {
          this.state[i] = 2;
        }
      } else if (Math.random() < 0.02) {
        fx.dust(this.px[i], this.py[i], this.pz[i], 1);
      }
      this.writeMatrix(i);
    }
    if (any) {
      if (this.dirty) {
        for (let i = 0; i < this.n; i++) if (this.state[i] !== 1) this.writeMatrix(i);
        this.dirty = false;
      }
      this.mesh.instanceMatrix.needsUpdate = true;
    }
    if (this.flag) {
      const p = this.flag.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i);
        p.setZ(i, Math.sin(t * 5 + x * 3) * 0.12 * (x + 0.9));
      }
      p.needsUpdate = true;
      if (this.intact < 0.85) this.flag.visible = false;
    }
  }
}

// Generic small debris (rocks, dirt, embers) flying around after blasts
export class DebrisPool {
  mesh: THREE.InstancedMesh;
  n: number;
  pos: Float32Array;
  vel: Float32Array;
  rot: Float32Array;
  spin: Float32Array;
  life: Float32Array;
  size: Float32Array;
  head = 0;

  constructor(n: number, scene: THREE.Scene) {
    this.n = n;
    this.pos = new Float32Array(n * 3);
    this.vel = new Float32Array(n * 3);
    this.rot = new Float32Array(n * 3);
    this.spin = new Float32Array(n * 3);
    this.life = new Float32Array(n);
    this.size = new Float32Array(n).fill(0);
    const geo = new THREE.DodecahedronGeometry(0.3, 0);
    this.mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true }), n);
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
    const c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      c.setRGB(0.3, 0.25, 0.2);
      this.mesh.setColorAt(i, c);
      _d.position.set(0, -1000, 0);
      _d.scale.setScalar(0.0001);
      _d.updateMatrix();
      this.mesh.setMatrixAt(i, _d.matrix);
    }
    scene.add(this.mesh);
  }

  burst(x: number, y: number, z: number, count: number, speed: number, hot = false) {
    const c = new THREE.Color();
    for (let k = 0; k < count; k++) {
      const i = this.head;
      this.head = (this.head + 1) % this.n;
      const a = Math.random() * Math.PI * 2;
      const up = 0.4 + Math.random() * 0.9;
      const sp = speed * (0.35 + Math.random() * 0.8);
      this.pos[i * 3] = x + (Math.random() - 0.5);
      this.pos[i * 3 + 1] = y + 0.3;
      this.pos[i * 3 + 2] = z + (Math.random() - 0.5);
      this.vel[i * 3] = Math.cos(a) * sp * (1 - up * 0.4);
      this.vel[i * 3 + 1] = sp * up;
      this.vel[i * 3 + 2] = Math.sin(a) * sp * (1 - up * 0.4);
      this.spin[i * 3] = (Math.random() - 0.5) * 14;
      this.spin[i * 3 + 1] = (Math.random() - 0.5) * 14;
      this.spin[i * 3 + 2] = (Math.random() - 0.5) * 14;
      this.life[i] = 3 + Math.random() * 3;
      this.size[i] = 0.35 + Math.random() * 1.1;
      const v = Math.random();
      if (hot && v < 0.4) c.setRGB(1.0, 0.45, 0.1);
      else c.setRGB(0.25 + v * 0.15, 0.2 + v * 0.12, 0.14 + v * 0.08);
      this.mesh.setColorAt(i, c);
    }
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  update(dt: number) {
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      const i3 = i * 3;
      let resting = false;
      if (this.life[i] > 0) {
        const gnd = heightAt(this.pos[i3], this.pos[i3 + 2]) + 0.12 * this.size[i];
        if (this.pos[i3 + 1] <= gnd && this.vel[i3 + 1] <= 0) {
          this.pos[i3 + 1] = gnd;
          if (Math.abs(this.vel[i3 + 1]) > 2) {
            this.vel[i3 + 1] *= -0.3;
            this.vel[i3] *= 0.6;
            this.vel[i3 + 2] *= 0.6;
          } else {
            this.vel[i3] = this.vel[i3 + 1] = this.vel[i3 + 2] = 0;
            resting = true;
          }
        } else {
          this.vel[i3 + 1] -= 22 * dt;
        }
      }
      if (!resting) {
        this.pos[i3] += this.vel[i3] * dt;
        this.pos[i3 + 1] += this.vel[i3 + 1] * dt;
        this.pos[i3 + 2] += this.vel[i3 + 2] * dt;
        this.rot[i3] += this.spin[i3] * dt;
        this.rot[i3 + 1] += this.spin[i3 + 1] * dt;
        this.rot[i3 + 2] += this.spin[i3 + 2] * dt;
      }
      let s = this.size[i];
      if (this.life[i] < 0.6) s *= Math.max(0, this.life[i] / 0.6);
      if (this.life[i] <= 0) s = 0.0001;
      _d.position.set(this.pos[i3], this.pos[i3 + 1], this.pos[i3 + 2]);
      _d.rotation.set(this.rot[i3], this.rot[i3 + 1], this.rot[i3 + 2]);
      _d.scale.setScalar(Math.max(0.0001, s));
      _d.updateMatrix();
      this.mesh.setMatrixAt(i, _d.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
