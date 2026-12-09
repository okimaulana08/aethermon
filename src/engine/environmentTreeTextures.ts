import * as THREE from 'three/webgpu';
import {
  abs,
  attribute,
  cameraPosition,
  clamp,
  color,
  cos,
  dot,
  float,
  mix,
  mx_noise_float,
  normalViewGeometry,
  normalWorldGeometry,
  normalize,
  positionLocal,
  positionWorld,
  pow,
  sin,
  smoothstep,
  texture,
  time,
  uv,
  vec2,
  vec3,
} from 'three/tsl';
import type { BiomeConfig } from '../types/arena';

function createRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Draws a single painterly rounded-lobed broadleaf oak leaf onto a 2D canvas.
 * Brightness value `lum` (0..255) is stored in RGB so TSL tints cleanly with zero dark fringes.
 */
function drawPainterlyOakLeaf(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rx: number,
  ry: number,
  rot: number,
  lum: number,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.fillStyle = `rgb(${lum},${lum},${lum})`;
  ctx.beginPath();
  // Soft 3-lobed Ghibli / Small-Magic oak silhouette (rounded lush crown leaf)
  ctx.moveTo(0, ry * 0.95);
  ctx.bezierCurveTo(-rx * 0.92, ry * 0.65, -rx * 1.15, -ry * 0.05, -rx * 0.68, -ry * 0.45);
  ctx.bezierCurveTo(-rx * 0.82, -ry * 0.82, -rx * 0.25, -ry * 1.12, 0, -ry * 1.02);
  ctx.bezierCurveTo(rx * 0.25, -ry * 1.12, rx * 0.82, -ry * 0.82, rx * 0.68, -ry * 0.45);
  ctx.bezierCurveTo(rx * 1.15, -ry * 0.05, rx * 0.92, ry * 0.65, 0, ry * 0.95);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/**
 * Generates a crisp 512x512 Small-Magic style Broadleaf Oak Cluster alpha-cutout texture:
 * Dense central clump radiating into scalloped individual oak leaves with airy sky pinholes.
 */
export function createOakLeafClusterTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    const rand = createRng(77123);
    const cx = size * 0.5;
    const cy = size * 0.5;

    // Layer 1: Inner shadow-side dense leaf cluster core so silhouettes stay rich & painterly
    for (let i = 0; i < 30; i++) {
      const ang = (i / 30) * Math.PI * 2 + (rand() - 0.5) * 0.35;
      const dist = Math.sqrt(rand()) * size * 0.24;
      const lx = cx + Math.cos(ang) * dist;
      const ly = cy + Math.sin(ang) * dist;
      const rx = 32 + rand() * 24;
      const ry = 36 + rand() * 26;
      const lum = Math.round(168 + rand() * 34);
      drawPainterlyOakLeaf(ctx, lx, ly, rx, ry, ang + (rand() - 0.5) * 0.7, lum);
    }

    // Layer 2: Mid-ring billowing scalloped leaves creating organic silhouette lumps
    for (let i = 0; i < 36; i++) {
      const ang = (i / 36) * Math.PI * 2 + (rand() - 0.5) * 0.25;
      const lobeStretch = 1.0 + Math.sin(ang * 3 + 0.6) * 0.14 + Math.cos(ang * 5 - 0.4) * 0.09;
      const dist = (0.2 + rand() * 0.17) * size * lobeStretch;
      const lx = cx + Math.cos(ang) * dist;
      const ly = cy + Math.sin(ang) * dist;
      const rx = 26 + rand() * 20;
      const ry = 31 + rand() * 22;
      const lum = Math.round(196 + rand() * 38);
      drawPainterlyOakLeaf(ctx, lx, ly, rx, ry, ang + Math.PI * 0.5 + (rand() - 0.5) * 0.6, lum);
    }

    // Layer 3: Outer feathery sunlit tip leaves with tiny sky gaps peeking between them
    for (let i = 0; i < 26; i++) {
      const ang = (i / 26) * Math.PI * 2 + (rand() - 0.5) * 0.28;
      const dist = (0.32 + rand() * 0.11) * size;
      const lx = cx + Math.cos(ang) * dist;
      const ly = cy + Math.sin(ang) * dist;
      const rx = 18 + rand() * 14;
      const ry = 23 + rand() * 16;
      const lum = Math.round(224 + rand() * 31);
      drawPainterlyOakLeaf(ctx, lx, ly, rx, ry, ang + Math.PI * 0.5 + (rand() - 0.5) * 0.45, lum);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Draws a crisp stylized fern-like pine needle branchlet (herringbone pairs of tapered needles)
 * matching the iconic backlit pine silhouettes in Small Magic!
 */
function drawPineBranchlet(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  maxNeedleLen: number,
  pairs: number,
  baseLum: number,
  rand: () => number,
): void {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy);
  if (len < 1) return;
  const dirX = dx / len;
  const dirY = dy / len;
  const perpX = -dirY;
  const perpY = dirX;

  // Central woody twig spine
  ctx.strokeStyle = `rgb(${Math.max(120, baseLum - 35)},${Math.max(120, baseLum - 35)},${Math.max(120, baseLum - 35)})`;
  ctx.lineWidth = Math.max(4, maxNeedleLen * 0.14);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();

  // Spaced herringbone needle blades fanning forward toward the outer tip
  for (let i = 0; i <= pairs; i++) {
    const t = i / pairs;
    const px = x0 + dx * t;
    const py = y0 + dy * t;
    const taper = Math.sin(Math.min(1, t * 0.85 + 0.15) * Math.PI * 0.88);
    const nLen = maxNeedleLen * (0.42 + 0.72 * taper) * (0.88 + rand() * 0.24);
    const nWidth = Math.max(7.2, nLen * 0.28);

    for (const side of [-1, 1]) {
      const fwd = 0.56 + (rand() - 0.5) * 0.14;
      const out = (0.82 + (rand() - 0.5) * 0.14) * side;
      const tipX = px + (dirX * fwd + perpX * out) * nLen;
      const tipY = py + (dirY * fwd + perpY * out) * nLen;
      const lum = Math.min(255, Math.round(baseLum + t * 38 + (rand() - 0.3) * 26));

      ctx.fillStyle = `rgb(${lum},${lum},${lum})`;
      ctx.beginPath();
      ctx.moveTo(px - dirX * nWidth * 0.55, py - dirY * nWidth * 0.55);
      ctx.lineTo(px + dirX * nWidth * 0.65, py + dirY * nWidth * 0.65);
      ctx.lineTo(tipX, tipY);
      ctx.closePath();
      ctx.fill();
    }
  }

  // Pointed terminal tuft at tip of branchlet
  ctx.fillStyle = `rgb(${Math.min(255, baseLum + 48)},${Math.min(255, baseLum + 48)},${Math.min(255, baseLum + 48)})`;
  ctx.beginPath();
  ctx.moveTo(x1 - perpX * 8, y1 - perpY * 8);
  ctx.lineTo(x1 + perpX * 8, y1 + perpY * 8);
  ctx.lineTo(x1 + dirX * maxNeedleLen * 0.55, y1 + dirY * maxNeedleLen * 0.55);
  ctx.closePath();
  ctx.fill();
}

/**
 * Generates a crisp 512x512 Small-Magic Conifer Pine Bough alpha-cutout texture:
 * Base at bottom center (v = 0, attached to trunk) fanning upward/outward to feathery tip (v = 1).
 */
export function createPineFrondTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    const rand = createRng(99107);
    const cx = size * 0.5;

    // 4 flanking lateral fern-like sub-boughs fanning out on left & right
    drawPineBranchlet(ctx, cx, size * 0.86, cx - size * 0.38, size * 0.56, 56, 7, 178, rand);
    drawPineBranchlet(ctx, cx, size * 0.84, cx + size * 0.39, size * 0.54, 56, 7, 182, rand);
    drawPineBranchlet(ctx, cx, size * 0.64, cx - size * 0.34, size * 0.3, 50, 7, 196, rand);
    drawPineBranchlet(ctx, cx, size * 0.62, cx + size * 0.35, size * 0.28, 50, 7, 200, rand);
    drawPineBranchlet(ctx, cx, size * 0.44, cx - size * 0.22, size * 0.16, 40, 5, 214, rand);
    drawPineBranchlet(ctx, cx, size * 0.42, cx + size * 0.23, size * 0.15, 40, 5, 218, rand);

    // Primary central pine bough spine running cleanly from trunk base to pointed outer tip
    drawPineBranchlet(ctx, cx, size * 0.96, cx, size * 0.08, 68, 12, 205, rand);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/** Warm earthy painterly bark material for Small-Magic Oak & Pine trunks (clean vertical grain, subtle base moss). */
export function createSmallMagicBarkMaterial(
  biome: BiomeConfig,
  isPine: boolean,
): THREE.MeshStandardNodeMaterial {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.94, metalness: 0.02 });
  const baseHex =
    biome.id === 'SEC_01'
      ? isPine
        ? '#4a3528'
        : '#624634'
      : biome.treeTrunkColor;
  const darkHex =
    biome.id === 'SEC_01'
      ? isPine
        ? '#2e2018'
        : '#402c20'
      : '#161212';

  const grain = mx_noise_float(
    vec3(positionWorld.x.mul(3.6), positionWorld.y.mul(0.75), positionWorld.z.mul(3.6)),
  )
    .mul(0.5)
    .add(0.5);
  const fineGrain = mx_noise_float(positionWorld.mul(6.5)).mul(0.14).add(0.93);
  const barkCol = mix(color(darkHex), color(baseHex), smoothstep(0.18, 0.85, grain)).mul(fineGrain);
  const baseRootMoss =
    biome.id === 'SEC_01' ? smoothstep(0.75, 0.05, positionLocal.y).mul(0.28) : float(0.0);

  // Subtle trunk wind flex synchronized with canopy sway
  const flex = smoothstep(1.2, isPine ? 11.5 : 5.5, positionLocal.y);
  const swayX = sin(time.mul(1.35).add(positionWorld.x.mul(0.08))).mul(0.08).mul(flex);
  const swayZ = cos(time.mul(1.15).add(positionWorld.z.mul(0.08))).mul(0.06).mul(flex);
  mat.positionNode = positionLocal.add(vec3(swayX, 0.0, swayZ));
  mat.colorNode = mix(barkCol, color('#3b5b33'), baseRootMoss);
  return mat;
}

