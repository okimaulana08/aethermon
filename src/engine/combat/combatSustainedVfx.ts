import * as THREE from 'three/webgpu';
import type { SkillDefinition, TowerObstacle } from '../../types/combat';
import type { MonsterEntity } from '../MonsterEntity';
import type { SpellLightingRig } from '../vfx/SpellLightingRig';
import type { VfxParticleEngine } from '../vfx/VfxParticleEngine';
import { getTerrainHeight } from '../terrainField';
import { createVoidRiftColumnMaterial } from '../vfx/darkVoidShaders';
import { createPlasmaBeamMaterial } from '../vfx/vfxShaders';
import { findRayImpactDistance } from './arenaTowers';
import { CombatCataclysmVfx, type SustainedHitEvent } from './combatCataclysmVfx';
import { buildBranchingLightningRig, buildCumulonimbusRig, buildFlaredFirePillarRig, type FlaredPillarRig, type StormCloudRig } from './celestialRigs';
import { BEAM_HEX, type CombatTransientEffects } from './combatVfxEffects';
import { buildDarkOblivionPillarRig, type DarkOblivionPillarRig } from './darkVoidRigs';
import { buildDarkLaserBubbles, buildThunderLaserCoils, emitLaserShaftVfx, updateDarkLaserBubbles, updateThunderLaserCoils, type DarkBubbleRig, type ThunderHelixRig } from './laserElementRigs';
import { buildLayeredSeal, type LayeredSealNode, updateLayeredSeal } from './magicSealRig';
import { buildTornadoVortexRig, updateTornadoVortexRig, type TornadoVortexRig } from './tornadoVortexRig';

export type { SustainedHitEvent };

interface ActiveLaser {
  owner: 'player' | 'enemy'; skill: SkillDefinition; chargeRatio: number; scaleMult: number; aimDir: THREE.Vector3;
  group: THREE.Group; sheathFade: THREE.UniformNode<'float'>; coreFade?: THREE.UniformNode<'float'>; coreMat: THREE.MeshBasicNodeMaterial;
  rings: THREE.Mesh[]; thunderCoils?: ThunderHelixRig; darkBubbles?: DarkBubbleRig;
  disposables: THREE.Material[]; disposableGeos: THREE.BufferGeometry[];
  age: number; duration: number; tickAccum: number; arcAccum: number;
}
interface ActiveTornado {
  owner: 'player' | 'enemy'; skill: SkillDefinition; chargeRatio: number; scaleMult: number; pos: THREE.Vector3;
  rig: TornadoVortexRig; disposables: THREE.Material[];
  age: number; duration: number; tickAccum: number; fxAccum: number;
}
interface ActiveSkyPillar {
  owner: 'player' | 'enemy'; skill: SkillDefinition; chargeRatio: number; scaleMult: number; pos: THREE.Vector3;
  delay: number; fired: boolean; group: THREE.Group; skySeal: LayeredSealNode; groundSeal: LayeredSealNode;
  flaredRig?: FlaredPillarRig; darkRig?: DarkOblivionPillarRig; stormCloud?: StormCloudRig;
  boltGroup?: THREE.Group; boltOpacity?: THREE.UniformNode<'float'>;
  disposables: THREE.Material[]; disposableGeos: THREE.BufferGeometry[];
  age: number; duration: number; tickAccum: number;
}

const CYL_GEO = new THREE.CylinderGeometry(1, 1, 1, 18, 1, true);
const RING_GEO = new THREE.TorusGeometry(1.0, 0.08, 10, 36);

