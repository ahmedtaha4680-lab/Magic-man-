import * as THREE from 'three';
import { heightAt } from './world';
import type { FX } from './trees';

const sRGB = (r: number, g: number, b: number) => new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);

const capsuleGeo = new THREE.CapsuleGeometry(1, 1, 5, 10);
const sphereGeo = new THREE.SphereGeometry(1, 14, 10);
const coneGeo = new THREE.ConeGeometry(1, 1, 6);
const cylGeo = new THREE.CylinderGeometry(1, 1, 1, 10);
const iceGeo = new THREE.IcosahedronGeometry(1, 1);
const iceMat = new THREE.MeshStandardMaterial({
  color: 0xa8e0ff,
  emissive: 0x2a7fd0,
  emissiveIntensity: 0.6,
  roughness: 0.08,
  metalness: 0.2,
  transparent: true,
  opacity: 0.55,
});

export class Enemy {
  group = new THREE.Group();
  root = new THREE.Group();
  brute: boolean;
  scale: number;
  hp: number;
  maxHp: number;
  speed: number;
  x: number;
  z: number;
  y = 0;
  vx = 0;
  vz = 0;
  vy = 0;
  frozen = 0;
  burn = 0;
  dead = false;
  deadT = 0;
  flash = 0;
  attackT = 0;
  walk = Math.random() * 6;
  removed = false;
  value: number;
  skin: THREE.MeshStandardMaterial;
  cloth: THREE.MeshStandardMaterial;
  eyes: THREE.MeshStandardMaterial;
  legL = new THREE.Group();
  legR = new THREE.Group();
  armL = new THREE.Group();
  armR = new THREE.Group();
  ice: THREE.Mesh;
  private fireAcc = 0;
  private skinBase: THREE.Color;
  private clothBase: THREE.Color;
  private bar: THREE.Mesh;
  private barBg: THREE.Mesh;
  private barMat: THREE.MeshBasicMaterial;

  constructor(x: number, z: number, wave: number, brute: boolean) {
    this.brute = brute;
    this.scale = brute ? 1.75 : 1.05 + Math.random() * 0.15;
    this.maxHp = brute ? 260 + wave * 20 : 70 + wave * 6;
    this.hp = this.maxHp;
    this.speed = (brute ? 1.9 : 2.7) + Math.min(2, wave * 0.12) + Math.random() * 0.5;
    this.value = brute ? 300 : 100;
    this.x = x;
    this.z = z;
    this.skinBase = brute ? sRGB(0.52, 0.3, 0.26) : sRGB(0.4, 0.56, 0.22);
    this.clothBase = brute ? sRGB(0.2, 0.18, 0.24) : sRGB(0.36, 0.22, 0.13);
    this.skin = new THREE.MeshStandardMaterial({ color: this.skinBase.clone(), roughness: 0.75 });
    this.cloth = new THREE.MeshStandardMaterial({ color: this.clothBase.clone(), roughness: 0.9 });
    this.eyes = new THREE.MeshStandardMaterial({ color: 0x220000, emissive: new THREE.Color(1.0, 0.45, 0.05), emissiveIntensity: 3 });
    const metal = new THREE.MeshStandardMaterial({ color: sRGB(0.3, 0.3, 0.33), roughness: 0.5, metalness: 0.7 });
    const wood = new THREE.MeshStandardMaterial({ color: sRGB(0.3, 0.2, 0.12), roughness: 0.9 });

    const add = (parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, p: [number, number, number], s: [number, number, number], r?: [number, number, number]) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(...p);
      m.scale.set(...s);
      if (r) m.rotation.set(...r);
      m.castShadow = true;
      parent.add(m);
      return m;
    };

