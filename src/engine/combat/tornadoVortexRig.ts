import * as THREE from 'three/webgpu';
import type { ElementType } from '../../types/arena';
import type { SkillGrade } from '../../types/combat';
import { createObsidianShardMaterial } from '../vfx/darkVoidShaders';
import {
  createTornadoCloudMaterial,
  createTornadoRibbonMaterial,
  createTornadoVortexShellMaterial,
} from '../vfx/tornadoVortexShaders';
import { createTexturedElementalBurstMaterial } from '../vfx/vfxTextureAtlas';
import { buildLayeredSeal, type LayeredSealNode, updateLayeredSeal } from './magicSealRig';

interface OrbitCloudNode {
  mesh: THREE.Mesh;
  angle: number;
  radius: number;
  yOffset: number;
  baseScale: number;
  orbitSpeed: number;
  roll: number;
  rollSpeed: number;
}

interface SpiralingDebrisNode {
  mesh: THREE.Mesh;
  phase: number;
  speed: number;
  riseSpeed: number;
  radiusOffset: number;
}

export interface TornadoVortexRig {
  group: THREE.Group;
  outerFunnel: THREE.Mesh;
  innerFunnel: THREE.Mesh;
  ribbons: THREE.Mesh[];
  groundVortex: THREE.Mesh;
  groundSeal: LayeredSealNode;
  skirtClouds: OrbitCloudNode[];
  crownClouds: OrbitCloudNode[];
  debris: SpiralingDebrisNode[];
  fades: THREE.UniformNode<'float'>[];
  height: number;
  width: number;
}

/** Authentic curved F5 tornado profile radius at normalized height `y in 0..1`. */
function sampleFunnelRadius(y: number): number {
  const footFlare = Math.exp(-y * 22.0) * 1.15;
  const body = 1.38 + Math.pow(y, 1.85) * 7.45 + Math.sin(y * Math.PI) * 0.45;
  return body + footFlare;
}

function createCurvedFunnelGeometry(radiusScale: number, radialSegs: number): THREE.LatheGeometry {
  const pts: THREE.Vector2[] = [];
  const steps = 22;
  for (let i = 0; i <= steps; i++) {
    const y = i / steps;
    pts.push(new THREE.Vector2(sampleFunnelRadius(y) * radiusScale, y));
  }
  return new THREE.LatheGeometry(pts, radialSegs);
}

/** Builds a sculpted 3D helical wind/flame ribbon strip coiling 2.4 turns upward around the funnel. */
function createHelicalRibbonGeometry(turns = 2.4, segments = 54): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const y = 0.04 + t * 0.9;
    const ang = t * Math.PI * 2 * turns;
    const rad = sampleFunnelRadius(y) * 1.14 + 0.25;
    const cx = Math.cos(ang) * rad;
    const cz = Math.sin(ang) * rad;

    // Ribbon half-height tapers cleanly at both endpoints so wind whips feel razor-sharp
    const halfBand = (0.042 + t * 0.032) * Math.sin(t * Math.PI);
    const outX = Math.cos(ang);
    const outZ = Math.sin(ang);

    positions.push(cx, y - halfBand, cz);
    positions.push(cx + outX * 0.16, y + halfBand, cz + outZ * 0.16);
    normals.push(outX, 0.25, outZ, outX, 0.25, outZ);
    uvs.push(t, 0, t, 1);

    if (i < segments) {
      const b = i * 2;
      indices.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}

const OUTER_FUNNEL_GEO = createCurvedFunnelGeometry(1.0, 28);
const INNER_FUNNEL_GEO = createCurvedFunnelGeometry(0.56, 20);
const HELIX_RIBBON_GEO = createHelicalRibbonGeometry(2.4, 54);
const CLOUD_QUAD_GEO = new THREE.PlaneGeometry(1, 1);
const GROUND_VORTEX_GEO = new THREE.PlaneGeometry(1, 1);
GROUND_VORTEX_GEO.rotateX(-Math.PI / 2);
const DEBRIS_GEO = new THREE.DodecahedronGeometry(0.45, 0);

/**
 * Constructs a complete AAA 6-Layer Real 3D Dynamic Vortex Tornado / Typhoon Rig:
 * 1. Sculpted S-curve whipping Outer Storm-Wall Funnel (dark churning smoke + bright elemental streaks)
 * 2. Counter-spinning Inner Core Funnel (white-hot fire / electric cyan / black abyssal void)
 * 3. 3 Sculpted 3D Helical Twisted Vortex Ribbons coiling upward from touchdown to crown
 * 4. Ground Touchdown Suction Skirt (10 billowing cauliflower dust/smoke puffs + spinning elemental vortex disc)
 * 5. Towering Spinning Mesocyclone Storm Anvil Crown (8 internally-lit cauliflower storm clouds)
 * 6. 14 Jagged 3D Torn-Up Debris / Obsidian Chunks spiraling continuously up the twister wall!
 */
