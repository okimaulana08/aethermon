import * as THREE from 'three/webgpu';
import type { ElementType } from '../../types/arena';
import type { IncomingProjectileInfo, SkillDefinition, TowerObstacle } from '../../types/combat';
import type { MonsterEntity } from '../MonsterEntity';
import { getTerrainSurfaceY } from '../terrainField';
import type { SpellLightingRig } from '../vfx/SpellLightingRig';
import type { VfxParticleEngine } from '../vfx/VfxParticleEngine';
import { createVolumetricFireMaterial } from '../vfx/vfxShaders';
import { createTexturedElementalBurstMaterial } from '../vfx/vfxTextureAtlas';
import { CombatSustainedVfx, type SustainedHitEvent } from './combatSustainedVfx';
import { BEAM_HEX, CombatTransientEffects } from './combatVfxEffects';
import { buildVoidStarOrbRig } from './darkVoidRigs';
import {
  buildVolleyProjectileMesh,
  createChargeVisualRig,
  disposeChargeVisualRig,
  positionChargeVisualRig,
  type ChargeVisualRig,
} from './magicSealRig';

const MAX_HOLD_CHARGE_SEC = 1.65;
const AUTO_RELEASE_SEC = 2.35;

export interface ActiveMagicCharge {
  owner: 'player' | 'enemy';
  skill: SkillDefinition;
  slot: number | null;
  isHold: boolean;
  released: boolean;
  elapsed: number;
  duration: number;
  chargeRatio: number;
  sparkAccum: number;
  rig: ChargeVisualRig;
  targetScale: number;
}

export interface ActiveProjectile {
  owner: 'player' | 'enemy';
  skill: SkillDefinition;
  isVolley: boolean;
  chargeRatio: number;
  scaleMult: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  speed: number;
  age: number;
  maxAge: number;
  trailAccum: number;
  arcAccum: number;
  mesh: THREE.Group;
  corona?: THREE.Mesh;
  disposables: THREE.Material[];
}

interface PendingVolleyShot {
  delay: number;
  owner: 'player' | 'enemy';
  skill: SkillDefinition;
  originOffset: THREE.Vector3;
  spreadDir: THREE.Vector3;
  speed: number;
  chargeRatio: number;
}

/**
 * Unified 7-Archetype Elemental Combat VFX Manager:
 * - Multi-layered 3D Sacred Geometry Magic Seals positioned dynamically per skill
 * - Skill 1: Growing Compressed Orb / Crackling Ball Lightning
 * - Skill 2: Curved-Arc Homing Multi-Volley (3 -> 12 Fireballs or Plasma Spears)
 * - Skill 3-7: Sustained Lasers, 3D Tornados, Sky Pillars, Cataclysms, & Overhead Finishers
 */
export class CombatVfxManager {
  public readonly charges: ActiveMagicCharge[] = [];
  public readonly projectiles: ActiveProjectile[] = [];

  private readonly effects: CombatTransientEffects;
  private readonly sustained: CombatSustainedVfx;
  private readonly pendingVolleys: PendingVolleyShot[] = [];
  private readonly root: THREE.Group;
  private readonly particles: VfxParticleEngine;
  private readonly spellLights: SpellLightingRig;
  private readonly onAtmosphere?: (element: ElementType, intensity: number, holdSec: number) => void;

  private readonly fireballGeo = new THREE.IcosahedronGeometry(0.88, 3);
  private readonly innerFlameGeo = new THREE.IcosahedronGeometry(0.54, 2);
  private readonly coronaGeo = new THREE.PlaneGeometry(3.4, 3.4);

  private readonly tmpSocket = new THREE.Vector3();
  private readonly tmpAim = new THREE.Vector3();
  private readonly tmpAhead = new THREE.Vector3();
  private readonly tmpRight = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3(0, 1, 0);

  constructor(
    root: THREE.Group,
    particles: VfxParticleEngine,
    spellLights: SpellLightingRig,
    onAtmosphere?: (element: ElementType, intensity: number, holdSec: number) => void,
    onSkyFlash?: (strength: number) => void,
  ) {
    this.root = root;
    this.particles = particles;
    this.spellLights = spellLights;
    this.onAtmosphere = onAtmosphere;
    this.effects = new CombatTransientEffects(root, particles, spellLights);
    this.sustained = new CombatSustainedVfx(root, particles, spellLights, this.effects, onSkyFlash);
  }

