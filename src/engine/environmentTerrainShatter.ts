import * as THREE from 'three/webgpu';
import { clamp, color, length, mix, mx_noise_float, normalLocal, positionLocal, smoothstep, uv, vec3 } from 'three/tsl';
import type { BiomeConfig, ElementType } from '../types/arena';
import { ARENA_CONSTANTS } from './biomes';
import { getTerrainHeight, isInLake } from './terrainField';

const MAX_SLABS = 220;
const MAX_PITS = 18;

interface EarthSlab {
  active: boolean;
  rewinding: boolean;
  settled: boolean;
  origin: THREE.Vector3;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rot: THREE.Euler;
  rotVel: THREE.Vector3;
  sx: number;
  sy: number;
  sz: number;
  age: number;
  life: number;
}

interface BlastPitSlot {
  mesh: THREE.Mesh;
  active: boolean;
  rewinding: boolean;
  age: number;
  targetScale: number;
}

/** Creates a jagged flattened earth-turf & fractured rock slab geometry (authentic ripped ground clod). */
function createFracturedSlabGeometry(): THREE.BufferGeometry {
  const geo = new THREE.DodecahedronGeometry(0.68, 0);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const jag = 0.82 + ((i * 7) % 5) * 0.1;
    // Flat grass-covered top, jagged sheared bedrock sides & underside
    const ny = y > 0.15 ? y * 0.48 : y * 0.62 * jag;
    p.setXYZ(i, x * 1.32 * jag, ny, z * 1.16 * (0.85 + ((i * 3) % 4) * 0.1));
  }
  geo.computeVertexNormals();
  return geo;
}

/** Pure WebGPU TSL Two-Tone Fractured Ground Material (grass/surface top + sheared soil & bedrock sides). */
function createShatteredGroundMaterial(biome: BiomeConfig): THREE.MeshStandardNodeMaterial {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.92, metalness: 0.06 });
  const topMask = smoothstep(0.28, 0.72, normalLocal.y);
  const grain = mx_noise_float(positionLocal.mul(3.6)).mul(0.22).add(0.88);

  if (biome.id === 'SEC_02') {
    const topCol = color('#231b1b');
    const sideCol = color('#3b231c');
    const magmaEdge = smoothstep(0.18, 0.55, normalLocal.y.abs().oneMinus());
    mat.colorNode = mix(sideCol, topCol, topMask).mul(grain);
    mat.emissiveNode = color('#f97316').mul(magmaEdge).mul(0.55);
  } else if (biome.id === 'SEC_03') {
    const topCol = color('#151230');
    const sideCol = color('#271c52');
    const neonEdge = smoothstep(0.22, 0.65, normalLocal.y.abs().oneMinus());
    mat.colorNode = mix(sideCol, topCol, topMask).mul(grain);
    mat.emissiveNode = color('#a855f7').mul(neonEdge).mul(0.65);
  } else {
    // SEC_01: Vibrant meadow grass turf on top, dark topsoil & fractured grey stone underneath!
    const grassTop = color('#3f8e42');
    const soilMid = color('#57402e');
    const bedrockLow = color('#78726a');
    const fracturedSide = mix(bedrockLow, soilMid, smoothstep(-0.35, 0.3, normalLocal.y));
    mat.colorNode = mix(fracturedSide, grassTop, topMask).mul(grain);
  }
  return mat;
}

/** Deep recessed blast-pit crater disc shader (charred excavated earth core + radial fissure cracks). */
function createBlastPitMaterial(biome: BiomeConfig): THREE.MeshBasicNodeMaterial {
  const mat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const p = uv().sub(0.5).mul(2.0);
  const r = length(p);
  const jag = mx_noise_float(vec3(p.mul(4.5), 1.8)).mul(0.24);
  const crack = mx_noise_float(vec3(p.mul(10.5), 4.2)).abs();
  const holeMask = smoothstep(0.92, 0.25, r.add(jag));
  const deepCore = smoothstep(0.55, 0.08, r.add(jag.mul(0.6)));
  const fissure = smoothstep(0.09, 0.01, crack).mul(smoothstep(0.95, 0.2, r));

  const rimDirt = color(biome.id === 'SEC_03' ? '#231642' : '#3a2b20');
  const abyssCenter = color('#080608');
  const fissureGlow = color(biome.id === 'SEC_02' ? '#ea580c' : biome.id === 'SEC_03' ? '#9333ea' : '#181210');

  mat.colorNode = mix(mix(rimDirt, abyssCenter, deepCore), fissureGlow, fissure.mul(0.75));
  mat.opacityNode = clamp(holeMask.mul(0.92), 0.0, 0.94);
  return mat;
}