export function buildTornadoVortexRig(
  element: ElementType,
  grade: SkillGrade,
  height: number,
  width: number,
  disposables: THREE.Material[],
): TornadoVortexRig {
  const group = new THREE.Group();
  const fades: THREE.UniformNode<'float'>[] = [];

  // Layer 1 & 2: Outer Storm Wall + Inner High-Energy Core Funnels
  const outerB = createTornadoVortexShellMaterial(element, false);
  const innerB = createTornadoVortexShellMaterial(element, true);
  fades.push(outerB.uFade, innerB.uFade);
  disposables.push(outerB.material, innerB.material);

  const outerFunnel = new THREE.Mesh(OUTER_FUNNEL_GEO, outerB.material);
  outerFunnel.scale.set(width, height, width);
  outerFunnel.renderOrder = 6;

  const innerFunnel = new THREE.Mesh(INNER_FUNNEL_GEO, innerB.material);
  innerFunnel.scale.set(width, height * 0.96, width);
  innerFunnel.renderOrder = 7;
  group.add(outerFunnel, innerFunnel);

  // Layer 3: 3 Sculpted 3D Helical Spiral Wind / Flame / Void Ribbons
  const ribbonB = createTornadoRibbonMaterial(element);
  fades.push(ribbonB.uFade);
  disposables.push(ribbonB.material);
  const ribbons: THREE.Mesh[] = [];
  for (let r = 0; r < 3; r++) {
    const rm = new THREE.Mesh(HELIX_RIBBON_GEO, ribbonB.material);
    rm.rotation.y = (r / 3) * Math.PI * 2;
    rm.scale.set(width * (0.94 + r * 0.08), height * (0.94 + (r % 2) * 0.06), width * (0.94 + r * 0.08));
    rm.renderOrder = 8;
    group.add(rm);
    ribbons.push(rm);
  }

  // Layer 4: Ground Touchdown Elemental Vortex Disc + Layered Seal + 10 Churning Dust/Smoke Puffs
  const groundCell = element === 'Thunder' ? 2 : element === 'Fire' ? 1 : 0;
  const vortexDiscB = createTexturedElementalBurstMaterial(element, groundCell, element === 'Dark' ? -4.2 : 4.6);
  fades.push(vortexDiscB.uOpacity);
  disposables.push(vortexDiscB.material);
  const groundVortex = new THREE.Mesh(GROUND_VORTEX_GEO, vortexDiscB.material);
  groundVortex.position.y = 0.44;
  groundVortex.scale.setScalar(9.5 * width);
  groundVortex.renderOrder = 7;

  const groundSeal = buildLayeredSeal(element, grade, disposables, true);
  groundSeal.group.rotation.x = -Math.PI / 2;
  groundSeal.group.position.y = 0.32;
  group.add(groundVortex, groundSeal.group);

  const skirtCloudB = createTornadoCloudMaterial(element, true);
  fades.push(skirtCloudB.uFade);
  disposables.push(skirtCloudB.material);
  const skirtClouds: OrbitCloudNode[] = [];
  for (let c = 0; c < 10; c++) {
    const cm = new THREE.Mesh(CLOUD_QUAD_GEO, skirtCloudB.material);
    cm.renderOrder = 7;
    group.add(cm);
    skirtClouds.push({
      mesh: cm,
      angle: (c / 10) * Math.PI * 2,
      radius: (2.6 + (c % 3) * 1.15) * width,
      yOffset: 1.4 + (c % 3) * 1.25,
      baseScale: (4.4 + (c % 3) * 1.3) * width,
      orbitSpeed: 4.8 + (c % 3) * 0.9,
      roll: (c * 1.3) % (Math.PI * 2),
      rollSpeed: c % 2 === 0 ? 2.4 : -2.2,
    });
  }

  // Layer 5: Towering Spinning Mesocyclone Storm Cloud Anvil Crown
  const crownCloudB = createTornadoCloudMaterial(element, false);
  fades.push(crownCloudB.uFade);
  disposables.push(crownCloudB.material);
  const crownClouds: OrbitCloudNode[] = [];
  for (let c = 0; c < 8; c++) {
    const cm = new THREE.Mesh(CLOUD_QUAD_GEO, crownCloudB.material);
    cm.renderOrder = 7;
    group.add(cm);
    crownClouds.push({
      mesh: cm,
      angle: (c / 8) * Math.PI * 2 + 0.3,
      radius: (4.8 + (c % 2) * 3.4) * width,
      yOffset: height * (0.9 + (c % 3) * 0.045),
      baseScale: (8.8 + (c % 3) * 2.6) * width,
      orbitSpeed: 1.55 + (c % 2) * 0.45,
      roll: c * 0.9,
      rollSpeed: c % 2 === 0 ? 0.65 : -0.58,
    });
  }

  // Layer 6: 14 Jagged 3D Torn-Up Debris / Obsidian Shards spiraling up the funnel!
  const debrisMat =
    element === 'Dark'
      ? createObsidianShardMaterial()
      : new THREE.MeshStandardNodeMaterial({
          color: new THREE.Color(element === 'Fire' ? '#3a2219' : '#3a4a5e'),
          emissive: new THREE.Color(element === 'Fire' ? '#ea580c' : '#38bdf8'),
          emissiveIntensity: element === 'Fire' ? 0.55 : 0.28,
          roughness: 0.85,
          metalness: 0.12,
        });
  disposables.push(debrisMat);

  const debris: SpiralingDebrisNode[] = [];
  for (let d = 0; d < 14; d++) {
    const dm = new THREE.Mesh(DEBRIS_GEO, debrisMat);
    const s = (0.75 + (d % 4) * 0.38) * Math.min(1.5, width);
    dm.scale.set(s * 1.25, s * (element === 'Dark' ? 2.1 : 0.72), s);
    dm.renderOrder = 8;
    group.add(dm);
    debris.push({
      mesh: dm,
      phase: d / 14,
      speed: 4.8 + (d % 3) * 1.35,
      riseSpeed: 0.36 + (d % 4) * 0.09,
      radiusOffset: 1.05 + (d % 3) * 0.24,
    });
  }

  return {
    group,
    outerFunnel,
    innerFunnel,
    ribbons,
    groundVortex,
    groundSeal,
    skirtClouds,
    crownClouds,
    debris,
    fades,
    height,
    width,
  };
}

