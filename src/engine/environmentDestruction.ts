import * as THREE from 'three/webgpu';
import type { ElementType } from '../types/arena';
import type { TowerObstacle } from '../types/combat';
import { ARENA_CONSTANTS } from './biomes';
import type { TreePlacement } from './environmentProps';
import { getTerrainHeight, isInLake } from './terrainField';

interface TreeState {
  placement: TreePlacement;
  obstacle: TowerObstacle;
  groupIndex: number;
  instanceIndex: number;
  alive: boolean;
  falling: boolean;
  rewinding: boolean;
  fallAngle: number;
  fallVel: number;
  axisX: number;
  axisZ: number;
}

export interface InstancedTreeLayer {
  mesh: THREE.InstancedMesh;
  normMatrix: THREE.Matrix4;
}

export interface DestructibleTreeGroupSpec {
  placements: readonly TreePlacement[];
  baseHeight: number;
  layers: InstancedTreeLayer[];
}

/**
 * Manages real-time destructible Oak & Pine trees (GPU InstancedMesh matrix toppling away from blasts)
 * and sculpted 3D ground impact crater rims, with full Chrono Rewind (R) restoration!
 */
export class DestructibleEnvironmentController {
  private readonly states: TreeState[] = [];
  private readonly layerGroups: InstancedTreeLayer[][] = [];
  private readonly dirtyGroups = new Set<number>();
  private readonly craterRims: Array<{
    mesh: THREE.Mesh;
    mat: THREE.MeshStandardNodeMaterial;
    active: boolean;
    rewinding: boolean;
    age: number;
    targetScale: number;
  }> = [];

  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpBaseQuat = new THREE.Quaternion();
  private readonly tmpFallQuat = new THREE.Quaternion();
  private readonly tmpAxis = new THREE.Vector3();
  private readonly tmpScale = new THREE.Vector3();
  private readonly tmpEuler = new THREE.Euler();
  private readonly tmpPlace = new THREE.Matrix4();
  private readonly tmpFinal = new THREE.Matrix4();
  private craterCursor = 0;

  public initTreeGroups(groups: readonly DestructibleTreeGroupSpec[]): void {
    this.states.length = 0;
    this.layerGroups.length = 0;
    this.dirtyGroups.clear();

    for (let gIdx = 0; gIdx < groups.length; gIdx++) {
      const grp = groups[gIdx];
      this.layerGroups.push(grp.layers);
      for (let i = 0; i < grp.placements.length; i++) {
        const p = grp.placements[i];
        const scaleEst = p.height / Math.max(4, grp.baseHeight);
        this.states.push({
          placement: p,
          obstacle: {
            x: p.x,
            z: p.z,
            radius: Math.max(1.5, 1.45 * scaleEst),
            height: p.y + p.height * 0.88,
          },
          groupIndex: gIdx,
          instanceIndex: i,
          alive: true,
          falling: false,
          rewinding: false,
          fallAngle: 0,
          fallVel: 0,
          axisX: 1,
          axisZ: 0,
        });
      }
    }
  }

