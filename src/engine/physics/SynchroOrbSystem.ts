import * as THREE from 'three/webgpu';
import type { ElementType } from '../../types/arena';
import type { ForceFieldDescriptor } from '../../types/physics';
import type { VfxParticleEngine } from '../vfx/VfxParticleEngine';
import {
  createAccretionDiskMaterial,
  createPlasmaBeamMaterial,
  createTornadoFunnelMaterial,
  createVolumetricFireMaterial,
} from '../vfx/vfxShaders';

const MAX_ORBS = 120;

interface OrbRecord {
  active: boolean;
  age: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
}

interface ForceVfxRecord {
  mesh: THREE.Object3D;
  kind: 'beam' | 'tunnel' | 'tornado' | 'vortex';
  origin: THREE.Vector3;
  radius: number;
  element: ElementType;
  age: number;
  duration: number;
  emitAccum: number;
  uFade?: THREE.UniformNode<'float'>;
  disposeFn: () => void;
}

export class SynchroOrbSystem {
  public readonly root = new THREE.Group();

  private readonly particles: VfxParticleEngine | null;
  private readonly orbs: OrbRecord[] = [];
  private readonly orbMesh: THREE.InstancedMesh;
  private readonly orbGeo: THREE.OctahedronGeometry;
  private readonly orbMat: THREE.MeshBasicNodeMaterial;
  private readonly vfxList: ForceVfxRecord[] = [];

  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpScale = new THREE.Vector3();
  private readonly tmpEuler = new THREE.Euler();
  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3(0, 1, 0);

  private orbCursor = 0;
  private synchroEnergy = 0;

