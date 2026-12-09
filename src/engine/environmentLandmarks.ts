import * as THREE from 'three/webgpu';
import type { BiomeConfig } from '../types/arena';
import { getPbrMasonryTextures } from './physics/pbrMasonryTextures';
import { getTerrainHeight } from './terrainField';

export interface AnimatedWindmillRecord {
  rotor: THREE.Group;
  speed: number;
}

export const WINDMILL_SITE = { x: -48, z: -28, radius: 4.6, height: 18.5 } as const;

/** Generates a crisp seamless 512x512 hand-painted vertical weathered timber plank texture for the Windmill. */
function createWoodPlankTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const planks = 8;
    const pw = size / planks;
    let seed = 61231;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (let i = 0; i < planks; i++) {
      const x0 = Math.floor(i * pw);
      const w = Math.ceil(pw);
      const tone = 0.86 + (rand() - 0.5) * 0.24;
      const r = Math.min(255, Math.round(138 * tone));
      const g = Math.min(255, Math.round(98 * tone));
      const b = Math.min(255, Math.round(66 * tone));
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(x0, 0, w, size);

      // Subtle vertical wood grain streaks along each plank
      for (let s = 0; s < 14; s++) {
        const gx = x0 + 4 + rand() * (w - 8);
        const dark = rand() > 0.45;
        ctx.fillStyle = dark ? 'rgba(42,24,12,0.16)' : 'rgba(205,162,118,0.12)';
        ctx.fillRect(gx, 0, 1.5 + rand() * 2.5, size);
      }

      // Crisp dark beveled plank joint seam + soft catch-light lip
      ctx.fillStyle = 'rgba(32,19,10,0.68)';
      ctx.fillRect(x0, 0, 3, size);
      ctx.fillStyle = 'rgba(218,176,132,0.22)';
      ctx.fillRect(x0 + 3, 0, 2, size);
    }

    // Subtle horizontal nail/weathering band
    for (const yBand of [size * 0.06, size * 0.94]) {
      ctx.fillStyle = 'rgba(26,16,8,0.28)';
      ctx.fillRect(0, yBand, size, 8);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/** Generates a soft woven linen sail cloth texture with delicate timber lattice stitching. */
function createSailClothTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, size, size);
    grad.addColorStop(0, '#eef3ff');
    grad.addColorStop(0.55, '#dce5f7');
    grad.addColorStop(1, '#c5d1ec');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    // Subtle woven fabric horizontal/vertical ribbing & wooden lattice slats
    ctx.strokeStyle = 'rgba(92,108,145,0.24)';
    ctx.lineWidth = 3;
    for (let y = 32; y < size; y += 32) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(size, y);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(72,88,124,0.3)';
    ctx.lineWidth = 5;
    ctx.strokeRect(3, 3, size - 6, size - 6);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Builds the iconic 4-tier stepped Storybook Windmill (matching Gambar 1!):
 * - Chiseled limestone brick ground foundation with dark recessed doorway
 * - 3 stepped warm vertical-plank wooden stories with cornice ledges & glowing window
 * - Steep terracotta shingle gable roof + giant rotating 4-blade linen sails
 */
