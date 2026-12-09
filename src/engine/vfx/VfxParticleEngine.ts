import * as THREE from 'three/webgpu';
import type { ElementType } from '../../types/arena';
import { isInLake, LAKE_CONFIG } from '../terrainField';
import { LightningAndDebrisRig } from './LightningAndDebrisRig';
import { createBillowingSmokeMaterial } from './vfxShaders';

const MAX_SMOKE = 220;
const MAX_SPARKS = 320;

interface SmokePuff {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  life: number;
  startScale: number;
  endScale: number;
  rotZ: number;
  rotSpeed: number;
  seed: number;
  ember: number;
  mode: number; // 0=fire-smoke, 1=dust, 2=thunder-mist, 3=void-smoke
}

interface SparkParticle {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  gravity: number;
  age: number;
  life: number;
  scale: number;
  suckTarget: THREE.Vector3 | null;
}

const SPARK_COLORS: Record<ElementType, THREE.Color[]> = {
  Fire: [new THREE.Color('#fffbeb'), new THREE.Color('#fbbf24'), new THREE.Color('#f97316'), new THREE.Color('#ef4444')],
  Thunder: [new THREE.Color('#f0f9ff'), new THREE.Color('#7dd3fc'), new THREE.Color('#38bdf8'), new THREE.Color('#fde047')],
  Dark: [new THREE.Color('#fdf4ff'), new THREE.Color('#e879f9'), new THREE.Color('#a855f7'), new THREE.Color('#38bdf8')],
};

/**
 * Unified High-Performance GPU-Instanced Elemental Particle Engine:
 * - 220 Billowing Volumetric Smoke / Fire-Cloud / Demolition Dust Puffs (camera-aligned)
 * - 320 Velocity-Stretched Glowing Embers, Fire Sparks, & Void Motes
 * - Jagged 3D Procedural Branching Lightning Bolts
 */
export class VfxParticleEngine {
  public readonly root = new THREE.Group();

  private readonly smokePuffs: SmokePuff[] = [];
  private readonly smokeMesh: THREE.InstancedMesh;
  private readonly smokeGeo: THREE.PlaneGeometry;
  private readonly smokeMat: THREE.MeshBasicNodeMaterial;
  private readonly smokeAttr: THREE.InstancedBufferAttribute;
  private readonly smokeData: Float32Array;
  private smokeCursor = 0;

  private readonly sparks: SparkParticle[] = [];
  private readonly sparkMesh: THREE.InstancedMesh;
  private readonly sparkGeo: THREE.OctahedronGeometry;
  private readonly sparkMat: THREE.MeshBasicNodeMaterial;
  private sparkCursor = 0;

  private readonly lightningDebris = new LightningAndDebrisRig();
  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpRotQ = new THREE.Quaternion();
  private readonly tmpScale = new THREE.Vector3();
  private readonly tmpAxisZ = new THREE.Vector3(0, 0, 1);
  private readonly tmpUp = new THREE.Vector3(0, 1, 0);
  private readonly tmpDir = new THREE.Vector3();