  public startMagicCharge(owner: 'player' | 'enemy', skill: SkillDefinition, isHold = false, slot: number | null = null): void {
    const rig = createChargeVisualRig(skill);
    this.root.add(rig.root);

    if (skill.delivery === 'cataclysm' || skill.delivery === 'overhead') {
      this.onAtmosphere?.(skill.element, skill.delivery === 'cataclysm' ? 0.65 : 0.45, 3.8);
    }

    this.charges.push({
      owner, skill, slot, isHold, released: !isHold, elapsed: 0,
      duration: Math.max(0.16, skill.chargeSec), chargeRatio: 0, sparkAccum: 0, rig,
      targetScale: (skill.isUltimate ? 5.6 : 3.8) * Math.min(1.55, 0.72 + skill.vfxScale * 0.34),
    });
  }

  public releaseHoldCharge(owner: 'player' | 'enemy'): void {
    for (const ch of this.charges) if (ch.owner === owner && ch.isHold) ch.released = true;
  }

  public getPlayerChargeInfo(): { slot: number | null; skillName: string | null; ratio: number; element: ElementType | null } {
    const ch = this.charges.find((c) => c.owner === 'player' && c.isHold);
    if (!ch) return { slot: null, skillName: null, ratio: 0, element: null };
    return { slot: ch.slot, skillName: ch.skill.name, ratio: Number(ch.chargeRatio.toFixed(2)), element: ch.skill.element };
  }

  public spawnOrbProjectile(
    owner: 'player' | 'enemy',
    skill: SkillDefinition,
    origin: THREE.Vector3,
    aimDir: THREE.Vector3,
    speed: number,
    chargeRatio = 0,
  ): void {
    const disposables: THREE.Material[] = [];
    let group: THREE.Group;
    if (skill.element === 'Dark') {
      group = buildVoidStarOrbRig(disposables);
    } else {
      group = new THREE.Group();
      const outerFlame = createVolumetricFireMaterial(skill.element, skill.element === 'Thunder' ? 0.24 : 0.38);
      const innerCore = createVolumetricFireMaterial(skill.element, 0.14);
      const outerMesh = new THREE.Mesh(this.fireballGeo, outerFlame.material);
      const innerMesh = new THREE.Mesh(this.innerFlameGeo, innerCore.material);
      outerMesh.renderOrder = 6; innerMesh.renderOrder = 7;
      group.add(outerMesh, innerMesh);
      disposables.push(outerFlame.material, innerCore.material);
    }

    // Attach camera-facing AAA painted elemental vortex corona around every flying orb!
    const coronaCell = skill.element === 'Thunder' ? 2 : skill.element === 'Fire' ? 1 : 0;
    const coronaSpec = createTexturedElementalBurstMaterial(
      skill.element,
      coronaCell,
      skill.element === 'Dark' ? -4.2 : 5.0,
    );
    const corona = new THREE.Mesh(this.coronaGeo, coronaSpec.material);
    corona.renderOrder = 8;
    disposables.push(coronaSpec.material);
    const scaleMult = Math.min(3.6, skill.vfxScale * (0.85 + chargeRatio * 1.45));
    const finalScale = Math.max(0.75, scaleMult * 0.88);
    group.scale.setScalar(finalScale);
    group.position.copy(origin);
    group.lookAt(this.tmpAhead.copy(origin).add(aimDir));
    corona.scale.setScalar(finalScale);
    corona.position.copy(origin);
    this.root.add(group, corona);

    this.particles.emitExplosion(origin, skill.element, Math.min(1.5, 0.32 * scaleMult));
    const finalSpeed = speed * (1 + chargeRatio * 0.2);
    this.projectiles.push({
      owner, skill, isVolley: false, chargeRatio, scaleMult, pos: origin.clone(),
      vel: aimDir.clone().multiplyScalar(finalSpeed), speed: finalSpeed,
      age: 0, maxAge: 2.9, trailAccum: 0, arcAccum: 0, mesh: group, corona, disposables,
    });
  }

