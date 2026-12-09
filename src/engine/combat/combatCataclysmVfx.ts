import * as THREE from 'three/webgpu';
import type { SkillDefinition } from '../../types/combat';
import type { MonsterEntity } from '../MonsterEntity';
import type { SpellLightingRig } from '../vfx/SpellLightingRig';
import type { VfxParticleEngine } from '../vfx/VfxParticleEngine';
import {
  buildCumulonimbusRig,
  buildJaggedMeteorRig,
  buildPhotorealisticStarRig,
  buildSculptedStormSwordRig,
  updatePhotorealisticStarRig,
  type PhotorealisticStarRig,
  type StormCloudRig,
} from './celestialRigs';
import type { CombatTransientEffects } from './combatVfxEffects';
import {
  buildDarkEclipseMoonRig,
  buildDarkSingularityRig,
  updateDarkEclipseMoonRig,
  updateDarkSingularityRig,
  type DarkEclipseMoonRig,
  type DarkSingularityRig,
} from './darkVoidRigs';
import { buildLayeredSeal, type LayeredSealNode, updateLayeredSeal } from './magicSealRig';
import { buildThunderDragonRig, updateDragonDive, type ThunderDragonRig } from './thunderDragonRig';

export interface SustainedHitEvent {
  owner: 'player' | 'enemy';
  skill: SkillDefinition;
  pos: THREE.Vector3;
  dir: THREE.Vector3;
  radius: number;
  damageMult: number;
  scaleMult: number;
  isCataclysm?: boolean;
  hitMonster: boolean;
}

interface ActiveCataclysm {
  owner: 'player' | 'enemy'; skill: SkillDefinition; chargeRatio: number; scaleMult: number;
  isEscort: boolean; delay: number; launched: boolean; impacted: boolean;
  pos: THREE.Vector3; vel: THREE.Vector3; actor: THREE.Group; groundSeal: LayeredSealNode;
  eclipseRig?: DarkEclipseMoonRig; stormCloud?: StormCloudRig; disposables: THREE.Material[]; lingerAge: number; trailAccum: number;
}

interface ActiveOverhead {
  owner: 'player' | 'enemy'; skill: SkillDefinition; chargeRatio: number; scaleMult: number;
  pos: THREE.Vector3; vel: THREE.Vector3; baseRadius: number; phase: 'fly' | 'vortex' | 'detonate'; phaseAge: number;
  elapsed: number; starRig?: PhotorealisticStarRig; dragonRig?: ThunderDragonRig; singularityRig?: DarkSingularityRig;
  vortexTick: number; disposables: THREE.Material[]; trailAccum: number;
}

/**
 * Manages photorealistic Skill 6 (Jagged Bow-Shock Meteor / Sculpted Storm Greatswords / Eclipse Moon)
 * and Skill 7 (4-Layer Solar Sun with Prominence Loops & Corona / Raijin Supernova Core / Singularity).
 */
export class CombatCataclysmVfx {
  private readonly cataclysms: ActiveCataclysm[] = [];
  private readonly overheads: ActiveOverhead[] = [];
  private readonly root: THREE.Group;
  private readonly particles: VfxParticleEngine;
  private readonly spellLights: SpellLightingRig;
  private readonly effects: CombatTransientEffects;
  private readonly onSkyFlash?: (strength: number) => void;
  private readonly tmpAhead = new THREE.Vector3();

  constructor(
    root: THREE.Group, particles: VfxParticleEngine, spellLights: SpellLightingRig,
    effects: CombatTransientEffects, onSkyFlash?: (strength: number) => void,
  ) {
    this.root = root; this.particles = particles; this.spellLights = spellLights;
    this.effects = effects; this.onSkyFlash = onSkyFlash;
  }

