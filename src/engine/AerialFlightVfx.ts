import * as THREE from 'three/webgpu';
import {
  abs,
  clamp,
  color,
  length,
  mix,
  mx_noise_float,
  smoothstep,
  time,
  uniform,
  uv,
  vec3,
} from 'three/tsl';
import type { ElementType } from '../types/arena';
import type { MonsterStage } from '../types/monster';
import { getTerrainSurfaceY } from './terrainField';

const TRAIL_POINTS = 18;
const MOTES_COUNT = 28;

interface RibbonTrack {
  points: THREE.Vector3[];
  geo: THREE.BufferGeometry;
  posAttr: THREE.BufferAttribute;
  mesh: THREE.Mesh;
  uColor: THREE.UniformNode<'color'>;
  uOpacity: THREE.UniformNode<'float'>;
  localOffset: THREE.Vector3;
}

interface SlipstreamMote {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  life: number;
}

/**
 * Organic 3D Aerial Flight VFX attached to each MonsterEntity:
 * - Feathered TSL wispy slipstream wind ribbons (no stiff solid triangular spikes!)
 * - Live streaming aerodynamic aura/ember particles trailing in world space
 * - Subtle translucent Hover Propulsion Ring & Dash Sonic Air-Burst
 */
export class AerialFlightVfx {
  public readonly group = new THREE.Group();

  private readonly trails: RibbonTrack[] = [];
  private readonly motes: SlipstreamMote[] = [];
  private readonly moteMesh: THREE.InstancedMesh;
  private readonly moteMat: THREE.MeshBasicNodeMaterial;
  private readonly hoverOuter: THREE.Mesh;
  private readonly hoverOuterMat: THREE.MeshBasicNodeMaterial;
  private readonly downwashRing: THREE.Mesh;
  private readonly downwashMat: THREE.MeshBasicNodeMaterial;
  private readonly sonicRing: THREE.Mesh;
  private readonly sonicMat: THREE.MeshBasicNodeMaterial;
  private readonly contactShadow: THREE.Mesh;
  private readonly uShadowOpacity = uniform(0.35);
  private readonly disposables: Array<{ dispose: () => void }> = [];

  private readonly tmpWorld = new THREE.Vector3();
  private readonly tmpLocal = new THREE.Vector3();
  private readonly tmpInvMat = new THREE.Matrix4();
  private readonly tmpSide = new THREE.Vector3();
  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3(0, 1, 0);
  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpScale = new THREE.Vector3();

  private initialized = false;
  private sonicAge = -1;
  private downwashAge = -1;
  private halfHeight = 1.1;
  private baseShadowScale = 2.6;
  private auraElement: ElementType = 'Fire';
  private auraIntensity = 1.0;
  private moteCursor = 0;
  private emitAccum = 0;

