import * as THREE from 'three/webgpu';

export interface PbrMasonryTextures {
  albedoMap: THREE.CanvasTexture;
  roofAlbedoMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

let cachedTextures: PbrMasonryTextures | null = null;

function hash2(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function tileNoise(u: number, v: number, freq: number): number {
  const x = u * freq;
  const y = v * freq;
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const sx = xf * xf * (3 - 2 * xf);
  const sy = yf * yf * (3 - 2 * yf);

  const x0 = ((xi % freq) + freq) % freq;
  const x1 = (x0 + 1) % freq;
  const y0 = ((yi % freq) + freq) % freq;
  const y1 = (y0 + 1) % freq;

  const a = hash2(x0, y0);
  const b = hash2(x1, y0);
  const c = hash2(x0, y1);
  const d = hash2(x1, y1);
  return a + (b - a) * sx + (c + (d - c) * sx - (a + (b - a) * sx)) * sy;
}

/**
 * Generates seamless 512x512 hand-painted Small-Magic Architectural PBR maps:
 * - `albedoMap`: staggered chiseled medieval stone brick courses with mortar seams & subtle moss
 * - `roofAlbedoMap`: overlapping curved terracotta/clay cottage roof shingles with overlap AO
 * - `normalMap` & `roughnessMap`: Sobel tangent-space relief derived from carved block geometry
 */
export function getPbrMasonryTextures(): PbrMasonryTextures {
  if (cachedTextures) return cachedTextures;

  const size = 512;
  const height = new Float32Array(size * size);
  const stoneTone = new Float32Array(size * size);
  const mossFactor = new Float32Array(size * size);

  const rows = 4;
  const cols = 3;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    const rowF = v * rows;
    const rowIdx = Math.floor(rowF);
    const vLocal = rowF - rowIdx;

    for (let x = 0; x < size; x++) {
      const u = x / size;
      const stagger = rowIdx % 2 === 0 ? 0 : 0.5;
      const colF = (u * cols + stagger) % cols;
      const colIdx = Math.floor(colF);
      const uLocal = colF - colIdx;

      const grain =
        tileNoise(u, v, 10) * 0.45 +
        tileNoise(u, v, 24) * 0.3 +
        tileNoise(u, v, 48) * 0.16 +
        tileNoise(u, v, 96) * 0.09;

      // Subtle hand-chiselled mortar wobble so courses feel handcrafted, never sterile CAD grids
      const wobbleU = (tileNoise(u, v, 16) - 0.5) * 0.045;
      const wobbleV = (tileNoise(u + 0.3, v + 0.2, 16) - 0.5) * 0.05;
      const edgeU = Math.min(uLocal + wobbleU, 1 - uLocal - wobbleU);
      const edgeV = Math.min(vLocal + wobbleV, 1 - vLocal - wobbleV);
      const mortar = Math.min(1, Math.max(0, Math.min(edgeU * 1.15, edgeV) / 0.075));
      const bevel = mortar * mortar * (3 - 2 * mortar);

      const brickSeed = hash2(colIdx + 3.1, rowIdx + 7.7);
      const idx = y * size + x;
      stoneTone[idx] = 0.8 + (brickSeed - 0.5) * 0.22 + (grain - 0.5) * 0.18;
      // Delicate emerald moss specks nestled inside lower mortar crevices
      const mossNoise = tileNoise(u + 0.17, v + 0.41, 14);
      mossFactor[idx] = (1 - bevel) * Math.max(0, mossNoise - 0.54) * 1.45;
      height[idx] = Math.max(0, Math.min(1, (0.28 + 0.72 * bevel) * (0.76 + grain * 0.28)));
    }
  }

  const makeCanvas = () => {
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    return c;
  };

  const albCanvas = makeCanvas();
  const roofCanvas = makeCanvas();
  const nrmCanvas = makeCanvas();
  const rghCanvas = makeCanvas();

  const albCtx = albCanvas.getContext('2d')!;
  const roofCtx = roofCanvas.getContext('2d')!;
  const nrmCtx = nrmCanvas.getContext('2d')!;
  const rghCtx = rghCanvas.getContext('2d')!;

  const albImg = albCtx.createImageData(size, size);
  const roofImg = roofCtx.createImageData(size, size);
  const nrmImg = nrmCtx.createImageData(size, size);
  const rghImg = rghCtx.createImageData(size, size);

  const sampleH = (x: number, y: number) =>
    height[((y + size) % size) * size + ((x + size) % size)];

  const bumpStrength = 3.8;
  const shingleRows = 6;
  const shingleCols = 6;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    const sRowF = v * shingleRows;
    const sRow = Math.floor(sRowF);
    const sv = sRowF - sRow;

    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;
      const p4 = idx * 4;
      const h = height[idx];

      // 1. Hand-painted Stone Masonry Albedo (neutral-warm sculpted courses with mossy mortar)
      const baseStone = Math.max(0.45, Math.min(1.04, stoneTone[idx] * (0.58 + h * 0.48)));
      const mf = Math.min(0.65, mossFactor[idx]);
      const sr = Math.min(255, Math.round((baseStone * 246 * (1 - mf) + 74 * mf)));
      const sg = Math.min(255, Math.round((baseStone * 242 * (1 - mf) + 118 * mf)));
      const sb = Math.min(255, Math.round((baseStone * 234 * (1 - mf) + 64 * mf)));
      albImg.data[p4] = sr;
      albImg.data[p4 + 1] = sg;
      albImg.data[p4 + 2] = sb;
      albImg.data[p4 + 3] = 255;

      // 2. Overlapping Curved Terracotta Shingle Roof Albedo (neutral-warm high-contrast tile courses)
      const sStagger = sRow % 2 === 0 ? 0 : 0.5;
      const sColF = (u * shingleCols + sStagger) % shingleCols;
      const sCol = Math.floor(sColF);
      const su = sColF - sCol;
      const tileSeed = hash2(sCol + 11.3, sRow + 5.9);
      const archCurve = Math.sin(su * Math.PI);
      const sideSeam = Math.min(1, Math.min(su, 1 - su) / 0.08);
      // Strong dark overlap shadow tucked underneath each overlapping shingle bottom lip
      const overlapShadow = sv < 0.16 ? 0.52 + (sv / 0.16) * 0.48 : 1.0;
      const ridgeLight = 0.84 + archCurve * 0.18 + (1 - sv) * 0.1;
      const clayGrain = tileNoise(u, v, 32) * 0.12 - 0.06;
      const tileVal = Math.max(
        0.42,
        Math.min(1.12, (0.88 + (tileSeed - 0.5) * 0.22 + clayGrain) * overlapShadow * ridgeLight * (0.72 + 0.28 * sideSeam)),
      );
      roofImg.data[p4] = Math.min(255, Math.round(tileVal * 252));
      roofImg.data[p4 + 1] = Math.min(255, Math.round(tileVal * 232));
      roofImg.data[p4 + 2] = Math.min(255, Math.round(tileVal * 218));
      roofImg.data[p4 + 3] = 255;

      // 3. Tangent-Space Sobel Normal Map
      const dx =
        sampleH(x + 1, y - 1) + 2 * sampleH(x + 1, y) + sampleH(x + 1, y + 1) -
        (sampleH(x - 1, y - 1) + 2 * sampleH(x - 1, y) + sampleH(x - 1, y + 1));
      const dy =
        sampleH(x - 1, y + 1) + 2 * sampleH(x, y + 1) + sampleH(x + 1, y + 1) -
        (sampleH(x - 1, y - 1) + 2 * sampleH(x, y - 1) + sampleH(x + 1, y - 1));
      let nx = -dx * bumpStrength;
      let ny = -dy * bumpStrength;
      let nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;
      nrmImg.data[p4] = Math.round((nx * 0.5 + 0.5) * 255);
      nrmImg.data[p4 + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      nrmImg.data[p4 + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      nrmImg.data[p4 + 3] = 255;

      // 4. Roughness Map (matte mortar crevices vs crisp chiseled stone wear)
      const rVal = Math.round((0.95 - h * 0.34) * 255);
      rghImg.data[p4] = rVal;
      rghImg.data[p4 + 1] = rVal;
      rghImg.data[p4 + 2] = rVal;
      rghImg.data[p4 + 3] = 255;
    }
  }

  albCtx.putImageData(albImg, 0, 0);
  roofCtx.putImageData(roofImg, 0, 0);
  nrmCtx.putImageData(nrmImg, 0, 0);
  rghCtx.putImageData(rghImg, 0, 0);

  const configure = (canvas: HTMLCanvasElement, isColor: boolean): THREE.CanvasTexture => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 8;
    tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.needsUpdate = true;
    return tex;
  };

  cachedTextures = {
    albedoMap: configure(albCanvas, true),
    roofAlbedoMap: configure(roofCanvas, true),
    normalMap: configure(nrmCanvas, false),
    roughnessMap: configure(rghCanvas, false),
  };
  return cachedTextures;
}
