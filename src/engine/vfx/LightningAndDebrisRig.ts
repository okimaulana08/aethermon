import * as THREE from 'three/webgpu';
import type { ElementType } from '../../types/arena';

const MAX_DEBRIS = 96;

interface ThickBolt {
  mesh: THREE.Mesh;
  geo: THREE.BufferGeometry;
  mat: THREE.MeshBasicNodeMaterial;
  age: number;
  life: number;
}

interface DebrisChunk {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rot: THREE.Euler;
  rotVel: THREE.Vector3;
  scale: number;
  age: number;
  life: number;
}

const DEBRIS_COLORS: Record<ElementType, THREE.Color[]> = {
  Fire: [new THREE.Color('#291814'), new THREE.Color('#4a2015'), new THREE.Color('#ea580c'), new THREE.Color('#fbbf24')],
  Thunder: [new THREE.Color('#0f1d36'), new THREE.Color('#1e3a5f'), new THREE.Color('#38bdf8'), new THREE.Color('#bae6fd')],
  Dark: [new THREE.Color('#190a29'), new THREE.Color('#3b0764'), new THREE.Color('#a855f7'), new THREE.Color('#e879f9')],
};

/** Appends a crossed 3D double-ribbon along a jagged point chain so thick lightning glows from all 360° angles. */
function appendRibbonStrip(pts: THREE.Vector3[], halfWidth: number, outPos: number[]): void {
  const dir = new THREE.Vector3();
  const s1 = new THREE.Vector3();
  const s2 = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const altUp = new THREE.Vector3(1, 0, 0);

  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    dir.subVectors(b, a);
    if (dir.lengthSq() < 0.0001) continue;
    dir.normalize();
    const ref = Math.abs(dir.y) > 0.92 ? altUp : up;
    s1.crossVectors(dir, ref).normalize();
    s2.crossVectors(dir, s1).normalize();

    const taperA = Math.sin((i / (pts.length - 1)) * Math.PI * 0.85 + 0.15);
    const taperB = Math.sin(((i + 1) / (pts.length - 1)) * Math.PI * 0.85 + 0.15);
    const wA = halfWidth * (0.45 + 0.55 * taperA);
    const wB = halfWidth * (0.45 + 0.55 * taperB);

    // Two orthogonal crossed quad strips per segment (12 vertices = 4 triangles)
    for (const side of [s1, s2]) {
      const ax0 = a.x - side.x * wA, ay0 = a.y - side.y * wA, az0 = a.z - side.z * wA;
      const ax1 = a.x + side.x * wA, ay1 = a.y + side.y * wA, az1 = a.z + side.z * wA;
      const bx0 = b.x - side.x * wB, by0 = b.y - side.y * wB, bz0 = b.z - side.z * wB;
      const bx1 = b.x + side.x * wB, by1 = b.y + side.y * wB, bz1 = b.z + side.z * wB;
      outPos.push(
        ax0, ay0, az0, ax1, ay1, az1, bx1, by1, bz1,
        ax0, ay0, az0, bx1, by1, bz1, bx0, by0, bz0,
      );
    }
  }
}

/**
 * PS4-Grade Thick 3D Volumetric Jagged Lightning Ribbons + 96 Physical Bouncing 3D Debris Chunks.
 * Replaces invisible 1px WebGPU lines so EVERY Thunder skill crackles with intense visible electricity!
 */
export class LightningAndDebrisRig {
  public readonly root = new THREE.Group();

  private readonly bolts: ThickBolt[] = [];
  private readonly debris: DebrisChunk[] = [];
  private readonly debrisGeo: THREE.DodecahedronGeometry;
  private readonly debrisMat: THREE.MeshStandardNodeMaterial;
  private readonly debrisMesh: THREE.InstancedMesh;
  private debrisCursor = 0;

  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpScale = new THREE.Vector3();

  constructor() {
    this.debrisGeo = new THREE.DodecahedronGeometry(0.42, 0);
    const p = this.debrisGeo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      p.setXYZ(i, p.getX(i) * (0.8 + (i % 3) * 0.28), p.getY(i) * (0.65 + (i % 2) * 0.35), p.getZ(i) * (0.75 + ((i + 1) % 3) * 0.26));
    }
    this.debrisGeo.computeVertexNormals();