export function buildStorybookWindmill(
  biome: BiomeConfig,
  root: THREE.Group,
  disposables: Array<{ dispose: () => void }>,
): AnimatedWindmillRecord[] {
  if (biome.id !== 'SEC_01') return [];

  const pbr = getPbrMasonryTextures();
  const woodTex = createWoodPlankTexture();
  const sailTex = createSailClothTexture();
  disposables.push(woodTex, sailTex);

  const stoneMat = new THREE.MeshStandardNodeMaterial({
    map: pbr.albedoMap,
    normalMap: pbr.normalMap,
    normalScale: new THREE.Vector2(0.95, 0.95),
    roughness: 0.92,
    metalness: 0.04,
    color: new THREE.Color('#cfc9bc'),
  });
  const woodMat = new THREE.MeshStandardNodeMaterial({
    map: woodTex,
    roughness: 0.88,
    metalness: 0.03,
  });
  const trimMat = new THREE.MeshStandardNodeMaterial({
    color: new THREE.Color('#473020'),
    roughness: 0.9,
    metalness: 0.04,
  });
  const roofMat = new THREE.MeshStandardNodeMaterial({
    map: pbr.roofAlbedoMap,
    roughness: 0.86,
    metalness: 0.04,
    color: new THREE.Color('#c85a43'),
  });
  const doorMat = new THREE.MeshStandardNodeMaterial({
    color: new THREE.Color('#1d191c'),
    roughness: 0.96,
  });
  const windowMat = new THREE.MeshStandardNodeMaterial({
    color: new THREE.Color('#3a2c24'),
    emissive: new THREE.Color('#fbbf24'),
    emissiveIntensity: 0.72,
    roughness: 0.5,
  });
  const sailMat = new THREE.MeshStandardNodeMaterial({
    map: sailTex,
    roughness: 0.74,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });
  disposables.push(stoneMat, woodMat, trimMat, roofMat, doorMat, windowMat, sailMat);

  const millGroup = new THREE.Group();
  millGroup.name = 'StorybookWindmill';

  const addBox = (
    w: number,
    h: number,
    d: number,
    y: number,
    mat: THREE.Material,
    x = 0,
    z = 0,
    rx = 0,
    rz = 0,
  ) => {
    const geo = new THREE.BoxGeometry(w, h, d);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, 0, rz);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    millGroup.add(mesh);
    disposables.push(geo);
    return mesh;
  };

  // Tier 1: Grounded Stone Masonry Plinth (sunk -0.8m below terrain so slopes never float!)
  addBox(6.8, 4.2, 6.8, 1.3, stoneMat);
  addBox(7.05, 0.34, 7.05, 3.45, trimMat);
  // Dark recessed doorway + warm stone threshold step on the front (+Z) face
  addBox(1.6, 2.75, 0.35, 1.45, doorMat, 0.45, 3.32);
  addBox(2.2, 0.36, 0.9, 0.18, stoneMat, 0.45, 3.72);

  // Tier 2: Lower Timber Plank Story
  addBox(6.1, 4.1, 6.1, 5.6, woodMat);
  addBox(6.35, 0.32, 6.35, 7.72, trimMat);

  // Tier 3: Mid Timber Plank Story + recessed warm loft window on side & front
  addBox(5.2, 3.9, 5.2, 9.75, woodMat);
  addBox(5.45, 0.3, 5.45, 11.78, trimMat);
  addBox(0.95, 1.15, 0.25, 9.95, windowMat, -2.56, 0.2);
  addBox(0.95, 1.15, 0.25, 9.95, windowMat, 2.56, 0.2);

  // Tier 4: Upper Loft Tower + Steep Pitched Terracotta Shingle Gable Roof
  addBox(4.3, 3.7, 4.3, 13.7, woodMat);

  // Gable triangular wooden front/back pediments (4-sided prism rotated to gable peak)
  const gableGeo = new THREE.CylinderGeometry(0.05, 2.95, 2.35, 4);
  gableGeo.rotateY(Math.PI / 4);
  gableGeo.scale(1.06, 1.0, 1.06);
  const gableMesh = new THREE.Mesh(gableGeo, trimMat);
  gableMesh.position.set(0, 16.65, 0);
  gableMesh.castShadow = true;
  millGroup.add(gableMesh);
  disposables.push(gableGeo);

  // Dual pitched terracotta shingle roof slopes + ridge beam (matches Gambar 1's iconic red gable!)
  addBox(3.55, 0.34, 5.35, 16.45, roofMat, -1.28, 0, 0, 0.72);
  addBox(3.55, 0.34, 5.35, 16.45, roofMat, 1.28, 0, 0, -0.72);
  addBox(0.42, 0.44, 5.55, 17.72, trimMat, 0, 0);

  // Giant Animated 4-Blade Windmill Rotor mounted cleanly on the front gable (+Z)
  const rotor = new THREE.Group();
  rotor.position.set(0.35, 15.1, 2.55);

  const hubGeo = new THREE.BoxGeometry(0.95, 0.95, 1.35);
  const hub = new THREE.Mesh(hubGeo, trimMat);
  hub.castShadow = true;
  rotor.add(hub);
  disposables.push(hubGeo);

  const sparGeo = new THREE.BoxGeometry(0.34, 10.6, 0.34);
  const sailGeo = new THREE.BoxGeometry(2.15, 8.75, 0.1);
  const battenGeo = new THREE.BoxGeometry(2.25, 0.16, 0.18);
  disposables.push(sparGeo, sailGeo, battenGeo);

  for (let b = 0; b < 4; b++) {
    const arm = new THREE.Group();
    arm.rotation.z = (b * Math.PI) / 2 + 0.14;

    const spar = new THREE.Mesh(sparGeo, trimMat);
    spar.position.set(0, 5.3, 0.15);
    spar.castShadow = true;
    arm.add(spar);

    // Wide pale-ivory woven sail panel offset cleanly along one edge of the timber spar!
    const sail = new THREE.Mesh(sailGeo, sailMat);
    sail.position.set(1.22, 5.95, 0.2);
    sail.rotation.y = 0.08;
    sail.castShadow = true;
    sail.receiveShadow = true;
    arm.add(sail);

    // 4 horizontal wooden cross-battens bracing the linen sail frame
    for (let r = 0; r < 4; r++) {
      const bat = new THREE.Mesh(battenGeo, trimMat);
      bat.position.set(1.2, 2.4 + r * 2.35, 0.22);
      arm.add(bat);
    }

    rotor.add(arm);
  }

  millGroup.add(rotor);

  const gy = getTerrainHeight(WINDMILL_SITE.x, WINDMILL_SITE.z);
  millGroup.position.set(WINDMILL_SITE.x, gy, WINDMILL_SITE.z);
  // Face South-East toward the central courtyard & player spawn so sails spin majestically in full view!
  millGroup.rotation.y = 0.72;
  root.add(millGroup);

  return [{ rotor, speed: 0.52 }];
}