  public spawnCataclysm(
    owner: 'player' | 'enemy', skill: SkillDefinition, casterPos: THREE.Vector3,
    targetGroundPos: THREE.Vector3, chargeRatio: number, scaleMult: number,
  ): void {
    const el = skill.element;
    const isThunder = el === 'Thunder';
    const escortCount = isThunder ? Math.min(4, Math.floor(chargeRatio * 4.5)) : 0;
    const total = 1 + escortCount;

    for (let i = 0; i < total; i++) {
      const isMain = i === total - 1;
      const offset = isMain
        ? new THREE.Vector3(0, 0, 0)
        : new THREE.Vector3(Math.cos((i / Math.max(1, escortCount)) * Math.PI * 2) * 10, 0, Math.sin((i / Math.max(1, escortCount)) * Math.PI * 2) * 10);
      const landPos = new THREE.Vector3(targetGroundPos.x + offset.x, 0.5, targetGroundPos.z + offset.z);
      const backDir = new THREE.Vector3(casterPos.x - landPos.x, 0, casterPos.z - landPos.z);
      if (backDir.lengthSq() < 1) backDir.set(0, 0, 1);
      backDir.normalize();

      const spawnPos = isThunder
        ? new THREE.Vector3(landPos.x, 58, landPos.z)
        : new THREE.Vector3(landPos.x + backDir.x * 34, 66, landPos.z + backDir.z * 34);

      const disposables: THREE.Material[] = [];
      const size = isMain
        ? Math.min(6.4, (2.4 + chargeRatio * 3.1) * Math.min(1.38, 0.72 + scaleMult * 0.24))
        : 2.0 + chargeRatio * 1.05;

      let eclipseRig: DarkEclipseMoonRig | undefined;
      let actor: THREE.Group;
      if (isThunder) {
        actor = buildSculptedStormSwordRig(disposables);
      } else if (el === 'Dark') {
        eclipseRig = buildDarkEclipseMoonRig(disposables);
        actor = eclipseRig.group;
      } else {
        actor = buildJaggedMeteorRig(el, disposables);
      }
      actor.scale.setScalar(isThunder ? size * 0.92 : size);
      actor.position.copy(spawnPos);
      if (!isThunder && !eclipseRig) actor.lookAt(landPos);
      actor.visible = false;

      const groundSeal = buildLayeredSeal(el, skill.grade, disposables, isMain);
      groundSeal.group.rotation.x = -Math.PI / 2;
      groundSeal.group.position.set(landPos.x, 0.34, landPos.z);
      this.root.add(actor, groundSeal.group);

      let stormCloud: StormCloudRig | undefined;
      if (isThunder && isMain) {
        stormCloud = buildCumulonimbusRig(disposables);
        stormCloud.group.position.set(landPos.x, 56, landPos.z);
        stormCloud.group.scale.setScalar(1.8 + chargeRatio * 0.9);
        this.root.add(stormCloud.group);
      }

      // Cinematic apocalyptic descent speed for Fire Meteor (23 m/s) & Dark Eclipse Moon (20 m/s); crisp lightning dive for Thunder
      const descentSpeed = isThunder ? (skill.projectileSpeed || 60) * 1.15 : el === 'Dark' ? 20.0 : 23.0;
      const vel = landPos.clone().sub(spawnPos).normalize().multiplyScalar(descentSpeed);
      this.cataclysms.push({
        owner, skill, chargeRatio, scaleMult: isMain ? scaleMult : scaleMult * 0.58,
        isEscort: !isMain, delay: i * 0.14, launched: false, impacted: false,
        pos: spawnPos, vel, actor, groundSeal, eclipseRig, stormCloud, disposables, lingerAge: 0, trailAccum: 0,
      });
    }
  }

