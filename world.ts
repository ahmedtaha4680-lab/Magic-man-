import * as THREE from 'three';

export const TOWER_SITES = [
  { x: -6, z: -78, flat: 11 },
  { x: 38, z: -52, flat: 8 },
  { x: -40, z: -46, flat: 8 },
];

export const FOG_HEX = '#e0d9e0';
export const SUN_DIR = new THREE.Vector3(0.55, 0.42, -0.72).normalize();

const sstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export function heightAt(x: number, z: number): number {
  const r = Math.hypot(x, z);
  let h =
    Math.sin(x * 0.03 + 0.4) * Math.cos(z * 0.027) * 4.5 +
    Math.sin(x * 0.07 + 1.3) * Math.sin(z * 0.06) * 1.8 +
    Math.sin(x * 0.16) * Math.cos(z * 0.13) * 0.35;
  h *= sstep(8, 38, r);
  for (const s of TOWER_SITES) {
    const d = Math.hypot(x - s.x, z - s.z);
    h *= sstep(s.flat, s.flat + 14, d);
  }
  // distant ridge of hills
  const ang = Math.atan2(z, x);
  h += sstep(95, 210, r) * (16 + 11 * Math.sin(ang * 5 + 1) + 7 * Math.sin(ang * 11 + 2));
  return h;
}

export function pathX(z: number) {
  return Math.sin(z * 0.045 + 0.6) * 6 - 2 + z * 0.04;
}