/** Manages sustained 3D Elemental Spells (Skills 3-5) and delegates Skills 6-7 to CombatCataclysmVfx. */
export class CombatSustainedVfx {
  private readonly lasers: ActiveLaser[] = [];
  private readonly tornadoes: ActiveTornado[] = [];
  private readonly pillars: ActiveSkyPillar[] = [];
  private readonly cataclysmVfx: CombatCataclysmVfx;
  private readonly root: THREE.Group;
  private readonly particles: VfxParticleEngine;
  private readonly spellLights: SpellLightingRig;
  private readonly effects: CombatTransientEffects;
  private readonly onSkyFlash?: (strength: number) => void;
  private readonly tmpUp = new THREE.Vector3(0, 1, 0);
  private readonly tmpSocket = new THREE.Vector3();
  private readonly tmpMid = new THREE.Vector3();
  private readonly tmpDir = new THREE.Vector3();

  constructor(
    root: THREE.Group, particles: VfxParticleEngine, spellLights: SpellLightingRig,
    effects: CombatTransientEffects, onSkyFlash?: (strength: number) => void,
  ) {
    this.root = root; this.particles = particles; this.spellLights = spellLights;
    this.effects = effects; this.onSkyFlash = onSkyFlash;
    this.cataclysmVfx = new CombatCataclysmVfx(root, particles, spellLights, effects, onSkyFlash);
  }