/**
 * Physical 3D Shattering Ground System:
 * Blasts ripped turf-and-bedrock slabs skyward whenever skills strike terrain, simulates bouncing
 * & scattered crater rubble, stamps recessed blast pits, and restores earth on Chrono Rewind [R]!
 */
export class TerrainShatterRig {
  private readonly slabs: EarthSlab[] = [];
  private readonly pits: BlastPitSlot[] = [];
  private slabMesh: THREE.InstancedMesh | null = null;
  private slabCursor = 0;
  private pitCursor = 0;

  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpScale = new THREE.Vector3();

  public init(
    biome: BiomeConfig,
    root: THREE.Group,
    disposables: Array<{ dispose: () => void }>,
  ): void {
    this.clear();

    const slabGeo = createFracturedSlabGeometry();
    const slabMat = createShatteredGroundMaterial(biome);
    const inst = new THREE.InstancedMesh(slabGeo, slabMat, MAX_SLABS);
    inst.frustumCulled = false;
    inst.castShadow = true;
    inst.receiveShadow = true;

    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < MAX_SLABS; i++) {
      this.slabs.push({
        active: false, rewinding: false, settled: false,
        origin: new THREE.Vector3(), pos: new THREE.Vector3(), vel: new THREE.Vector3(),
        rot: new THREE.Euler(), rotVel: new THREE.Vector3(),
        sx: 1, sy: 1, sz: 1, age: 1, life: 1,
      });
      inst.setMatrixAt(i, zero);
    }
    inst.instanceMatrix.needsUpdate = true;
    this.slabMesh = inst;
    root.add(inst);
    disposables.push(slabGeo, slabMat);