  public spawnVolleyBarrage(
    owner: 'player' | 'enemy',
    skill: SkillDefinition,
    aimDir: THREE.Vector3,
    speed: number,
    chargeRatio: number,
  ): void {
    const count = Math.max(3, Math.min(12, Math.round(3 + chargeRatio * 9)));
    this.tmpRight.crossVectors(aimDir, this.tmpUp).normalize();
    if (this.tmpRight.lengthSq() < 0.01) this.tmpRight.set(1, 0, 0);

    for (let i = 0; i < count; i++) {
      const frac = count > 1 ? i / (count - 1) - 0.5 : 0;
      const arcAngle = frac * Math.PI * 1.15;
      const haloR = 3.2 + (i % 2) * 0.9;
      const offset = new THREE.Vector3()
        .addScaledVector(this.tmpRight, Math.sin(arcAngle) * haloR)
        .addScaledVector(this.tmpUp, Math.cos(arcAngle) * haloR * 0.72 + 1.4)
        .addScaledVector(aimDir, -0.8);

      const spreadDir = aimDir.clone()
        .addScaledVector(this.tmpRight, Math.sin(arcAngle) * 0.42)
        .addScaledVector(this.tmpUp, 0.16 + Math.cos(arcAngle) * 0.22)
        .normalize();

      this.pendingVolleys.push({
        delay: i * 0.055, owner, skill, originOffset: offset, spreadDir, speed, chargeRatio,
      });
    }
  }

  public spawnSustainedLaser(owner: 'player' | 'enemy', skill: SkillDefinition, origin: THREE.Vector3, aimDir: THREE.Vector3, chargeRatio: number, scaleMult: number): void {
    this.sustained.spawnSustainedLaser(owner, skill, origin, aimDir, chargeRatio, scaleMult);
  }

  public spawnTornado(owner: 'player' | 'enemy', skill: SkillDefinition, groundPos: THREE.Vector3, chargeRatio: number, scaleMult: number): void {
    if (skill.element === 'Dark') this.onAtmosphere?.('Dark', 0.42 + chargeRatio * 0.25, 3.2);
    this.sustained.spawnTornado(owner, skill, groundPos, chargeRatio, scaleMult);
  }

  public spawnSkyPillars(owner: 'player' | 'enemy', skill: SkillDefinition, targetGroundPos: THREE.Vector3, chargeRatio: number, scaleMult: number): void {
    if (skill.element === 'Dark') this.onAtmosphere?.('Dark', 0.56 + chargeRatio * 0.28, 3.0);
    this.sustained.spawnSkyPillars(owner, skill, targetGroundPos, chargeRatio, scaleMult);
  }

  public spawnCataclysm(owner: 'player' | 'enemy', skill: SkillDefinition, casterPos: THREE.Vector3, targetGroundPos: THREE.Vector3, chargeRatio: number, scaleMult: number): void {
    this.onAtmosphere?.(skill.element, Math.min(1.0, 0.8 + chargeRatio * 0.2), 4.2);
    this.sustained.spawnCataclysm(owner, skill, casterPos, targetGroundPos, chargeRatio, scaleMult);
  }

  public spawnOverheadFinisher(owner: 'player' | 'enemy', skill: SkillDefinition, casterPos: THREE.Vector3, casterHeight: number, targetPos: THREE.Vector3, chargeRatio: number, scaleMult: number): void {
    this.onAtmosphere?.(skill.element, Math.min(1.0, 0.72 + chargeRatio * 0.28), 4.0);
    this.sustained.spawnOverheadFinisher(owner, skill, casterPos, casterHeight, targetPos, chargeRatio, scaleMult);
  }

