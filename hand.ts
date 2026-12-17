import * as THREE from 'three';

const sRGB = (r: number, g: number, b: number) => new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);

const FINGER_BONES: [number, number][] = [
  [1, 2], [2, 3], [3, 4],
  [5, 6], [6, 7], [7, 8],
  [9, 10], [10, 11], [11, 12],
  [13, 14], [14, 15], [15, 16],
  [17, 18], [18, 19], [19, 20],
];
const PALM_BONES: [number, number][] = [
  [0, 1], [1, 5], [0, 5], [0, 9], [0, 13], [0, 17], [5, 9], [9, 13], [13, 17],
];
const JOINT_R = [
  0.019, 0.0145, 0.0125, 0.0108, 0.0092,
  0.0125, 0.0108, 0.0095, 0.0082,
  0.0125, 0.0108, 0.0095, 0.0082,
  0.0118, 0.0102, 0.009, 0.0077,
  0.0108, 0.0094, 0.0082, 0.007,
];

export class HandRig {
  group = new THREE.Group();
  pts: THREE.Vector3[] = [];
  private target: THREE.Vector3[] = [];
  private joints: THREE.Mesh[] = [];
  private bones: { mesh: THREE.Mesh; a: number; b: number; r: number }[] = [];
  private palm: THREE.Mesh;
  private palmPos: Float32Array;
  private sleeve: THREE.Mesh;
  private trim: THREE.Mesh;
  private trim2: THREE.Mesh;
  private ready = false;
  skin: THREE.MeshStandardMaterial;

  constructor() {
    for (let i = 0; i < 21; i++) {
      this.pts.push(new THREE.Vector3(0, -0.2, -0.5));
      this.target.push(new THREE.Vector3(0, -0.2, -0.5));
    }
    this.skin = new THREE.MeshStandardMaterial({
      color: sRGB(0.93, 0.7, 0.58),
      roughness: 0.55,
      metalness: 0,
      emissive: sRGB(0.5, 0.18, 0.1),
      emissiveIntensity: 0.28,
    });
    const sphereGeo = new THREE.SphereGeometry(1, 14, 10);
    const cylGeo = new THREE.CylinderGeometry(1, 1, 1, 12, 1, true);
    for (let i = 0; i < 21; i++) {
      const m = new THREE.Mesh(sphereGeo, this.skin);
      m.scale.setScalar(JOINT_R[i]);
      m.castShadow = false;
      this.joints.push(m);
      this.group.add(m);
    }
    for (const [a, b] of FINGER_BONES) {
      const r = (JOINT_R[a] + JOINT_R[b]) / 2;
      const m = new THREE.Mesh(cylGeo, this.skin);
      this.bones.push({ mesh: m, a, b, r });
      this.group.add(m);
    }
    for (const [a, b] of PALM_BONES) {
      const r = a === 0 ? 0.0165 : 0.0125;
      const m = new THREE.Mesh(cylGeo, this.skin);
      this.bones.push({ mesh: m, a, b, r });
      this.group.add(m);
    }
    // palm fill
    const pg = new THREE.BufferGeometry();
    this.palmPos = new Float32Array(7 * 3);
    pg.setAttribute('position', new THREE.BufferAttribute(this.palmPos, 3).setUsage(THREE.DynamicDrawUsage));
    const idx: number[] = [];
    for (let i = 0; i < 6; i++) idx.push(0, 1 + i, 1 + ((i + 1) % 6));
    pg.setIndex(idx);
    this.palm = new THREE.Mesh(pg, new THREE.MeshStandardMaterial({ color: this.skin.color, roughness: 0.55, side: THREE.DoubleSide, emissive: this.skin.emissive, emissiveIntensity: 0.28 }));
    this.palm.frustumCulled = false;
    this.group.add(this.palm);

    // wizard robe sleeve
    const robe = new THREE.MeshStandardMaterial({ color: sRGB(0.26, 0.13, 0.5), roughness: 0.75, side: THREE.DoubleSide });
    this.sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.12, 1, 20, 1, true), robe);
    this.group.add(this.sleeve);
    const gold = new THREE.MeshStandardMaterial({ color: sRGB(0.95, 0.75, 0.25), roughness: 0.5, metalness: 0.3 });
    this.trim = new THREE.Mesh(new THREE.TorusGeometry(0.064, 0.0085, 8, 24), gold);
    this.trim2 = new THREE.Mesh(new THREE.TorusGeometry(0.073, 0.005, 8, 24), gold);
    this.group.add(this.trim, this.trim2);
    this.group.visible = false;
    this.group.traverse((o) => {
      o.frustumCulled = false;
    });
  }

  setTarget(pts: THREE.Vector3[]) {
    for (let i = 0; i < 21; i++) this.target[i].copy(pts[i]);
    if (!this.ready) {
      for (let i = 0; i < 21; i++) this.pts[i].copy(pts[i]);
      this.ready = true;
    }
  }

  reset() {
    this.ready = false;
  }

  update(dt: number, smooth = 28) {
    const k = 1 - Math.exp(-dt * smooth);
    for (let i = 0; i < 21; i++) this.pts[i].lerp(this.target[i], k);
    const p = this.pts;
    for (let i = 0; i < 21; i++) this.joints[i].position.copy(p[i]);
    const dir = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    for (const b of this.bones) {
      const A = p[b.a];
      const B = p[b.b];
      dir.subVectors(B, A);
      const len = dir.length();
      if (len < 1e-5) continue;
      b.mesh.position.addVectors(A, B).multiplyScalar(0.5);
      b.mesh.scale.set(b.r, len, b.r);
      b.mesh.quaternion.setFromUnitVectors(up, dir.divideScalar(len));
    }
    // palm
    const ring = [0, 1, 5, 9, 13, 17];
    const c = new THREE.Vector3();
    for (const i of ring) c.add(p[i]);
    c.multiplyScalar(1 / 6);
    this.palmPos[0] = c.x;
    this.palmPos[1] = c.y;
    this.palmPos[2] = c.z;
    ring.forEach((idx, i) => {
      this.palmPos[3 + i * 3] = p[idx].x;
      this.palmPos[4 + i * 3] = p[idx].y;
      this.palmPos[5 + i * 3] = p[idx].z;
    });
    const pa = this.palm.geometry.attributes.position as THREE.BufferAttribute;
    pa.needsUpdate = true;
    this.palm.geometry.computeVertexNormals();
    // sleeve
    const d = new THREE.Vector3().subVectors(p[0], p[9]).normalize();
    const len = 1.1;
    const start = new THREE.Vector3().copy(p[0]).addScaledVector(d, 0.018);
    this.sleeve.scale.set(1, len, 1);
    this.sleeve.position.copy(start).addScaledVector(d, len / 2);
    this.sleeve.quaternion.setFromUnitVectors(up, d.clone().negate());
    this.trim.position.copy(start);
    this.trim.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), d);
    this.trim2.position.copy(start).addScaledVector(d, 0.035);
    this.trim2.quaternion.copy(this.trim.quaternion);
  }
}