/** Evaluates a crisp multi-octave ridged alpine silhouette profile (0..1) along normalized horizon u. */
function sampleAlpineRidge(u: number, seed: number): number {
  const ridged = (freq: number, phase: number) =>
    1.0 - Math.abs(Math.sin(u * Math.PI * 2 * freq + phase));
  const m1 = Math.pow(ridged(3.0, seed * 1.1), 1.7) * 0.44;
  const m2 = Math.pow(ridged(7.0, seed * 2.3 + 0.8), 1.85) * 0.28;
  const m3 = Math.pow(ridged(15.0, seed * 3.7 - 0.5), 1.6) * 0.14;
  const m4 = Math.pow(ridged(31.0, seed * 5.1 + 1.4), 1.5) * 0.08;
  const crag = (Math.sin(u * Math.PI * 2 * 67 + seed * 9.1) * 0.5 + 0.5) * 0.035;
  return Math.min(1.0, m1 + m2 + m3 + m4 + crag);
}

/**
 * Generates a razor-crisp 2048x512 3-layer pure atmospheric Mountain Silhouette panorama texture
 * framing the East & West horizons (zero lumpy 3D cones — pure Miyazaki / Firewatch / Small Magic skyline!).
 */
function createMountainSilhouetteTexture(biome: BiomeConfig): THREE.CanvasTexture {
  const width = 2048;
  const height = 512;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.clearRect(0, 0, width, height);

    // Three layered atmospheric depth palettes (Far Misty Peak -> Mid Ridge -> Near Foothill Silhouette)
    const layers =
      biome.id === 'SEC_02'
        ? [
            { top: 'rgba(122,42,26,0.58)', bot: 'rgba(140,45,18,0.08)', maxH: 0.72, baseH: 0.14, seed: 1.4 },
            { top: 'rgba(84,26,18,0.76)', bot: 'rgba(116,38,16,0.18)', maxH: 0.52, baseH: 0.1, seed: 3.9 },
            { top: 'rgba(54,18,16,0.88)', bot: 'rgba(82,28,15,0.28)', maxH: 0.34, baseH: 0.06, seed: 6.7 },
          ]
        : biome.id === 'SEC_03'
          ? [
              { top: 'rgba(84,54,158,0.55)', bot: 'rgba(40,16,90,0.08)', maxH: 0.72, baseH: 0.14, seed: 1.4 },
              { top: 'rgba(52,32,118,0.75)', bot: 'rgba(34,14,78,0.18)', maxH: 0.52, baseH: 0.1, seed: 3.9 },
              { top: 'rgba(30,18,74,0.88)', bot: 'rgba(24,12,62,0.28)', maxH: 0.34, baseH: 0.06, seed: 6.7 },
            ]
          : [
              // SEC_01: Pure delicate studio-painted sapphire-mist mountain silhouettes fading cleanly into horizon haze!
              { top: 'rgba(138,178,216,0.62)', bot: 'rgba(205,234,252,0.04)', maxH: 0.76, baseH: 0.14, seed: 1.4 },
              { top: 'rgba(104,148,192,0.78)', bot: 'rgba(196,228,248,0.08)', maxH: 0.54, baseH: 0.1, seed: 3.9 },
              { top: 'rgba(78,122,166,0.88)', bot: 'rgba(186,222,245,0.12)', maxH: 0.34, baseH: 0.06, seed: 6.7 },
            ];

    // Weight silhouette height prominently across EAST (u≈0.25) & WEST (u≈0.75) horizons, gentle low saddle at N/S
    const eastWestEnvelope = (u: number) => {
      const ang = u * Math.PI * 2;
      const ew = Math.abs(Math.sin(ang)); // 1.0 at East & West, 0.0 at pure North & South
      return 0.12 + 0.88 * Math.pow(ew, 0.85);
    };

    for (const layer of layers) {
      const grad = ctx.createLinearGradient(0, height * (1 - layer.maxH), 0, height);
      grad.addColorStop(0.0, layer.top);
      grad.addColorStop(0.68, layer.top);
      grad.addColorStop(1.0, layer.bot);

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(0, height);
      for (let x = 0; x <= width; x += 2) {
        const u = x / width;
        const env = eastWestEnvelope(u);
        const ridge = sampleAlpineRidge(u, layer.seed);
        const hNorm = (layer.baseH + ridge * (layer.maxH - layer.baseH)) * env;
        const y = height * (1.0 - hNorm);
        ctx.lineTo(x, y);
      }
      ctx.lineTo(width, height);
      ctx.closePath();
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Builds crisp, pure-silhouette East & West distant Alpine Mountain Ranges on a giant
 * open-ended sky-horizon cylinder (`r = 760m`) that automatically harmonizes with Day, Sunset & Night fog!
 */
export function buildDistantMountainRanges(
  biome: BiomeConfig,
  root: THREE.Group,
  disposables: Array<{ dispose: () => void }>,
): void {
  const tex = createMountainSilhouetteTexture(biome);
  // Open cylindrical sky-horizon ring wrapping at r = 760m (well behind floating islands, gentle 7-9 deg skyline!)
  const geo = new THREE.CylinderGeometry(760, 760, 175, 72, 1, true);
  // Align cylinder seam to South (+Z) so u=0.25 sits East (+X) and u=0.75 sits West (-X)
  geo.rotateY(Math.PI);

  const mat = new THREE.MeshBasicNodeMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide,
    fog: true,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'DistantMountainSilhouettes';
  mesh.position.y = 44;
  mesh.renderOrder = -1;
  root.add(mesh);
  disposables.push(tex, geo, mat);
}