  constructor() {
    this.root.name = 'VfxParticleEngine';

    // 1. Billowing Volumetric Smoke / Fire Puff InstancedMesh
    this.smokeGeo = new THREE.PlaneGeometry(1, 1);
    this.smokeData = new Float32Array(MAX_SMOKE * 4);
    this.smokeAttr = new THREE.InstancedBufferAttribute(this.smokeData, 4);
    this.smokeAttr.setUsage(THREE.DynamicDrawUsage);
    this.smokeGeo.setAttribute('aSmokeData', this.smokeAttr);

    this.smokeMat = createBillowingSmokeMaterial();
    this.smokeMesh = new THREE.InstancedMesh(this.smokeGeo, this.smokeMat, MAX_SMOKE);
    this.smokeMesh.frustumCulled = false;
    this.smokeMesh.renderOrder = 5;

    // 2. Glowing Embers & Sparks InstancedMesh
    this.sparkGeo = new THREE.OctahedronGeometry(0.16, 0);
    this.sparkMat = new THREE.MeshBasicNodeMaterial({
      color: new THREE.Color('#ffffff').multiplyScalar(1.75),
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.sparkMesh = new THREE.InstancedMesh(this.sparkGeo, this.sparkMat, MAX_SPARKS);
    this.sparkMesh.frustumCulled = false;
    this.sparkMesh.renderOrder = 6;

    const zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
    const white = new THREE.Color('#ffffff');
    for (let i = 0; i < MAX_SMOKE; i++) {
      this.smokePuffs.push({
        active: false, pos: new THREE.Vector3(), vel: new THREE.Vector3(),
        age: 1, life: 1, startScale: 1, endScale: 2, rotZ: 0, rotSpeed: 0,
        seed: Math.random() * 20, ember: 0, mode: 0,
      });
      this.smokeMesh.setMatrixAt(i, zeroMat);
    }
    for (let i = 0; i < MAX_SPARKS; i++) {
      this.sparks.push({
        active: false, pos: new THREE.Vector3(), vel: new THREE.Vector3(),
        gravity: -14, age: 1, life: 1, scale: 1, suckTarget: null,
      });
      this.sparkMesh.setMatrixAt(i, zeroMat);
      this.sparkMesh.setColorAt(i, white);
    }
    this.smokeMesh.instanceMatrix.needsUpdate = true;
    this.sparkMesh.instanceMatrix.needsUpdate = true;
    if (this.sparkMesh.instanceColor) this.sparkMesh.instanceColor.needsUpdate = true;

    this.root.add(this.smokeMesh, this.sparkMesh, this.lightningDebris.root);
  }

  /** Sheds live curling fire-smoke clouds & glowing embers behind flying projectiles. */
  public emitProjectileTrail(pos: THREE.Vector3, vel: THREE.Vector3, element: ElementType, heavy: boolean): void {
    const mode = element === 'Fire' ? 0 : element === 'Thunder' ? 2 : 3;
    this.spawnSmoke(
      pos,
      new THREE.Vector3(-vel.x * 0.08 + (Math.random() - 0.5) * 2.4, 1.4 + Math.random() * 1.8, -vel.z * 0.08 + (Math.random() - 0.5) * 2.4),
      heavy ? 1.05 : 0.65,
      heavy ? 1.5 : 0.95,
      heavy ? 4.4 : 2.6,
      1.0,
      mode,
    );
    const count = heavy ? 3 : 2;
    for (let i = 0; i < count; i++) {
      this.spawnSpark(
        pos,
        new THREE.Vector3(-vel.x * 0.14 + (Math.random() - 0.5) * 7, (Math.random() - 0.2) * 6, -vel.z * 0.14 + (Math.random() - 0.5) * 7),
        element,
        0.4 + Math.random() * 0.35,
        heavy ? 1.35 : 0.9,
        element === 'Fire' ? 4.5 : -6.0,
      );
    }
  }

  /** Multi-layered PS4 explosion: high-contrast dark smoke clouds + embers + lightning + lake water geyser! */
  public emitExplosion(origin: THREE.Vector3, element: ElementType, scale = 1.0): void {
    if (origin.y < 7.5 && isInLake(origin.x, origin.z, 0.03)) {
      this.emitWaterSplash(origin, scale);
    }
    const mode = element === 'Fire' ? 0 : element === 'Thunder' ? 2 : 3;
    const puffCount = Math.round(13 * scale);
    for (let i = 0; i < puffCount; i++) {
      const ang = (i / puffCount) * Math.PI * 2 + Math.random() * 0.5;
      const spd = (3.2 + Math.random() * 7.8) * scale;
      const up = (2.4 + Math.random() * 6.8) * scale;
      // Half puffs stay dark billowing charcoal/void smoke (ember=0.06) for dramatic PS4 volumetric contrast!
      const isDarkPlume = i >= puffCount * 0.48;
      this.spawnSmoke(
        new THREE.Vector3(origin.x + (Math.random() - 0.5) * 2.2, origin.y + (Math.random() - 0.3) * 1.6, origin.z + (Math.random() - 0.5) * 2.2),
        new THREE.Vector3(Math.cos(ang) * spd, up, Math.sin(ang) * spd),
        (isDarkPlume ? 1.65 : 1.1) + Math.random() * 0.85,
        (2.3 + Math.random() * 1.5) * scale,
        (8.2 + Math.random() * 5.2) * scale,
        isDarkPlume ? 0.06 : 1.0,
        mode,
      );
    }

    const sparkCount = Math.round(30 * scale);
    for (let i = 0; i < sparkCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const elev = (Math.random() - 0.25) * Math.PI * 0.85;
      const spd = (12 + Math.random() * 24) * scale;
      const lingeringFire = element === 'Fire' && i % 3 === 0;
      this.spawnSpark(
        origin,
        new THREE.Vector3(Math.cos(a) * Math.cos(elev) * spd * (lingeringFire ? 0.45 : 1), Math.sin(elev) * spd + (lingeringFire ? 8 : 5), Math.sin(a) * Math.cos(elev) * spd * (lingeringFire ? 0.45 : 1)),
        element,
        lingeringFire ? 1.5 + Math.random() * 0.9 : 0.45 + Math.random() * 0.55,
        (0.9 + Math.random() * 1.1) * scale,
        lingeringFire ? 2.2 : -18,
      );
    }

    if (element === 'Thunder') {
      for (let b = 0; b < 6; b++) {
        const a = (b / 6) * Math.PI * 2 + Math.random() * 0.5;
        const groundSnap = b < 3;
        const end = new THREE.Vector3(
          origin.x + Math.cos(a) * (8 + Math.random() * 10) * scale,
          groundSnap ? 0.25 : Math.max(0.8, origin.y + (Math.random() - 0.35) * 11),
          origin.z + Math.sin(a) * (8 + Math.random() * 10) * scale,
        );
        this.emitLightningArc(origin, end, b % 2 === 0 ? '#7dd3fc' : '#fde047', 0.26, 0.2);
      }
    }
  }

  /** Emits dense dark swirling smoke plumes along the shaft of a sustained Dark laser beam. */
  public emitBeamSmoke(pos: THREE.Vector3, radius: number, element: ElementType): void {
    const mode = element === 'Dark' ? 3 : element === 'Thunder' ? 2 : 0;
    const a = Math.random() * Math.PI * 2;
    const r = radius * (0.65 + Math.random() * 1.1);
    this.spawnSmoke(
      new THREE.Vector3(pos.x + Math.cos(a) * r, pos.y + (Math.random() - 0.5) * radius * 1.4, pos.z + Math.sin(a) * r),
      new THREE.Vector3(Math.cos(a) * 2.8, 1.4 + Math.random() * 2.2, Math.sin(a) * 2.8),
      0.85 + Math.random() * 0.45,
      radius * 1.25,
      radius * 3.1,
      element === 'Dark' ? 0.12 : 0.45,
      mode,
    );
  }

  /** Erupts a tall glistening water geyser column & aqua droplet spray when skills strike the Lake! */
  public emitWaterSplash(origin: THREE.Vector3, scale = 1.0): void {
    const basePos = new THREE.Vector3(origin.x, LAKE_CONFIG.waterY + 0.35, origin.z);
    const cols = Math.min(14, Math.max(7, Math.round(9 * scale)));
    for (let i = 0; i < cols; i++) {
      const a = (i / cols) * Math.PI * 2 + Math.random() * 0.4;
      const isCrown = i >= cols * 0.45;
      this.spawnSmoke(
        new THREE.Vector3(basePos.x + Math.cos(a) * (isCrown ? 2.4 : 0.9) * scale, basePos.y + (isCrown ? 0.4 : 1.4), basePos.z + Math.sin(a) * (isCrown ? 2.4 : 0.9) * scale),
        new THREE.Vector3(Math.cos(a) * (isCrown ? 6.5 : 2.1) * scale, (isCrown ? 6.5 : 14.5) * scale + Math.random() * 4, Math.sin(a) * (isCrown ? 6.5 : 2.1) * scale),
        0.95 + Math.random() * 0.55,
        (1.6 + Math.random() * 1.1) * scale,
        (5.2 + Math.random() * 3.5) * scale,
        0.0,
        4, // aqua water spray mode
      );
    }
    const drops = Math.min(28, Math.round(18 * scale));
    for (let i = 0; i < drops; i++) {
      const a = Math.random() * Math.PI * 2;
      const radSpd = (4 + Math.random() * 11) * scale;
      this.spawnSpark(basePos, new THREE.Vector3(Math.cos(a) * radSpd, (10 + Math.random() * 16) * scale, Math.sin(a) * radSpd), 'Thunder', 0.8 + Math.random() * 0.4, 0.95 * scale, -26);
    }
  }

  /** Billowing sandy-stone demolition dust & glowing debris sparks when voxel buildings shatter. */
  public emitDemolitionDust(origin: THREE.Vector3, element: ElementType, count = 8): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 2.5 + Math.random() * 6.5;
      this.spawnSmoke(
        new THREE.Vector3(origin.x + (Math.random() - 0.5) * 4, Math.max(1.2, origin.y + (Math.random() - 0.5) * 3), origin.z + (Math.random() - 0.5) * 4),
        new THREE.Vector3(Math.cos(a) * spd, 2.2 + Math.random() * 4.5, Math.sin(a) * spd),
        1.4 + Math.random() * 0.8,
        2.5 + Math.random() * 1.5,
        9.0 + Math.random() * 4.5,
        0.2,
        1, // dust mode
      );
      this.spawnSpark(
        origin,
        new THREE.Vector3(Math.cos(a) * spd * 2.4, 6 + Math.random() * 10, Math.sin(a) * spd * 2.4),
        element,
        0.55 + Math.random() * 0.4,
        1.0,
        -20,
      );
    }
  }