// ---- synthetic hand poses (touch mode / fallback) ----
const MCP: [number, number, number][] = [
  [-0.028, 0.0, 0],
  [-0.007, 0.004, 0],
  [0.013, 0.0, 0],
  [0.031, -0.011, 0],
];
const LEN = [
  [0.04, 0.024, 0.02],
  [0.045, 0.027, 0.021],
  [0.041, 0.025, 0.02],
  [0.032, 0.019, 0.017],
];
const SPLAY = [-0.1, -0.03, 0.05, 0.13];
const BEND = [1.45, 1.75, 1.2];
const TH_EXT = [
  [-0.03, -0.06, 0.005],
  [-0.05, -0.035, 0.008],
  [-0.068, -0.012, 0.008],
  [-0.082, 0.01, 0.005],
];
const TH_CURL = [
  [-0.03, -0.06, 0.005],
  [-0.042, -0.04, -0.012],
  [-0.022, -0.026, -0.026],
  [-0.006, -0.012, -0.03],
];

export function synthPose(curl: number[], out: THREE.Vector3[]) {
  out[0].set(0, -0.085, 0);
  for (let i = 0; i < 4; i++) {
    const base = 5 + i * 4;
    out[base].set(MCP[i][0], MCP[i][1], MCP[i][2]);
    let th = 0;
    const cur = new THREE.Vector3(MCP[i][0], MCP[i][1], MCP[i][2]);
    for (let k = 0; k < 3; k++) {
      th += BEND[k] * curl[i + 1];
      const sp = SPLAY[i];
      cur.x += Math.sin(sp) * Math.cos(th) * LEN[i][k];
      cur.y += Math.cos(th) * Math.cos(sp) * LEN[i][k];
      cur.z += -Math.sin(th) * LEN[i][k];
      out[base + 1 + k].copy(cur);
    }
  }
  for (let k = 0; k < 4; k++) {
    out[1 + k].set(
      TH_EXT[k][0] + (TH_CURL[k][0] - TH_EXT[k][0]) * curl[0],
      TH_EXT[k][1] + (TH_CURL[k][1] - TH_EXT[k][1]) * curl[0],
      TH_EXT[k][2] + (TH_CURL[k][2] - TH_EXT[k][2]) * curl[0],
    );
  }
}