    this.debrisMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.72, metalness: 0.15 });
    this.debrisMesh = new THREE.InstancedMesh(this.debrisGeo, this.debrisMat, MAX_DEBRIS);
    this.debrisMesh.frustumCulled = false;
    this.debrisMesh.castShadow = true;

    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    const baseCol = new THREE.Color('#ffffff');
    for (let i = 0; i < MAX_DEBRIS; i++) {
      this.debris.push({
        active: false, pos: new THREE.Vector3(), vel: new THREE.Vector3(),
        rot: new THREE.Euler(), rotVel: new THREE.Vector3(), scale: 1, age: 1, life: 1,
      });
      this.debrisMesh.setMatrixAt(i, zero);
      this.debrisMesh.setColorAt(i, baseCol);
    }
    this.debrisMesh.instanceMatrix.needsUpdate = true;
    if (this.debrisMesh.instanceColor) this.debrisMesh.instanceColor.needsUpdate = true;
    this.root.add(this.debrisMesh);
  }

  /** Spawns a glowing thick 3D crossed-ribbon jagged lightning bolt with optional forked branch! */
  public emitThickLightning(from: THREE.Vector3, to: THREE.Vector3, hex = '#7dd3fc', life = 0.22, width = 0.16): void {
    const dist = from.distanceTo(to);
    if (dist < 0.2) return;
    const segs = Math.max(6, Math.min(14, Math.round(dist * 0.45)));
    const pts: THREE.Vector3[] = [];
    const jitterScale = Math.min(2.6, Math.max(0.45, dist * 0.11));

    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const p = new THREE.Vector3().lerpVectors(from, to, t);
      if (i > 0 && i < segs) {
        const amp = Math.sin(t * Math.PI) * jitterScale;
        p.x += (Math.random() - 0.5) * amp;
        p.y += (Math.random() - 0.5) * amp;
        p.z += (Math.random() - 0.5) * amp;
      }
      pts.push(p);
    }

    const posArr: number[] = [];
    appendRibbonStrip(pts, width, posArr);

    // Automatic jagged secondary fork branch on bolts longer than 5m!
    if (dist >= 5.0) {
      const fIdx = Math.max(1, Math.min(segs - 2, Math.floor(segs * (0.3 + Math.random() * 0.4))));
      const forkPts: THREE.Vector3[] = [pts[fIdx].clone()];
      const mainDir = to.clone().sub(from).normalize();
      let cur = pts[fIdx].clone();
      const forkLen = dist * 0.11;
      for (let s = 1; s <= 4; s++) {
        cur = cur.clone().add(new THREE.Vector3(
          mainDir.x * forkLen + (Math.random() - 0.5) * forkLen * 1.6,
          mainDir.y * forkLen + (Math.random() - 0.5) * forkLen * 1.4,
          mainDir.z * forkLen + (Math.random() - 0.5) * forkLen * 1.6,
        ));
        forkPts.push(cur);
      }
      appendRibbonStrip(forkPts, width * 0.55, posArr);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(posArr, 3));
    const mat = new THREE.MeshBasicNodeMaterial({
      color: new THREE.Color(hex).lerp(new THREE.Color('#ffffff'), 0.42).multiplyScalar(2.65),
      transparent: true, opacity: 0.96, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = 8;
    this.root.add(mesh);
    this.bolts.push({ mesh, geo, mat, age: 0, life });
  }

  /** Launches physical tumbling 3D volcanic/stone/plasma debris shards that bounce across the terrain! */
  public emitPhysicalDebris(origin: THREE.Vector3, element: ElementType, count = 16, speedScale = 1.0): void {
    const pal = DEBRIS_COLORS[element];
    for (let i = 0; i < count; i++) {
      const idx = this.debrisCursor % MAX_DEBRIS;
      this.debrisCursor++;
      const d = this.debris[idx];
      const ang = Math.random() * Math.PI * 2;
      const horiz = (6 + Math.random() * 18) * speedScale;
      const up = (9 + Math.random() * 17) * speedScale;
      d.active = true;
      d.age = 0;
      d.life = 1.4 + Math.random() * 1.1;
      d.scale = (0.55 + Math.random() * 1.15) * Math.min(1.5, 0.75 + speedScale * 0.35);
      d.pos.set(origin.x + (Math.random() - 0.5) * 3.5, Math.max(0.6, origin.y + Math.random() * 2.0), origin.z + (Math.random() - 0.5) * 3.5);
      d.vel.set(Math.cos(ang) * horiz, up, Math.sin(ang) * horiz);
      d.rot.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      d.rotVel.set((Math.random() - 0.5) * 10, (Math.random() - 0.5) * 10, (Math.random() - 0.5) * 10);
      this.debrisMesh.setColorAt(idx, pal[Math.floor(Math.random() * pal.length)]);
    }
    if (this.debrisMesh.instanceColor) this.debrisMesh.instanceColor.needsUpdate = true;
  }

  public update(dt: number): void {
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i];
      b.age += dt;
      if (b.age >= b.life) {
        this.root.remove(b.mesh);
        b.geo.dispose();
        b.mat.dispose();
        this.bolts.splice(i, 1);
      } else {
        const t = b.age / b.life;
        b.mat.opacity = Math.pow(1 - t, 1.35) * (0.75 + Math.random() * 0.25);
      }
    }

    let dirty = false;
    for (let i = 0; i < MAX_DEBRIS; i++) {
      const d = this.debris[i];
      if (!d.active) continue;
      dirty = true;
      d.age += dt;
      if (d.age >= d.life) {
        d.active = false;
        this.tmpMat.makeScale(0, 0, 0);
        this.debrisMesh.setMatrixAt(i, this.tmpMat);
        continue;
      }
      d.vel.y -= 28 * dt;
      d.pos.addScaledVector(d.vel, dt);
      if (d.pos.y < 0.35) {
        d.pos.y = 0.35;
        d.vel.y = Math.abs(d.vel.y) * 0.42;
        d.vel.x *= 0.76;
        d.vel.z *= 0.76;
      }
      d.rot.x += d.rotVel.x * dt;
      d.rot.y += d.rotVel.y * dt;
      d.rot.z += d.rotVel.z * dt;
      const shrink = d.age > d.life * 0.72 ? 1 - (d.age - d.life * 0.72) / (d.life * 0.28) : 1;
      this.tmpQuat.setFromEuler(d.rot);
      this.tmpScale.setScalar(Math.max(0.01, d.scale * shrink));
      this.tmpMat.compose(d.pos, this.tmpQuat, this.tmpScale);
      this.debrisMesh.setMatrixAt(i, this.tmpMat);
    }
    if (dirty) this.debrisMesh.instanceMatrix.needsUpdate = true;
  }

  public clearAll(): void {
    for (const b of this.bolts) { this.root.remove(b.mesh); b.geo.dispose(); b.mat.dispose(); }
    this.bolts.length = 0;
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < MAX_DEBRIS; i++) {
      this.debris[i].active = false;
      this.debrisMesh.setMatrixAt(i, zero);
    }
    this.debrisMesh.instanceMatrix.needsUpdate = true;
  }

  public dispose(): void {
    this.clearAll();
    this.debrisGeo.dispose();
    this.debrisMat.dispose();
    this.root.clear();
  }
}