  public spawnSustainedLaser(
    owner: 'player' | 'enemy', skill: SkillDefinition, origin: THREE.Vector3, aimDir: THREE.Vector3, chargeRatio: number, scaleMult: number,
  ): void {
    const el = skill.element;
    const [coreHex, haloHex] = BEAM_HEX[el];
    const disposables: THREE.Material[] = [];
    const disposableGeos: THREE.BufferGeometry[] = [];
    const sheath = createPlasmaBeamMaterial(el);
    const darkCore = el === 'Dark' ? createVoidRiftColumnMaterial() : null;
    const coreMat = darkCore?.material ?? new THREE.MeshBasicNodeMaterial({
      color: new THREE.Color(coreHex).multiplyScalar(2.7),
      transparent: true, opacity: 0.96, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    disposables.push(sheath.material, coreMat);
    const group = new THREE.Group();
    const sheathMesh = new THREE.Mesh(CYL_GEO, sheath.material); sheathMesh.renderOrder = 6;
    const coreMesh = new THREE.Mesh(CYL_GEO, coreMat); coreMesh.renderOrder = 7;
    group.add(sheathMesh, coreMesh);

    const rings: THREE.Mesh[] = [];
    let thunderCoils: ThunderHelixRig | undefined;
    let darkBubbles: DarkBubbleRig | undefined;
    if (el === 'Thunder') { thunderCoils = buildThunderLaserCoils(disposables, disposableGeos); group.add(...thunderCoils.coils); }
    else if (el === 'Dark') { darkBubbles = buildDarkLaserBubbles(chargeRatio, disposables); group.add(...darkBubbles.bubbles.map((b) => b.mesh)); }
    else {
      const ringMat = new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(haloHex).multiplyScalar(2.2), transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      disposables.push(ringMat);
      for (let i = 0; i < Math.round(3 + chargeRatio * 3); i++) { const rm = new THREE.Mesh(RING_GEO, ringMat); rm.rotation.x = Math.PI / 2; rm.renderOrder = 7; group.add(rm); rings.push(rm); }
    }
    group.position.copy(origin); this.root.add(group);
    this.lasers.push({
      owner, skill, chargeRatio, scaleMult, aimDir: aimDir.clone().normalize(),
      group, sheathFade: sheath.uFade, coreFade: darkCore?.uFade, coreMat, rings, thunderCoils, darkBubbles,
      disposables, disposableGeos, age: 0, duration: (skill.duration ?? 1.4) * (1 + chargeRatio * 0.45), tickAccum: 0.25, arcAccum: 0,
    });
  }

  public spawnTornado(
    owner: 'player' | 'enemy', skill: SkillDefinition, groundPos: THREE.Vector3, chargeRatio: number, scaleMult: number,
  ): void {
    const disposables: THREE.Material[] = [];
    const height = Math.min(48, (26 + chargeRatio * 15) * Math.min(1.4, 0.74 + scaleMult * 0.25));
    const width = Math.min(2.35, (0.9 + chargeRatio * 0.72) * Math.min(1.38, 0.78 + scaleMult * 0.24));

    const rig = buildTornadoVortexRig(skill.element, skill.grade, height, width, disposables);
    const gy = getTerrainHeight(groundPos.x, groundPos.z);
    rig.group.position.set(groundPos.x, gy, groundPos.z);
    this.root.add(rig.group);

    this.tornadoes.push({
      owner, skill, chargeRatio, scaleMult, pos: new THREE.Vector3(groundPos.x, gy, groundPos.z),
      rig, disposables, age: 0, duration: (skill.duration ?? 3.6) * (1 + chargeRatio * 0.45), tickAccum: 0.35, fxAccum: 0,
    });
  }

  public spawnSkyPillars(
    owner: 'player' | 'enemy', skill: SkillDefinition, targetGroundPos: THREE.Vector3, chargeRatio: number, scaleMult: number,
  ): void {
    const el = skill.element;
    const isThunder = el === 'Thunder';
    const strikes = isThunder
      ? Math.max(1, Math.min(5, Math.round(1 + chargeRatio * 4)))
      : chargeRatio >= 0.45 ? (chargeRatio >= 0.82 ? 3 : 2) : 1;

    for (let i = 0; i < strikes; i++) {
      const offset = i === 0
        ? new THREE.Vector3(0, 0, 0)
        : new THREE.Vector3(Math.cos((i / strikes) * Math.PI * 2 + 0.5) * (6 + chargeRatio * 5), 0, Math.sin((i / strikes) * Math.PI * 2 + 0.5) * (6 + chargeRatio * 5));
      const pos = new THREE.Vector3(targetGroundPos.x + offset.x, 0, targetGroundPos.z + offset.z);
      const disposables: THREE.Material[] = [];
      const disposableGeos: THREE.BufferGeometry[] = [];
      const group = new THREE.Group();

      const skySeal = buildLayeredSeal(el, skill.grade, disposables, i === 0);
      skySeal.group.rotation.x = Math.PI / 2; skySeal.group.position.set(0, 48, 0);
      const groundSeal = buildLayeredSeal(el, skill.grade, disposables, false);
      groundSeal.group.rotation.x = -Math.PI / 2; groundSeal.group.position.set(0, 0.32, 0);
      group.add(skySeal.group, groundSeal.group);

      let flaredRig: FlaredPillarRig | undefined;
      let darkRig: DarkOblivionPillarRig | undefined;
      let stormCloud: StormCloudRig | undefined;
      let boltGroup: THREE.Group | undefined;
      let boltOpacity: THREE.UniformNode<'float'> | undefined;
      const radScale = Math.min(2.4, (0.78 + scaleMult * 0.34) * (i === 0 ? 1 : 0.72));

      if (isThunder) {
        stormCloud = buildCumulonimbusRig(disposables);
        stormCloud.group.position.set(0, 49.5, 0); stormCloud.group.scale.setScalar(1.35 + chargeRatio * 0.65);
        group.add(stormCloud.group);
        const boltRig = buildBranchingLightningRig(new THREE.Vector3(0, 48, 0), new THREE.Vector3(0, 0.4, 0), radScale * 1.15, disposables, disposableGeos);
        boltRig.group.visible = false; group.add(boltRig.group);
        boltGroup = boltRig.group; boltOpacity = boltRig.uOpacity;
      } else if (el === 'Dark') {
        darkRig = buildDarkOblivionPillarRig(disposables);
        darkRig.group.scale.set(radScale, 1, radScale); darkRig.group.visible = false;
        group.add(darkRig.group);
      } else {
        flaredRig = buildFlaredFirePillarRig(el, disposables);
        flaredRig.group.scale.set(radScale, 1, radScale); flaredRig.group.visible = false;
        group.add(flaredRig.group);
      }

      group.position.copy(pos); this.root.add(group);
      this.pillars.push({
        owner, skill, chargeRatio, scaleMult: i === 0 ? scaleMult : scaleMult * 0.72, pos,
        delay: i * (isThunder ? 0.22 : 0.16), fired: false, group, skySeal, groundSeal,
        flaredRig, darkRig, stormCloud, boltGroup, boltOpacity, disposables, disposableGeos,
        age: 0, duration: isThunder ? 0.95 : (skill.duration ?? 2.1) * (1 + chargeRatio * 0.35), tickAccum: 0.4,
      });
    }
  }

  public spawnCataclysm(owner: 'player' | 'enemy', skill: SkillDefinition, casterPos: THREE.Vector3, targetGroundPos: THREE.Vector3, chargeRatio: number, scaleMult: number): void {
    this.cataclysmVfx.spawnCataclysm(owner, skill, casterPos, targetGroundPos, chargeRatio, scaleMult);
  }

  public spawnOverheadFinisher(owner: 'player' | 'enemy', skill: SkillDefinition, casterPos: THREE.Vector3, casterHeight: number, targetPos: THREE.Vector3, chargeRatio: number, scaleMult: number): void {
    this.cataclysmVfx.spawnOverheadFinisher(owner, skill, casterPos, casterHeight, targetPos, chargeRatio, scaleMult);
  }

  public step(dt: number, player: MonsterEntity, enemy: MonsterEntity, towers: TowerObstacle[], onHit: (ev: SustainedHitEvent) => void, cameraPos?: THREE.Vector3): void {
    this.stepLasers(dt, player, enemy, towers, onHit);
    this.stepTornadoes(dt, player, enemy, onHit, cameraPos);
    this.stepPillars(dt, player, enemy, onHit);
    this.cataclysmVfx.step(dt, player, enemy, onHit, cameraPos);
  }

  private stepLasers(dt: number, player: MonsterEntity, enemy: MonsterEntity, towers: TowerObstacle[], onHit: (ev: SustainedHitEvent) => void): void {
    for (let i = this.lasers.length - 1; i >= 0; i--) {
      const l = this.lasers[i];
      l.age += dt;
      const t = Math.min(1, l.age / l.duration);
      const caster = l.owner === 'player' ? player : enemy;
      const target = l.owner === 'player' ? enemy : player;
      const origin = caster.getSocketWorldPosition(l.skill.socket, this.tmpSocket).addScaledVector(l.aimDir, 2.2);
      const dist = findRayImpactDistance(origin.x, origin.z, l.aimDir.x, l.aimDir.z, 68, towers);
      const impact = origin.clone().addScaledVector(l.aimDir, dist);

      const env = t < 0.12 ? t / 0.12 : t > 0.78 ? (1 - t) / 0.22 : 1;
      const radius = Math.min(4.2, (0.78 + l.chargeRatio * 1.45) * Math.min(1.5, 0.7 + l.scaleMult * 0.35)) * (0.45 + 0.55 * env);

      this.tmpMid.copy(origin).add(impact).multiplyScalar(0.5);
      l.group.position.copy(this.tmpMid);
      l.group.quaternion.setFromUnitVectors(this.tmpUp, l.aimDir);
      l.group.children[0].scale.set(radius, dist, radius);
      l.group.children[1].scale.set(radius * (l.coreFade ? 0.62 : 0.42), dist, radius * (l.coreFade ? 0.62 : 0.42));
      l.sheathFade.value = env;
      if (l.coreFade) l.coreFade.value = env;
      else l.coreMat.opacity = env * 0.96;

      if (l.thunderCoils) updateThunderLaserCoils(l.thunderCoils, dt, l.age, radius, dist, env);
      else if (l.darkBubbles) updateDarkLaserBubbles(l.darkBubbles, l.age, radius, dist, env);
      else for (let r = 0; r < l.rings.length; r++) {
        const frac = ((r / l.rings.length) + l.age * 1.1) % 1;
        l.rings[r].position.set(0, -dist * 0.5 + frac * dist, 0);
        l.rings[r].scale.setScalar(radius * (1.35 + Math.sin(frac * Math.PI) * 0.55));
        l.rings[r].rotation.z += dt * 7;
      }

      l.arcAccum += dt;
      if (l.arcAccum >= (l.skill.element === 'Thunder' ? 0.048 : l.skill.element === 'Dark' ? 0.05 : 0.085)) {
        l.arcAccum = 0;
        emitLaserShaftVfx(this.particles, l.skill.element, origin, l.aimDir, impact, dist, radius);
        this.particles.emitExplosion(impact, l.skill.element, Math.min(1.4, 0.42 * l.scaleMult));
        this.spellLights.trackProjectile(impact, l.skill.element);
      }

      l.tickAccum += dt;
      if (l.tickAccum >= 0.34) {
        l.tickAccum = 0;
        const toTgt = this.tmpDir.subVectors(target.root.position, origin);
        const along = toTgt.dot(l.aimDir);
        const perp = Math.sqrt(Math.max(0, toTgt.lengthSq() - along * along));
        const hitMonster = along > -2 && along < dist + 4 && perp < radius + 4.8;
        onHit({
          owner: l.owner, skill: l.skill, pos: hitMonster ? target.root.position.clone() : impact,
          dir: l.aimDir.clone(), radius: radius * 2.8, damageMult: (1 + l.chargeRatio) * 0.38, scaleMult: l.scaleMult, hitMonster,
        });
      }

      if (t >= 1) {
        this.root.remove(l.group);
        for (const m of l.disposables) m.dispose();
        for (const g of l.disposableGeos) g.dispose();
        this.lasers.splice(i, 1);
      }
    }
  }

  private stepTornadoes(
    dt: number,
    player: MonsterEntity,
    enemy: MonsterEntity,
    onHit: (ev: SustainedHitEvent) => void,
    cameraPos?: THREE.Vector3,
  ): void {
    for (let i = this.tornadoes.length - 1; i >= 0; i--) {
      const tor = this.tornadoes[i];
      tor.age += dt;
      const t = Math.min(1, tor.age / tor.duration);
      const fade = t < 0.12 ? t / 0.12 : t > 0.8 ? (1 - t) / 0.2 : 1;
      const target = tor.owner === 'player' ? enemy : player;

      const dx = target.root.position.x - tor.pos.x;
      const dz = target.root.position.z - tor.pos.z;
      const d = Math.hypot(dx, dz);
      if (d > 2.0) {
        const spd = 7.5 + tor.chargeRatio * 3.5;
        tor.pos.x += (dx / d) * spd * dt;
        tor.pos.z += (dz / d) * spd * dt;
      }
      tor.pos.y = getTerrainHeight(tor.pos.x, tor.pos.z);
      tor.rig.group.position.copy(tor.pos);
      updateTornadoVortexRig(tor.rig, dt, tor.age, fade, tor.chargeRatio, cameraPos);

      tor.fxAccum += dt;
      if (tor.fxAccum >= (tor.skill.element === 'Fire' ? 0.11 : 0.085)) {
        tor.fxAccum = 0;
        const ang = Math.random() * Math.PI * 2;
        const swirlR = (3.4 + Math.random() * 4.2) * tor.rig.width;
        const p = tor.pos.clone().add(new THREE.Vector3(Math.cos(ang) * swirlR, 1.4 + Math.random() * (tor.rig.height * 0.55), Math.sin(ang) * swirlR));
        this.particles.emitProjectileTrail(p, new THREE.Vector3(-Math.sin(ang) * 16, 20, Math.cos(ang) * 16), tor.skill.element, true);
        if (tor.skill.element === 'Thunder' || tor.skill.element === 'Dark') {
          const [cHex, hHex] = BEAM_HEX[tor.skill.element];
          const top = tor.pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 12, tor.rig.height * 0.9, (Math.random() - 0.5) * 12));
          const ground = tor.pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 13, 0.7, (Math.random() - 0.5) * 13));
          this.particles.emitLightningArc(top, p, hHex, 0.26, 0.25);
          this.particles.emitLightningArc(p, ground, cHex, 0.22, 0.2);
        }
      }