  /** Swirling ground dust + upward sparks & crackling arcs around Raijin Flash tornado. */
  public emitTornadoSwirl(origin: THREE.Vector3, radius: number, element: ElementType): void {
    const a = Math.random() * Math.PI * 2;
    const r = radius * (0.25 + Math.random() * 0.55);
    const p = new THREE.Vector3(origin.x + Math.cos(a) * r, 1.5 + Math.random() * 3, origin.z + Math.sin(a) * r);
    const tangent = new THREE.Vector3(-Math.sin(a) * 14, 10 + Math.random() * 8, Math.cos(a) * 14);
    this.spawnSmoke(p, tangent.clone().multiplyScalar(0.45), 0.9, 2.2, 6.2, 0.5, 1);
    for (let i = 0; i < 3; i++) {
      this.spawnSpark(p, tangent.clone().add(new THREE.Vector3(0, 6, 0)), element, 0.65, 1.15, 2.0);
    }
    if (Math.random() < 0.35) {
      const top = new THREE.Vector3(origin.x + Math.cos(a + 1.1) * radius * 0.55, 24, origin.z + Math.sin(a + 1.1) * radius * 0.55);
      this.emitLightningArc(p, top, '#bae6fd', 0.16);
    }
  }

  /** Pulls luminous purple plasma wisps & dark smoke inward into Void Annihilation black hole. */
  public emitVortexPull(center: THREE.Vector3, radius: number): void {
    for (let i = 0; i < 3; i++) {
      const a = Math.random() * Math.PI * 2;
      const elev = (Math.random() - 0.5) * 1.4;
      const r = radius * (0.5 + Math.random() * 0.55);
      const start = new THREE.Vector3(
        center.x + Math.cos(a) * Math.cos(elev) * r,
        Math.max(1.5, center.y + Math.sin(elev) * r * 0.7),
        center.z + Math.sin(a) * Math.cos(elev) * r,
      );
      const vel = center.clone().sub(start).normalize().multiplyScalar(14);
      this.spawnSpark(start, vel, 'Dark', 0.65, 1.25, 0, center.clone());
    }
  }