  public initCraterPool(root: THREE.Group, disposables: Array<{ dispose: () => void }>): void {
    this.craterRims.length = 0;
    // Sculpted jagged volcanic/earth crater rim ring (displaced Torus for genuine 3D terrain ridge!)
    const rimGeo = new THREE.TorusGeometry(0.5, 0.11, 7, 22);
    rimGeo.rotateX(Math.PI / 2);
    const posAttr = rimGeo.getAttribute('position');
    for (let i = 0; i < posAttr.count; i++) {
      const x = posAttr.getX(i);
      const y = posAttr.getY(i);
      const z = posAttr.getZ(i);
      const ang = Math.atan2(z, x);
      const jag = 1.0 + Math.sin(ang * 5.0) * 0.14 + Math.cos(ang * 9.0) * 0.09;
      posAttr.setXYZ(i, x * jag, Math.max(-0.02, y * (y > 0 ? 1.55 * jag : 0.45)), z * jag);
    }
    rimGeo.computeVertexNormals();
    disposables.push(rimGeo);

    for (let i = 0; i < ARENA_CONSTANTS.MAX_DECALS; i++) {
      const mat = new THREE.MeshStandardNodeMaterial({
        color: new THREE.Color('#231d19'),
        emissive: new THREE.Color('#ea580c'),
        emissiveIntensity: 0.12,
        roughness: 0.98,
        metalness: 0.04,
      });
      const mesh = new THREE.Mesh(rimGeo, mat);
      mesh.visible = false;
      mesh.receiveShadow = true;
      mesh.castShadow = true;
      root.add(mesh);
      disposables.push(mat);
      this.craterRims.push({ mesh, mat, active: false, rewinding: false, age: 0, targetScale: 6 });
    }
  }

  public spawnCraterRim(x: number, z: number, element: ElementType, diameter: number): void {
    if (this.craterRims.length === 0) return;
    const r = Math.hypot(x, z);
    const maxR = ARENA_CONSTANTS.ISLAND_RADIUS - diameter * 0.55;
    const cx = r > maxR ? (x / r) * maxR : x;
    const cz = r > maxR ? (z / r) * maxR : z;
    if (isInLake(cx, cz, 0.05)) return;

    const slot = this.craterRims[this.craterCursor % this.craterRims.length];
    this.craterCursor = (this.craterCursor + 1) % this.craterRims.length;

    slot.active = true;
    slot.rewinding = false;
    slot.age = 0;
    slot.targetScale = diameter;
    slot.mat.emissive.set(element === 'Fire' ? '#7c2d12' : element === 'Thunder' ? '#075985' : '#4c1d95');
    slot.mat.emissiveIntensity = 0.16;
    slot.mesh.position.set(cx, getTerrainHeight(cx, cz) + 0.05, cz);
    slot.mesh.rotation.set(0, Math.random() * Math.PI * 2, 0);
    slot.mesh.scale.set(diameter * 0.25, Math.min(1.6, diameter * 0.09), diameter * 0.25);
    slot.mesh.visible = true;
  }

