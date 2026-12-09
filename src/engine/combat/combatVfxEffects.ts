import * as THREE from 'three/webgpu';
import { clamp, color, length, smoothstep, uniform, uv } from 'three/tsl';
import type { ElementType } from '../../types/arena';
import type { SpellLightingRig } from '../vfx/SpellLightingRig';
import type { VfxParticleEngine } from '../vfx/VfxParticleEngine';
import { createVolumetricFireMaterial } from '../vfx/vfxShaders';
import {
  createTexturedElementalBurstMaterial,
  createTexturedShockwaveRingMaterial,
} from '../vfx/vfxTextureAtlas';

export const BEAM_HEX: Record<ElementType, [string, string]> = {
  Fire: ['#fffbeb', '#f97316'],
  Thunder: ['#f0f9ff', '#38bdf8'],
  Dark: ['#fdf4ff', '#a855f7'],
};

interface FireBurst {
  mesh: THREE.Mesh;
  uOpacity: THREE.UniformNode<'float'>;
  mat: THREE.MeshBasicNodeMaterial;
  age: number;
  duration: number;
  maxScale: number;
  isFlash?: boolean;
}

interface ExpandingRing {
  mesh: THREE.Mesh;
  uOpacity: THREE.UniformNode<'float'>;
  mat: THREE.MeshBasicNodeMaterial;
  age: number;
  duration: number;
  maxScale: number;
  implode?: boolean;
}

interface SpriteBurst {
  mesh: THREE.Mesh;
  uOpacity: THREE.UniformNode<'float'>;
  mat: THREE.MeshBasicNodeMaterial;
  age: number;
  duration: number;
  startScale: number;
  endScale: number;
  roll: number;
  rollSpeed: number;
  riseSpeed: number;
}

interface AnamorphicFlare {
  mesh: THREE.Mesh;
  uOpacity: THREE.UniformNode<'float'>;
  mat: THREE.MeshBasicNodeMaterial;
  age: number;
  duration: number;
  baseWidth: number;
}

function createAnamorphicFlareMaterial(element: ElementType): {
  material: THREE.MeshBasicNodeMaterial;
  uOpacity: THREE.UniformNode<'float'>;
} {
  const [, haloHex] = BEAM_HEX[element];
  const uOpacity = uniform(1.0);
  const mat = new THREE.MeshBasicNodeMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  });
  const p = uv().sub(0.5).mul(2.0);
  // Razor-thin cinematic PS4 horizontal anamorphic lens streak + bright center star
  const streak = smoothstep(0.32, 0.0, p.y.abs()).mul(smoothstep(1.0, 0.0, p.x.abs()));
  const core = smoothstep(0.45, 0.0, length(p));
  const mask = clamp(streak.mul(0.85).add(core), 0.0, 1.0);
  mat.colorNode = color(haloHex).mul(1.8).add(color('#ffffff').mul(core.mul(1.6)));
  mat.opacityNode = clamp(mask.mul(uOpacity), 0.0, 1.0);
  return { material: mat, uOpacity };
}

/**
 * PS4-Grade Multi-Phase Explosion Controller:
 * Synchronizes blinding core flash, anamorphic lens streak, non-linear turbulent plasma expansion,
 * dual horizontal shock rings, rising billowing ash plumes, thick 3D electric tendrils, and bouncing 3D debris.
 */
export class CombatTransientEffects {
  private readonly bursts: FireBurst[] = [];
  private readonly rings: ExpandingRing[] = [];
  private readonly flares: AnamorphicFlare[] = [];
  private readonly sprites: SpriteBurst[] = [];
  private readonly burstGeo = new THREE.IcosahedronGeometry(1.0, 3);
  private readonly ringGeo = new THREE.PlaneGeometry(2.0, 2.0);
  private readonly flareGeo = new THREE.PlaneGeometry(1, 1);