    // torso + tunic
    add(this.root, capsuleGeo, this.skin, [0, 1.15, 0], [0.34, 0.3, 0.27]);
    add(this.root, cylGeo, this.cloth, [0, 0.92, 0], [0.4, 0.5, 0.31]);
    add(this.root, cylGeo, wood, [0, 0.72, 0], [0.43, 0.07, 0.34]);
    // head
    add(this.root, sphereGeo, this.skin, [0, 1.78, 0.04], [0.3, 0.29, 0.3]);
    add(this.root, coneGeo, this.skin, [0, 1.74, 0.34], [0.07, 0.2, 0.07], [Math.PI / 2, 0, 0]);
    add(this.root, coneGeo, this.skin, [0.33, 1.84, 0], [0.07, 0.4, 0.07], [0, 0, -Math.PI / 2.4]);
    add(this.root, coneGeo, this.skin, [-0.33, 1.84, 0], [0.07, 0.4, 0.07], [0, 0, Math.PI / 2.4]);
    add(this.root, sphereGeo, this.eyes, [0.11, 1.84, 0.26], [0.055, 0.04, 0.04]);
    add(this.root, sphereGeo, this.eyes, [-0.11, 1.84, 0.26], [0.055, 0.04, 0.04]);
    add(this.root, cylGeo, this.skin, [0, 1.62, 0.18], [0.15, 0.025, 0.09]);
    if (brute) {
      add(this.root, coneGeo, metal, [0.17, 2.1, 0], [0.07, 0.32, 0.07], [0, 0, -0.3]);
      add(this.root, coneGeo, metal, [-0.17, 2.1, 0], [0.07, 0.32, 0.07], [0, 0, 0.3]);
      add(this.root, sphereGeo, metal, [0.5, 1.48, 0], [0.2, 0.14, 0.2]);
      add(this.root, sphereGeo, metal, [-0.5, 1.48, 0], [0.2, 0.14, 0.2]);
    }
    // legs
    this.legL.position.set(-0.17, 0.72, 0);
    this.legR.position.set(0.17, 0.72, 0);
    for (const l of [this.legL, this.legR]) {
      add(l, capsuleGeo, this.skin, [0, -0.3, 0], [0.11, 0.18, 0.11]);
      add(l, sphereGeo, wood, [0, -0.62, 0.05], [0.13, 0.08, 0.2]);
      this.root.add(l);
    }
    // arms
    this.armL.position.set(-0.46, 1.42, 0);
    this.armR.position.set(0.46, 1.42, 0);
    for (const a of [this.armL, this.armR]) {
      add(a, capsuleGeo, this.skin, [0, -0.28, 0], [0.095, 0.17, 0.095]);
      this.root.add(a);
    }
    // weapon
    add(this.armR, cylGeo, wood, [0, -0.55, 0.15], [0.05, 0.5, 0.05], [Math.PI / 2.4, 0, 0]);
    add(this.armR, sphereGeo, brute ? metal : wood, [0, -0.72, 0.42], [0.13, 0.13, 0.13]);

    // ice shell
    this.ice = new THREE.Mesh(iceGeo, iceMat);
    this.ice.position.set(0, 1.05, 0);
    this.ice.scale.set(0.8, 1.35, 0.7);
    this.ice.visible = false;
    this.root.add(this.ice);

    // health bar (billboard-ish)
    this.barMat = new THREE.MeshBasicMaterial({ color: 0xff4a3a, depthTest: false, transparent: true });
    this.bar = new THREE.Mesh(new THREE.PlaneGeometry(1, 0.1), this.barMat);
    this.barBg = new THREE.Mesh(new THREE.PlaneGeometry(1.02, 0.13), new THREE.MeshBasicMaterial({ color: 0x000000, depthTest: false, transparent: true, opacity: 0.5 }));
    this.bar.position.set(0, 2.6, 0);
    this.barBg.position.set(0, 2.6, -0.001);
    this.bar.renderOrder = 30;
    this.barBg.renderOrder = 29;
    this.group.add(this.bar, this.barBg);
    this.bar.visible = this.barBg.visible = false;

