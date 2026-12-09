import * as THREE from 'three/webgpu';
import { clamp, color, length, mx_noise_float, smoothstep, time, uv, vec3 } from 'three/tsl';
import type { BiomeConfig } from '../types/arena';
import { LAKE_CONFIG } from './terrainField';

interface BirdRecord {
  group: THREE.Group;
  leftWing: THREE.Mesh;
  rightWing: THREE.Mesh;
  centerX: number;
  centerZ: number;
  radiusX: number;
  radiusZ: number;
  baseY: number;
  speed: number;
  phase: number;
  flapRate: number;
}

interface MistPuffRecord {
  mesh: THREE.Mesh;
  phase: number;
  speed: number;
  spreadX: number;
  spreadZ: number;
}

interface FireflyRecord {
  angle: number;
  radius: number;
  baseY: number;
  speed: number;
  phase: number;
}

/**
 * Lightweight Living Sanctuary Ecosystem around the Lake & Skies:
 * - Soaring Sky Swifts gliding in thermal figure-8 arcs over the Lake & Waterfall
 * - Rising animated waterfall mist plumes at the cascade base
 * - Fluttering golden/cyan lake butterflies & fireflies weaving over the pier & lily pads
 */
export class AmbientLifeController {
  private readonly birds: BirdRecord[] = [];
  private readonly mists: MistPuffRecord[] = [];
  private readonly fireflies: FireflyRecord[] = [];
  private fireflyMesh: THREE.InstancedMesh | null = null;

  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpScale = new THREE.Vector3();
  private readonly tmpEuler = new THREE.Euler();