  constructor(particles: VfxParticleEngine | null = null) {
    this.particles = particles;
    this.orbGeo = new THREE.OctahedronGeometry(0.4, 0);
    this.orbMat = new THREE.MeshBasicNodeMaterial({
      color: new THREE.Color('#fde047').multiplyScalar(1.75),
    });
    this.orbMesh = new THREE.InstancedMesh(this.orbGeo, this.orbMat, MAX_ORBS);
    this.orbMesh.frustumCulled = false;

    const zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < MAX_ORBS; i++) {
      this.orbs.push({ active: false, age: 0, pos: new THREE.Vector3(), vel: new THREE.Vector3() });
      this.orbMesh.setMatrixAt(i, zeroMat);
    }
    this.orbMesh.instanceMatrix.needsUpdate = true;
    this.root.add(this.orbMesh);
  }

  public getSynchroEnergy(): number {
    return Math.round(this.synchroEnergy);
  }

  public getActiveOrbCount(): number {
    let count = 0;
    for (const o of this.orbs) if (o.active) count++;
    return count;
  }

  public spawnOrbBurst(origin: THREE.Vector3, count = 3): void {
    for (let k = 0; k < count; k++) {
      const slot = this.orbs[this.orbCursor % MAX_ORBS];
      this.orbCursor = (this.orbCursor + 1) % MAX_ORBS;
      const angle = (k / count) * Math.PI * 2 + Math.random() * 0.9;
      const spread = 5.5 + Math.random() * 4.5;
      slot.active = true;
      slot.age = 0;
      slot.pos.copy(origin);
      slot.vel.set(Math.cos(angle) * spread, 9.5 + Math.random() * 5.0, Math.sin(angle) * spread);
    }
  }

  public spawnForceVfx(desc: ForceFieldDescriptor): void {
    const origin = new THREE.Vector3(...desc.origin);
    const dir = new THREE.Vector3(...(desc.direction ?? [0, 0, -1])).normalize();

    if (desc.type === 'DirectionalBeam') {
      // Roaring turbulent dual-sheath TSL Plasma Beam + fiery impact/muzzle smoke
      const group = new THREE.Group();
      const len = 78;
      const innerGeo = new THREE.CylinderGeometry(desc.radius * 0.24, desc.radius * 0.36, len, 14, 1, true);
      innerGeo.translate(0, len / 2, 0);
      const outerGeo = new THREE.CylinderGeometry(desc.radius * 0.56, desc.radius * 0.78, len, 16, 1, true);
      outerGeo.translate(0, len / 2, 0);

      const coreBeam = createPlasmaBeamMaterial(desc.element);
      const outerBeam = createPlasmaBeamMaterial(desc.element);
      const innerMesh = new THREE.Mesh(innerGeo, coreBeam.material);
      const outerMesh = new THREE.Mesh(outerGeo, outerBeam.material);
      outerMesh.rotation.y = 1.2;

      group.add(innerMesh, outerMesh);
      group.position.copy(origin).addScaledVector(dir, 1.5);
      group.quaternion.setFromUnitVectors(this.tmpUp, dir);
      this.root.add(group);

      // Emit sizzling smoke & sparks ONLY along the forward beam impact wake (never on caster)
      for (let s = 1; s <= 4; s++) {
        this.particles?.emitDemolitionDust(origin.clone().addScaledVector(dir, 8 + s * 11), desc.element, 3);
      }

      this.vfxList.push({
        mesh: group,
        kind: 'beam',
        origin,
        radius: desc.radius,
        element: desc.element,
        age: 0,
        duration: 0.58,
        emitAccum: 0,
        uFade: coreBeam.uFade,
        disposeFn: () => {
          innerGeo.dispose();
          outerGeo.dispose();
          coreBeam.material.dispose();
          outerBeam.material.dispose();
        },
      });
    } else if (desc.type === 'TunnelCleave') {
      const len = 26;
      const geo = new THREE.ConeGeometry(desc.radius * 0.72, len, 16, 1, true);
      geo.translate(0, len / 2, 0);
      const beam = createPlasmaBeamMaterial(desc.element);
      const mesh = new THREE.Mesh(geo, beam.material);
      mesh.position.copy(origin).addScaledVector(dir, 1.8);
      mesh.quaternion.setFromUnitVectors(this.tmpUp, dir);
      this.root.add(mesh);
      this.particles?.emitDemolitionDust(origin.clone().addScaledVector(dir, 12), desc.element, 4);

      this.vfxList.push({
        mesh,
        kind: 'tunnel',
        origin,
        radius: desc.radius,
        element: desc.element,
        age: 0,
        duration: 0.38,
        emitAccum: 0,
        uFade: beam.uFade,
        disposeFn: () => {
          geo.dispose();
          beam.material.dispose();
        },
      });
    } else if (desc.type === 'TornadoLift') {
      // Swirling tapered TSL Storm Funnel Cone + inner cyclone core (replaces stiff torus rings!)
      const group = new THREE.Group();
      group.position.set(origin.x, 0.2, origin.z);

      const outerGeo = new THREE.CylinderGeometry(desc.radius * 0.76, 1.9, 28, 22, 8, true);
      outerGeo.translate(0, 14, 0);
      const innerGeo = new THREE.CylinderGeometry(desc.radius * 0.38, 1.0, 26, 16, 6, true);
      innerGeo.translate(0, 13, 0);

      const outerMat = createTornadoFunnelMaterial(desc.element);
      const innerMat = createTornadoFunnelMaterial(desc.element);
      const outerMesh = new THREE.Mesh(outerGeo, outerMat.material);
      const innerMesh = new THREE.Mesh(innerGeo, innerMat.material);
      innerMesh.rotation.y = 1.6;
      group.add(outerMesh, innerMesh);
      this.root.add(group);

      this.vfxList.push({
        mesh: group,
        kind: 'tornado',
        origin: new THREE.Vector3(origin.x, 1.0, origin.z),
        radius: desc.radius,
        element: desc.element,
        age: 0,
        duration: desc.duration ?? 1.85,
        emitAccum: 0,
        uFade: outerMat.uFade,
        disposeFn: () => {
          outerGeo.dispose();
          innerGeo.dispose();
          outerMat.material.dispose();
          innerMat.material.dispose();
        },
      });
    } else if (desc.type === 'VortexPull') {
      // Black Event Horizon + Boiling Void Aura + Swirling TSL Spiral Accretion Disk
      const group = new THREE.Group();
      group.position.copy(origin);

      const coreGeo = new THREE.SphereGeometry(2.3, 20, 16);
      const coreMat = new THREE.MeshBasicNodeMaterial({ color: new THREE.Color('#07020f') });
      const auraGeo = new THREE.IcosahedronGeometry(3.2, 3);
      const aura = createVolumetricFireMaterial('Dark', 0.28);
      const diskGeo = new THREE.PlaneGeometry(16, 16);
      const disk = createAccretionDiskMaterial();

      const diskMesh = new THREE.Mesh(diskGeo, disk.material);
      diskMesh.rotation.x = Math.PI * 0.38;
      group.add(new THREE.Mesh(coreGeo, coreMat), new THREE.Mesh(auraGeo, aura.material), diskMesh);
      this.root.add(group);

      this.particles?.emitExplosion(origin, 'Dark', 0.9);
      this.vfxList.push({
        mesh: group,
        kind: 'vortex',
        origin,
        radius: desc.radius,
        element: 'Dark',
        age: 0,
        duration: desc.duration ?? 1.65,
        emitAccum: 0,
        uFade: disk.uFade,
        disposeFn: () => {
          coreGeo.dispose();
          coreMat.dispose();
          auraGeo.dispose();
          aura.material.dispose();
          diskGeo.dispose();
          disk.material.dispose();
        },
      });
    }
  }

  public update(
    dt: number,
    elapsed: number,
    playerPos: THREE.Vector3,
    onCollected?: (pos: THREE.Vector3, synchroEnergy: number) => void,
  ): void {
    // 1. Update homing Synchro Orbs
    let dirty = false;
    for (let i = 0; i < MAX_ORBS; i++) {
      const o = this.orbs[i];
      if (!o.active) continue;
      dirty = true;
      o.age += dt;

      if (o.age < 0.32) {
        o.vel.y -= 14 * dt;
        o.pos.addScaledVector(o.vel, dt);
      } else {
        this.tmpDir.subVectors(playerPos, o.pos);
        const dist = this.tmpDir.length();
        if (dist < 2.5 || o.age > 8.0) {
          o.active = false;
          this.tmpMat.makeScale(0, 0, 0);
          this.orbMesh.setMatrixAt(i, this.tmpMat);
          if (dist < 2.5) {
            this.synchroEnergy = Math.min(100, this.synchroEnergy + 4);
            onCollected?.(playerPos, Math.round(this.synchroEnergy));
          }
          continue;
        }
        this.tmpDir.divideScalar(dist);
        const pullSpeed = 26 + o.age * 22;
        o.vel.lerp(this.tmpDir.multiplyScalar(pullSpeed), Math.min(1, dt * 8.5));
        o.pos.addScaledVector(o.vel, dt);
      }

      this.tmpEuler.set(elapsed * 3.5 + i, elapsed * 4.2 + i, 0);
      this.tmpQuat.setFromEuler(this.tmpEuler);
      const pulse = 0.88 + Math.sin(elapsed * 9 + i) * 0.22;
      this.tmpScale.setScalar(pulse);
      this.tmpMat.compose(o.pos, this.tmpQuat, this.tmpScale);
      this.orbMesh.setMatrixAt(i, this.tmpMat);
    }
    if (dirty) this.orbMesh.instanceMatrix.needsUpdate = true;

    // 2. Animate active Force Field 3D VFX + continuous live particle emission
    for (let i = this.vfxList.length - 1; i >= 0; i--) {
      const fx = this.vfxList[i];
      fx.age += dt;
      const t = fx.age / fx.duration;
      if (t >= 1) {
        this.root.remove(fx.mesh);
        fx.disposeFn();
        this.vfxList.splice(i, 1);
        continue;
      }

      if (fx.kind === 'beam' || fx.kind === 'tunnel') {
        const shrink = Math.max(0.08, 1 - t * 0.82);
        fx.mesh.scale.set(shrink, 1, shrink);
        if (fx.uFade) fx.uFade.value = 1 - t;
      } else if (fx.kind === 'tornado') {
        fx.mesh.rotation.y += dt * 5.5;
        const fade = t > 0.78 ? (1 - t) / 0.22 : Math.min(1, t / 0.16);
        fx.mesh.scale.set(fade, 0.85 + fade * 0.2, fade);
        if (fx.uFade) fx.uFade.value = fade;
        fx.emitAccum += dt;
        if (fx.emitAccum >= 0.06) {
          fx.emitAccum = 0;
          this.particles?.emitTornadoSwirl(fx.origin, fx.radius, fx.element);
        }
      } else if (fx.kind === 'vortex') {
        fx.mesh.rotation.y += dt * 4.5;
        const grow = 0.75 + Math.sin(t * Math.PI) * 0.65;
        fx.mesh.scale.setScalar(grow);
        if (fx.uFade) fx.uFade.value = Math.sin(t * Math.PI);
        fx.emitAccum += dt;
        if (fx.emitAccum >= 0.045) {
          fx.emitAccum = 0;
          this.particles?.emitVortexPull(fx.origin, fx.radius);
        }
      }
    }
  }

  public clearVfxAndOrbs(): void {
    const zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < MAX_ORBS; i++) {
      this.orbs[i].active = false;
      this.orbMesh.setMatrixAt(i, zeroMat);
    }
    this.orbMesh.instanceMatrix.needsUpdate = true;
    for (const fx of this.vfxList) {
      this.root.remove(fx.mesh);
      fx.disposeFn();
    }
    this.vfxList.length = 0;
  }

  public dispose(): void {
    this.clearVfxAndOrbs();
    this.root.remove(this.orbMesh);
    this.orbGeo.dispose();
    this.orbMat.dispose();
  }
}
