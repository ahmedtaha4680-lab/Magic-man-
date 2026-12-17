import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { Sfx } from './audio';
import { Particles, makeGlowTexture, makePuffTexture } from './particles';
import { Ribbon } from './ribbon';
import { createGrass, createRocks, createSky, createTerrain, FOG_HEX, heightAt, SUN_DIR } from './world';
import { createTrees, Tree } from './trees';
import type { FX } from './trees';
import { DebrisPool, Tower } from './towers';
import { Enemy } from './enemies';
import { HandRig, synthPose } from './hand';
import type { Gesture, HandTracker } from './tracking';

export type SpellId = 'fireball' | 'lightning' | 'cleave' | 'explosion' | 'frost' | 'meteor';

export const GESTURE_SPELL: Record<Gesture, SpellId | null> = {
  none: null,
  open: 'fireball',
  peace: 'lightning',
  point: 'cleave',
  fist: 'explosion',
  three: 'frost',
  horns: 'meteor',
};
export const SPELL_GESTURE: Record<SpellId, Gesture> = {
  fireball: 'open',
  lightning: 'peace',
  cleave: 'point',
  explosion: 'fist',
  frost: 'three',
  meteor: 'horns',
};
const CURLS: Record<Gesture, number[]> = {
  none: [0.4, 0.35, 0.35, 0.35, 0.35],
  open: [0, 0, 0, 0, 0],
  fist: [1, 1, 1, 1, 1],
  point: [1, 0, 1, 1, 1],
  peace: [1, 0, 0, 1, 1],
  three: [1, 0, 0, 0, 1],
  horns: [1, 0, 1, 1, 0],
};

export interface Hud {
  hp: number;
  mana: number;
  score: number;
  kills: number;
  wave: number;
  gesture: Gesture;
  spell: SpellId | null;
  charge: number;
  state: 'playing' | 'gameover';
  banner: string;
  present: boolean;
  hurt: number;
  combo: number;
  cooldown: number;
  enemies: number;
  towers: number;
}

interface Opts {
  mobile: boolean;
  onHud: (h: Hud) => void;
  onAim: (x: number, y: number, visible: boolean, g: Gesture) => void;
}

interface Fireball {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  r: number;
  power: number;
  kind: 'fire' | 'meteor';
  life: number;
  s1: THREE.Sprite;
  s2: THREE.Sprite;
  rock?: THREE.Mesh;
  acc: number;
}
interface Shard {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  active: boolean;
}
interface Spike {
  mesh: THREE.Mesh;
  t: number;
  dur: number;
  active: boolean;
  s: number;
}
interface Blade {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  fwd: THREE.Vector3;
  axis: THREE.Vector3;
  L: number;
  life: number;
  hit: Set<unknown>;
  slot: number;
  pts: THREE.Vector3[];
}
interface Transient {
  mesh: THREE.Mesh;
  t: number;
  dur: number;
  max: number;
  active: boolean;
}

const R = Math.random;
const rr = (a: number, b: number) => a + (b - a) * R();
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

export class Game {
  canvas: HTMLCanvasElement;
  opts: Opts;
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  composer: EffectComposer;
  bloom: UnrealBloomPass;
  sfx = new Sfx();
  tracker: HandTracker | null = null;
  mode: 'camera' | 'touch' = 'touch';
  aspect = 1;

  // world
  sky: THREE.Mesh;
  skyU: { uTime: { value: number } };
  grassU: { uTime: { value: number } };
  trees: Tree[] = [];
  towers: Tower[] = [];
  enemies: Enemy[] = [];
  fireP: Particles;
  addP: Particles;
  smokeP: Particles;
  debris: DebrisPool;
  sun: THREE.DirectionalLight;

  // hand
  hand = new HandRig();
  handLight = new THREE.PointLight(0xffaa55, 0, 3, 2);
  synth: THREE.Vector3[] = [];
  curls = [0.4, 0.35, 0.35, 0.35, 0.35];
  tmpPts: THREE.Vector3[] = [];
  handShow = false;
  dispX = 0.7;
  dispY = 0.85;

  // input / state
  touch = { active: false, x: 0.5, y: 0.5 };
  selected: SpellId = 'fireball';
  present = false;
  gesture: Gesture = 'none';
  rawG: Gesture = 'none';
  rawT = 0;
  gestureT = 0;
  hx = 0.5;
  hy = 0.6;
  tipx = 0.5;
  tipy = 0.5;
  speed = 0;
  yHist: { t: number; y: number }[] = [];
  yaw = 0;
  pitch = 0;
  shake = 0;
  time = 0;
  running = false;
  active = false;
  raf = 0;
  last = 0;
  hudAcc = 0;

  hp = 100;
  mana = 100;
  score = 0;
  kills = 0;
  combo = 0;
  comboT = 0;
  wave = 0;
  waveState: 'break' | 'active' = 'break';
  waveTimer = 3;
  toSpawn = 0;
  bruteLeft = 0;
  spawnT = 0;
  banner = '';
  bannerT = 0;
  hurtCount = 0;
  state: 'playing' | 'gameover' = 'playing';

  // spell state
  charging = false;
  charge = 0;
  graceT = 0;
  orbOuter: THREE.Sprite;
  orbCore: THREE.Sprite;
  orbLight = new THREE.PointLight(0xff8a2a, 0, 7, 2);
  orbAcc = 0;
  lightOn = false;
  boltAcc = 0;
  boltOuter: Ribbon[] = [];
  boltCore: Ribbon[] = [];
  boltLight = new THREE.PointLight(0x7aa8ff, 0, 30, 2);
  projLight = new THREE.PointLight(0xff9a40, 0, 40, 2);
  trail: { sx: number; sy: number; t: number }[] = [];
  trailOuter: Ribbon;
  trailCore: Ribbon;
  bladePool: { outer: Ribbon; core: Ribbon; used: boolean }[] = [];
  blades: Blade[] = [];
  fireballs: Fireball[] = [];
  shards: Shard[] = [];
  spikes: Spike[] = [];
  frostAcc = 0;
  meteorAcc = 0;
  cooldown = 0;
  rings: Transient[] = [];
  flashes: Transient[] = [];
  decals: { mesh: THREE.Mesh; t: number; active: boolean }[] = [];
  decalHead = 0;
  reticle: THREE.Mesh;
  lights: { light: THREE.PointLight; t: number; dur: number; base: number }[] = [];
  timers: { t: number; fn: () => void }[] = [];
  glowTex: THREE.Texture;
  sprOrange: THREE.SpriteMaterial;
  sprWhite: THREE.SpriteMaterial;
  shardMat: THREE.MeshStandardMaterial;
  shardGeo: THREE.BufferGeometry;

  aimDir = new THREE.Vector3(0, 0, -1);
  aimHit: { p: THREE.Vector3; kind: 'ground' | 'enemy' | 'tree' | 'tower' | 'sky'; enemy?: Enemy; tree?: Tree; tower?: Tower } = {
    p: new THREE.Vector3(0, 0, -50),
    kind: 'sky',
  };
  palmW = new THREE.Vector3();
  palmL = new THREE.Vector3();

  private _v1 = new THREE.Vector3();
  private _v2 = new THREE.Vector3();
  private _v3 = new THREE.Vector3();

  fx: FX;

  constructor(canvas: HTMLCanvasElement, opts: Opts) {
    this.canvas = canvas;
    this.opts = opts;
    const mobile = opts.mobile;
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    this.aspect = w / h;

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', alpha: false });
    const pr = mobile ? 0.8 : Math.min(window.devicePixelRatio || 1, 1.25);
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h, false);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = false;
    this.renderer.shadowMap.type = THREE.BasicShadowMap;