  public stepCharges(
    dt: number,
    player: MonsterEntity,
    enemy: MonsterEntity,
    onRelease: (owner: 'player' | 'enemy', skill: SkillDefinition, origin: THREE.Vector3, aimDir: THREE.Vector3, chargeRatio: number) => void,
    playerCameraDir?: THREE.Vector3,
    lockOnEnabled = false,
    cameraPos?: THREE.Vector3,
  ): void {
    for (let i = this.charges.length - 1; i >= 0; i--) {
      const ch = this.charges[i];
      ch.elapsed += dt;
      const baseProg = Math.min(1, ch.elapsed / ch.duration);
      ch.chargeRatio = ch.isHold ? Math.min(1, Math.max(0, (ch.elapsed - 0.16) / MAX_HOLD_CHARGE_SEC)) : 0;

      const caster = ch.owner === 'player' ? player : enemy;
      const target = ch.owner === 'player' ? enemy : player;
      const socketPos = caster.getSocketWorldPosition(ch.skill.socket, this.tmpSocket);
      this.tmpAim.subVectors(target.root.position, socketPos).normalize();

      if (ch.owner === 'player' && !lockOnEnabled && playerCameraDir) {
        if (this.tmpAim.dot(playerCameraDir) < 0.62) this.tmpAim.copy(playerCameraDir).normalize();
        const aimYaw = Math.atan2(this.tmpAim.x, this.tmpAim.z);
        const diff = Math.atan2(Math.sin(aimYaw - player.root.rotation.y), Math.cos(aimYaw - player.root.rotation.y));
        player.root.rotation.y += diff * Math.min(1, dt * 14);
      }

      const anchor = positionChargeVisualRig(
        ch.rig, ch.skill, dt, ch.elapsed, baseProg, ch.chargeRatio,
        ch.targetScale, caster, target, socketPos, this.tmpAim, this.onAtmosphere, cameraPos,
      );

      ch.sparkAccum += dt;
      if (ch.sparkAccum >= 0.085) {
        ch.sparkAccum = 0;
        this.spellLights.trackProjectile(anchor, ch.skill.element);
        const randOffset = new THREE.Vector3((Math.random() - 0.5) * 9, (Math.random() - 0.5) * 7, (Math.random() - 0.5) * 9);
        const startP = anchor.clone().add(randOffset);
        this.particles.emitProjectileTrail(startP, anchor.clone().sub(startP).multiplyScalar(3.2), ch.skill.element, ch.chargeRatio > 0.5);

        if (ch.skill.element === 'Thunder' || ch.skill.element === 'Dark') {
          const [coreHex, haloHex] = BEAM_HEX[ch.skill.element];
          const casterBody = caster.root.position.clone().add(new THREE.Vector3(0, caster.species.targetHeight * 0.55, 0));
          this.particles.emitLightningArc(casterBody, anchor, haloHex, 0.22, ch.skill.element === 'Dark' ? 0.18 : 0.2);
          if (ch.skill.delivery === 'overhead') {
            const groundStrike = new THREE.Vector3(caster.root.position.x + (Math.random() - 0.5) * 24, 0.4, caster.root.position.z + (Math.random() - 0.5) * 24);
            this.particles.emitLightningArc(anchor, groundStrike, coreHex, 0.3, ch.skill.element === 'Dark' ? 0.22 : 0.28);
          } else {
            this.particles.emitLightningArc(anchor, startP, coreHex, 0.2, 0.16);
          }
        }
      }

      const readyToFire = ch.isHold
        ? (ch.released && ch.elapsed >= 0.16) || ch.elapsed >= AUTO_RELEASE_SEC
        : baseProg >= 1;
      if (readyToFire) {
        onRelease(ch.owner, ch.skill, socketPos.clone(), this.tmpAim.clone(), ch.chargeRatio);
        disposeChargeVisualRig(this.root, ch.rig);
        this.charges.splice(i, 1);
      }
    }
  }