  private readonly root: THREE.Group;
  private readonly particles: VfxParticleEngine;
  private readonly spellLights: SpellLightingRig;

  constructor(root: THREE.Group, particles: VfxParticleEngine, spellLights: SpellLightingRig) {
    this.root = root;
    this.particles = particles;
    this.spellLights = spellLights;
    this.ringGeo.rotateX(-Math.PI / 2);
  }

  public spawnSpriteBurst(
    origin: THREE.Vector3,
    element: ElementType,
    cell: 0 | 1 | 2 | 3,
    startScale: number,
    endScale: number,
    duration = 0.48,
    spinSpeed = 0.0,
    riseSpeed = 0.0,
  ): void {
    const { material, uOpacity } = createTexturedElementalBurstMaterial(element, cell, spinSpeed);
    const mesh = new THREE.Mesh(this.flareGeo, material);
    mesh.position.copy(origin);
    mesh.scale.setScalar(startScale);
    mesh.renderOrder = 8;
    this.root.add(mesh);
    this.sprites.push({
      mesh,
      uOpacity,
      mat: material,
      age: 0,
      duration,
      startScale,
      endScale,
      roll: cell === 2 && element === 'Fire' ? 0 : Math.random() * Math.PI * 2,
      rollSpeed: cell === 2 && element === 'Fire' ? 0 : (Math.random() - 0.5) * 1.6,
      riseSpeed,
    });
  }

  public spawnImpactBurst(origin: THREE.Vector3, element: ElementType, maxScale = 6.5): void {
    const clamped = Math.min(22, maxScale);
    const { material, uOpacity } = createVolumetricFireMaterial(element, 0.46);
    const mesh = new THREE.Mesh(this.burstGeo, material);
    mesh.position.copy(origin);
    mesh.scale.setScalar(0.6);
    mesh.renderOrder = 6;
    this.root.add(mesh);

    this.bursts.push({ mesh, uOpacity, mat: material, age: 0, duration: 0.56, maxScale: clamped });
    // Layer razor-sharp AAA painted Sprite-Sheet starburst & flame/lightning/void burst over volumetric core!
    if (element === 'Fire') {
      this.spawnSpriteBurst(origin, 'Fire', 3, clamped * 0.75, clamped * 2.45, 0.34, 0.4, 1.2);
      this.spawnSpriteBurst(origin, 'Fire', 0, clamped * 0.65, clamped * 2.15, 0.54, 1.4, 2.4);
    } else if (element === 'Thunder') {
      this.spawnSpriteBurst(origin, 'Thunder', 1, clamped * 0.85, clamped * 2.55, 0.32, 0.8, 0.5);
      this.spawnSpriteBurst(origin, 'Thunder', 0, clamped * 0.7, clamped * 2.1, 0.42, 0.0, 1.5);
    } else {
      this.spawnSpriteBurst(origin, 'Dark', 0, clamped * 0.85, clamped * 2.55, 0.56, -2.6, 0.6);
    }

    this.spellLights.flashImpact(origin, element, Math.max(55, clamped * 10.5));
    this.particles.emitExplosion(origin, element, Math.min(2.6, Math.max(0.65, clamped / 5.4)));
    this.particles.emitDemolitionDust(origin, element, Math.min(20, Math.round(5 + clamped * 0.85)));

    if (clamped >= 7.5) {
      this.spawnAnamorphicFlare(origin, element, clamped * 2.4, 0.32);
      this.particles.emitPhysicalDebris(origin, element, Math.min(22, Math.round(clamped * 1.1)), Math.min(1.4, clamped / 10));
    }
    if (clamped >= 6.5) this.spawnShockRing(origin, element, clamped * 1.85, 0.58);

    if (element === 'Thunder' || clamped >= 11) {
      const bolts = Math.min(10, Math.round(element === 'Thunder' ? 4 + clamped * 0.4 : clamped / 3));
      const arcHex = BEAM_HEX[element][1];
      for (let i = 0; i < bolts; i++) {
        const ang = (i / bolts) * Math.PI * 2 + Math.random() * 0.5;
        const tip = origin.clone().add(new THREE.Vector3(Math.cos(ang) * clamped * 0.95, 1.2 + Math.random() * 7.5, Math.sin(ang) * clamped * 0.95));
        this.particles.emitLightningArc(origin, tip, arcHex, 0.34, element === 'Thunder' ? 0.24 : 0.16);
      }
    }
  }