/** Updates all 6 layers of the living Tornado / Typhoon Vortex Rig each frame. */
export function updateTornadoVortexRig(
  rig: TornadoVortexRig,
  dt: number,
  age: number,
  fade: number,
  chargeRatio: number,
  cameraPos?: THREE.Vector3,
): void {
  const spinBoost = 1.0 + chargeRatio * 0.45;
  rig.outerFunnel.rotation.y += dt * 4.4 * spinBoost;
  rig.innerFunnel.rotation.y -= dt * 6.8 * spinBoost;

  for (let r = 0; r < rig.ribbons.length; r++) {
    rig.ribbons[r].rotation.y += dt * (6.2 + r * 1.1) * spinBoost;
  }

  rig.groundVortex.scale.setScalar((8.8 + Math.sin(age * 9.0) * 0.8) * rig.width * (0.4 + 0.6 * fade));
  updateLayeredSeal(rig.groundSeal, dt, fade, chargeRatio, (10.5 + chargeRatio * 5.5) * fade);

  // Churning Ground Touchdown Dust/Smoke Skirt + Spinning Top Mesocyclone Storm Crown
  for (const list of [rig.skirtClouds, rig.crownClouds]) {
    for (const c of list) {
      c.angle += dt * c.orbitSpeed * spinBoost;
      c.roll += dt * c.rollSpeed;
      c.mesh.position.set(Math.cos(c.angle) * c.radius, c.yOffset, Math.sin(c.angle) * c.radius);
      c.mesh.scale.setScalar(c.baseScale * (0.55 + 0.45 * fade));
      if (cameraPos) {
        c.mesh.lookAt(cameraPos);
        c.mesh.rotateZ(c.roll);
      }
    }
  }

  // Torn-up 3D debris chunks continuously whipping upward along the curved funnel wall!
  for (const d of rig.debris) {
    const hNorm = (d.phase + age * d.riseSpeed) % 1.0;
    const ang = d.phase * Math.PI * 12.0 + age * d.speed * spinBoost;
    const rad = sampleFunnelRadius(hNorm) * rig.width * d.radiusOffset;
    d.mesh.position.set(Math.cos(ang) * rad, 0.6 + hNorm * (rig.height * 0.9), Math.sin(ang) * rad);
    d.mesh.rotation.x += dt * 5.2;
    d.mesh.rotation.y += dt * 6.4;
    d.mesh.visible = fade > 0.08;
  }

  for (const f of rig.fades) f.value = fade;
}