  public build(
    biome: BiomeConfig,
    rand: () => number,
    root: THREE.Group,
    disposables: Array<{ dispose: () => void }>,
  ): void {
    this.clear();
    const { centerX, centerZ, waterY, waterfallSplashX, waterfallSplashZ } = LAKE_CONFIG;

    // 1. Rising Animated Waterfall Mist Plumes at cascade impact pool
    const mistGeo = new THREE.PlaneGeometry(7.2, 6.2);
    const mistMat = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const p = uv().sub(0.5).mul(2.0);
    const n = mx_noise_float(vec3(p.x.mul(2.6), p.y.mul(2.6).sub(time.mul(0.8)), 1.9)).mul(0.35);
    const alpha = smoothstep(0.96, 0.18, length(p).add(n)).mul(0.42);
    mistMat.colorNode = color(biome.id === 'SEC_02' ? '#fdba74' : biome.id === 'SEC_03' ? '#c4b5fd' : '#eefbff');
    mistMat.opacityNode = clamp(alpha, 0.0, 0.45);
    disposables.push(mistGeo, mistMat);

    for (let i = 0; i < 10; i++) {
      const mesh = new THREE.Mesh(mistGeo, mistMat);
      mesh.renderOrder = 3;
      root.add(mesh);
      this.mists.push({
        mesh,
        phase: i / 10,
        speed: 0.34 + rand() * 0.16,
        spreadX: (rand() - 0.5) * 9.5,
        spreadZ: (rand() - 0.5) * 7.0,
      });
    }

    // 2. Soaring Sky Birds gliding over the Lake, Waterfall & Sanctuary Meadows
    const birdBodyGeo = new THREE.ConeGeometry(0.18, 1.15, 5);
    birdBodyGeo.rotateX(Math.PI / 2);
    const wingGeo = new THREE.PlaneGeometry(1.15, 0.36);
    wingGeo.translate(0.57, 0, 0);
    wingGeo.rotateX(-Math.PI / 2);
    const birdMat = new THREE.MeshBasicNodeMaterial({
      color: new THREE.Color(biome.id === 'SEC_01' ? '#f8fafc' : biome.id === 'SEC_02' ? '#fde047' : '#a5f3fc'),
      side: THREE.DoubleSide,
    });
    disposables.push(birdBodyGeo, wingGeo, birdMat);

    for (let i = 0; i < 10; i++) {
      const grp = new THREE.Group();
      const body = new THREE.Mesh(birdBodyGeo, birdMat);
      const rightWing = new THREE.Mesh(wingGeo, birdMat);
      const leftWing = new THREE.Mesh(wingGeo, birdMat);
      leftWing.scale.x = -1;
      grp.add(body, leftWing, rightWing);
      const scale = 0.85 + rand() * 0.55;
      grp.scale.setScalar(scale);
      root.add(grp);
      const overLake = i < 6;
      this.birds.push({
        group: grp,
        leftWing,
        rightWing,
        centerX: overLake ? centerX + (rand() - 0.5) * 18 : (rand() - 0.5) * 55,
        centerZ: overLake ? centerZ + (rand() - 0.5) * 18 : -20 + (rand() - 0.5) * 55,
        radiusX: overLake ? 22 + rand() * 24 : 38 + rand() * 34,
        radiusZ: overLake ? 18 + rand() * 20 : 32 + rand() * 28,
        baseY: 18 + rand() * 24,
        speed: (0.18 + rand() * 0.12) * (i % 2 === 0 ? 1 : -1),
        phase: rand() * Math.PI * 2,
        flapRate: 5.8 + rand() * 2.8,
      });
    }

    // 3. Fluttering Golden/Cyan Lake Butterflies & Fireflies near pier & shore
    const flyCount = 26;
    const flyGeo = new THREE.OctahedronGeometry(0.14, 0);
    const flyMat = new THREE.MeshBasicNodeMaterial({
      color: new THREE.Color(biome.id === 'SEC_01' ? '#fef08a' : biome.id === 'SEC_02' ? '#fb923c' : '#38bdf8').multiplyScalar(1.8),
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const inst = new THREE.InstancedMesh(flyGeo, flyMat, flyCount);
    inst.frustumCulled = false;
    inst.renderOrder = 4;
    for (let i = 0; i < flyCount; i++) {
      this.fireflies.push({
        angle: rand() * Math.PI * 2,
        radius: 10 + rand() * 32,
        baseY: waterY + 1.2 + rand() * 4.2,
        speed: (0.14 + rand() * 0.22) * (i % 2 === 0 ? 1 : -1),
        phase: rand() * Math.PI * 2,
      });
    }
    this.fireflyMesh = inst;
    root.add(inst);
    disposables.push(flyGeo, flyMat);

    // Initialize mist positions immediately for frame 1
    this.update(0.016, 0, waterfallSplashX, waterfallSplashZ);
  }

  public update(
    dt: number,
    elapsed: number,
    splashX = LAKE_CONFIG.waterfallSplashX,
    splashZ = LAKE_CONFIG.waterfallSplashZ,
  ): void {
    const { centerX, centerZ, waterY } = LAKE_CONFIG;

    for (const m of this.mists) {
      m.phase = (m.phase + dt * m.speed) % 1;
      const t = m.phase;
      m.mesh.position.set(
        splashX + m.spreadX * (0.45 + t * 0.75),
        waterY + 0.6 + t * 6.8,
        splashZ + m.spreadZ * (0.45 + t * 0.75),
      );
      m.mesh.rotation.y = elapsed * 0.2 + m.spreadX;
      const sc = 0.65 + Math.sin(t * Math.PI) * 1.15;
      m.mesh.scale.setScalar(sc);
    }

    for (const b of this.birds) {
      const a = b.phase + elapsed * b.speed;
      const x = b.centerX + Math.cos(a) * b.radiusX;
      const z = b.centerZ + Math.sin(a * 1.0) * b.radiusZ;
      const y = b.baseY + Math.sin(a * 2.0 + b.phase) * 2.4;
      const vx = -Math.sin(a) * b.radiusX * b.speed;
      const vz = Math.cos(a) * b.radiusZ * b.speed;
      b.group.position.set(x, y, z);
      b.group.rotation.y = Math.atan2(vx, vz);
      const flap = Math.sin(elapsed * b.flapRate + b.phase) * 0.58;
      b.rightWing.rotation.z = flap;
      b.leftWing.rotation.z = -flap;
    }

    if (this.fireflyMesh) {
      for (let i = 0; i < this.fireflies.length; i++) {
        const f = this.fireflies[i];
        const a = f.angle + elapsed * f.speed;
        const x = centerX + Math.cos(a) * f.radius;
        const z = centerZ + Math.sin(a) * f.radius * 0.78;
        const y = f.baseY + Math.sin(elapsed * 2.4 + f.phase) * 0.85;
        this.tmpPos.set(x, y, z);
        this.tmpEuler.set(elapsed * 2.0, a, 0);
        this.tmpQuat.setFromEuler(this.tmpEuler);
        const pulse = 0.7 + Math.sin(elapsed * 4.5 + f.phase) * 0.45;
        this.tmpScale.setScalar(Math.max(0.25, pulse));
        this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
        this.fireflyMesh.setMatrixAt(i, this.tmpMat);
      }
      this.fireflyMesh.instanceMatrix.needsUpdate = true;
    }
  }

  public clear(): void {
    this.birds.length = 0;
    this.mists.length = 0;
    this.fireflies.length = 0;
    this.fireflyMesh = null;
  }
}