  public stepProjectiles(
    dt: number,
    player: MonsterEntity,
    enemy: MonsterEntity,
    towers: TowerObstacle[],
    onProjectileImpact: (p: ActiveProjectile, hitMonster: boolean) => void,
    onSustainedHit: (ev: SustainedHitEvent) => void,
    cameraPos?: THREE.Vector3,
  ): void {
    for (let i = this.pendingVolleys.length - 1; i >= 0; i--) {
      const q = this.pendingVolleys[i];
      q.delay -= dt;
      if (q.delay > 0) continue;
      const caster = q.owner === 'player' ? player : enemy;
      const origin = caster.root.position.clone().add(q.originOffset);
      const disposables: THREE.Material[] = [];
      const mesh = buildVolleyProjectileMesh(q.skill.element, disposables);
      const scaleMult = Math.min(2.2, 0.85 + q.skill.vfxScale * 0.28 + q.chargeRatio * 0.35);
      mesh.scale.setScalar(scaleMult);
      mesh.position.copy(origin);
      mesh.lookAt(origin.clone().add(q.spreadDir));
      this.root.add(mesh);

      this.projectiles.push({
        owner: q.owner, skill: q.skill, isVolley: true, chargeRatio: q.chargeRatio, scaleMult,
        pos: origin, vel: q.spreadDir.clone().multiplyScalar(q.speed), speed: q.speed,
        age: 0, maxAge: 2.6, trailAccum: 0, arcAccum: 0, mesh, disposables,
      });
      this.pendingVolleys.splice(i, 1);
    }

    const playerPos = player.root.position;
    const enemyPos = enemy.root.position;

    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.age += dt;
      const targetPos = p.owner === 'player' ? enemyPos : playerPos;

      if (p.isVolley && p.age > 0.14) {
        const desired = this.tmpAhead.subVectors(targetPos, p.pos).normalize().multiplyScalar(p.speed);
        p.vel.lerp(desired, Math.min(1, dt * (p.skill.element === 'Thunder' ? 8.5 : 6.2)));
      }

      p.pos.addScaledVector(p.vel, dt);
      p.mesh.position.copy(p.pos);
      if (p.corona) {
        p.corona.position.copy(p.pos);
        if (cameraPos) p.corona.lookAt(cameraPos);
      }
      if (p.isVolley && p.skill.element !== 'Fire') p.mesh.lookAt(this.tmpAhead.copy(p.pos).add(p.vel));
      else { p.mesh.rotation.z += dt * 7.5; p.mesh.rotation.x += dt * 4.5; }

      p.trailAccum += dt;
      if (p.trailAccum >= (p.isVolley ? 0.045 : 0.025)) {
        p.trailAccum = 0;
        this.particles.emitProjectileTrail(p.pos, p.vel, p.skill.element, !p.isVolley && p.scaleMult >= 1.3);
      }

      if (p.skill.element === 'Thunder' || p.skill.element === 'Dark') {
        p.arcAccum += dt;
        if (p.arcAccum >= (p.isVolley ? 0.095 : 0.06)) {
          p.arcAccum = 0;
          const backTail = p.pos.clone().addScaledVector(p.vel, -0.07);
          const jump = p.isVolley
            ? backTail.add(new THREE.Vector3((Math.random() - 0.5) * 2.5, (Math.random() - 0.5) * 2.5, (Math.random() - 0.5) * 2.5))
            : p.pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 9, (Math.random() - 0.65) * 6, (Math.random() - 0.5) * 9));
          this.particles.emitLightningArc(p.pos, jump, BEAM_HEX[p.skill.element][1], 0.2, p.isVolley ? 0.14 : 0.2);
        }
      }

      const hitMonster = p.pos.distanceTo(targetPos) < (p.isVolley ? 3.2 : 3.6) + p.scaleMult * 0.65;
      const hitGround = p.pos.y <= getTerrainSurfaceY(p.pos.x, p.pos.z) + 0.85;
      const hitTower = towers.some(
        (t) => p.pos.y < t.height && Math.hypot(p.pos.x - t.x, p.pos.z - t.z) < t.radius + 0.6 + p.scaleMult * 0.35,
      );

      if (hitMonster || hitGround || hitTower || p.age >= p.maxAge) {
        if (hitMonster || hitGround || hitTower) {
          this.effects.spawnImpactBurst(p.pos, p.skill.element, Math.min(20, (p.isVolley ? 3.4 : 5.2) * p.scaleMult));
          onProjectileImpact(p, hitMonster);
        }
        this.root.remove(p.mesh);
        if (p.corona) this.root.remove(p.corona);
        for (const m of p.disposables) m.dispose();
        this.projectiles.splice(i, 1);
      }
    }

    if (this.projectiles.length > 0) this.spellLights.trackProjectile(this.projectiles[0].pos, this.projectiles[0].skill.element);
    else if (this.charges.every((c) => !c.isHold)) this.spellLights.trackProjectile(null);

    this.sustained.step(dt, player, enemy, towers, onSustainedHit, cameraPos);
    this.effects.step(dt, cameraPos);
  }

  public getPlayerIncomingProjectiles(): IncomingProjectileInfo[] {
    return this.projectiles
      .filter((p) => p.owner === 'player')
      .map((p) => ({ x: p.pos.x, y: p.pos.y, z: p.pos.z, vx: p.vel.x, vy: p.vel.y, vz: p.vel.z }));
  }

  public clearAll(): void {
    for (const ch of this.charges) disposeChargeVisualRig(this.root, ch.rig);
    this.charges.length = 0;
    this.pendingVolleys.length = 0;
    for (const p of this.projectiles) {
      this.root.remove(p.mesh);
      if (p.corona) this.root.remove(p.corona);
      for (const m of p.disposables) m.dispose();
    }
    this.projectiles.length = 0;
    this.sustained.clearAll();
    this.effects.clearAll();
  }

  public dispose(): void {
    this.clearAll();
    this.fireballGeo.dispose();
    this.innerFlameGeo.dispose();
    this.coronaGeo.dispose();
    this.sustained.dispose();
    this.effects.dispose();
  }
}