  /** Spawns a PS4-grade thick glowing 3D crossed-ribbon jagged lightning bolt with automatic sub-fork! */
  public emitLightningArc(from: THREE.Vector3, to: THREE.Vector3, hex = '#7dd3fc', life = 0.22, width = 0.18): void {
    this.lightningDebris.emitThickLightning(from, to, hex, life, width);
  }

  /** Launches physical tumbling 3D volcanic/stone/plasma debris shards that bounce across the terrain! */
  public emitPhysicalDebris(origin: THREE.Vector3, element: ElementType, count = 16, speedScale = 1.0): void {
    this.lightningDebris.emitPhysicalDebris(origin, element, count, speedScale);
  }

  public update(dt: number, camera: THREE.Camera): void {
    // 1. Update billowing smoke/dust puffs facing camera
    let smokeDirty = false;
    for (let i = 0; i < MAX_SMOKE; i++) {
      const p = this.smokePuffs[i];
      if (!p.active) continue;
      smokeDirty = true;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        this.tmpMat.makeScale(0, 0, 0);
        this.smokeMesh.setMatrixAt(i, this.tmpMat);
        continue;
      }
      const t = p.age / p.life;
      p.vel.multiplyScalar(Math.exp(-1.8 * dt));
      p.vel.y += 1.6 * dt; // warm buoyancy drift
      p.pos.addScaledVector(p.vel, dt);
      p.rotZ += p.rotSpeed * dt;

      const s = p.startScale + (p.endScale - p.startScale) * Math.pow(t, 0.72);
      this.tmpQuat.copy(camera.quaternion);
      this.tmpRotQ.setFromAxisAngle(this.tmpAxisZ, p.rotZ);
      this.tmpQuat.multiply(this.tmpRotQ);
      this.tmpScale.set(s, s, s);
      this.tmpMat.compose(p.pos, this.tmpQuat, this.tmpScale);
      this.smokeMesh.setMatrixAt(i, this.tmpMat);

      this.smokeData[i * 4] = t;
      this.smokeData[i * 4 + 1] = p.seed;
      this.smokeData[i * 4 + 2] = p.ember;
      this.smokeData[i * 4 + 3] = p.mode;
    }
    if (smokeDirty) {
      this.smokeMesh.instanceMatrix.needsUpdate = true;
      this.smokeAttr.needsUpdate = true;
    }