  /** Colossal 5-Layer PS4 Supernova / EMP Detonation for Skill 6 & Skill 7 finishers. */
  public spawnSupernovaDome(origin: THREE.Vector3, element: ElementType, maxScale = 24): void {
    const clamped = Math.min(34, Math.max(15, maxScale));

    // Phase 1: Blinding 0.11s Pure White Core Flash + Wide Anamorphic Horizontal Lens Flare!
    const flashMat = new THREE.MeshBasicNodeMaterial({
      color: new THREE.Color('#ffffff').multiplyScalar(3.2),
      transparent: true, opacity: 1.0, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const flashMesh = new THREE.Mesh(this.burstGeo, flashMat);
    flashMesh.position.copy(origin);
    flashMesh.renderOrder = 9;
    this.root.add(flashMesh);
    this.bursts.push({ mesh: flashMesh, uOpacity: uniform(1.0), mat: flashMat, age: 0, duration: 0.14, maxScale: clamped * 0.72, isFlash: true });
    this.spawnAnamorphicFlare(origin, element, clamped * 3.4, 0.48);

    // Phase 2: Turbulent Plasma/Fireball Outer Dome + Scorching Inner Core
    const outer = createVolumetricFireMaterial(element, 0.44);
    const outerMesh = new THREE.Mesh(this.burstGeo, outer.material);
    outerMesh.position.copy(origin);
    outerMesh.renderOrder = 7;
    this.root.add(outerMesh);
    this.bursts.push({ mesh: outerMesh, uOpacity: outer.uOpacity, mat: outer.material, age: 0, duration: 1.12, maxScale: clamped });

    const inner = createVolumetricFireMaterial(element, 0.16);
    const innerMesh = new THREE.Mesh(this.burstGeo, inner.material);
    innerMesh.position.copy(origin);
    innerMesh.renderOrder = 8;
    this.root.add(innerMesh);
    this.bursts.push({ mesh: innerMesh, uOpacity: inner.uOpacity, mat: inner.material, age: 0, duration: 0.68, maxScale: clamped * 0.62 });

    // Dark-exclusive pitch-black antimatter collapse core inside the supernova!
    if (element === 'Dark') {
      const voidMat = new THREE.MeshBasicNodeMaterial({
        color: new THREE.Color('#04000a'),
        transparent: true, opacity: 0.96, depthWrite: false,
      });
      const voidMesh = new THREE.Mesh(this.burstGeo, voidMat);
      voidMesh.position.copy(origin);
      voidMesh.renderOrder = 9;
      this.root.add(voidMesh);
      this.bursts.push({ mesh: voidMesh, uOpacity: uniform(1.0), mat: voidMat, age: 0, duration: 0.56, maxScale: clamped * 0.44, isFlash: true });
    }

    // Phase 3: Dual Textured Radial Blast-Streak Shockwave Rings + Colossal Painted Sprite Bursts!
    if (element === 'Fire') {
      this.spawnSpriteBurst(origin, 'Fire', 3, clamped * 0.85, clamped * 2.7, 0.45, 0.5, 2.0);
      this.spawnSpriteBurst(origin, 'Fire', 1, clamped * 0.9, clamped * 2.55, 0.82, 2.6, 1.5);
      this.spawnSpriteBurst(origin.clone().add(new THREE.Vector3(0, clamped * 0.28, 0)), 'Fire', 2, clamped * 0.8, clamped * 2.4, 0.92, 0.0, 5.5);
    } else if (element === 'Thunder') {
      this.spawnSpriteBurst(origin, 'Thunder', 1, clamped * 0.95, clamped * 2.8, 0.48, 0.7, 1.2);
      this.spawnSpriteBurst(origin, 'Thunder', 2, clamped * 0.9, clamped * 2.5, 0.78, 3.2, 1.0);
    } else {
      this.spawnSpriteBurst(origin, 'Dark', 0, clamped * 0.95, clamped * 2.85, 0.96, -3.0, 1.0);
    }
    this.spawnShockRing(origin, element, clamped * 2.45, 0.92);
    this.spawnShockRing(origin.clone().add(new THREE.Vector3(0, 2.6, 0)), element, clamped * 1.65, 0.68);

    // Phase 4 & 5: Internally-lit Rising Ash/Smoke Plumes + 32 Bouncing 3D Physical Debris Shards + Radial Thick Lightning Web
    this.spellLights.flashImpact(origin, element, Math.min(280, clamped * 12));
    this.particles.emitExplosion(origin, element, 3.1);
    this.particles.emitDemolitionDust(origin, element, 30);
    this.particles.emitPhysicalDebris(origin, element, 34, 1.45);

    const boltCount = element === 'Thunder' ? 18 : element === 'Dark' ? 14 : 8;
    const [coreHex, haloHex] = BEAM_HEX[element];
    for (let i = 0; i < boltCount; i++) {
      const ang = (i / boltCount) * Math.PI * 2 + Math.random() * 0.28;
      const dist = clamped * (0.85 + Math.random() * 0.9);
      const groundCrawl = (element === 'Thunder' || element === 'Dark') && i % 2 === 0;
      const tip = origin.clone().add(new THREE.Vector3(
        Math.cos(ang) * dist,
        groundCrawl ? 0.65 : 1.5 + Math.random() * 16,
        Math.sin(ang) * dist,
      ));
      this.particles.emitLightningArc(origin, tip, i % 2 === 0 ? haloHex : coreHex, 0.54, element === 'Thunder' ? 0.34 : element === 'Dark' ? 0.26 : 0.2);
    }
  }

  public spawnAnamorphicFlare(origin: THREE.Vector3, element: ElementType, width = 26, duration = 0.38): void {
    const { material, uOpacity } = createAnamorphicFlareMaterial(element);
    const mesh = new THREE.Mesh(this.flareGeo, material);
    mesh.position.copy(origin);
    mesh.scale.set(width, width * 0.14, 1);
    mesh.renderOrder = 9;
    this.root.add(mesh);
    this.flares.push({ mesh, uOpacity, mat: material, age: 0, duration, baseWidth: width });
  }

  public spawnShockRing(origin: THREE.Vector3, element: ElementType, maxScale = 14, duration = 0.55): void {
    const { material, uOpacity } = createTexturedShockwaveRingMaterial(element);
    const mesh = new THREE.Mesh(this.ringGeo, material);
    mesh.position.set(origin.x, Math.max(0.45, origin.y), origin.z);
    mesh.scale.setScalar(1.0);
    mesh.renderOrder = 7;
    this.root.add(mesh);
    this.rings.push({ mesh, uOpacity, mat: material, age: 0, duration, maxScale });
  }

  /** Gravity-collapsing inward shock-ring sucked straight into a Dark Black Hole Singularity! */
  public spawnImplosionRing(origin: THREE.Vector3, element: ElementType, startScale = 22, duration = 0.45): void {
    const { material, uOpacity } = createTexturedShockwaveRingMaterial(element);
    const mesh = new THREE.Mesh(this.ringGeo, material);
    mesh.position.set(origin.x, Math.max(0.75, origin.y), origin.z);
    mesh.scale.setScalar(startScale);
    mesh.renderOrder = 7;
    this.root.add(mesh);
    this.rings.push({ mesh, uOpacity, mat: material, age: 0, duration, maxScale: startScale, implode: true });
  }

  public step(dt: number, cameraPos?: THREE.Vector3): void {
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const b = this.bursts[i];
      b.age += dt;
      const t = Math.min(1, b.age / b.duration);
      const snapEase = 1 - Math.pow(1 - t, 3.1);
      b.mesh.scale.setScalar(0.6 + snapEase * b.maxScale);
      b.mesh.rotation.y += dt * (b.isFlash ? 1.5 : 3.2);
      if (b.isFlash) b.mat.opacity = Math.pow(1 - t, 1.8);
      else b.uOpacity.value = Math.pow(1 - t, 1.45);
      if (t >= 1) { this.root.remove(b.mesh); b.mat.dispose(); this.bursts.splice(i, 1); }
    }
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.age += dt;
      const t = Math.min(1, r.age / r.duration);
      if (r.implode) {
        const rad = Math.max(0.4, r.maxScale * Math.pow(1 - t, 1.85));
        r.mesh.scale.set(rad, 1, rad);
        r.uOpacity.value = Math.sin(t * Math.PI) * 0.95;
      } else {
        const ease = 1 - Math.pow(1 - t, 2.8);
        const rad = 1.0 + ease * r.maxScale;
        r.mesh.scale.set(rad, 1, rad);
        r.uOpacity.value = Math.pow(1 - t, 1.35) * 0.95;
      }
      if (t >= 1) { this.root.remove(r.mesh); r.mat.dispose(); this.rings.splice(i, 1); }
    }
    for (let i = this.flares.length - 1; i >= 0; i--) {
      const f = this.flares[i];
      f.age += dt;
      const t = Math.min(1, f.age / f.duration);
      if (cameraPos) f.mesh.lookAt(cameraPos);
      const stretch = 0.65 + (1 - Math.pow(1 - t, 3.0)) * 0.75;
      f.mesh.scale.set(f.baseWidth * stretch, f.baseWidth * 0.14 * (1 - t * 0.55), 1);
      f.uOpacity.value = Math.pow(1 - t, 1.6);
      if (t >= 1) { this.root.remove(f.mesh); f.mat.dispose(); this.flares.splice(i, 1); }
    }
    for (let i = this.sprites.length - 1; i >= 0; i--) {
      const sp = this.sprites[i];
      sp.age += dt;
      const t = Math.min(1, sp.age / sp.duration);
      sp.mesh.position.y += sp.riseSpeed * dt;
      if (cameraPos) {
        sp.mesh.lookAt(cameraPos);
        sp.roll += sp.rollSpeed * dt;
        sp.mesh.rotateZ(sp.roll);
      }
      const ease = 1 - Math.pow(1 - t, 2.7);
      sp.mesh.scale.setScalar(sp.startScale + (sp.endScale - sp.startScale) * ease);
      sp.uOpacity.value = Math.sin(Math.min(1, t * 4.5) * Math.PI * 0.5) * Math.pow(1 - t, 1.35);
      if (t >= 1) { this.root.remove(sp.mesh); sp.mat.dispose(); this.sprites.splice(i, 1); }
    }
  }

  public clearAll(): void {
    for (const b of this.bursts) { this.root.remove(b.mesh); b.mat.dispose(); }
    for (const r of this.rings) { this.root.remove(r.mesh); r.mat.dispose(); }
    for (const f of this.flares) { this.root.remove(f.mesh); f.mat.dispose(); }
    for (const sp of this.sprites) { this.root.remove(sp.mesh); sp.mat.dispose(); }
    this.bursts.length = 0; this.rings.length = 0; this.flares.length = 0; this.sprites.length = 0;
  }

  public dispose(): void {
    this.clearAll();
    this.burstGeo.dispose(); this.ringGeo.dispose(); this.flareGeo.dispose();
  }
}