  public spawnOverheadFinisher(
    owner: 'player' | 'enemy', skill: SkillDefinition, casterPos: THREE.Vector3,
    casterHeight: number, targetPos: THREE.Vector3, chargeRatio: number, scaleMult: number,
  ): void {
    const disposables: THREE.Material[] = [];

    if (skill.element === 'Thunder') {
      // Opsi A: Indra's Thunder Dragon dives from the storm clouds in a ferocious S-curve!
      const dragonRig = buildThunderDragonRig(disposables);
      const startPos = casterPos.clone().add(new THREE.Vector3(0, Math.min(18, casterHeight + 11.5) + chargeRatio * 3.5, 0));
      this.root.add(dragonRig.group);
      const toTgt = targetPos.clone().sub(startPos);
      const dir = toTgt.clone().normalize();
      const vel = dir.multiplyScalar(Math.max(48, skill.projectileSpeed || 56) * (1 + chargeRatio * 0.2));
      updateDragonDive(dragonRig, startPos, dir, 0, chargeRatio);
      this.overheads.push({
        owner, skill, chargeRatio, scaleMult, pos: startPos, vel, baseRadius: 3.4 + chargeRatio * 1.4,
        phase: 'fly', phaseAge: 0, elapsed: 0, dragonRig, vortexTick: 0, disposables, trailAccum: 0,
      });
      return;
    }

    if (skill.element === 'Dark') {
      // Eternal Singularity: 6-Layer Gargantua Black Hole -> glides over enemy -> active gravity vortex pull -> Void Supernova!
      const singularityRig = buildDarkSingularityRig(disposables);
      const baseRadius = Math.min(3.0, (1.4 + chargeRatio * 1.45) * Math.min(1.22, 0.78 + scaleMult * 0.16));
      const startPos = casterPos.clone().add(new THREE.Vector3(0, Math.min(6.4, casterHeight * 0.56 + 1.4) + chargeRatio * 0.4, 0));
      singularityRig.group.position.copy(startPos);
      singularityRig.group.scale.setScalar(baseRadius);
      this.root.add(singularityRig.group);

      const aimPt = new THREE.Vector3(targetPos.x, Math.max(7.2, targetPos.y + 3.2), targetPos.z);
      const vel = aimPt.sub(startPos).normalize().multiplyScalar(Math.max(44, skill.projectileSpeed || 44) * (1 + chargeRatio * 0.25));
      this.overheads.push({
        owner, skill, chargeRatio, scaleMult, pos: startPos, vel, baseRadius,
        phase: 'fly', phaseAge: 0, elapsed: 0, singularityRig, vortexTick: 0, disposables, trailAccum: 0,
      });
      return;
    }

    const starRig = buildPhotorealisticStarRig(skill.element, disposables);
    const baseRadius = Math.min(2.75, (1.25 + chargeRatio * 1.35) * Math.min(1.2, 0.78 + scaleMult * 0.16));
    const startPos = casterPos.clone().add(new THREE.Vector3(0, Math.min(6.0, casterHeight * 0.56 + 1.2) + chargeRatio * 0.35, 0));

    starRig.group.position.copy(startPos);
    starRig.group.scale.setScalar(baseRadius);
    this.root.add(starRig.group);

    const toTgt = targetPos.clone().sub(startPos);
    const flightSec = Math.max(0.65, Math.min(1.25, toTgt.length() / Math.max(28, skill.projectileSpeed || 40)));
    const vel = toTgt.divideScalar(flightSec);
    vel.y += 8.8;

    this.overheads.push({
      owner, skill, chargeRatio, scaleMult, pos: startPos, vel, baseRadius,
      phase: 'fly', phaseAge: 0, elapsed: 0, starRig, vortexTick: 0, disposables, trailAccum: 0,
    });
  }

  public step(
    dt: number, player: MonsterEntity, enemy: MonsterEntity,
    onHit: (ev: SustainedHitEvent) => void, cameraPos?: THREE.Vector3,
  ): void {
    this.stepCataclysms(dt, player, enemy, onHit, cameraPos);
    this.stepOverheads(dt, player, enemy, onHit, cameraPos);
  }