    // 2. Update velocity-stretched embers & sparks
    let sparkDirty = false;
    for (let i = 0; i < MAX_SPARKS; i++) {
      const s = this.sparks[i];
      if (!s.active) continue;
      sparkDirty = true;
      s.age += dt;
      if (s.age >= s.life) {
        s.active = false;
        this.tmpMat.makeScale(0, 0, 0);
        this.sparkMesh.setMatrixAt(i, this.tmpMat);
        continue;
      }
      const t = s.age / s.life;
      if (s.suckTarget) {
        this.tmpDir.subVectors(s.suckTarget, s.pos).normalize();
        s.vel.lerp(this.tmpDir.multiplyScalar(32), Math.min(1, dt * 6));
      } else {
        s.vel.y += s.gravity * dt;
        s.vel.multiplyScalar(Math.exp(-0.9 * dt));
      }
      s.pos.addScaledVector(s.vel, dt);
      if (s.pos.y < 0.2) {
        s.pos.y = 0.2;
        s.vel.y = Math.abs(s.vel.y) * 0.4;
      }

      const spd = s.vel.length();
      if (spd > 0.2) {
        this.tmpDir.copy(s.vel).divideScalar(spd);
        this.tmpQuat.setFromUnitVectors(this.tmpUp, this.tmpDir);
      }
      const fade = Math.max(0.05, 1 - t);
      const stretch = Math.min(4.8, 1.0 + spd * 0.14);
      this.tmpScale.set(s.scale * fade * 0.65, s.scale * fade * stretch, s.scale * fade * 0.65);
      this.tmpMat.compose(s.pos, this.tmpQuat, this.tmpScale);
      this.sparkMesh.setMatrixAt(i, this.tmpMat);
    }
    if (sparkDirty) this.sparkMesh.instanceMatrix.needsUpdate = true;

    // 3. Step thick 3D jagged lightning ribbons & physical bouncing debris chunks
    this.lightningDebris.update(dt);
  }

  public clearAll(): void {
    const zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < MAX_SMOKE; i++) {
      this.smokePuffs[i].active = false;
      this.smokeMesh.setMatrixAt(i, zeroMat);
    }
    for (let i = 0; i < MAX_SPARKS; i++) {
      this.sparks[i].active = false;
      this.sparkMesh.setMatrixAt(i, zeroMat);
    }
    this.smokeMesh.instanceMatrix.needsUpdate = true;
    this.sparkMesh.instanceMatrix.needsUpdate = true;
    this.lightningDebris.clearAll();
  }

  public dispose(): void {
    this.clearAll();
    this.smokeGeo.dispose();
    this.smokeMat.dispose();
    this.sparkGeo.dispose();
    this.sparkMat.dispose();
    this.lightningDebris.dispose();
    this.root.clear();
  }

  private spawnSmoke(
    pos: THREE.Vector3, vel: THREE.Vector3, life: number,
    startScale: number, endScale: number, ember: number, mode: number,
  ): void {
    const slot = this.smokePuffs[this.smokeCursor % MAX_SMOKE];
    this.smokeCursor++;
    Object.assign(slot, {
      active: true, age: 0, life, startScale, endScale,
      rotZ: Math.random() * Math.PI * 2, rotSpeed: (Math.random() - 0.5) * 1.4,
      seed: Math.random() * 25, ember, mode,
    });
    slot.pos.copy(pos);
    slot.vel.copy(vel);
  }

  private spawnSpark(
    pos: THREE.Vector3, vel: THREE.Vector3, element: ElementType,
    life: number, scale: number, gravity: number, suckTarget: THREE.Vector3 | null = null,
  ): void {
    const idx = this.sparkCursor % MAX_SPARKS;
    this.sparkCursor++;
    const slot = this.sparks[idx];
    Object.assign(slot, { active: true, gravity, age: 0, life, scale, suckTarget });
    slot.pos.copy(pos);
    slot.vel.copy(vel);
    const palette = SPARK_COLORS[element];
    this.sparkMesh.setColorAt(idx, palette[Math.floor(Math.random() * palette.length)]);
    if (this.sparkMesh.instanceColor) this.sparkMesh.instanceColor.needsUpdate = true;
  }
}