export function createSky(): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: { uTime: { value: 0 }, uSun: { value: SUN_DIR.clone() } },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main(){
        vDir = position;
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0);
        gl_Position = p.xyww;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vDir;
      uniform float uTime;
      uniform vec3 uSun;
      float hash(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
      float noise(vec2 p){
        vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
        return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y);
      }
      float fbm(vec2 p){ float a=0.5, s=0.0; for(int i=0;i<5;i++){ s+=a*noise(p); p*=2.03; a*=0.5;} return s; }
      void main(){
        vec3 d = normalize(vDir);
        float h = clamp(d.y, 0.0, 1.0);
        vec3 horizon = vec3(0.88,0.85,0.88);
        vec3 mid = vec3(0.66,0.76,0.94);
        vec3 zen = vec3(0.28,0.48,0.86);
        vec3 col = mix(horizon, mid, smoothstep(0.0,0.22,h));
        col = mix(col, zen, smoothstep(0.18,0.85,h));
        float sd = max(dot(d,uSun),0.0);
        col += vec3(1.0,0.72,0.5)*pow(sd,5.0)*0.06;
        col += vec3(1.0,0.88,0.7)*pow(sd,90.0)*0.04;
        float sun = smoothstep(0.9992,0.9996,sd);
        vec2 uv = d.xz/(d.y+0.14)*0.85 + vec2(uTime*0.004, uTime*0.0017);
        float c = fbm(uv*1.5);
        float cm = smoothstep(0.46,0.78,c) * smoothstep(0.0,0.14,d.y);
        float lit = smoothstep(0.35,0.85,fbm(uv*1.5 + uSun.xz*0.35 + 3.1));
        vec3 cc = mix(vec3(0.66,0.66,0.78), vec3(1.0,0.95,0.94), lit);
        cc += vec3(1.0,0.65,0.45)*pow(sd,4.0)*0.35;
        col = mix(col, cc, cm*0.92);
        col = mix(col, horizon, smoothstep(0.03,-0.08,d.y));
        col = pow(col, vec3(2.2));
        col += vec3(1.0,0.93,0.75)*sun*0.0;
        gl_FragColor = vec4(col,1.0);
      }`,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(600, 32, 20), mat);
  m.frustumCulled = false;
  m.renderOrder = -10;
  return m;
}

export function createTerrain(segments: number): THREE.Mesh {
  const size = 640;
  const geo = new THREE.PlaneGeometry(size, size, segments, segments);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const h = heightAt(x, z);
    pos.setY(i, h);
    const n1 = Math.sin(x * 0.11) * Math.sin(z * 0.09) * 0.5 + 0.5;
    const n2 = Math.sin(x * 0.37 + z * 0.21) * 0.5 + 0.5;
    const n3 = Math.sin(x * 0.045 - z * 0.06 + 2.0) * 0.5 + 0.5;
    let r = 0.27 + n1 * 0.1 + n2 * 0.04;
    let g = 0.47 + n1 * 0.1 + n3 * 0.07;
    let b = 0.13 + n2 * 0.03;
    // dry/yellow patches
    const dry = sstep(0.6, 0.9, n3 * n1 + n2 * 0.2);
    r = r + dry * 0.18;
    g = g + dry * 0.04;
    // path
    const dp = Math.abs(x - pathX(z));
    const pm = (1 - sstep(1.4, 3.2, dp)) * sstep(-8, -14, z) * 0 + (1 - sstep(1.2, 3.0, dp)) * (z < -6 ? 1 : 0);
    r = r + (0.5 - r) * pm * 0.9;
    g = g + (0.4 - g) * pm * 0.9;
    b = b + (0.24 - b) * pm * 0.9;
    // dark far hills
    const far = sstep(100, 220, Math.hypot(x, z));
    r *= 1 - far * 0.2;
    g *= 1 - far * 0.12;
    c.setRGB(r, g, b, THREE.SRGBColorSpace);
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }));
  mesh.receiveShadow = true;
  return mesh;
}

export function createGrass(count: number, fogDensity: number): { mesh: THREE.Mesh; uniforms: { uTime: { value: number } } } {
  const base = new THREE.InstancedBufferGeometry();
  base.setAttribute(
    'position',
    new THREE.BufferAttribute(new Float32Array([-0.5, 0, 0, 0.5, 0, 0, -0.35, 0.5, 0, 0.35, 0.5, 0, 0, 1, 0]), 3),
  );
  base.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4]);
  const offsets = new Float32Array(count * 3);
  const data = new Float32Array(count * 4);
  let k = 0;
  let tries = 0;
  while (k < count && tries < count * 3) {
    tries++;
    const r = 78 * Math.pow(Math.random(), 0.62) + 1.2;
    const a = Math.random() * Math.PI * 2;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    // skip path
    if (z < -6 && Math.abs(x - pathX(z)) < 1.9) continue;
    let skip = false;
    for (const s of TOWER_SITES) if (Math.hypot(x - s.x, z - s.z) < 3.2) skip = true;
    if (skip) continue;
    offsets[k * 3] = x;
    offsets[k * 3 + 1] = heightAt(x, z) - 0.02;
    offsets[k * 3 + 2] = z;
    data[k * 4] = Math.random() * Math.PI;
    data[k * 4 + 1] = 0.7 + Math.random() * 0.9;
    data[k * 4 + 2] = Math.random() * 6.28;
    data[k * 4 + 3] = Math.random();
    k++;
  }
  base.instanceCount = k;
  base.setAttribute('offset', new THREE.InstancedBufferAttribute(offsets, 3));
  base.setAttribute('aData', new THREE.InstancedBufferAttribute(data, 4));
  const fogCol = new THREE.Color(FOG_HEX);
  const uniforms = { uTime: { value: 0 } };
  const mat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: {
      uTime: uniforms.uTime,
      uFogColor: { value: fogCol },
      uFogDensity: { value: fogDensity },
    },
    vertexShader: /* glsl */ `
      attribute vec3 offset;
      attribute vec4 aData;
      uniform float uTime;
      varying vec3 vCol;
      varying float vDepth;
      void main(){
        float h = position.y;
        float sc = aData.y;
        float ang = aData.x;
        vec3 p = vec3(position.x*0.07*sc, position.y*0.38*sc, 0.0);
        float c = cos(ang), s = sin(ang);
        p = vec3(p.x*c, p.y, -p.x*s);
        float sway = sin(uTime*1.6 + offset.x*0.45 + offset.z*0.31 + aData.z) * 0.09 * h*h * sc;
        p.x += sway; p.z += sway*0.55;
        vec3 wp = offset + p;
        vec4 mv = viewMatrix * vec4(wp,1.0);
        gl_Position = projectionMatrix * mv;
        vDepth = length(mv.xyz);
        vec3 baseC = mix(vec3(0.14,0.33,0.06), vec3(0.42,0.64,0.18), aData.w);
        if(aData.w > 0.965) baseC = vec3(0.9,0.75,0.25);
        if(aData.w < 0.02) baseC = vec3(0.95,0.5,0.7);
        vCol = mix(baseC*0.5, baseC*1.2, h);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      varying vec3 vCol;
      varying float vDepth;
      void main(){
        vec3 col = pow(vCol, vec3(2.2)) * 1.05;
        float f = 1.0 - exp(-uFogDensity*uFogDensity*vDepth*vDepth);
        gl_FragColor = vec4(mix(col, uFogColor, f), 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(base, mat);
  mesh.frustumCulled = false;
  return { mesh, uniforms };
}

export function createRocks(count: number): THREE.Group {
  const g = new THREE.Group();
  const geo = new THREE.DodecahedronGeometry(1, 0);
  const p = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const k = 0.85 + Math.sin(p.getX(i) * 7 + p.getY(i) * 5) * 0.12;
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.8, p.getZ(i) * k);
  }
  geo.computeVertexNormals();
  for (let i = 0; i < count; i++) {
    const r = 12 + Math.random() * 90;
    const a = Math.random() * Math.PI * 2;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (z < -6 && Math.abs(x - pathX(z)) < 3) continue;
    const gray = 0.38 + Math.random() * 0.2;
    const mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color().setRGB(gray, gray * 0.97, gray * 0.92, THREE.SRGBColorSpace),
      roughness: 0.95,
      flatShading: true,
    });
    const m = new THREE.Mesh(geo, mat);
    const s = 0.5 + Math.random() * Math.random() * 3;
    m.scale.set(s * (1 + Math.random() * 0.5), s * (0.7 + Math.random() * 0.5), s * (1 + Math.random() * 0.5));
    m.position.set(x, heightAt(x, z) + s * 0.25, z);
    m.rotation.set(Math.random() * 0.4, Math.random() * 6.28, Math.random() * 0.4);
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
  }
  return g;
}