  private stepCataclysms(dt: number, player: MonsterEntity, enemy: MonsterEntity, onHit: (ev: SustainedHitEvent) => void, cameraPos?: THREE.Vector3): void {
    for (let i = this.cataclysms.length - 1; i >= 0; i--) {
      const c = this.cataclysms[i];
      if (c.delay > 0) {
        c.delay -= dt;
        updateLayeredSeal(c.groundSeal, dt, 0.9, c.chargeRatio, (c.isEscort ? 8 : 16) + c.chargeRatio * 6);
        if (c.stormCloud) c.stormCloud.uSheetFlash.value = 0.85;
        continue;
      }
      if (!c.launched) { c.launched = true; c.actor.visible = true; }

      const target = c.owner === 'player' ? enemy : player;
      if (!c.impacted) {
        // Gentle gravitational acceleration on Fire Meteor & Dark Eclipse Moon as they loom closer to impact!
        if (c.skill.element !== 'Thunder') {
          c.vel.multiplyScalar(1 + dt * 0.22);
        }
        c.pos.addScaledVector(c.vel, dt);
        c.actor.position.copy(c.pos);
        if (c.eclipseRig) {
          updateDarkEclipseMoonRig(c.eclipseRig, dt, cameraPos);
        } else if (c.skill.element !== 'Thunder') {
          c.actor.lookAt(this.tmpAhead.copy(c.pos).add(c.vel));
          c.actor.children[0].rotation.z += dt * 2.2;
        }
        updateLayeredSeal(c.groundSeal, dt, 1.0, c.chargeRatio, (c.isEscort ? 9 : 18) + c.chargeRatio * 8);
        if (c.stormCloud) c.stormCloud.uSheetFlash.value = Math.max(0.2, c.stormCloud.uSheetFlash.value - dt * 1.4);

        c.trailAccum += dt;
        if (c.trailAccum >= 0.025) {
          c.trailAccum = 0;
          this.particles.emitProjectileTrail(c.pos, c.vel, c.skill.element, true);
          this.particles.emitDemolitionDust(c.pos, c.skill.element, c.isEscort ? 2 : 5);
          this.spellLights.trackProjectile(c.pos, c.skill.element);
          if (c.skill.element === 'Thunder' || c.skill.element === 'Dark') {
            const arcHex = c.skill.element === 'Thunder' ? '#38bdf8' : '#e879f9';
            this.particles.emitLightningArc(c.pos.clone().add(new THREE.Vector3(0, 14, 0)), c.pos, arcHex, 0.24, 0.24);
          }
        }

        if (c.pos.y <= (c.skill.element === 'Thunder' ? 4.8 : 2.2)) {
          c.impacted = true;
          c.pos.y = c.skill.element === 'Thunder' ? 4.8 : 1.0;
          c.actor.position.copy(c.pos);
          this.onSkyFlash?.(c.isEscort ? 0.6 : 1.25);
          if (c.stormCloud) c.stormCloud.uSheetFlash.value = 1.6;
          const blastScale = (c.isEscort ? 12 : 26) * (0.8 + c.chargeRatio * 0.55);
          if (c.skill.element === 'Dark') this.effects.spawnImplosionRing(c.pos, 'Dark', 26, 0.42);
          if (c.isEscort) this.effects.spawnImpactBurst(c.pos, c.skill.element, blastScale);
          else this.effects.spawnSupernovaDome(c.pos, c.skill.element, blastScale);

          // Pyroclastic volcanic ring / plasma floor lightning web on landing!
          if (!c.isEscort) {
            this.particles.emitDemolitionDust(c.pos, c.skill.element, 24);
            if (c.skill.element === 'Thunder') {
              for (let k = 0; k < 8; k++) {
                const a = (k / 8) * Math.PI * 2;
                const floorEnd = new THREE.Vector3(c.pos.x + Math.cos(a) * 24, 0.5, c.pos.z + Math.sin(a) * 24);
                this.particles.emitLightningArc(new THREE.Vector3(c.pos.x, 0.8, c.pos.z), floorEnd, '#7dd3fc', 0.55);
              }
            }
          }

          const rad = (c.isEscort ? 13 : 24) * (1 + c.chargeRatio * 0.75);
          const hitMonster = target.root.position.distanceTo(c.pos) < rad + 4;
          onHit({
            owner: c.owner, skill: c.skill, pos: c.pos.clone(), dir: c.vel.clone().normalize(),
            radius: rad, damageMult: (1 + c.chargeRatio) * (c.isEscort ? 0.35 : 1.15),
            scaleMult: c.scaleMult, isCataclysm: !c.isEscort, hitMonster,
          });
          if (c.skill.element !== 'Thunder') c.actor.visible = false;
        }
      } else {
        c.lingerAge += dt;
        const maxLinger = c.skill.element === 'Thunder' ? 1.35 : 0.45;
        const fade = Math.max(0, 1 - c.lingerAge / maxLinger);
        updateLayeredSeal(c.groundSeal, dt, fade, c.chargeRatio, 18 * fade);
        if (c.stormCloud) {
          c.stormCloud.uOpacity.value = fade;
          c.stormCloud.uSheetFlash.value = Math.max(0, c.stormCloud.uSheetFlash.value - dt * 2.5);
        }
        if (c.skill.element === 'Thunder' && Math.random() < 0.32) {
          const tip = c.pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 20, 2 + Math.random() * 12, (Math.random() - 0.5) * 20));
          this.particles.emitLightningArc(c.pos, tip, '#38bdf8', 0.26);
        }
        if (c.lingerAge >= maxLinger) {
          this.root.remove(c.actor, c.groundSeal.group);
          if (c.stormCloud) this.root.remove(c.stormCloud.group);
          for (const m of c.disposables) m.dispose();
          this.cataclysms.splice(i, 1);
        }
      }
    }
  }

  private stepOverheads(
    dt: number, player: MonsterEntity, enemy: MonsterEntity,
    onHit: (ev: SustainedHitEvent) => void, cameraPos?: THREE.Vector3,
  ): void {
    for (let i = this.overheads.length - 1; i >= 0; i--) {
      const ov = this.overheads[i];
      ov.elapsed += dt;
      const target = ov.owner === 'player' ? enemy : player;
      if (ov.starRig) updatePhotorealisticStarRig(ov.starRig, dt, ov.chargeRatio, cameraPos);
      if (ov.singularityRig) {
        const vFactor = ov.phase === 'vortex' ? 1.0 : ov.phase === 'detonate' ? 1.6 : 0.35;
        updateDarkSingularityRig(ov.singularityRig, dt, ov.elapsed, ov.chargeRatio, vFactor, cameraPos);
      }

      if (ov.phase === 'fly') {
        if (ov.dragonRig) {
          const desired = target.root.position.clone().sub(ov.pos).normalize().multiplyScalar(ov.vel.length());
          ov.vel.lerp(desired, Math.min(1, dt * 4.5));
          ov.pos.addScaledVector(ov.vel, dt);
          updateDragonDive(ov.dragonRig, ov.pos, ov.vel.clone().normalize(), ov.elapsed, ov.chargeRatio);
        } else if (ov.singularityRig) {
          const aimPt = new THREE.Vector3(target.root.position.x, Math.max(7.2, target.root.position.y + 3.2), target.root.position.z);
          const desired = aimPt.clone().sub(ov.pos).normalize().multiplyScalar(ov.vel.length());
          ov.vel.lerp(desired, Math.min(1, dt * 3.8));
          ov.pos.addScaledVector(ov.vel, dt);
          ov.singularityRig.group.position.copy(ov.pos);
        } else if (ov.starRig) {
          ov.vel.y -= 17.5 * dt;
          ov.pos.addScaledVector(ov.vel, dt);
          ov.starRig.group.position.copy(ov.pos);
        }

        ov.trailAccum += dt;
        if (ov.trailAccum >= 0.03) {
          ov.trailAccum = 0;
          this.particles.emitProjectileTrail(ov.pos, ov.vel, ov.skill.element, true);
          this.spellLights.trackProjectile(ov.pos, ov.skill.element);
          if (ov.dragonRig) {
            const ground = new THREE.Vector3(ov.pos.x + (Math.random() - 0.5) * 18, 0.5, ov.pos.z + (Math.random() - 0.5) * 18);
            this.particles.emitLightningArc(ov.pos, ground, '#38bdf8', 0.28, 0.26);
            const midSeg = ov.dragonRig.segments[Math.min(8, ov.dragonRig.segments.length - 1)].position;
            this.particles.emitLightningArc(ov.pos, midSeg.clone().add(new THREE.Vector3((Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6)), '#f0f9ff', 0.2, 0.2);
          } else if (ov.singularityRig) {
            const riftPt = ov.pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 18, (Math.random() - 0.5) * 12, (Math.random() - 0.5) * 18));
            this.particles.emitLightningArc(riftPt, ov.pos, '#d946ef', 0.24, 0.22);
          }
        }

        const arriveDist = ov.singularityRig ? 6.5 : ov.baseRadius + 4.5;
        if (ov.pos.distanceTo(target.root.position) < arriveDist || ov.pos.y <= (ov.dragonRig ? 2.2 : ov.baseRadius * 0.65 + 0.8)) {
          if (ov.singularityRig) {
            ov.phase = 'vortex'; ov.phaseAge = 0; ov.vortexTick = 0.28;
            this.effects.spawnImplosionRing(ov.pos, 'Dark', 24 + ov.chargeRatio * 10, 0.5);
          } else {
            ov.phase = 'detonate'; ov.phaseAge = 0;
            this.effects.spawnShockRing(ov.pos, ov.skill.element, ov.baseRadius * 3.8, 0.35);
            if (ov.dragonRig) this.onSkyFlash?.(1.1);
          }
        }
      } else if (ov.phase === 'vortex' && ov.singularityRig) {
        // Active Gargantua Gravity Singularity Pull Phase (1.15s): sucks enemy & rubble inward with implosion pulses!
        ov.phaseAge += dt;
        const vDur = 1.1 + ov.chargeRatio * 0.35;
        const vt = Math.min(1, ov.phaseAge / vDur);
        const swell = ov.baseRadius * (1.0 + Math.sin(vt * Math.PI) * 0.38);
        ov.singularityRig.group.scale.setScalar(swell);

        ov.trailAccum += dt;
        if (ov.trailAccum >= 0.055) {
          ov.trailAccum = 0;
          const rimPt = ov.pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 32, (Math.random() - 0.4) * 16, (Math.random() - 0.5) * 32));
          this.particles.emitLightningArc(rimPt, ov.pos, Math.random() < 0.5 ? '#c084fc' : '#f5d0fe', 0.26, 0.22);
          this.particles.emitProjectileTrail(rimPt, ov.pos.clone().sub(rimPt).multiplyScalar(3.4), 'Dark', true);
          this.spellLights.trackProjectile(ov.pos, 'Dark');
        }

        ov.vortexTick += dt;
        if (ov.vortexTick >= 0.34) {
          ov.vortexTick = 0;
          this.effects.spawnImplosionRing(ov.pos, 'Dark', 26 + ov.chargeRatio * 10, 0.42);
          const pullRad = 26 * (1 + ov.chargeRatio * 0.6);
          const hitMonster = target.root.position.distanceTo(ov.pos) < pullRad + 5;
          onHit({
            owner: ov.owner, skill: ov.skill, pos: ov.pos.clone(), dir: new THREE.Vector3(0, 1, 0),
            radius: pullRad, damageMult: (1 + ov.chargeRatio) * 0.24, scaleMult: ov.scaleMult * 0.7, hitMonster,
          });
        }

        if (vt >= 1) {
          ov.phase = 'detonate'; ov.phaseAge = 0;
          this.effects.spawnImplosionRing(ov.pos, 'Dark', 20, 0.22);
        }
      } else {
        ov.phaseAge += dt;
        const dur = ov.dragonRig ? 0.16 : ov.singularityRig ? 0.22 : 0.26;
        const t = Math.min(1, ov.phaseAge / dur);
        if (ov.starRig) {
          const s = ov.skill.element === 'Fire' ? ov.baseRadius * (1 + t * 0.9) : ov.baseRadius * (1 - t * 0.62);
          ov.starRig.group.scale.setScalar(Math.max(0.5, s));
        } else if (ov.singularityRig) {
          // Violent gravitational collapse down to a blinding pinpoint right before detonation!
          ov.singularityRig.group.scale.setScalar(Math.max(0.18, ov.baseRadius * (1.1 - t * 0.92)));
        }

        if (t >= 1) {
          this.onSkyFlash?.(1.4);
          const megaScale = Math.min(34, (23 + ov.chargeRatio * 12) * Math.min(1.4, 0.72 + ov.scaleMult * 0.25));
          this.effects.spawnSupernovaDome(ov.pos, ov.skill.element, megaScale);
          const rad = 28 * (1 + ov.chargeRatio * 0.8);
          const hitMonster = target.root.position.distanceTo(ov.pos) < rad + 6;
          onHit({
            owner: ov.owner, skill: ov.skill, pos: ov.pos.clone(), dir: ov.vel.clone().normalize(),
            radius: rad, damageMult: (1 + ov.chargeRatio) * 1.25, scaleMult: ov.scaleMult * 1.2, isCataclysm: true, hitMonster,
          });
          if (ov.starRig) this.root.remove(ov.starRig.group);
          if (ov.dragonRig) this.root.remove(ov.dragonRig.group);
          if (ov.singularityRig) this.root.remove(ov.singularityRig.group);
          for (const m of ov.disposables) m.dispose();
          this.overheads.splice(i, 1);
        }
      }
    }
  }

  public clearAll(): void {
    for (const c of this.cataclysms) {
      this.root.remove(c.actor, c.groundSeal.group);
      if (c.stormCloud) this.root.remove(c.stormCloud.group);
      for (const m of c.disposables) m.dispose();
    }
    for (const o of this.overheads) {
      if (o.starRig) this.root.remove(o.starRig.group);
      if (o.dragonRig) this.root.remove(o.dragonRig.group);
      if (o.singularityRig) this.root.remove(o.singularityRig.group);
      for (const m of o.disposables) m.dispose();
    }
    this.cataclysms.length = 0;
    this.overheads.length = 0;
  }
}