export type TreeSpeciesKind = 'oak' | 'pine';

/**
 * Small-Magic / Studio Ghibli Alpha-Cutout Foliage TSL Material:
 * - Crisp CanvasTexture leaf-cluster / pine-frond alpha cutout (ZERO blobby spheres!)
 * - Soft 3-tone painterly shading driven by transferred smooth crown normals + per-vertex AO (`aLeafMeta`)
 * - Warm backlit subsurface translucency when sun shines behind foliage (Gambar 2 glow!)
 * - Synchronized cloud shadows + organic wind sway & delicate leaf-tip flutter
 */
export function createSmallMagicFoliageMaterial(
  biome: BiomeConfig,
  species: TreeSpeciesKind,
  leafTex: THREE.CanvasTexture,
): THREE.MeshStandardNodeMaterial {
  const isPine = species === 'pine';
  const mat = new THREE.MeshStandardNodeMaterial({
    side: THREE.DoubleSide,
    roughness: 0.9,
    metalness: 0.0,
    alphaTest: isPine ? 0.42 : 0.46,
  });

  const vUv = uv();
  const leafMeta = attribute('aLeafMeta', 'vec2'); // x = crown AO (0..1), y = cluster variation (0..1)
  const treeTint = attribute('aTreeTint', 'vec3'); // per-tree instance organic tint
  const crownAo = leafMeta.x;
  const clusterVar = leafMeta.y;

  // Whole-tree breeze sway + delicate per-leaf flutter
  const heightFlex = smoothstep(isPine ? 1.8 : 3.4, isPine ? 12.6 : 9.2, positionLocal.y);
  const breezeX = sin(time.mul(1.35).add(positionWorld.x.mul(0.08))).mul(0.11).mul(heightFlex);
  const breezeZ = cos(time.mul(1.15).add(positionWorld.z.mul(0.08))).mul(0.08).mul(heightFlex);
  const flutterAmt = isPine ? vUv.y.mul(0.09) : float(0.075);
  const flutter = sin(
    time.mul(2.85).add(positionWorld.x.mul(0.65)).add(positionWorld.z.mul(0.55)).add(clusterVar.mul(6.28)),
  ).mul(flutterAmt);
  mat.positionNode = positionLocal.add(
    vec3(breezeX.add(flutter), flutter.mul(0.35), breezeZ.add(flutter.mul(0.7))),
  );

  // Unflipped smooth transferred crown normal prevents DoubleSide backface normal inversion!
  mat.normalNode = normalViewGeometry;

  // Sample alpha cutout & per-leaf painted luminance richness from procedural atlas
  const texSample = texture(leafTex, vUv);
  const leafBrushLum = clamp(texSample.r.mul(0.42).add(0.64), 0.74, 1.15);

  // Directional sun-aware Ghibli 3-tone ramp using unflipped transferred spherical/conical crown normals!
  const sunVec = new THREE.Vector3(...biome.sunPosition).normalize();
  const sunDir = vec3(sunVec.x, sunVec.y, sunVec.z);
  const nDotSun = dot(normalWorldGeometry, sunDir).mul(0.5).add(0.5);
  const upBias = normalWorldGeometry.y.mul(0.5).add(0.5);
  const sunWeight = clamp(
    nDotSun.mul(0.44).add(upBias.mul(0.38)).add(crownAo.mul(0.36)).sub(0.18),
    0.0,
    1.0,
  );

  // Palette closely calibrated to Small Magic reference screenshots (Gambar 1 Oak + Gambar 2 Pine)
  const shadowHex =
    biome.id === 'SEC_01'
      ? isPine
        ? '#1b3c29'
        : '#374f39'
      : biome.id === 'SEC_02'
        ? '#45120d'
        : '#1e1345';
  const midHex =
    biome.id === 'SEC_01'
      ? isPine
        ? '#2e6f38'
        : '#5a9638'
      : biome.treeCanopyPrimary;
  const sunlitHex =
    biome.id === 'SEC_01'
      ? isPine
        ? '#6ac244'
        : '#c5e23f'
      : biome.treeCanopySecondary;

  const deepCol = color(shadowHex);
  const midCol = color(midHex);
  const sunCol = color(sunlitHex);
  const midToSun = mix(midCol, sunCol, smoothstep(0.52, 0.92, sunWeight.add(clusterVar.mul(0.12))));
  const foliageBase = mix(deepCol, midToSun, smoothstep(0.14, 0.64, sunWeight));

  // Synchronized Zelda-style cloud shadow drifting softly across the forest canopy
  const cloudRaw = mx_noise_float(
    vec3(positionWorld.xz.mul(0.011).add(vec2(time.mul(0.036), time.mul(0.02))), 2.3),
  )
    .mul(0.5)
    .add(0.5);
  const cloudMul = mix(float(0.84), float(1.06), smoothstep(0.22, 0.74, cloudRaw));

  mat.colorNode = foliageBase.mul(leafBrushLum).mul(treeTint).mul(cloudMul);
  mat.opacityNode = texSample.a;

  // Warm backlit subsurface translucency when sun shines behind canopy rims / pine fronds!
  const viewDir = normalize(cameraPosition.sub(positionWorld));
  const rimFresnel = pow(clamp(float(1.0).sub(abs(dot(normalWorldGeometry, viewDir))), 0.0, 1.0), 2.4);
  const sunBacklit = pow(clamp(dot(viewDir.negate(), sunDir), 0.0, 1.0), 3.0);
  const tipMask = isPine
    ? smoothstep(0.28, 0.95, vUv.y).mul(crownAo)
    : smoothstep(0.52, 0.98, crownAo).mul(smoothstep(0.3, 0.85, upBias));
  const glowCol = color(
    biome.id === 'SEC_01' ? (isPine ? '#7edc4c' : '#dff255') : biome.treeRimColor,
  );
  const backlitBoost = sunBacklit.mul(0.46).add(rimFresnel.mul(0.2));
  mat.emissiveNode = glowCol.mul(tipMask).mul(backlitBoost).mul(0.42);
  return mat;
}