  constructor(accentHex: string, wingHex: string, targetHeight: number, element: ElementType = 'Fire', stage: MonsterStage = 'Rookie') {
    this.group.name = 'AerialFlightVfx';
    const halfH = targetHeight * 0.5;
    this.halfHeight = halfH;
    this.baseShadowScale = Math.max(1.8, targetHeight * 0.58);
    this.auraElement = element;
    this.auraIntensity = stage === 'Sovereign' ? 2.4 : stage === 'Ultimate' ? 1.7 : 1.0;
    const span = Math.max(0.75, targetHeight * 0.38);

    // 1. Soft translucent Hover Propulsion Ring beneath creature
    const outerGeo = new THREE.RingGeometry(span * 0.65, span * 0.88, 32);
    outerGeo.rotateX(-Math.PI / 2);
    this.hoverOuterMat = new THREE.MeshBasicNodeMaterial({
      color: new THREE.Color(accentHex).multiplyScalar(1.25),
      transparent: true,
      opacity: 0.28,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.hoverOuter = new THREE.Mesh(outerGeo, this.hoverOuterMat);
    this.hoverOuter.position.y = -halfH - 0.16;
    this.hoverOuter.renderOrder = 3;

    // 1b. Expanding Wingbeat Downwash Wind-Gust Ring (pulses downward on every wingbeat!)
    const washGeo = new THREE.RingGeometry(span * 0.85, span * 1.18, 36);
    washGeo.rotateX(-Math.PI / 2);
    this.downwashMat = new THREE.MeshBasicNodeMaterial({
      color: new THREE.Color('#e0f2fe').multiplyScalar(1.35),
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.downwashRing = new THREE.Mesh(washGeo, this.downwashMat);
    this.downwashRing.visible = false;
    this.downwashRing.renderOrder = 4;

    // 2. Dash Sonic Cone Ring
    const sonicGeo = new THREE.TorusGeometry(span * 1.15, 0.06, 8, 28);
    this.sonicMat = new THREE.MeshBasicNodeMaterial({
      color: new THREE.Color('#e0f2fe').multiplyScalar(1.5),
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.sonicRing = new THREE.Mesh(sonicGeo, this.sonicMat);
    this.sonicRing.visible = false;
    this.sonicRing.renderOrder = 5;

    // 3. Instanced aerodynamic aura/ember slipstream motes
    const moteGeo = new THREE.OctahedronGeometry(0.11, 0);
    this.moteMat = new THREE.MeshBasicNodeMaterial({
      color: new THREE.Color(wingHex).multiplyScalar(1.5),
      transparent: true,
      opacity: 0.82,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.moteMesh = new THREE.InstancedMesh(moteGeo, this.moteMat, MOTES_COUNT);
    this.moteMesh.frustumCulled = false;
    this.moteMesh.renderOrder = 4;

    const zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < MOTES_COUNT; i++) {
      this.motes.push({ pos: new THREE.Vector3(), vel: new THREE.Vector3(), age: 9, life: 0.5 });
      this.moteMesh.setMatrixAt(i, zeroMat);
    }
    this.moteMesh.instanceMatrix.needsUpdate = true;

    // 3b. Soft Ground Contact Shadow Projection directly beneath flying monster
    const shadowGeo = new THREE.PlaneGeometry(1, 1);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = new THREE.MeshBasicNodeMaterial({
      color: new THREE.Color('#050914'),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const sDist = length(uv().sub(0.5).mul(2.0));
    shadowMat.opacityNode = smoothstep(1.0, 0.12, sDist).mul(this.uShadowOpacity);
    this.contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
    this.contactShadow.renderOrder = 2;

    this.group.add(this.hoverOuter, this.downwashRing, this.sonicRing, this.moteMesh, this.contactShadow);
    this.disposables.push(outerGeo, washGeo, sonicGeo, moteGeo, shadowGeo, shadowMat, this.hoverOuterMat, this.downwashMat, this.sonicMat, this.moteMat);

    // 4. Dual Wispy TSL Alpha-Feathered Wind-Stream Ribbons
    this.trails.push(
      this.createRibbon(new THREE.Vector3(-span * 1.05, 0.25, -0.35), wingHex),
      this.createRibbon(new THREE.Vector3(span * 1.05, 0.25, -0.35), accentHex),
    );
  }

  public setPalette(accentHex: string, wingHex: string, targetHeight: number, element: ElementType = 'Fire', stage: MonsterStage = 'Rookie'): void {
    this.hoverOuterMat.color.set(accentHex).multiplyScalar(1.25);
    this.moteMat.color.set(wingHex).multiplyScalar(1.55);
    const halfH = targetHeight * 0.5;
    this.halfHeight = halfH;
    this.baseShadowScale = Math.max(1.8, targetHeight * 0.58);
    this.auraElement = element;
    this.auraIntensity = stage === 'Sovereign' ? 2.4 : stage === 'Ultimate' ? 1.7 : 1.0;
    const span = Math.max(0.75, targetHeight * 0.38);
    this.hoverOuter.position.y = -halfH - 0.16;
    if (this.trails[0]) {
      this.trails[0].uColor.value.set(wingHex);
      this.trails[0].localOffset.set(-span * 1.05, 0.25, -0.35);
    }
    if (this.trails[1]) {
      this.trails[1].uColor.value.set(accentHex);
      this.trails[1].localOffset.set(span * 1.05, 0.25, -0.35);
    }
  }

  public triggerDashBurst(): void {
    this.sonicAge = 0;
    this.sonicRing.visible = true;
    this.sonicRing.scale.setScalar(0.65);
    this.sonicRing.position.set(0, 0, -0.4);
    this.sonicMat.opacity = 0.82;
  }

  /** Pulses a shimmering downward wind-gust ring & wingtip air particles on each dragon wingbeat! */
  public triggerWingDownwash(hostRoot: THREE.Object3D): void {
    this.downwashAge = 0;
    this.downwashRing.visible = true;
    this.downwashRing.position.set(0, 0.1, 0);
    this.downwashRing.scale.setScalar(0.8);
    this.downwashMat.opacity = 0.48;

    hostRoot.updateMatrixWorld(false);
    for (let k = 0; k < 4; k++) {
      const side = k % 2 === 0 ? -1 : 1;
      const m = this.motes[this.moteCursor % MOTES_COUNT];
      this.moteCursor++;
      m.age = 0;
      m.life = 0.48;
      m.pos
        .set(side * (0.9 + Math.random() * 0.55), 0.25 + (Math.random() - 0.5) * 0.3, -0.2)
        .applyMatrix4(hostRoot.matrixWorld);
      m.vel.set(side * (2.8 + Math.random() * 1.8), -3.8 - Math.random() * 2.0, (Math.random() - 0.5) * 1.8);
    }
  }

  public update(
    dt: number,
    elapsed: number,
    hostRoot: THREE.Object3D,
    speed: number,
    dashing: boolean,
  ): void {
    const speedRatio = Math.min(1, speed / 32);

    const pulse = 0.92 + Math.sin(elapsed * 5.0) * 0.08;
    this.hoverOuter.rotation.y = elapsed * 1.6;
    this.hoverOuter.scale.setScalar(pulse * (1.0 - speedRatio * 0.22));
    this.hoverOuterMat.opacity = 0.24 + (1 - speedRatio) * 0.22;

    if (this.downwashAge >= 0) {
      this.downwashAge += dt;
      const t = this.downwashAge / 0.46;
      if (t >= 1) {
        this.downwashAge = -1;
        this.downwashRing.visible = false;
      } else {
        this.downwashRing.position.y = 0.1 - t * (this.halfHeight + 1.45);
        this.downwashRing.scale.setScalar(0.8 + t * 1.85);
        this.downwashMat.opacity = (1 - t) * 0.46;
      }
    }

    if (this.sonicAge >= 0) {
      this.sonicAge += dt;
      const t = this.sonicAge / 0.36;
      if (t >= 1) {
        this.sonicAge = -1;
        this.sonicRing.visible = false;
      } else {
        this.sonicRing.scale.setScalar(0.65 + t * 2.6);
        this.sonicRing.position.z = -0.4 - t * 3.0;
        this.sonicMat.opacity = (1 - t) * 0.8;
      }
    }

    hostRoot.updateMatrixWorld(false);
    this.tmpInvMat.copy(hostRoot.matrixWorld).invert();

    // Keep soft ground contact shadow pinned to terrain/lake directly underneath monster
    const surfY = getTerrainSurfaceY(hostRoot.position.x, hostRoot.position.z);
    const altAboveGround = Math.max(0, hostRoot.position.y - this.halfHeight - surfY);
    this.contactShadow.position.set(0, surfY + 0.12 - hostRoot.position.y, 0);
    const shadowFade = Math.max(0, 1 - altAboveGround / 34);
    const sRadius = this.baseShadowScale * (1.0 + altAboveGround * 0.035);
    this.contactShadow.scale.set(sRadius, 1, sRadius);
    this.uShadowOpacity.value = shadowFade * 0.42;
    this.contactShadow.visible = shadowFade > 0.02;

    // Update wispy feathered wind-stream ribbons
    const ribbonHalfW = dashing ? 0.22 : 0.09 + speedRatio * 0.09;
    const trailOpacity = dashing ? 0.62 : Math.min(0.42, speedRatio * 0.45);

    for (const track of this.trails) {
      this.tmpWorld.copy(track.localOffset).applyMatrix4(hostRoot.matrixWorld);
      if (!this.initialized) {
        for (const pt of track.points) pt.copy(this.tmpWorld);
      } else {
        for (let i = track.points.length - 1; i > 0; i--) {
          track.points[i].lerp(track.points[i - 1], Math.min(1, dt * 24));
        }
        track.points[0].copy(this.tmpWorld);
      }

      track.uOpacity.value = trailOpacity;
      track.mesh.visible = trailOpacity > 0.03;
      if (!track.mesh.visible) continue;

      const arr = track.posAttr.array as Float32Array;
      for (let i = 0; i < TRAIL_POINTS; i++) {
        const taper = Math.sin((1 - i / (TRAIL_POINTS - 1)) * Math.PI * 0.5);
        const w = ribbonHalfW * taper;
        this.tmpLocal.copy(track.points[i]).applyMatrix4(this.tmpInvMat);
        if (i < TRAIL_POINTS - 1) {
          this.tmpDir.subVectors(track.points[i], track.points[i + 1]);
          if (this.tmpDir.lengthSq() < 0.0001) this.tmpDir.set(0, 0, 1);
          else this.tmpDir.normalize();
          this.tmpSide.crossVectors(this.tmpDir, this.tmpUp);
          if (this.tmpSide.lengthSq() < 0.001) this.tmpSide.set(1, 0, 0);
          else this.tmpSide.normalize();
          this.tmpSide.transformDirection(this.tmpInvMat);
        }
        const idx = i * 6;
        arr[idx] = this.tmpLocal.x - this.tmpSide.x * w;
        arr[idx + 1] = this.tmpLocal.y - this.tmpSide.y * w;
        arr[idx + 2] = this.tmpLocal.z - this.tmpSide.z * w;
        arr[idx + 3] = this.tmpLocal.x + this.tmpSide.x * w;
        arr[idx + 4] = this.tmpLocal.y + this.tmpSide.y * w;
        arr[idx + 5] = this.tmpLocal.z + this.tmpSide.z * w;
      }
      track.posAttr.needsUpdate = true;
    }

    // Emit & step soft streaming aerodynamic + passive Sovereign/Ultimate elemental aura motes
    const emitRate = (dashing ? 42 : speed > 3 ? 22 : 7) * this.auraIntensity;
    this.emitAccum += dt * emitRate;
    while (this.emitAccum >= 1) {
      this.emitAccum -= 1;
      const m = this.motes[this.moteCursor % MOTES_COUNT];
      this.moteCursor++;
      m.age = 0;
      m.life = dashing ? 0.45 : 0.72;
      const spread = 1.2 + this.halfHeight * 0.42;
      const ang = Math.random() * Math.PI * 2;
      m.pos
        .set(Math.cos(ang) * spread * (0.4 + Math.random() * 0.6), (Math.random() - 0.5) * this.halfHeight * 1.1, Math.sin(ang) * spread * 0.6 - 0.2)
        .applyMatrix4(hostRoot.matrixWorld);
      if (this.auraElement === 'Thunder') {
        m.vel.set((Math.random() - 0.5) * 4.8, (Math.random() - 0.3) * 3.8, (Math.random() - 0.5) * 4.8);
      } else if (this.auraElement === 'Dark') {
        m.vel.set(-Math.sin(ang) * 2.6, 0.7 + Math.random() * 1.4, Math.cos(ang) * 2.6);
      } else {
        m.vel.set((Math.random() - 0.5) * 1.8, 1.8 + Math.random() * 2.2, (Math.random() - 0.5) * 1.8);
      }
    }

    for (let i = 0; i < MOTES_COUNT; i++) {
      const m = this.motes[i];
      m.age += dt;
      if (m.age >= m.life) {
        this.tmpMat.makeScale(0, 0, 0);
        this.moteMesh.setMatrixAt(i, this.tmpMat);
        continue;
      }
      m.pos.addScaledVector(m.vel, dt);
      const t = m.age / m.life;
      this.tmpLocal.copy(m.pos).applyMatrix4(this.tmpInvMat);
      const s = Math.sin(t * Math.PI) * (dashing ? 1.35 : 0.9);
      this.tmpScale.setScalar(Math.max(0.01, s));
      this.tmpMat.compose(this.tmpLocal, this.tmpQuat, this.tmpScale);
      this.moteMesh.setMatrixAt(i, this.tmpMat);
    }
    this.moteMesh.instanceMatrix.needsUpdate = true;
    this.initialized = true;
  }

  public dispose(): void {
    for (const d of this.disposables) d.dispose();
    this.disposables.length = 0;
    this.trails.length = 0;
    this.group.clear();
  }

  private createRibbon(localOffset: THREE.Vector3, hexColor: string): RibbonTrack {
    const positions = new Float32Array(TRAIL_POINTS * 2 * 3);
    const uvs = new Float32Array(TRAIL_POINTS * 2 * 2);
    const indices: number[] = [];
    for (let i = 0; i < TRAIL_POINTS; i++) {
      const u = i / (TRAIL_POINTS - 1);
      uvs[i * 4] = u;
      uvs[i * 4 + 1] = 0;
      uvs[i * 4 + 2] = u;
      uvs[i * 4 + 3] = 1;
      if (i < TRAIL_POINTS - 1) {
        const a = i * 2;
        indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }

    const geo = new THREE.BufferGeometry();
    const posAttr = new THREE.BufferAttribute(positions, 3);
    posAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', posAttr);
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);

    const uColor = uniform(new THREE.Color(hexColor));
    const uOpacity = uniform(0.0);
    const mat = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    // Wispy alpha-feathered TSL slipstream: soft cross-edge fade + scrolling wind wisps
    const vUv = uv();
    const edgeSoft = smoothstep(0.5, 0.05, abs(vUv.y.sub(0.5)));
    const tailFade = smoothstep(1.0, 0.12, vUv.x).mul(smoothstep(0.0, 0.08, vUv.x));
    const wisp = mx_noise_float(vec3(vUv.x.mul(7.0).sub(time.mul(9.0)), vUv.y.mul(3.5), 1.2))
      .mul(0.45)
      .add(0.65);

    mat.colorNode = mix(color('#ffffff'), uColor, smoothstep(0.0, 0.35, vUv.x)).mul(1.45);
    mat.opacityNode = clamp(edgeSoft.mul(tailFade).mul(wisp).mul(uOpacity), 0.0, 0.85);

    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 4;
    this.group.add(mesh);
    this.disposables.push(geo, mat);

    const points = Array.from({ length: TRAIL_POINTS }, () => new THREE.Vector3());
    return { points, geo, posAttr, mesh, uColor, uOpacity, localOffset };
  }
}