    // Recessed excavated blast-pit pool
    const pitGeo = new THREE.PlaneGeometry(1, 1);
    pitGeo.rotateX(-Math.PI / 2);
    const pitMat = createBlastPitMaterial(biome);
    disposables.push(pitGeo, pitMat);
    for (let i = 0; i < MAX_PITS; i++) {
      const m = new THREE.Mesh(pitGeo, pitMat);
      m.visible = false;
      m.renderOrder = 1;
      root.add(m);
      this.pits.push({ mesh: m, active: false, rewinding: false, age: 0, targetScale: 6 });
    }
  }

  /** Shatters terrain at `(x, z)` into flying grass-topped earth/bedrock slabs + an excavated pit! */
  public shatterGround(origin: THREE.Vector3, _element: ElementType, radius: number, scaleMult = 1.0): void {
    if (!this.slabMesh) return;
    const r = Math.hypot(origin.x, origin.z);
    const maxR = ARENA_CONSTANTS.ISLAND_RADIUS - 4;
    const cx = r > maxR ? (origin.x / r) * maxR : origin.x;
    const cz = r > maxR ? (origin.z / r) * maxR : origin.z;
    if (isInLake(cx, cz, 0.04)) return;

    const gy = getTerrainHeight(cx, cz);
    const power = Math.max(0.75, Math.min(2.4, scaleMult * 0.95));
    const count = Math.min(54, Math.max(18, Math.round(22 * power)));
    const blastSpread = Math.min(11, Math.max(2.6, radius * 0.28));

    for (let i = 0; i < count; i++) {
      const idx = this.slabCursor % MAX_SLABS;
      this.slabCursor++;
      const s = this.slabs[idx];
      const ang = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.45;
      const startR = Math.random() * blastSpread;
      const isHeroSlab = i < count * 0.35;

      s.active = true;
      s.rewinding = false;
      s.settled = false;
      s.age = 0;
      s.life = 9.0 + Math.random() * 4.5;
      s.origin.set(cx + Math.cos(ang) * startR, gy + 0.1, cz + Math.sin(ang) * startR);
      s.pos.copy(s.origin);
      s.pos.y += 0.25 + Math.random() * 0.5;

      const hSpd = (5.5 + Math.random() * 14.5) * Math.min(1.65, 0.8 + power * 0.42);
      const vSpd = (isHeroSlab ? 13.5 + Math.random() * 15.5 : 8.0 + Math.random() * 11.5) * Math.min(1.55, 0.8 + power * 0.38);
      s.vel.set(Math.cos(ang) * hSpd, vSpd, Math.sin(ang) * hSpd);
      s.rot.set((Math.random() - 0.5) * 0.6, ang, (Math.random() - 0.5) * 0.6);
      s.rotVel.set((Math.random() - 0.5) * 9.5, (Math.random() - 0.5) * 7.5, (Math.random() - 0.5) * 9.5);

      const base = (isHeroSlab ? 1.05 + Math.random() * 1.15 : 0.48 + Math.random() * 0.62) * Math.min(1.45, 0.78 + power * 0.28);
      s.sx = base * (0.85 + Math.random() * 0.45);
      s.sy = base * (0.7 + Math.random() * 0.5);
      s.sz = base * (0.85 + Math.random() * 0.45);
    }

    // Stamp deep excavated blast pit right beneath the shattered rim
    if (this.pits.length > 0) {
      const pit = this.pits[this.pitCursor % this.pits.length];
      this.pitCursor = (this.pitCursor + 1) % this.pits.length;
      const pitDia = Math.min(20, Math.max(5.5, (6.5 + Math.random() * 2.5) * power));
      pit.active = true;
      pit.rewinding = false;
      pit.age = 0;
      pit.targetScale = pitDia;
      pit.mesh.position.set(cx, gy + 0.06 + (this.pitCursor % 5) * 0.004, cz);
      pit.mesh.rotation.y = Math.random() * Math.PI * 2;
      pit.mesh.scale.set(pitDia * 0.25, 1, pitDia * 0.25);
      pit.mesh.visible = true;
    }
  }

  public rewindAll(): void {
    for (const s of this.slabs) if (s.active) { s.rewinding = true; s.settled = false; }
    for (const p of this.pits) if (p.active) p.rewinding = true;
  }

  public update(dt: number): void {
    if (!this.slabMesh) return;
    let dirty = false;
    for (let i = 0; i < this.slabs.length; i++) {
      const s = this.slabs[i];
      if (!s.active) continue;
      dirty = true;

      if (s.rewinding) {
        s.pos.lerp(s.origin, Math.min(1, dt * 6.5));
        s.rot.x *= Math.max(0, 1 - dt * 6);
        s.rot.z *= Math.max(0, 1 - dt * 6);
        if (s.pos.distanceToSquared(s.origin) < 0.16) {
          s.active = false;
          s.rewinding = false;
          this.tmpMat.makeScale(0, 0, 0);
          this.slabMesh.setMatrixAt(i, this.tmpMat);
          continue;
        }
      } else {
        s.age += dt;
        if (s.age >= s.life) {
          s.active = false;
          this.tmpMat.makeScale(0, 0, 0);
          this.slabMesh.setMatrixAt(i, this.tmpMat);
          continue;
        }
        if (!s.settled) {
          s.vel.y -= 34.0 * dt;
          s.pos.addScaledVector(s.vel, dt);
          const floorY = getTerrainHeight(s.pos.x, s.pos.z) + s.sy * 0.24;
          if (s.pos.y <= floorY) {
            s.pos.y = floorY;
            if (Math.abs(s.vel.y) > 2.8) {
              s.vel.y = Math.abs(s.vel.y) * 0.34;
              s.vel.x *= 0.62;
              s.vel.z *= 0.62;
              s.rotVel.multiplyScalar(0.55);
            } else {
              s.vel.set(0, 0, 0);
              s.rotVel.set(0, 0, 0);
              s.settled = true;
            }
          }
          s.rot.x += s.rotVel.x * dt;
          s.rot.y += s.rotVel.y * dt;
          s.rot.z += s.rotVel.z * dt;
        }
      }

      const fadeOut = s.age > s.life - 1.6 ? Math.max(0.02, (s.life - s.age) / 1.6) : 1.0;
      this.tmpQuat.setFromEuler(s.rot);
      this.tmpScale.set(s.sx * fadeOut, s.sy * fadeOut, s.sz * fadeOut);
      this.tmpMat.compose(s.pos, this.tmpQuat, this.tmpScale);
      this.slabMesh.setMatrixAt(i, this.tmpMat);
    }
    if (dirty) this.slabMesh.instanceMatrix.needsUpdate = true;

    for (const p of this.pits) {
      if (!p.active) continue;
      if (p.rewinding) {
        p.age += dt * (ARENA_CONSTANTS.DECAL_LIFETIME_SEC / 0.75);
        p.mesh.scale.multiplyScalar(Math.max(0.8, 1 - dt * 2.8));
      } else {
        p.age += dt;
        const pop = Math.min(1, p.age / 0.14);
        const cur = p.targetScale * (0.25 + 0.75 * Math.sin(pop * Math.PI * 0.5));
        p.mesh.scale.set(cur, 1, cur);
      }
      if (p.age >= ARENA_CONSTANTS.DECAL_LIFETIME_SEC) {
        p.active = false; p.rewinding = false; p.mesh.visible = false;
      }
    }
  }

  public clear(): void {
    this.slabs.length = 0;
    this.pits.length = 0;
    this.slabMesh = null;
  }
}
