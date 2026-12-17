import * as THREE from 'three';

let ribbonTex: THREE.CanvasTexture | null = null;
function getRibbonTex() {
  if (ribbonTex) return ribbonTex;
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 64;
  const g = c.getContext('2d')!;
  const gr = g.createLinearGradient(0, 0, 0, 64);
  gr.addColorStop(0, 'rgba(255,255,255,0)');
  gr.addColorStop(0.35, 'rgba(255,255,255,0.55)');
  gr.addColorStop(0.5, 'rgba(255,255,255,1)');
  gr.addColorStop(0.65, 'rgba(255,255,255,0.55)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 4, 64);
  ribbonTex = new THREE.CanvasTexture(c);
  ribbonTex.colorSpace = THREE.SRGBColorSpace;
  return ribbonTex;
}

const _tan = new THREE.Vector3();
const _side = new THREE.Vector3();
const _view = new THREE.Vector3();

// Camera-facing ribbon (used for lightning, slash trails, blades)
export class Ribbon {
  mesh: THREE.Mesh;
  max: number;
  private pos: Float32Array;
  private geo: THREE.BufferGeometry;
  mat: THREE.MeshBasicMaterial;

  constructor(max: number, color: THREE.ColorRepresentation, intensity = 1) {
    this.max = max;
    this.pos = new Float32Array(max * 2 * 3);
    const uv = new Float32Array(max * 2 * 2);
    for (let i = 0; i < max; i++) {
      uv[i * 4] = i / (max - 1);
      uv[i * 4 + 1] = 0;
      uv[i * 4 + 2] = i / (max - 1);
      uv[i * 4 + 3] = 1;
    }
    const idx: number[] = [];
    for (let i = 0; i < max - 1; i++) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    this.geo.setIndex(idx);
    this.mat = new THREE.MeshBasicMaterial({
      map: getRibbonTex(),
      color: new THREE.Color(color).multiplyScalar(intensity),
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 12;
    this.mesh.visible = false;
  }

  set(points: THREE.Vector3[], count: number, width: number, camPos: THREE.Vector3, taper = true, perspective = false) {
    const n = Math.min(count, this.max);
    if (n < 2) {
      this.mesh.visible = false;
      return;
    }
    for (let i = 0; i < n; i++) {
      const p = points[i];
      const a = points[Math.max(0, i - 1)];
      const b = points[Math.min(n - 1, i + 1)];
      _tan.subVectors(b, a);
      if (_tan.lengthSq() < 1e-8) _tan.set(0, 1, 0);
      _tan.normalize();
      _view.subVectors(camPos, p);
      _side.crossVectors(_tan, _view);
      if (_side.lengthSq() < 1e-10) _side.set(1, 0, 0);
      _side.normalize();
      const t = i / (n - 1);
      const w =
        width *
        (taper ? Math.sin(Math.PI * Math.min(1, Math.max(0.02, t))) * 0.9 + 0.1 : 1) *
        (perspective ? Math.max(0.3, _view.length()) : 1);
      const o = i * 6;
      this.pos[o] = p.x + _side.x * w;
      this.pos[o + 1] = p.y + _side.y * w;
      this.pos[o + 2] = p.z + _side.z * w;
      this.pos[o + 3] = p.x - _side.x * w;
      this.pos[o + 4] = p.y - _side.y * w;
      this.pos[o + 5] = p.z - _side.z * w;
    }
    (this.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    this.geo.setDrawRange(0, (n - 1) * 6);
    this.mesh.visible = true;
  }

  hide() {
    this.mesh.visible = false;
  }
}