  /** Knocks over SkyOak trees within local blast radius away from the impact center. */
  public blastTrees(
    origin: THREE.Vector3,
    blastRadius: number,
    onTreeToppled?: (treePos: THREE.Vector3) => void,
  ): number {
    const reach = Math.min(34, Math.max(8.5, blastRadius * 0.72));
    let knocked = 0;
    for (let i = 0; i < this.states.length; i++) {
      const st = this.states[i];
      if (!st.alive) continue;
      const dx = st.placement.x - origin.x;
      const dz = st.placement.z - origin.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= reach + st.obstacle.radius) {
        st.alive = false;
        st.falling = true;
        st.rewinding = false;
        st.fallVel = 1.6 + Math.max(0, 1 - dist / Math.max(1, reach)) * 2.8;
        // Axis perpendicular to outward radial vector (dx, 0, dz) so tree topples AWAY from explosion!
        const inv = 1 / Math.max(0.01, dist);
        st.axisX = dz * inv;
        st.axisZ = -dx * inv;
        knocked++;
        onTreeToppled?.(new THREE.Vector3(st.placement.x, st.placement.height * 0.45, st.placement.z));
      }
    }
    return knocked;
  }

  public rewindAll(): void {
    for (const st of this.states) {
      if (!st.alive || st.fallAngle > 0.001) {
        st.rewinding = true;
        st.falling = false;
      }
    }
    for (const c of this.craterRims) {
      if (c.active) c.rewinding = true;
    }
  }

  public update(dt: number): void {
    let anyDirty = false;
    const maxFall = Math.PI * 0.47;
    for (let i = 0; i < this.states.length; i++) {
      const st = this.states[i];
      if (st.falling) {
        st.fallVel += dt * 5.8;
        st.fallAngle = Math.min(maxFall, st.fallAngle + st.fallVel * dt);
        if (st.fallAngle >= maxFall) {
          st.falling = false;
          st.fallVel = 0;
        }
        this.applyTreeMatrix(i);
        anyDirty = true;
      } else if (st.rewinding) {
        st.fallAngle = Math.max(0, st.fallAngle - dt * 2.4);
        if (st.fallAngle <= 0.001) {
          st.fallAngle = 0;
          st.rewinding = false;
          st.alive = true;
        }
        this.applyTreeMatrix(i);
        anyDirty = true;
      }
    }
    if (anyDirty) this.markLayersDirty();

    for (const c of this.craterRims) {
      if (!c.active) continue;
      if (c.rewinding) {
        c.age += dt * (ARENA_CONSTANTS.DECAL_LIFETIME_SEC / 0.8);
        c.mesh.scale.multiplyScalar(Math.max(0.8, 1 - dt * 2.6));
      } else {
        c.age += dt;
        const grow = Math.min(1, c.age / 0.16);
        const curS = c.targetScale * (0.28 + 0.72 * Math.sin(grow * Math.PI * 0.5));
        const fadeH = Math.max(0.08, 1 - c.age / ARENA_CONSTANTS.DECAL_LIFETIME_SEC);
        c.mesh.scale.set(curS, Math.min(1.8, c.targetScale * 0.1) * fadeH, curS);
        c.mat.emissiveIntensity = Math.max(0.02, 0.16 * (1 - c.age / (ARENA_CONSTANTS.DECAL_LIFETIME_SEC * 0.65)));
      }
      if (c.age >= ARENA_CONSTANTS.DECAL_LIFETIME_SEC) {
        c.active = false;
        c.rewinding = false;
        c.mesh.visible = false;
      }
    }
  }

  public getActiveObstacles(): TowerObstacle[] {
    const out: TowerObstacle[] = [];
    for (const st of this.states) {
      if (st.alive) out.push(st.obstacle);
    }
    return out;
  }

  public getFallenTreeCount(): number {
    let n = 0;
    for (const st of this.states) if (!st.alive) n++;
    return n;
  }

  public clear(): void {
    this.states.length = 0;
    this.layerGroups.length = 0;
    this.dirtyGroups.clear();
    this.craterRims.length = 0;
  }

  private applyTreeMatrix(i: number): void {
    const st = this.states[i];
    const p = st.placement;
    const layers = this.layerGroups[st.groupIndex];
    if (!layers) return;

    const sink = Math.sin(st.fallAngle) * 0.45;
    this.tmpPos.set(p.x, p.y - 0.35 + sink, p.z);
    this.tmpEuler.set(p.rotX, p.rotY, p.rotZ);
    this.tmpBaseQuat.setFromEuler(this.tmpEuler);
    this.tmpAxis.set(st.axisX, 0, st.axisZ).normalize();
    this.tmpFallQuat.setFromAxisAngle(this.tmpAxis, st.fallAngle);
    this.tmpFallQuat.multiply(this.tmpBaseQuat);
    this.tmpScale.set(p.height * p.widthScale, p.height, p.height * p.widthScale);
    this.tmpPlace.compose(this.tmpPos, this.tmpFallQuat, this.tmpScale);
    for (const layer of layers) {
      this.tmpFinal.multiplyMatrices(this.tmpPlace, layer.normMatrix);
      layer.mesh.setMatrixAt(st.instanceIndex, this.tmpFinal);
    }
    this.dirtyGroups.add(st.groupIndex);
  }

  private markLayersDirty(): void {
    for (const gIdx of this.dirtyGroups) {
      const layers = this.layerGroups[gIdx];
      if (!layers) continue;
      for (const layer of layers) {
        layer.mesh.instanceMatrix.needsUpdate = true;
      }
    }
    this.dirtyGroups.clear();
  }
}