      tor.tickAccum += dt;
      if (tor.tickAccum >= 0.52) {
        tor.tickAccum = 0;
        const rad = (10 + tor.chargeRatio * 8) * Math.min(1.5, 0.75 + tor.scaleMult * 0.25);
        const hitMonster = Math.hypot(target.root.position.x - tor.pos.x, target.root.position.z - tor.pos.z) < rad + 3.2;
        onHit({
          owner: tor.owner, skill: tor.skill, pos: tor.pos.clone().add(new THREE.Vector3(0, 6, 0)),
          dir: new THREE.Vector3(0, 1, 0), radius: rad, damageMult: (1 + tor.chargeRatio) * 0.34, scaleMult: tor.scaleMult * 0.8, hitMonster,
        });
      }

      if (t >= 1) {
        this.root.remove(tor.rig.group);
        for (const m of tor.disposables) m.dispose();
        this.tornadoes.splice(i, 1);
      }
    }
  }

  private stepPillars(dt: number, player: MonsterEntity, enemy: MonsterEntity, onHit: (ev: SustainedHitEvent) => void): void {
    for (let i = this.pillars.length - 1; i >= 0; i--) {
      const p = this.pillars[i];
      if (p.delay > 0) {
        p.delay -= dt;
        updateLayeredSeal(p.skySeal, dt, 0.85, p.chargeRatio, 12 + p.chargeRatio * 5);
        updateLayeredSeal(p.groundSeal, dt, 0.85, p.chargeRatio, 10 + p.chargeRatio * 5);
        if (p.stormCloud) p.stormCloud.uSheetFlash.value = 0.75 + Math.random() * 0.65;
        continue;
      }

      const target = p.owner === 'player' ? enemy : player;
      if (!p.fired) {
        p.fired = true;
        if (p.flaredRig) p.flaredRig.group.visible = true;
        if (p.darkRig) p.darkRig.group.visible = true;
        if (p.boltGroup) p.boltGroup.visible = true;
        if (p.stormCloud) p.stormCloud.uSheetFlash.value = 1.9;
        this.effects.spawnImpactBurst(p.pos.clone().add(new THREE.Vector3(0, 1.5, 0)), p.skill.element, Math.min(20, 8.5 * p.scaleMult));
        if (p.skill.element === 'Dark') this.effects.spawnImplosionRing(p.pos, 'Dark', 20 + p.chargeRatio * 10, 0.6);
        else this.effects.spawnShockRing(p.pos, p.skill.element, 16 + p.chargeRatio * 12, 0.72);
        this.particles.emitDemolitionDust(p.pos, p.skill.element, 16);
        if (p.skill.element === 'Thunder' || p.skill.element === 'Dark') {
          this.onSkyFlash?.(p.skill.element === 'Thunder' ? 1.1 : 0.75);
          const arcHex = p.skill.element === 'Thunder' ? '#7dd3fc' : '#e879f9';
          for (let b = 0; b < 6; b++) {
            const a = (b / 6) * Math.PI * 2;
            const tip = p.pos.clone().add(new THREE.Vector3(Math.cos(a) * 15, 0.7, Math.sin(a) * 15));
            this.particles.emitLightningArc(p.pos.clone().add(new THREE.Vector3(0, 1.2, 0)), tip, arcHex, 0.42, 0.22);
          }
        }
        const hitMonster = Math.hypot(target.root.position.x - p.pos.x, target.root.position.z - p.pos.z) < 10 + p.chargeRatio * 6;
        onHit({
          owner: p.owner, skill: p.skill, pos: p.pos.clone(), dir: new THREE.Vector3(0, -1, 0),
          radius: 14 + p.chargeRatio * 10, damageMult: (1 + p.chargeRatio) * 0.75, scaleMult: p.scaleMult, hitMonster,
        });
      }

      p.age += dt;
      const t = Math.min(1, p.age / p.duration);
      const fade = Math.pow(1 - t, 1.25);
      if (p.flaredRig) {
        p.flaredRig.sheathFade.value = fade; p.flaredRig.coreMat.opacity = fade * 0.94;
        p.flaredRig.group.rotation.y += dt * 3.2; p.flaredRig.basePlume.scale.setScalar(1 + t * 1.45);
        for (const sm of p.flaredRig.spirals) sm.rotation.y += dt * 6.5;
      }
      if (p.darkRig) {
        p.darkRig.portalFade.value = fade; p.darkRig.voidCoreFade.value = fade; p.darkRig.outerSheathFade.value = fade;
        p.darkRig.portalMesh.rotation.y -= dt * 3.4; p.darkRig.craterDisk.rotation.z += dt * 2.2;
        p.darkRig.craterDisk.scale.setScalar(1 + t * 0.65);
        for (let a = 0; a < p.darkRig.astrolabeRings.length; a++) {
          const r = p.darkRig.astrolabeRings[a];
          r.rotation.y += dt * (a % 2 === 0 ? 4.8 : -5.6);
          r.position.y = ((r.position.y - dt * 26) % 48 + 48) % 48;
        }
      }
      if (p.boltOpacity) p.boltOpacity.value = Math.pow(1 - t, 1.8);
      if (p.stormCloud) {
        p.stormCloud.uOpacity.value = Math.min(1, (1 - t) * 1.4);
        p.stormCloud.uSheetFlash.value = Math.max(0, p.stormCloud.uSheetFlash.value - dt * 3.8);
      }
      updateLayeredSeal(p.skySeal, dt, fade, p.chargeRatio, (14 + p.chargeRatio * 6) * (0.6 + 0.4 * fade));
      updateLayeredSeal(p.groundSeal, dt, fade, p.chargeRatio, (13 + p.chargeRatio * 7) * (0.6 + 0.4 * fade));

      p.tickAccum += dt;
      if (p.skill.element !== 'Thunder' && p.tickAccum >= 0.48 && t < 0.75) {
        p.tickAccum = 0;
        const hitMonster = Math.hypot(target.root.position.x - p.pos.x, target.root.position.z - p.pos.z) < 10 + p.chargeRatio * 6;
        onHit({
          owner: p.owner, skill: p.skill, pos: p.pos.clone(), dir: new THREE.Vector3(0, 1, 0),
          radius: 12 + p.chargeRatio * 8, damageMult: (1 + p.chargeRatio) * 0.28, scaleMult: p.scaleMult * 0.6, hitMonster,
        });
      }

      if (t >= 1) {
        this.root.remove(p.group);
        for (const m of p.disposables) m.dispose();
        for (const g of p.disposableGeos) g.dispose();
        this.pillars.splice(i, 1);
      }
    }
  }

  public clearAll(): void {
    for (const l of this.lasers) { this.root.remove(l.group); for (const m of l.disposables) m.dispose(); for (const g of l.disposableGeos) g.dispose(); }
    for (const t of this.tornadoes) { this.root.remove(t.rig.group); for (const m of t.disposables) m.dispose(); }
    for (const p of this.pillars) { this.root.remove(p.group); for (const m of p.disposables) m.dispose(); for (const g of p.disposableGeos) g.dispose(); }
    this.lasers.length = 0; this.tornadoes.length = 0; this.pillars.length = 0;
    this.cataclysmVfx.clearAll();
  }

  public dispose(): void { this.clearAll(); }
}