    this.root.rotation.order = 'YXZ';
    this.group.add(this.root);
    this.group.scale.setScalar(this.scale);
    this.y = heightAt(x, z);
    this.group.position.set(x, this.y, z);
  }

  center(out: THREE.Vector3) {
    return out.set(this.x, this.y + 1.1 * this.scale, this.z);
  }

  hitTest(p: THREE.Vector3, r: number, assist = 0) {
    const rad = 0.65 * this.scale + r + assist;
    const y0 = this.y + 0.2 * this.scale;
    const y1 = this.y + 1.9 * this.scale;
    const cy = Math.min(y1, Math.max(y0, p.y));
    const dx = p.x - this.x;
    const dy = p.y - cy;
    const dz = p.z - this.z;
    return dx * dx + dy * dy + dz * dz < rad * rad;
  }

  // returns true if killed by this damage
  hurt(amount: number): boolean {
    if (this.dead) return false;
    this.hp -= amount;
    this.flash = 0.12;
    if (this.hp <= 0) {
      this.dead = true;
      this.deadT = 0;
      this.frozen = 0;
      this.ice.visible = false;
      return true;
    }
    return false;
  }

  freeze(t: number) {
    if (this.dead) return;
    this.frozen = Math.max(this.frozen, t);
  }

  ignite(t: number) {
    if (this.dead) return;
    this.burn = Math.max(this.burn, t);
  }

  knock(dx: number, dz: number, up: number) {
    this.vx += dx;
    this.vz += dz;
    if (up > 0 && this.y <= heightAt(this.x, this.z) + 0.05) this.vy = up;
  }

  update(dt: number, camPos: THREE.Vector3, fx: FX, onAttack: (dmg: number) => void, onBurnDeath: () => void) {
    // knockback + gravity
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    const damp = Math.max(0, 1 - 4 * dt);
    this.vx *= damp;
    this.vz *= damp;
    const g = heightAt(this.x, this.z);
    this.vy -= 22 * dt;
    this.y += this.vy * dt;
    if (this.y < g) {
      this.y = g;
      this.vy = 0;
    }
    this.group.position.set(this.x, this.y, this.z);

    // burning
    if (this.burn > 0 && !this.dead) {
      this.burn -= dt;
      this.fireAcc += dt;
      while (this.fireAcc > 0.05) {
        this.fireAcc -= 0.05;
        fx.fire(this.x + (Math.random() - 0.5) * 0.6, this.y + (0.4 + Math.random() * 1.4) * this.scale, this.z + (Math.random() - 0.5) * 0.6, 0.5 * this.scale);
      }
      if (this.hurt(10 * dt)) onBurnDeath();
      const fl = 0.5 + Math.random() * 0.5;
      this.skin.emissive.setRGB(0.9 * fl, 0.25 * fl, 0.02);
      this.skin.emissiveIntensity = 0.6;
    } else if (this.flash > 0) {
      this.skin.emissive.setRGB(1, 0.25, 0.1);
      this.skin.emissiveIntensity = 1.0;
    } else if (this.frozen > 0) {
      this.skin.emissive.setRGB(0.1, 0.3, 0.7);
      this.skin.emissiveIntensity = 0.5;
    } else {
      this.skin.emissiveIntensity = 0;
    }
    if (this.flash > 0) this.flash -= dt;

    if (this.dead) {
      this.deadT += dt;
      const k = Math.min(1, this.deadT * 3.5);
      this.root.rotation.x = -k * (Math.PI / 2) * 0.95;
      this.root.position.y = 0.05 + (1 - k) * 0;
      this.legL.rotation.x = this.legR.rotation.x = 0.2 * k;
      this.armL.rotation.x = 0.9 * k;
      this.armR.rotation.x = 0.9 * k;
      this.bar.visible = this.barBg.visible = false;
      if (this.deadT > 3) {
        this.group.position.y -= (this.deadT - 3) * 0.8;
        if (this.deadT > 5) this.removed = true;
      }
      return;
    }

    // frozen
    if (this.frozen > 0) {
      this.frozen -= dt;
      this.ice.visible = true;
      iceMat.opacity = 0.55;
      if (this.frozen <= 0) {
        this.ice.visible = false;
        this.skin.color.copy(this.skinBase);
      } else {
        this.skin.color.copy(this.skinBase).lerp(new THREE.Color(0.55, 0.8, 1), 0.7);
        this.bar.visible = this.barBg.visible = true;
        this.faceBar(camPos);
        return;
      }
    }
    this.skin.color.copy(this.skinBase);

    // chase the player
    const dx = camPos.x - this.x;
    const dz = camPos.z - this.z;
    const dist = Math.hypot(dx, dz);
    const yaw = Math.atan2(dx, dz);
    this.group.rotation.y = yaw;
    const range = 2.3 * this.scale;
    if (dist > range) {
      const sp = this.speed * (this.burn > 0 ? 1.35 : 1);
      this.x += (dx / dist) * sp * dt;
      this.z += (dz / dist) * sp * dt;
      this.walk += dt * sp * 2.6;
      const s = Math.sin(this.walk);
      this.legL.rotation.x = s * 0.7;
      this.legR.rotation.x = -s * 0.7;
      this.armL.rotation.x = -s * 0.6;
      this.armR.rotation.x = s * 0.3 - 0.2;
      this.root.position.y = Math.abs(Math.cos(this.walk)) * 0.07;
      this.root.rotation.x = 0.12;
      this.attackT = 0.6;
    } else {
      this.attackT += dt;
      const ph = (this.attackT % 1.3) / 1.3;
      const swing = ph < 0.5 ? -ph * 2 * 2.4 : -2.4 + (ph - 0.5) * 2 * 3.4;
      this.armR.rotation.x = swing;
      this.armL.rotation.x = -0.3;
      this.legL.rotation.x = this.legR.rotation.x = 0;
      this.root.rotation.x = 0.1 + (ph > 0.5 && ph < 0.7 ? 0.25 : 0);
      if (this.attackT > 1.2 && this.attackT - dt <= 1.2) {
        // strike lands
      }
      const prev = ((this.attackT - dt) % 1.3) / 1.3;
      if (prev < 0.62 && ph >= 0.62) onAttack(this.brute ? 22 : 9);
    }
    // health bar
    this.bar.visible = this.barBg.visible = this.hp < this.maxHp;
    this.faceBar(camPos);
  }

  private faceBar(camPos: THREE.Vector3) {
    const hpR = Math.max(0.001, this.hp / this.maxHp);
    const w = 0.9;
    this.bar.scale.x = hpR * w;
    this.barBg.scale.x = w;
    this.bar.position.x = -(w - hpR * w) / 2 * 1;
    // billboard: counter-rotate against the group's yaw
    const y = Math.atan2(camPos.x - this.x, camPos.z - this.z) - this.group.rotation.y;
    this.bar.rotation.y = y;
    this.barBg.rotation.y = y;
    const off = (-(w - hpR * w) / 2) * Math.cos(y);
    this.bar.position.x = off;
    this.bar.position.z = (w - hpR * w) / 2 * Math.sin(y) * 1;
    this.bar.position.y = (2.35 + (this.brute ? 0.3 : 0)) / 1;
    this.barBg.position.y = this.bar.position.y;
  }

  dispose() {
    this.skin.dispose();
    this.cloth.dispose();
    this.eyes.dispose();
  }
}