    this.camera = new THREE.PerspectiveCamera(this.aspect < 1 ? 78 : 62, this.aspect, 0.05, 1200);
    this.camera.position.set(0, 1.7, 0);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);
    this.scene.fog = new THREE.FogExp2(FOG_HEX, 0.0058);
    this.scene.background = new THREE.Color(FOG_HEX);

    // lights
    const hemi = new THREE.HemisphereLight(new THREE.Color().setRGB(0.7, 0.8, 1.0, THREE.SRGBColorSpace), new THREE.Color().setRGB(0.4, 0.45, 0.28, THREE.SRGBColorSpace), 1.25);
    this.scene.add(hemi);
    this.sun = new THREE.DirectionalLight(new THREE.Color().setRGB(1, 0.9, 0.76, THREE.SRGBColorSpace), 1.55);
    this.sun.position.copy(SUN_DIR).multiplyScalar(140).add(new THREE.Vector3(0, 0, -40));
    this.sun.target.position.set(0, 0, -40);
    this.sun.castShadow = false;
    const ss = mobile ? 1024 : 2048;
    this.sun.shadow.mapSize.set(ss, ss);
    const sc = this.sun.shadow.camera;
    sc.left = -70;
    sc.right = 70;
    sc.top = 70;
    sc.bottom = -70;
    sc.near = 10;
    sc.far = 320;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.06;
    this.scene.add(this.sun, this.sun.target);

    // world
    this.sky = createSky();
    this.skyU = (this.sky.material as THREE.ShaderMaterial).uniforms as any;
    this.scene.add(this.sky);
    this.scene.add(createTerrain(mobile ? 88 : 160));
    const gr = createGrass(mobile ? 4200 : 18000, 0.0058);
    this.grassU = gr.uniforms;
    this.scene.add(gr.mesh);
    this.scene.add(createRocks(mobile ? 12 : 30));
    this.trees = createTrees(mobile ? 20 : 52, this.scene);
    this.towers.push(new Tower(-6, -78, 4.6, 17, 10, this.scene));
    this.towers.push(new Tower(38, -52, 3.4, 11, 8, this.scene));
    this.towers.push(new Tower(-40, -46, 3.4, 9, 8, this.scene));

    // particles
    const glow = makeGlowTexture();
    const puff = makePuffTexture();
    this.glowTex = glow;
    this.addP = new Particles(mobile ? 850 : 2600, true, glow);
    this.fireP = new Particles(mobile ? 700 : 2200, true, puff);
    this.smokeP = new Particles(mobile ? 450 : 1400, false, puff);
    this.scene.add(this.smokeP.points, this.fireP.points, this.addP.points);
    this.debris = new DebrisPool(mobile ? 120 : 220, this.scene);

    this.fx = {
      fire: (x, y, z, s) => this.flame(x, y, z, s),
      smoke: (x, y, z, s) => this.smoke(x, y, z, s),
      dust: (x, y, z, n) => this.dust(x, y, z, n),
    };

    // sprite materials
    this.sprOrange = new THREE.SpriteMaterial({ map: glow, color: new THREE.Color(2.2, 0.95, 0.25), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
    this.sprWhite = new THREE.SpriteMaterial({ map: glow, color: new THREE.Color(2.4, 2.2, 1.6), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
    const om = this.sprOrange.clone();
    om.depthTest = false;
    const cm = this.sprWhite.clone();
    cm.depthTest = false;
    this.orbOuter = new THREE.Sprite(om);
    this.orbCore = new THREE.Sprite(cm);
    this.orbOuter.visible = this.orbCore.visible = false;
    this.orbOuter.renderOrder = 15;
    this.orbCore.renderOrder = 16;
    this.scene.add(this.orbOuter, this.orbCore, this.orbLight, this.boltLight, this.projLight);

    // hand
    this.camera.add(this.hand.group);
    this.camera.add(this.handLight);
    for (let i = 0; i < 21; i++) {
      this.synth.push(new THREE.Vector3());
      this.tmpPts.push(new THREE.Vector3());
    }

    // lightning ribbons
    for (let i = 0; i < 9; i++) {
      const o = new Ribbon(24, new THREE.Color(0.35, 0.5, 1.0), 2.2);
      const c = new Ribbon(24, new THREE.Color(1, 1, 1), 3.5);
      this.scene.add(o.mesh, c.mesh);
      this.boltOuter.push(o);
      this.boltCore.push(c);
    }
    // cleave trail
    this.trailOuter = new Ribbon(48, new THREE.Color(1.0, 0.65, 0.15), 2.2);
    this.trailCore = new Ribbon(48, new THREE.Color(1, 0.95, 0.8), 3);
    this.scene.add(this.trailOuter.mesh, this.trailCore.mesh);
    for (let i = 0; i < 4; i++) {
      const o = new Ribbon(16, new THREE.Color(1.0, 0.7, 0.2), 2.4);
      const c = new Ribbon(16, new THREE.Color(1, 0.97, 0.85), 3.5);
      this.scene.add(o.mesh, c.mesh);
      this.bladePool.push({ outer: o, core: c, used: false });
    }

    // shards & spikes
    this.shardGeo = new THREE.ConeGeometry(0.11, 1.5, 6);
    this.shardGeo.rotateX(Math.PI / 2);
    this.shardMat = new THREE.MeshStandardMaterial({ color: 0xd8f2ff, emissive: new THREE.Color(0.25, 0.65, 1), emissiveIntensity: 2.4, roughness: 0.1, metalness: 0.1 });
    for (let i = 0; i < 56; i++) {
      const m = new THREE.Mesh(this.shardGeo, this.shardMat);
      m.visible = false;
      this.scene.add(m);
      this.shards.push({ mesh: m, vel: new THREE.Vector3(), life: 0, active: false });
    }
    const spikeGeo = new THREE.ConeGeometry(0.38, 2.0, 5);
    spikeGeo.translate(0, 1, 0);
    const spikeMat = new THREE.MeshStandardMaterial({ color: 0xbfe8ff, emissive: new THREE.Color(0.15, 0.45, 0.9), emissiveIntensity: 1.1, roughness: 0.08, metalness: 0.2, transparent: true, opacity: 0.85 });
    for (let i = 0; i < 40; i++) {
      const m = new THREE.Mesh(spikeGeo, spikeMat);
      m.visible = false;
      m.castShadow = true;
      this.scene.add(m);
      this.spikes.push({ mesh: m, t: 0, dur: 3, active: false, s: 1 });
    }

    // explosion transients
    const ringGeo = new THREE.RingGeometry(0.9, 1, 56);
    ringGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.2, 0.5), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      m.visible = false;
      m.renderOrder = 11;
      this.scene.add(m);
      this.rings.push({ mesh: m, t: 0, dur: 1, max: 1, active: false });
    }
    const sphGeo = new THREE.SphereGeometry(1, 20, 14);
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(sphGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.4, 0.6), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      m.visible = false;
      m.renderOrder = 11;
      this.scene.add(m);
      this.flashes.push({ mesh: m, t: 0, dur: 1, max: 1, active: false });
    }
    // scorch decals
    const dc = document.createElement('canvas');
    dc.width = dc.height = 128;
    const dg = dc.getContext('2d')!;
    const grd = dg.createRadialGradient(64, 64, 4, 64, 64, 62);
    grd.addColorStop(0, 'rgba(10,6,4,0.95)');
    grd.addColorStop(0.55, 'rgba(18,10,6,0.7)');
    grd.addColorStop(0.85, 'rgba(30,20,10,0.25)');
    grd.addColorStop(1, 'rgba(30,20,10,0)');
    dg.fillStyle = grd;
    dg.fillRect(0, 0, 128, 128);
    const dtex = new THREE.CanvasTexture(dc);
    const decalGeo = new THREE.CircleGeometry(1, 28);
    decalGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 22; i++) {
      const m = new THREE.Mesh(decalGeo, new THREE.MeshBasicMaterial({ map: dtex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
      m.visible = false;
      this.scene.add(m);
      this.decals.push({ mesh: m, t: 0, active: false });
    }
    // reticle
    const retGeo = new THREE.RingGeometry(0.93, 1, 64);
    retGeo.rotateX(-Math.PI / 2);
    this.reticle = new THREE.Mesh(retGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 0.6, 0.15), transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    this.reticle.visible = false;
    this.reticle.renderOrder = 11;
    this.scene.add(this.reticle);
    // pooled lights
    const nl = mobile ? 2 : 3;
    for (let i = 0; i < nl; i++) {
      const l = new THREE.PointLight(0xff8a30, 0, 45, 2);
      this.scene.add(l);
      this.lights.push({ light: l, t: 0, dur: 1, base: 0 });
    }

    // post
    const rt = new THREE.WebGLRenderTarget(w * pr, h * pr, { type: THREE.UnsignedByteType, samples: 0 });
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(w, h), mobile ? 0.12 : 0.35, 0.5, 0.96);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    this.resize();
  }

  // ---------------------------------------------------------------- setup
  setTracker(t: HandTracker | null) {
    this.tracker = t;
    this.mode = t ? 'camera' : 'touch';
  }

  resize() {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.aspect = w / h;
    this.camera.aspect = this.aspect;
    this.camera.fov = this.aspect < 1 ? 78 : 62;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    this.composer.setSize(w, h);
    const pxH = this.renderer.domElement.height;
    const scale = pxH / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)));
    this.addP.uniforms.uScale.value = scale;
    this.fireP.uniforms.uScale.value = scale;
    this.smokeP.uniforms.uScale.value = scale;
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    const loop = (now: number) => {
      if (!this.running) return;
      this.raf = requestAnimationFrame(loop);
      const dt = Math.min(0.05, (now - this.last) / 1000);
      this.last = now;
      try {
        this.update(dt);
        this.composer.render(dt);
      } catch (e) {
        console.error(e);
      }
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  dispose() {
    this.stop();
    this.tracker?.stop();
    this.renderer.dispose();
  }

  restart() {
    this.hp = 100;
    this.mana = 100;
    this.score = 0;
    this.kills = 0;
    this.combo = 0;
    this.wave = 0;
    this.waveState = 'break';
    this.waveTimer = 2.5;
    this.toSpawn = 0;
    this.state = 'playing';
    for (const e of this.enemies) {
      this.scene.remove(e.group);
      e.dispose();
    }
    this.enemies = [];
    for (const f of [...this.fireballs]) this.removeFireball(f);
    this.cancelCharge(false);
    this.banner = '';
    this.sfx.wave();
  }

  // ---------------------------------------------------------------- FX helpers
  flame(x: number, y: number, z: number, s: number) {
    this.fireP.spawn(
      x, y, z, rr(-0.5, 0.5) * s, rr(1.2, 3.2) * s, rr(-0.5, 0.5) * s,
      rr(0.5, 1.0), 0.5 * s, 1.5 * s, 1.0, 0.8, 0.35, 0.75, 0.18, 0.02, 0.8, 1.2, -2.5,
    );
  }
  smoke(x: number, y: number, z: number, s: number) {
    this.smokeP.spawn(x, y, z, rr(-0.4, 0.4), rr(1, 2.4), rr(-0.4, 0.4), rr(1.8, 3.2), 0.9 * s, 3.4 * s, 0.2, 0.19, 0.19, 0.4, 0.38, 0.38, 0.5, 0.6, -0.2);
  }
  dust(x: number, y: number, z: number, n: number) {
    for (let i = 0; i < n; i++) {
      this.smokeP.spawn(
        x + rr(-0.6, 0.6), y + rr(0, 0.5), z + rr(-0.6, 0.6),
        rr(-2.5, 2.5), rr(0.5, 3), rr(-2.5, 2.5),
        rr(1.2, 2.4), 0.8, rr(2.5, 4.5), 0.52, 0.45, 0.35, 0.6, 0.55, 0.47, 0.5, 1.2, -0.3,
      );
    }
  }
  spark(x: number, y: number, z: number, speed: number, r: number, g: number, b: number, size = 0.12, life = 1.0) {
    const a = R() * Math.PI * 2;
    const up = R() * 1.0 - 0.1;
    const sp = speed * rr(0.3, 1);
    this.addP.spawn(
      x, y, z, Math.cos(a) * sp * (1 - up * 0.5), up * sp, Math.sin(a) * sp * (1 - up * 0.5),
      life * rr(0.5, 1.1), size, size * 0.3, r, g, b, r * 0.8, g * 0.3, b * 0.1, 1, 0.8, 16,
    );
  }

  flashLight(p: THREE.Vector3, color: number, intensity: number, dur: number) {
    let best = this.lights[0];
    for (const l of this.lights) if (l.t >= l.dur || l.t / l.dur > best.t / best.dur) best = l;
    best.light.position.copy(p);
    best.light.color.set(color);
    best.base = intensity;
    best.t = 0;
    best.dur = dur;
  }

  activate(pool: Transient[], pos: THREE.Vector3, dur: number, max: number, y = 0.2) {
    for (const r of pool) {
      if (!r.active) {
        r.active = true;
        r.t = 0;
        r.dur = dur;
        r.max = max;
        r.mesh.position.set(pos.x, pos.y + y, pos.z);
        r.mesh.visible = true;
        r.mesh.scale.setScalar(0.01);
        return r;
      }
    }
    return null;
  }

  addDecal(pos: THREE.Vector3, radius: number) {
    const d = this.decals[this.decalHead];
    this.decalHead = (this.decalHead + 1) % this.decals.length;
    d.active = true;
    d.t = 0;
    d.mesh.visible = true;
    d.mesh.position.set(pos.x, heightAt(pos.x, pos.z) + 0.1, pos.z);
    d.mesh.scale.setScalar(radius);
    d.mesh.rotation.y = R() * 6;
    (d.mesh.material as THREE.MeshBasicMaterial).opacity = 1;
  }

  // ---------------------------------------------------------------- combat helpers
  hurtPlayer(d: number) {
    if (this.state !== 'playing') return;
    this.hp = Math.max(0, this.hp - d);
    this.hurtCount++;
    this.shake = Math.min(1, this.shake + 0.35);
    this.sfx.hurt();
    if (this.hp <= 0) {
      this.state = 'gameover';
      this.cancelCharge(false);
      this.emitHud();
    }
  }

  registerKill(e: Enemy) {
    this.kills++;
    this.combo++;
    this.comboT = 3.2;
    this.score += Math.round(e.value * (1 + Math.min(this.combo, 10) * 0.1));
    for (let i = 0; i < 14; i++) this.spark(e.x, e.y + 1.1 * e.scale, e.z, 9, 1, 0.8, 0.4, 0.1, 0.8);
    this.dust(e.x, e.y + 0.2, e.z, 4);
  }

  damageEnemy(e: Enemy, amount: number) {
    if (e.dead) return false;
    const killed = e.hurt(amount);
    if (killed) this.registerKill(e);
    return killed;
  }

  blast(pos: THREE.Vector3, radius: number, dmg: number, fire: boolean) {
    const c = this._v3;
    for (const e of this.enemies) {
      if (e.dead) continue;
      e.center(c);
      const d = c.distanceTo(pos) - 0.6 * e.scale;
      if (d >= radius) continue;
      const f = 1 - Math.max(0, d) / radius;
      let amount = dmg * (0.35 + 0.65 * f);
      if (e.frozen > 0) {
        amount *= 2.2;
        e.frozen = 0;
        e.ice.visible = false;
        this.sfx.shatter();
        for (let i = 0; i < 24; i++) this.spark(e.x, e.y + 1.2, e.z, 10, 0.6, 0.85, 1, 0.14, 0.9);
      }
      if (fire) e.ignite(3 + f * 3);
      const dx = e.x - pos.x;
      const dz = e.z - pos.z;
      const l = Math.hypot(dx, dz) || 1;
      const kb = (e.brute ? 0.45 : 1) * 17 * f;
      e.knock((dx / l) * kb, (dz / l) * kb, 8 * f * (e.brute ? 0.6 : 1));
      this.damageEnemy(e, amount);
    }
    for (const t of this.trees) {
      if (!t.standing) continue;
      const d = Math.hypot(t.x - pos.x, t.z - pos.z);
      if (d < radius + 2.5) {
        if (fire) t.ignite();
        if (d < radius * 0.85 && radius >= 3.5) {
          t.fell(t.x - pos.x, t.z - pos.z);
          this.score += 15;
        }
      }
    }
    for (const tw of this.towers) {
      const n = tw.blast(pos, radius, 9 + radius * 2.4, this.fx);
      if (n > 0) this.score += n * 4;
    }
  }

  explode(pos: THREE.Vector3, radius: number, dmg: number, o: { fire?: boolean; quiet?: boolean } = {}) {
    const k = radius / 6;
    const fire = o.fire !== false;
    // hot glow
    for (let i = 0; i < 10; i++) {
      const a = R() * 6.28;
      const b = R() * 3.14 - 1.57;
      const sp = radius * rr(0.3, 1.1);
      this.addP.spawn(
        pos.x, pos.y + 0.5, pos.z, Math.cos(a) * Math.cos(b) * sp, Math.sin(b) * sp, Math.sin(a) * Math.cos(b) * sp,
        rr(0.3, 0.55), radius * 0.55, radius * 1.5, 1, 0.92, 0.62, 1, 0.45, 0.1, 0.85, 3, 0,
      );
    }
    // fire billows
    const nf = Math.floor(70 * Math.min(1.6, k) + 18);
    for (let i = 0; i < nf; i++) {
      const a = R() * 6.28;
      const b = R() * 2.4 - 0.5;
      const sp = radius * rr(0.5, 2.0);
      const cb = Math.cos(b);
      this.fireP.spawn(
        pos.x + Math.cos(a) * radius * 0.15, pos.y + 0.4, pos.z + Math.sin(a) * radius * 0.15,
        Math.cos(a) * cb * sp, Math.sin(b) * sp * 0.9 + radius * 0.5, Math.sin(a) * cb * sp,
        rr(0.7, 1.7), radius * 0.28, radius * rr(0.7, 1.2), 1, 0.85, 0.4, 0.75, 0.14, 0.01, 0.95, 2.4, -1.5,
      );
    }
    // rising column
    for (let i = 0; i < 26 * Math.min(1.5, k) + 6; i++) {
      this.fireP.spawn(
        pos.x + rr(-0.25, 0.25) * radius, pos.y + 0.5, pos.z + rr(-0.25, 0.25) * radius,
        rr(-1.5, 1.5), radius * rr(1.2, 3.2), rr(-1.5, 1.5),
        rr(0.9, 1.9), radius * 0.3, radius * rr(0.6, 1.0), 1, 0.72, 0.28, 0.6, 0.1, 0.01, 0.9, 1.5, -1,
      );
    }
    // sparks / embers
    const ns = Math.floor(60 * Math.min(1.6, k) + 20);
    for (let i = 0; i < ns; i++) this.spark(pos.x, pos.y + 0.5, pos.z, radius * 4.5, 1, 0.78, 0.35, rr(0.08, 0.18), 1.8);
    // smoke
    for (let i = 0; i < 36 * Math.min(1.5, k) + 8; i++) {
      const a = R() * 6.28;
      this.smokeP.spawn(
        pos.x + Math.cos(a) * radius * 0.4, pos.y + radius * 0.4, pos.z + Math.sin(a) * radius * 0.4,
        Math.cos(a) * radius * rr(0.2, 0.9), radius * rr(0.8, 2.2), Math.sin(a) * radius * rr(0.2, 0.9),
        rr(2.2, 4.2), radius * 0.5, radius * rr(1.6, 2.6), 0.18, 0.17, 0.17, 0.4, 0.38, 0.37, 0.65, 0.9, -0.3,
      );
    }
    // ground dust ring
    for (let i = 0; i < 40 * Math.min(1.5, k) + 8; i++) {
      const a = R() * 6.28;
      const sp = radius * rr(1.2, 2.6);
      this.smokeP.spawn(
        pos.x, pos.y + 0.3, pos.z, Math.cos(a) * sp, rr(0.2, 1.8), Math.sin(a) * sp,
        rr(1.4, 2.6), radius * 0.35, radius * rr(0.8, 1.4), 0.55, 0.46, 0.34, 0.62, 0.55, 0.46, 0.55, 1.8, 0,
      );
    }
    this.debris.burst(pos.x, pos.y, pos.z, Math.floor(16 * k + 8), radius * 4.2, true);
    // shock ring + fireball flash
    this.activate(this.rings, pos, 0.55, radius * 1.9, 0.3);
    const fl = this.activate(this.flashes, pos, 0.4, radius * 0.95, 0.2);
    if (fl) fl.mesh.position.y += radius * 0.25;
    this.flashLight(pos.clone().add(new THREE.Vector3(0, 2 + radius * 0.3, 0)), 0xff9a3a, 140 * k + 40, 0.8);
    this.addDecal(pos, radius * 0.85);
    // shake with distance falloff
    const dist = pos.distanceTo(this.camera.position);
    this.shake = Math.min(1.2, this.shake + (radius / 7) * clamp(1.2 - dist / 70, 0.12, 1));
    if (!o.quiet) this.sfx.explosion(Math.min(1.5, k));
    this.blast(pos, radius, dmg, fire);
  }

  // ---------------------------------------------------------------- aim & raycast
  march(origin: THREE.Vector3, dir: THREE.Vector3, maxD: number, assist: boolean) {
    const p = this._v2;
    let d = 1.5;
    while (d < maxD) {
      p.copy(dir).multiplyScalar(d).add(origin);
      if (p.y < heightAt(p.x, p.z)) {
        return { p: p.clone(), kind: 'ground' as const };
      }
      const as = assist ? 0.35 + d * 0.014 : 0;
      for (const e of this.enemies) {
        if (e.dead) continue;
        if (e.hitTest(p, 0, as)) return { p: p.clone(), kind: 'enemy' as const, enemy: e };
      }
      for (const tw of this.towers) if (tw.collide(p, 0)) return { p: p.clone(), kind: 'tower' as const, tower: tw };
      for (const tr of this.trees) if (tr.hitTest(p, 0.2)) return { p: p.clone(), kind: 'tree' as const, tree: tr };
      d += d < 25 ? 0.5 : 1.0;
    }
    return { p: origin.clone().addScaledVector(dir, maxD), kind: 'sky' as const };
  }

  rayFromScreen(sx: number, sy: number, out: THREE.Vector3) {
    out.set(sx * 2 - 1, -(sy * 2 - 1), 0.5).unproject(this.camera).sub(this.camera.position).normalize();
    return out;
  }

  groundTarget(): THREE.Vector3 {
    const dir = this._v1.copy(this.aimDir);
    if (dir.y > -0.04) {
      dir.y = -0.04;
      dir.normalize();
    }
    // plain terrain marching
    const o = this.camera.position;
    const p = new THREE.Vector3();
    for (let d = 2; d < 120; d += d < 30 ? 0.6 : 1.2) {
      p.copy(dir).multiplyScalar(d).add(o);
      if (p.y < heightAt(p.x, p.z)) {
        p.y = heightAt(p.x, p.z);
        return p;
      }
    }
    p.y = heightAt(p.x, p.z);
    return p;
  }

  // ---------------------------------------------------------------- main update
  update(dt: number) {
    this.time += dt;
    this.tracker?.step();
    this.readInput(dt);
    this.updateCamera(dt);
    this.camera.updateMatrixWorld(true);
    this.updateHand(dt);
    this.camera.updateMatrixWorld(true);

    if (this.present || this.mode === 'touch') {
      this.rayFromScreen(this.gesture === 'point' ? this.tipx : this.hx, this.gesture === 'point' ? this.tipy : this.hy, this.aimDir);
      if (this.state === 'playing') this.aimHit = this.march(this.camera.position, this.aimDir, 95, true);
    }
    if (this.state === 'playing' && this.active) {
      this.updateSpells(dt);
      this.updateWaves(dt);
    } else {
      this.cancelCharge(false);
      this.lightningOff();
    }
    this.updateProjectiles(dt);
    this.updateWorld(dt);
    this.updateFx(dt);

    this.hudAcc += dt;
    if (this.hudAcc > 0.1) {
      this.hudAcc = 0;
      this.emitHud();
    }
  }

  emitHud() {
    this.opts.onHud({
      hp: this.hp,
      mana: this.mana,
      score: this.score,
      kills: this.kills,
      wave: this.wave,
      gesture: this.gesture,
      spell: GESTURE_SPELL[this.gesture],
      charge: this.charging ? Math.min(1, this.charge / 1.4) : 0,
      state: this.state,
      banner: this.bannerT > 0 ? this.banner : '',
      present: this.mode === 'camera' ? this.present : true,
      hurt: this.hurtCount,
      combo: this.comboT > 0 ? this.combo : 0,
      cooldown: this.cooldown,
      enemies: this.enemies.filter((e) => !e.dead).length,
      towers: Math.round((this.towers.reduce((a, t) => a + t.intact, 0) / this.towers.length) * 100),
    });
  }

  readInput(dt: number) {
    let present = false;
    let g: Gesture = 'none';
    let x = this.hx;
    let y = this.hy;
    let tx = this.tipx;
    let ty = this.tipy;
    if (this.mode === 'camera' && this.tracker) {
      const L = this.tracker.latest;
      present = L.present;
      g = L.gesture;
      if (present) {
        x = L.x;
        y = L.y;
        tx = L.tipX;
        ty = L.tipY;
      }
    } else {
      present = true;
      if (this.touch.active) {
        g = SPELL_GESTURE[this.selected];
        x = this.touch.x;
        y = this.touch.y;
        tx = x;
        ty = y;
      } else g = 'none';
    }
    const wasPresent = this.present;
    this.present = present;
    if (present && !wasPresent) {
      this.hx = x;
      this.hy = y;
      this.hand.reset();
    }
    const k = 1 - Math.exp(-dt * (this.mode === 'camera' ? 20 : 30));
    const ox = this.hx;
    const oy = this.hy;
    if (present) {
      this.hx += (x - this.hx) * k;
      this.hy += (y - this.hy) * k;
      this.tipx += (tx - this.tipx) * k;
      this.tipy += (ty - this.tipy) * k;
    }
    const sp = Math.hypot((this.hx - ox) * this.aspect, this.hy - oy) / Math.max(dt, 0.001);
    this.speed += (sp - this.speed) * 0.25;
    this.yHist.push({ t: this.time, y: this.hy });
    while (this.yHist.length && this.time - this.yHist[0].t > 0.45) this.yHist.shift();

    // gesture debouncing
    if (g !== this.rawG) {
      this.rawG = g;
      this.rawT = 0;
    } else this.rawT += dt;
    const need = this.mode === 'touch' ? 0 : 0.07;
    if (this.rawG !== this.gesture && this.rawT >= need) {
      this.gesture = this.rawG;
      this.gestureT = 0;
    } else this.gestureT += dt;

    const vis = this.present && (this.mode === 'camera' || this.touch.active);
    this.opts.onAim(this.gesture === 'point' ? this.tipx : this.hx, this.gesture === 'point' ? this.tipy : this.hy, vis, this.gesture);
  }

  updateCamera(dt: number) {
    // edge panning
    if (this.present && this.state === 'playing' && (this.mode === 'camera' || this.touch.active)) {
      const x = this.hx;
      if (x < 0.1) this.yaw += (0.1 - x) * 14 * dt;
      else if (x > 0.9) this.yaw -= (x - 0.9) * 14 * dt;
      // note: yaw positive turns left
      this.yaw = clamp(this.yaw, -1.2, 1.2);
    }
    const targetPitch = (0.5 - this.hy) * 0.1;
    this.pitch += (targetPitch - this.pitch) * Math.min(1, dt * 3);
    this.shake = Math.max(0, this.shake - dt * 1.5);
    const s = this.shake * this.shake;
    const t = this.time;
    this.camera.position.set(rr(-1, 1) * s * 0.12, 1.7 + Math.sin(t * 1.3) * 0.012 + rr(-1, 1) * s * 0.12, rr(-1, 1) * s * 0.05);
    this.camera.rotation.set(this.pitch + rr(-1, 1) * s * 0.05, this.yaw + Math.sin(t * 0.37) * 0.006 + rr(-1, 1) * s * 0.05, rr(-1, 1) * s * 0.04);
    this.sky.position.copy(this.camera.position);
    this.skyU.uTime.value = t;
    this.grassU.uTime.value = t;
  }

  updateHand(dt: number) {
    const D = 0.62;
    const S = this.aspect < 1 ? 1.5 : 1.3;
    const halfH = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * D;
    const halfW = halfH * this.camera.aspect;
    let show = false;
    let src: THREE.Vector3[] | null = null;
    let cx = 0.5;
    let cy = 0.7;
    if (this.mode === 'camera') {
      const L = this.tracker?.latest;
      if (L && L.present) {
        show = true;
        src = L.pose;
        cx = this.hx;
        cy = this.hy;
        this.dispX = cx;
        this.dispY = cy;
      }
    } else {
      show = true;
      const target = CURLS[this.touch.active ? SPELL_GESTURE[this.selected] : 'none'];
      for (let i = 0; i < 5; i++) this.curls[i] += (target[i] - this.curls[i]) * Math.min(1, dt * 14);
      synthPose(this.curls, this.synth);
      src = this.synth;
      let tx: number;
      let ty: number;
      if (this.touch.active) {
        tx = this.touch.x;
        ty = this.touch.y + 0.17;
      } else {
        tx = 0.72;
        ty = 0.86 + Math.sin(this.time * 1.6) * 0.012;
      }
      const k = 1 - Math.exp(-dt * 16);
      this.dispX += (tx - this.dispX) * k;
      this.dispY += (ty - this.dispY) * k;
      cx = this.dispX;
      cy = this.dispY;
    }
    this.handShow = show;
    this.hand.group.visible = show;
    if (!show || !src) return;
    const lx = (cx - 0.5) * 2 * halfW;
    const ly = -(cy - 0.5) * 2 * halfH;
    // subtle bob
    const bob = Math.sin(this.time * 2.1) * 0.003;
    for (let i = 0; i < 21; i++) {
      this.tmpPts[i].set(lx + src[i].x * S, ly + src[i].y * S + bob, -D + src[i].z * S);
    }
    this.hand.setTarget(this.tmpPts);
    this.hand.update(dt, this.mode === 'camera' ? 30 : 40);

    // palm position (camera local / world)
    const p = this.hand.pts;
    this.palmL.set(0, 0, 0);
    for (const i of [0, 5, 9, 13, 17]) this.palmL.add(p[i]);
    this.palmL.multiplyScalar(0.2);
    this.palmW.copy(this.palmL);
    this.camera.localToWorld(this.palmW);
    this.handLight.position.set(this.palmL.x, this.palmL.y + 0.05, this.palmL.z - 0.12);
  }

  fingerW(i: number, out: THREE.Vector3) {
    out.copy(this.hand.pts[i]);
    return this.camera.localToWorld(out);
  }

  // ---------------------------------------------------------------- spells
  updateSpells(dt: number) {
    const g = this.gesture;
    const casting = (g === 'peace' || g === 'three' || g === 'horns') && this.present;
    this.mana = Math.min(100, this.mana + (casting ? 5 : 16) * dt);
    if (this.cooldown > 0) this.cooldown -= dt;

    this.fireballLogic(dt);
    this.lightningLogic(dt);
    this.cleaveLogic(dt);
    this.explosionLogic(dt);
    this.frostLogic(dt);
    this.meteorLogic(dt);

    // hand light by spell
    let col = 0xffaa55;
    let target = 0;
    if (this.charging) {
      col = 0xff8a2a;
      target = 0.3 + this.charge * 0.9;
    } else if (g === 'peace' && this.lightOn) {
      col = 0x7aa8ff;
      target = 0.7 + R() * 0.5;
    } else if (g === 'three' && this.present) {
      col = 0x6ac8ff;
      target = 0.4;
    } else if (g === 'point' && this.trail.length > 1) {
      col = 0xffcc55;
      target = 0.4;
    } else if (g === 'horns' && this.present) {
      col = 0xff5522;
      target = 0.6;
    }
    this.handLight.color.set(col);
    this.handLight.intensity += (target - this.handLight.intensity) * Math.min(1, dt * 10);
  }

  cancelCharge(fizzle = true) {
    if (this.charging && fizzle) this.sfx.fizzle();
    this.charging = false;
    this.charge = 0;
    this.orbOuter.visible = this.orbCore.visible = false;
    this.orbLight.intensity = 0;
  }

  orbWorld(out: THREE.Vector3) {
    out.set(this.palmL.x, this.palmL.y + 0.035, this.palmL.z - 0.15);
    return this.camera.localToWorld(out);
  }

  fireballLogic(dt: number) {
    const g = this.gesture;
    if (g === 'open' && this.present) {
      if (!this.charging) {
        if (this.mana < 8) return;
        this.charging = true;
        this.charge = 0;
        this.sfx.charge();
      }
      this.graceT = 0;
      this.charge = Math.min(1.6, this.charge + dt);
      if (this.charge > 0.4 && this.speed > 2.4 && this.mode === 'camera') this.throwFireball();
    } else if (this.charging) {
      if (g === 'fist' || (this.mode === 'touch' && g === 'none')) this.throwFireball();
      else if (g === 'none' && this.present && this.mode === 'camera') {
        this.graceT += dt;
        if (this.graceT > 0.45) this.cancelCharge();
      } else this.cancelCharge();
    }
    if (this.charging) {
      const c = Math.min(1, this.charge / 1.4);
      const o = this.orbWorld(this._v1);
      const size = 0.07 + c * 0.17;
      this.orbOuter.position.copy(o);
      this.orbCore.position.copy(o);
      const pulse = 1 + Math.sin(this.time * 24) * 0.06;
      this.orbOuter.scale.setScalar(size * 2.6 * pulse);
      this.orbCore.scale.setScalar(size * 1.35 * pulse);
      this.orbOuter.visible = this.orbCore.visible = true;
      this.orbLight.position.copy(o);
      this.orbLight.intensity = (0.5 + c * 2.2) * (0.9 + R() * 0.2);
      this.orbAcc += dt;
      while (this.orbAcc > 0.012) {
        this.orbAcc -= 0.012;
        const a = R() * 6.28;
        const b = R() * 3.14 - 1.57;
        const rad = size * 0.55;
        const px = o.x + Math.cos(a) * Math.cos(b) * rad;
        const py = o.y + Math.sin(b) * rad;
        const pz = o.z + Math.sin(a) * Math.cos(b) * rad;
        this.fireP.spawn(px, py, pz, rr(-0.15, 0.15), rr(0.2, 0.8), rr(-0.15, 0.15), rr(0.3, 0.55), size * 0.9, size * 0.35, 1, 0.78, 0.3, 0.8, 0.2, 0.02, 0.9, 1, -1);
        if (R() < 0.25) this.spark(px, py, pz, 0.8 + c * 1.5, 1, 0.8, 0.4, 0.012, 0.6);
      }
    }
  }

  throwFireball() {
    const c = Math.min(1, this.charge / 1.4);
    if (this.charge < 0.25) {
      this.cancelCharge();
      return;
    }
    const cost = 8 + c * 14;
    if (this.mana < cost * 0.6) {
      this.cancelCharge();
      return;
    }
    this.mana = Math.max(0, this.mana - cost);
    const o = this.orbWorld(new THREE.Vector3());
    this.spawnFireball(o, this.aimHit.p, 0.28 + c * 0.55, c, 'fire', 44 + c * 8);
    this.sfx.whoosh();
    this.shake = Math.min(1, this.shake + 0.15 + c * 0.2);
    this.cancelCharge(false);
  }

  spawnFireball(from: THREE.Vector3, to: THREE.Vector3, r: number, power: number, kind: 'fire' | 'meteor', speed: number) {
    const dir = to.clone().sub(from);
    if (dir.length() < 5) dir.copy(this.aimDir);
    dir.normalize();
    const s1 = new THREE.Sprite(this.sprOrange);
    const s2 = new THREE.Sprite(this.sprWhite);
    s1.renderOrder = 15;
    s2.renderOrder = 16;
    this.scene.add(s1, s2);
    const f: Fireball = { pos: from.clone(), vel: dir.multiplyScalar(speed), r, power, kind, life: 5, s1, s2, acc: 0 };
    if (kind === 'meteor') {
      const rock = new THREE.Mesh(
        new THREE.IcosahedronGeometry(1, 1),
        new THREE.MeshStandardMaterial({ color: 0x2a1a14, emissive: new THREE.Color(1.0, 0.3, 0.05), emissiveIntensity: 1.6, roughness: 0.9, flatShading: true }),
      );
      rock.scale.setScalar(r * 1.1);
      rock.castShadow = true;
      this.scene.add(rock);
      f.rock = rock;
    }
    this.fireballs.push(f);
    return f;
  }

  removeFireball(f: Fireball) {
    this.scene.remove(f.s1, f.s2);
    if (f.rock) {
      this.scene.remove(f.rock);
      f.rock.geometry.dispose();
      (f.rock.material as THREE.Material).dispose();
    }
    const i = this.fireballs.indexOf(f);
    if (i >= 0) this.fireballs.splice(i, 1);
  }

  lightningLogic(dt: number) {
    const on = this.gesture === 'peace' && this.present && this.mana > 1;
    if (on) {
      this.mana = Math.max(0, this.mana - 20 * dt);
      this.lightOn = true;
      this.boltAcc += dt;
      this.sfx.zap();
      if (this.boltAcc > 0.034) {
        const step = this.boltAcc;
        this.boltAcc = 0;
        this.regenBolt(step);
      }
    } else if (this.lightOn) this.lightningOff();
  }

  lightningOff() {
    this.lightOn = false;
    for (const r of this.boltOuter) r.hide();
    for (const r of this.boltCore) r.hide();
    this.boltLight.intensity = 0;
  }

  bolt(a: THREE.Vector3, b: THREE.Vector3, slot: number, w: number, jag: number) {
    const n = 20;
    const dir = this._v1.subVectors(b, a);
    const len = dir.length();
    dir.divideScalar(len || 1);
    const p1 = new THREE.Vector3().crossVectors(dir, Math.abs(dir.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)).normalize();
    const p2 = new THREE.Vector3().crossVectors(dir, p1);
    const pts: THREE.Vector3[] = [];
    let o1 = 0;
    let o2 = 0;
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      const env = Math.sin(Math.PI * t);
      o1 += rr(-1, 1) * jag * 0.6;
      o2 += rr(-1, 1) * jag * 0.6;
      o1 *= 0.85;
      o2 *= 0.85;
      const p = new THREE.Vector3().lerpVectors(a, b, t);
      p.addScaledVector(p1, o1 * env * (len * 0.06 + 0.2));
      p.addScaledVector(p2, o2 * env * (len * 0.06 + 0.2));
      pts.push(p);
    }
    this.boltOuter[slot].set(pts, n, 0.014 * w, this.camera.position, true, true);
    this.boltCore[slot].set(pts, n, 0.0045 * w, this.camera.position, true, true);
    return pts;
  }

  regenBolt(step: number) {
    const a = this.fingerW(8, new THREE.Vector3());
    const b = this.fingerW(12, new THREE.Vector3());
    const origin = a.add(b).multiplyScalar(0.5);
    const hit = this.aimHit;
    const end = hit.p.clone();
    let slot = 0;
    const used = new Set<Enemy>();
    let cur = end;
    if (hit.kind === 'enemy' && hit.enemy) {
      hit.enemy.center(end);
      used.add(hit.enemy);
      this.damageEnemy(hit.enemy, 62 * step);
      hit.enemy.knock(0, 0, 0);
    }
    const mainPts = this.bolt(origin, end, slot++, 1, 1.4);
    // chain to nearby enemies
    if (hit.kind === 'enemy') {
      for (let k = 0; k < 3; k++) {
        let best: Enemy | null = null;
        let bd = 13 * 13;
        for (const e of this.enemies) {
          if (e.dead || used.has(e)) continue;
          const dx = e.x - cur.x;
          const dz = e.z - cur.z;
          const dy = e.y + 1 * e.scale - cur.y;
          const d = dx * dx + dy * dy + dz * dz;
          if (d < bd) {
            bd = d;
            best = e;
          }
        }
        if (!best) break;
        used.add(best);
        const to = best.center(new THREE.Vector3());
        this.bolt(cur, to, slot++, 0.7, 1.2);
        this.damageEnemy(best, 40 * step);
        for (let i = 0; i < 2; i++) this.spark(to.x, to.y, to.z, 7, 0.6, 0.8, 1, 0.1, 0.5);
        cur = to;
      }
    }
    // forks
    for (let i = 0; i < 3 && slot < 9; i++) {
      const p = mainPts[Math.floor(rr(4, 16))];
      const to = p.clone().add(new THREE.Vector3(rr(-5, 5), rr(-5, 1), rr(-5, 5)));
      this.bolt(p, to, slot++, 0.4, 1.0);
    }
    for (let i = slot; i < 9; i++) {
      this.boltOuter[i].hide();
      this.boltCore[i].hide();
    }
    // impact effects
    this.spark(end.x, end.y, end.z, 10, 0.7, 0.85, 1, 0.12, 0.7);
    this.spark(end.x, end.y, end.z, 14, 1, 1, 1, 0.1, 0.5);
    this.addP.spawn(end.x, end.y, end.z, 0, 0, 0, 0.12, 1.4, 2.4, 0.6, 0.75, 1, 0.3, 0.4, 1, 0.8, 0, 0);
    this.boltLight.position.copy(end);
    this.boltLight.position.y += 1;
    this.boltLight.intensity = 25 + R() * 25;
    if (hit.kind === 'tree' && hit.tree && R() < step * 5) hit.tree.ignite();
    if (hit.kind === 'ground' && R() < step * 2) this.addDecal(end, 0.9);
    if (hit.kind === 'tower' && hit.tower && R() < step * 6) {
      const i = hit.tower.nearestStatic(end, 3);
      if (i >= 0) {
        hit.tower.free(i, rr(-2, 2), 3, rr(-2, 2));
        this.fx.dust(end.x, end.y, end.z, 3);
      }
    }
    // glow at hand
    const o = origin;
    this.addP.spawn(o.x, o.y, o.z, 0, 0, 0, 0.1, 0.12, 0.2, 0.6, 0.8, 1, 0.4, 0.6, 1, 0.9, 0, 0);
  }

  cleaveLogic(dt: number) {
    // fade old trail points
    while (this.trail.length && this.time - this.trail[0].t > 0.75) this.trail.shift();
    if (this.gesture === 'point' && this.present) {
      const last = this.trail[this.trail.length - 1];
      const sx = this.tipx;
      const sy = this.tipy;
      if (!last || Math.hypot((sx - last.sx) * this.aspect, sy - last.sy) > 0.008) this.trail.push({ sx, sy, t: this.time });
      const tip = this.fingerW(8, this._v1);
      if (R() < 0.7) this.spark(tip.x, tip.y, tip.z, 0.6, 1, 0.8, 0.3, 0.012, 0.5);
      this.cleaveWasPoint = true;
    } else if (this.cleaveWasPoint) {
      this.cleaveWasPoint = false;
      this.tryCleave();
      this.trail.length = 0;
    }
    this.updateTrailRibbon();
    void dt;
  }
  cleaveWasPoint = false;

  updateTrailRibbon() {
    if (this.trail.length < 2) {
      this.trailOuter.hide();
      this.trailCore.hide();
      return;
    }
    const halfH = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * 1.0;
    const halfW = halfH * this.camera.aspect;
    const pts: THREE.Vector3[] = [];
    for (const t of this.trail) {
      const v = new THREE.Vector3((t.sx - 0.5) * 2 * halfW, -(t.sy - 0.5) * 2 * halfH, -1.0);
      pts.push(this.camera.localToWorld(v));
    }
    this.trailOuter.set(pts, pts.length, 0.02, this.camera.position, true, true);
    this.trailCore.set(pts, pts.length, 0.0065, this.camera.position, true, true);
  }

  tryCleave() {
    const n = this.trail.length;
    if (n < 4) return;
    const a = this.trail[0];
    const b = this.trail[n - 1];
    const dx = (b.sx - a.sx) * this.aspect;
    const dy = -(b.sy - a.sy);
    const len = Math.hypot(dx, dy);
    if (len < 0.14) return;
    if (this.mana < 10) {
      this.sfx.fizzle();
      return;
    }
    this.mana -= 10;
    const mx = (a.sx + b.sx) / 2;
    const my = (a.sy + b.sy) / 2;
    const dir = this.rayFromScreen(mx, my, new THREE.Vector3());
    const camQ = this.camera.quaternion;
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camQ);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(camQ);
    const axis = right.multiplyScalar(dx / len).add(up.multiplyScalar(dy / len));
    axis.addScaledVector(dir, -axis.dot(dir)).normalize();
    const slot = this.bladePool.findIndex((p) => !p.used);
    if (slot < 0) return;
    this.bladePool[slot].used = true;
    const L = clamp(len * 9 + 2.4, 3.6, 10);
    const pos = this.camera.position.clone().addScaledVector(dir, 3.2);
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i < 15; i++) pts.push(new THREE.Vector3());
    this.blades.push({ pos, vel: dir.clone().multiplyScalar(62), fwd: dir.clone(), axis, L, life: 1.9, hit: new Set(), slot, pts });
    this.sfx.slash();
    this.shake = Math.min(1, this.shake + 0.12);
    this.flashLight(pos, 0xffc060, 30, 0.35);
  }

  explosionLogic(dt: number) {
    void dt;
    const g = this.gesture;
    if (g === 'fist' && this.present) {
      const tgt = this.groundTarget();
      const ready = this.cooldown <= 0 && this.mana >= 22;
      this.reticle.visible = true;
      this.reticle.position.set(tgt.x, tgt.y + 0.25, tgt.z);
      const pulse = 1 + Math.sin(this.time * 9) * 0.06;
      this.reticle.scale.setScalar(9 * pulse);
      (this.reticle.material as THREE.MeshBasicMaterial).opacity = ready ? 0.9 : 0.25;
      let slam = false;
      if (this.mode === 'touch') slam = this.gestureT < 0.1;
      else {
        let minY = 9;
        let minT = 0;
        for (const h of this.yHist) {
          if (h.y < minY) {
            minY = h.y;
            minT = h.t;
          }
        }
        slam = this.hy - minY > 0.2 && this.time - minT < 0.42 && this.gestureT > 0.03;
      }
      if (slam && ready) {
        this.castExplosion(tgt);
        this.yHist.length = 0;
      }
    } else this.reticle.visible = false;
  }

  castExplosion(tgt: THREE.Vector3) {
    this.cooldown = 1.3;
    this.mana -= 22;
    this.explode(tgt.clone(), 9, 200, { fire: true });
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * 6.28 + rr(0, 1);
      const rad = rr(5, 9);
      const p = new THREE.Vector3(tgt.x + Math.cos(a) * rad, 0, tgt.z + Math.sin(a) * rad);
      p.y = heightAt(p.x, p.z);
      this.timers.push({ t: this.time + 0.1 + i * 0.09, fn: () => this.explode(p, rr(4, 5.6), 70, { fire: true, quiet: R() < 0.5 }) });
    }
  }

  frostLogic(dt: number) {
    if (this.gesture === 'three' && this.present && this.mana > 1) {
      this.mana = Math.max(0, this.mana - 14 * dt);
      this.frostAcc += dt * 22;
      const o = this._v1.copy(this.palmW);
      o.addScaledVector(this.aimDir, 0.3);
      const base = this.aimHit.p;
      while (this.frostAcc >= 1) {
        this.frostAcc -= 1;
        const s = this.shards.find((x) => !x.active);
        if (!s) break;
        s.active = true;
        s.life = 1.8;
        s.mesh.visible = true;
        s.mesh.position.copy(o);
        const d = base.clone().sub(o).normalize();
        d.x += rr(-0.07, 0.07);
        d.y += rr(-0.05, 0.07);
        d.z += rr(-0.07, 0.07);
        d.normalize();
        s.vel.copy(d).multiplyScalar(64);
        s.mesh.lookAt(o.clone().add(d));
        const sc = rr(0.7, 1.5);
        s.mesh.scale.set(sc, sc, sc);
      }
      if (R() < dt * 14) this.sfx.ice();
    }
  }

  spawnSpikes(x: number, z: number, n: number) {
    for (let i = 0; i < n; i++) {
      const sp = this.spikes.find((s) => !s.active);
      if (!sp) return;
      sp.active = true;
      sp.t = 0;
      sp.dur = rr(2.6, 3.6);
      sp.s = rr(0.7, 1.7);
      const px = x + rr(-1.2, 1.2);
      const pz = z + rr(-1.2, 1.2);
      sp.mesh.position.set(px, heightAt(px, pz) - 0.1, pz);
      sp.mesh.rotation.set(rr(-0.35, 0.35), R() * 6, rr(-0.35, 0.35));
      sp.mesh.scale.setScalar(0.01);
      sp.mesh.visible = true;
    }
  }

  meteorLogic(dt: number) {
    if (this.gesture === 'horns' && this.present && this.mana > 3 && this.gestureT > 0.2) {
      if (this.meteorAcc === 0) this.sfx.meteor();
      this.mana = Math.max(0, this.mana - 24 * dt);
      this.meteorAcc += dt;
      while (this.meteorAcc > 0.17) {
        this.meteorAcc -= 0.17;
        const gt = this.groundTarget();
        const a = R() * 6.28;
        const rad = Math.sqrt(R()) * 7;
        const imp = new THREE.Vector3(gt.x + Math.cos(a) * rad, 0, gt.z + Math.sin(a) * rad);
        imp.y = heightAt(imp.x, imp.z);
        const start = imp.clone().add(new THREE.Vector3(rr(10, 18), 62, rr(6, 14)));
        this.spawnFireball(start, imp, rr(0.7, 1.1), 0.8, 'meteor', 58);
        if (R() < 0.4) this.sfx.meteor();
      }
    } else if (this.gesture !== 'horns') this.meteorAcc = 0;
  }

  // ---------------------------------------------------------------- projectiles
  updateProjectiles(dt: number) {
    this.projLight.intensity = 0;
    // fireballs / meteors
    for (const f of [...this.fireballs]) {
      f.life -= dt;
      if (f.kind === 'fire') f.vel.y -= 3.5 * dt;
      f.pos.addScaledVector(f.vel, dt);
      f.s1.position.copy(f.pos);
      f.s2.position.copy(f.pos);
      const pulse = 1 + Math.sin(this.time * 30 + f.r * 10) * 0.08;
      f.s1.scale.setScalar(f.r * (f.kind === 'meteor' ? 6 : 5.2) * pulse);
      f.s2.scale.setScalar(f.r * (f.kind === 'meteor' ? 2.6 : 2.4) * pulse);
      if (f.rock) {
        f.rock.position.copy(f.pos);
        f.rock.rotation.x += dt * 3;
        f.rock.rotation.y += dt * 2;
      }
      // trails
      f.acc += dt;
      const back = this._v1.copy(f.vel).normalize().multiplyScalar(-1);
      while (f.acc > 0.012) {
        f.acc -= 0.012;
        const px = f.pos.x + back.x * R() * 1.2;
        const py = f.pos.y + back.y * R() * 1.2;
        const pz = f.pos.z + back.z * R() * 1.2;
        const rad = f.r * 0.7;
        this.fireP.spawn(
          px + rr(-rad, rad), py + rr(-rad, rad), pz + rr(-rad, rad), back.x * 4 + rr(-1, 1), back.y * 4 + rr(0, 1.5), back.z * 4 + rr(-1, 1),
          rr(0.4, 0.8), f.r * 1.7, f.r * 0.6, 1, 0.75, 0.3, 0.8, 0.14, 0.01, 0.95, 1.5, -1.5,
        );
        if (R() < 0.35) this.smokeP.spawn(px, py, pz, back.x * 2, 1, back.z * 2, rr(1, 1.8), f.r * 1.1, f.r * 3.2, 0.2, 0.18, 0.18, 0.38, 0.36, 0.36, 0.4, 0.8, -0.2);
        if (R() < 0.45) this.spark(px, py, pz, 5, 1, 0.8, 0.4, 0.09, 0.7);
      }
      if (f === this.fireballs[0]) {
        this.projLight.position.copy(f.pos);
        this.projLight.color.set(f.kind === 'meteor' ? 0xff6a20 : 0xff9a40);
        this.projLight.intensity = 60 + f.r * 40;
      }
      // collisions
      let hit = f.pos.y < heightAt(f.pos.x, f.pos.z) + f.r * 0.4 || f.life <= 0;
      if (!hit) for (const e of this.enemies) if (!e.dead && e.hitTest(f.pos, f.r)) hit = true;
      if (!hit) for (const t of this.towers) if (t.collide(f.pos, f.r * 0.6)) hit = true;
      if (!hit) for (const t of this.trees) if (t.hitTest(f.pos, f.r)) hit = true;
      if (hit) {
        const p = f.pos.clone();
        p.y = Math.max(p.y, heightAt(p.x, p.z));
        const radius = f.kind === 'meteor' ? 5.6 : 3.6 + f.power * 3.4;
        const dmg = f.kind === 'meteor' ? 105 : 60 + f.power * 110;
        this.removeFireball(f);
        this.explode(p, radius, dmg, { fire: true });
      }
    }

    // frost shards
    for (const s of this.shards) {
      if (!s.active) continue;
      s.life -= dt;
      s.mesh.position.addScaledVector(s.vel, dt);
      const p = s.mesh.position;
      this.addP.spawn(p.x, p.y, p.z, rr(-0.5, 0.5), rr(-0.5, 0.5), rr(-0.5, 0.5), 0.35, 0.25, 0.05, 0.5, 0.85, 1, 0.2, 0.5, 1, 0.8, 1, 0);
      let hit = s.life <= 0 || p.y < heightAt(p.x, p.z);
      let enemy: Enemy | null = null;
      if (!hit) {
        for (const e of this.enemies) {
          if (!e.dead && e.hitTest(p, 0.15, 0.2)) {
            hit = true;
            enemy = e;
            break;
          }
        }
      }
      if (!hit) for (const t of this.towers) if (t.collide(p, 0.2)) hit = true;
      if (!hit) for (const t of this.trees) if (t.hitTest(p, 0.2)) hit = true;
      if (hit) {
        s.active = false;
        s.mesh.visible = false;
        for (let i = 0; i < 6; i++) this.spark(p.x, p.y, p.z, 6, 0.6, 0.85, 1, 0.1, 0.6);
        this.addP.spawn(p.x, p.y, p.z, 0, 0, 0, 0.25, 0.4, 1.2, 0.6, 0.85, 1, 0.3, 0.6, 1, 0.7, 0, 0);
        if (enemy) {
          enemy.freeze(3.6);
          this.damageEnemy(enemy, 7);
          enemy.knock(s.vel.x * 0.01, s.vel.z * 0.01, 0);
          this.spawnSpikes(enemy.x, enemy.z, 1);
          if (R() < 0.2) this.sfx.hit();
        } else if (R() < 0.18) {
          this.spawnSpikes(p.x, p.z, 1);
        }
      }
    }
    // ice spikes
    for (const sp of this.spikes) {
      if (!sp.active) continue;
      sp.t += dt;
      const grow = Math.min(1, sp.t / 0.14);
      const shrink = sp.t > sp.dur - 0.5 ? Math.max(0, (sp.dur - sp.t) / 0.5) : 1;
      sp.mesh.scale.setScalar(Math.max(0.01, sp.s * grow * shrink));
      if (sp.t >= sp.dur) {
        sp.active = false;
        sp.mesh.visible = false;
      }
    }

    // blades
    for (const b of [...this.blades]) {
      b.life -= dt;
      b.pos.addScaledVector(b.vel, dt);
      const pair = this.bladePool[b.slot];
      for (let i = 0; i < b.pts.length; i++) {
        const t = (i / (b.pts.length - 1)) * 2 - 1;
        b.pts[i].copy(b.pos).addScaledVector(b.axis, t * b.L).addScaledVector(b.fwd, -t * t * b.L * 0.3);
      }
      pair.outer.set(b.pts, b.pts.length, 0.4, this.camera.position, true, false);
      pair.core.set(b.pts, b.pts.length, 0.13, this.camera.position, true, false);
      for (let i = 0; i < 3; i++) {
        const q = b.pts[Math.floor(R() * b.pts.length)];
        this.spark(q.x, q.y, q.z, 3, 1, 0.8, 0.3, 0.12, 0.6);
      }
      if (b === this.blades[0] && this.projLight.intensity === 0) {
        this.projLight.position.copy(b.pos);
        this.projLight.color.set(0xffc060);
        this.projLight.intensity = 40;
      }
      const c = this._v1;
      const rel = this._v2;
      const test = (x: number, y: number, z: number, tolF: number, tolN: number) => {
        rel.set(x, y, z).sub(b.pos);
        const f = rel.dot(b.fwd);
        const a = rel.dot(b.axis);
        const nx = rel.x - b.fwd.x * f - b.axis.x * a;
        const ny = rel.y - b.fwd.y * f - b.axis.y * a;
        const nz = rel.z - b.fwd.z * f - b.axis.z * a;
        return Math.abs(f) < tolF && Math.abs(a) < b.L + 0.5 && Math.hypot(nx, ny, nz) < tolN;
      };
      for (const e of this.enemies) {
        if (e.dead || b.hit.has(e)) continue;
        e.center(c);
        if (test(c.x, c.y, c.z, 2.6, 1.8 * e.scale)) {
          b.hit.add(e);
          this.damageEnemy(e, 150);
          e.knock(b.fwd.x * 6, b.fwd.z * 6, 3);
          this.sfx.hit();
          for (let i = 0; i < 22; i++) this.spark(c.x, c.y, c.z, 12, 1, 0.8, 0.35, 0.12, 0.8);
        }
      }
      for (const t of this.trees) {
        if (!t.standing || b.hit.has(t)) continue;
        if (test(t.x, t.y + t.height * 0.3, t.z, 2.6, 2.4 + t.s)) {
          b.hit.add(t);
          t.fell(b.fwd.x, b.fwd.z);
          this.score += 20;
          this.dust(t.x, t.y + 0.5, t.z, 5);
        }
      }
      for (const tw of this.towers) {
        const n = tw.freeWhere((x, y, z) => test(x, y, z, 3.4, 1.3), b.fwd.x * 9, b.fwd.y * 9 + 2, b.fwd.z * 9, this.fx);
        if (n > 0) this.score += n * 3;
      }
      if (b.life <= 0 || b.pos.distanceTo(this.camera.position) > 130) {
        pair.used = false;
        pair.outer.hide();
        pair.core.hide();
        this.blades.splice(this.blades.indexOf(b), 1);
      }
    }
  }

  // ---------------------------------------------------------------- waves / enemies / world
  updateWaves(dt: number) {
    if (this.bannerT > 0) this.bannerT -= dt;
    if (this.comboT > 0) {
      this.comboT -= dt;
      if (this.comboT <= 0) this.combo = 0;
    }
    if (this.waveState === 'break') {
      this.waveTimer -= dt;
      if (this.waveTimer <= 0) {
        this.wave++;
        this.waveState = 'active';
        this.toSpawn = Math.min(26, 3 + this.wave * 2);
        this.bruteLeft = Math.floor(this.wave / 3);
        this.spawnT = 0.5;
        this.banner = `${this.wave}`;
        this.bannerT = 3;
        this.sfx.wave();
        if (this.wave > 1) {
          this.hp = Math.min(100, this.hp + 15);
          this.mana = 100;
        }
      }
    } else {
      this.spawnT -= dt;
      const alive = this.enemies.filter((e) => !e.dead).length;
      if (this.toSpawn > 0 && alive < 7 + this.wave && this.spawnT <= 0) {
        this.spawnT = Math.max(0.6, 1.5 - this.wave * 0.07);
        this.toSpawn--;
        const brute = this.bruteLeft > 0 && this.toSpawn < this.bruteLeft * 3 + 1 && R() < 0.4;
        if (brute) this.bruteLeft--;
        const a = (R() - 0.5) * 2.2 + this.yaw * 0.3;
        const r = 56 + R() * 14;
        const e = new Enemy(Math.sin(a) * r, -Math.cos(a) * r, this.wave, brute);
        this.scene.add(e.group);
        this.enemies.push(e);
      }
      if (this.toSpawn === 0 && alive === 0) {
        this.waveState = 'break';
        this.waveTimer = 4;
        this.score += this.wave * 50;
      }
    }
  }

  updateWorld(dt: number) {
    const camPos = this.camera.position;
    for (const e of [...this.enemies]) {
      e.update(dt, camPos, this.fx, (d) => this.hurtPlayer(d), () => this.registerKill(e));
      if (e.removed) {
        this.scene.remove(e.group);
        e.dispose();
        this.enemies.splice(this.enemies.indexOf(e), 1);
      }
    }
    for (const t of this.trees) t.update(dt, this.fx);
    for (const t of this.towers) t.update(dt, this.time, this.fx);
    this.debris.update(dt);
    // timers
    for (let i = this.timers.length - 1; i >= 0; i--) {
      if (this.time >= this.timers[i].t) {
        const fn = this.timers[i].fn;
        this.timers.splice(i, 1);
        fn();
      }
    }
  }

  updateFx(dt: number) {
    this.addP.update(dt);
    this.fireP.update(dt);
    this.smokeP.update(dt);
    for (const r of this.rings) {
      if (!r.active) continue;
      r.t += dt;
      const k = r.t / r.dur;
      if (k >= 1) {
        r.active = false;
        r.mesh.visible = false;
        continue;
      }
      const e = 1 - Math.pow(1 - k, 3);
      r.mesh.scale.setScalar(Math.max(0.01, r.max * e));
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - k) * 0.9;
    }
    for (const r of this.flashes) {
      if (!r.active) continue;
      r.t += dt;
      const k = r.t / r.dur;
      if (k >= 1) {
        r.active = false;
        r.mesh.visible = false;
        continue;
      }
      const e = 1 - Math.pow(1 - k, 2);
      r.mesh.scale.setScalar(Math.max(0.01, r.max * (0.3 + e * 0.9)));
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = Math.pow(1 - k, 2) * 0.85;
    }
    for (const d of this.decals) {
      if (!d.active) continue;
      d.t += dt;
      const o = d.t > 14 ? 1 - (d.t - 14) / 4 : 1;
      if (o <= 0) {
        d.active = false;
        d.mesh.visible = false;
      } else (d.mesh.material as THREE.MeshBasicMaterial).opacity = o;
    }
    for (const l of this.lights) {
      if (l.t < l.dur) {
        l.t += dt;
        const k = Math.max(0, 1 - l.t / l.dur);
        l.light.intensity = l.base * k * k;
      } else l.light.intensity = 0;
    }
    if (this.boltLight.intensity > 0 && !this.lightOn) this.boltLight.intensity = 0;
    if (this.boltLight.intensity > 0) this.boltLight.intensity *= 0.9;
  }

  // ---------------------------------------------------------------- input from UI
  setTouch(active: boolean, x: number, y: number) {
    this.touch.active = active;
    this.touch.x = x;
    this.touch.y = y;
  }
  selectSpell(s: SpellId) {
    this.selected = s;
  }
}
