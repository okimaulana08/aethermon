import * as THREE from 'three/webgpu';
import {
  clamp,
  color,
  cos,
  max,
  mix,
  mx_noise_float,
  sin,
  smoothstep,
  texture,
  time,
  uniform,
  uv,
  vec2,
  vec3,
} from 'three/tsl';
import type { ElementType } from '../../types/arena';

export interface VfxTextureAtlas {
  smokePuff: THREE.Texture;
  fireSheet: THREE.Texture;
  thunderSheet: THREE.Texture;
  darkVortex: THREE.Texture;
  tornadoWall: THREE.Texture;
  tornadoRibbon: THREE.Texture;
  shockwaveRing: THREE.CanvasTexture;
}

let cachedAtlas: VfxTextureAtlas | null = null;

function createRadialShockwaveTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, size, size);
    const cx = size * 0.5;
    const cy = size * 0.5;

    // 1. Soft atmospheric energy halo behind the blast front
    const halo = ctx.createRadialGradient(cx, cy, size * 0.16, cx, cy, size * 0.48);
    halo.addColorStop(0.0, 'rgba(0,0,0,0)');
    halo.addColorStop(0.58, 'rgba(130,130,130,0.32)');
    halo.addColorStop(0.76, 'rgba(255,255,255,0.92)');
    halo.addColorStop(0.84, 'rgba(220,220,220,0.58)');
    halo.addColorStop(1.0, 'rgba(0,0,0,0)');
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, size, size);

    // 2. Razor-crisp radiating blast-wind speed streaks & jagged shock spikes
    let s = 42917;
    const rand = () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
    ctx.save();
    ctx.translate(cx, cy);
    for (let i = 0; i < 84; i++) {
      const ang = (i / 84) * Math.PI * 2 + (rand() - 0.5) * 0.05;
      const rIn = size * (0.24 + rand() * 0.1);
      const rOut = size * (0.4 + rand() * 0.085);
      const w = 1.4 + rand() * 3.8;
      ctx.save();
      ctx.rotate(ang);
      const grad = ctx.createLinearGradient(rIn, 0, rOut, 0);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(0.45, `rgba(255,255,255,${(0.45 + rand() * 0.5).toFixed(2)})`);
      grad.addColorStop(0.82, 'rgba(255,255,255,0.95)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.strokeStyle = grad;
      ctx.lineWidth = w;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(rIn, 0);
      ctx.lineTo(rOut, (rand() - 0.5) * 4.5);
      ctx.stroke();
      ctx.restore();
    }

    // 3. Secondary thin crisp inner shock ring
    ctx.strokeStyle = 'rgba(255,255,255,0.72)';
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.arc(0, 0, size * 0.355, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function loadVfxImage(url: string, isColor: boolean, repeat = false): THREE.Texture {
  const loader = new THREE.TextureLoader();
  const tex = loader.load(url);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4;
  return tex;
}

/** Singleton cached AAA VFX texture atlas loaded directly from `public/textures/vfx/`. */
export function getVfxTextureAtlas(): VfxTextureAtlas {
  if (cachedAtlas) return cachedAtlas;
  cachedAtlas = {
    smokePuff: loadVfxImage('/textures/vfx/volumetric_smoke_puff.jpg', false),
    fireSheet: loadVfxImage('/textures/vfx/fire_burst_sheet.jpg', true),
    thunderSheet: loadVfxImage('/textures/vfx/thunder_arc_sheet.jpg', true),
    darkVortex: loadVfxImage('/textures/vfx/dark_void_vortex.jpg', true),
    tornadoWall: loadVfxImage('/textures/vfx/tornado_vortex_wall.jpg', false, true),
    tornadoRibbon: loadVfxImage('/textures/vfx/tornado_vortex_ribbon.jpg', false, true),
    shockwaveRing: createRadialShockwaveTexture(),
  };
  return cachedAtlas;
}

const SHOCK_TINTS: Record<ElementType, [string, string]> = {
  Fire: ['#fb923c', '#fff7ed'],
  Thunder: ['#38bdf8', '#f0f9ff'],
  Dark: ['#a855f7', '#fae8ff'],
};

/**
 * Razor-Sharp AAA Elemental Sprite-Sheet Burst / Corona Billboard Shader:
 * Samples a specific 2x2 quadrant of our AI-painted Fire / Thunder sprite sheets
 * (or the full Dark Abyssal Void Vortex plate) with crisp luma-extracted alpha & live heat swirl.
 */
export function createTexturedElementalBurstMaterial(
  element: ElementType,
  cellIndex: 0 | 1 | 2 | 3 = 0,
  spinSpeed = 0.0,
): { material: THREE.MeshBasicNodeMaterial; uOpacity: THREE.UniformNode<'float'> } {
  const atlas = getVfxTextureAtlas();
  const uOpacity = uniform(1.0);
  const mat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });

  const baseUv = uv();
  const centered = baseUv.sub(0.5);
  const ang = time.mul(spinSpeed);
  const cs = cos(ang);
  const sn = sin(ang);
  const rotUv = vec2(
    centered.x.mul(cs).sub(centered.y.mul(sn)),
    centered.x.mul(sn).add(centered.y.mul(cs)),
  ).add(0.5);

  // Subtle live plasma distortion keeps painted sprites feeling alive & boiling
  const warp = mx_noise_float(vec3(rotUv.mul(4.5), time.mul(4.2))).mul(0.018);
  const safeUv = clamp(rotUv.add(warp), 0.02, 0.98);

  let sampleTex: THREE.Texture;
  let finalUv: THREE.Node<'vec2'>;
  if (element === 'Dark') {
    sampleTex = atlas.darkVortex;
    finalUv = safeUv;
  } else {
    sampleTex = element === 'Thunder' ? atlas.thunderSheet : atlas.fireSheet;
    // 2x2 quadrant mapping (Three.js V=0 is bottom, V=1 is top!)
    const colOff = cellIndex === 1 || cellIndex === 3 ? 0.5 : 0.0;
    const rowOff = cellIndex === 0 || cellIndex === 1 ? 0.5 : 0.0;
    finalUv = vec2(
      safeUv.x.mul(0.46).add(colOff + 0.02),
      safeUv.y.mul(0.46).add(rowOff + 0.02),
    );
  }

  const rgb = texture(sampleTex, finalUv).rgb;
  const peak = max(rgb.r, max(rgb.g, rgb.b));
  const edgeMask = smoothstep(0.5, 0.36, centered.length());
  const lumaAlpha = smoothstep(0.04, 0.42, peak).mul(edgeMask);

  mat.colorNode = rgb.mul(element === 'Dark' ? 1.7 : 1.95);
  mat.opacityNode = clamp(lumaAlpha.mul(uOpacity), 0.0, 1.0);
  return { material: mat, uOpacity };
}

/**
 * Crisp Textured Radial Wind-Streak Shockwave Disc Material (replaces plain Torus rings!).
 */
export function createTexturedShockwaveRingMaterial(
  element: ElementType,
): { material: THREE.MeshBasicNodeMaterial; uOpacity: THREE.UniformNode<'float'> } {
  const atlas = getVfxTextureAtlas();
  const [outerHex, coreHex] = SHOCK_TINTS[element];
  const uOpacity = uniform(0.95);
  const mat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });

  const baseUv = uv();
  const c = baseUv.sub(0.5);
  const ang = time.mul(1.8);
  const cs = cos(ang);
  const sn = sin(ang);
  const rotUv = clamp(
    vec2(c.x.mul(cs).sub(c.y.mul(sn)), c.x.mul(sn).add(c.y.mul(cs))).add(0.5),
    0.0,
    1.0,
  );
  const mask = texture(atlas.shockwaveRing, rotUv).r;
  const col = mix(color(outerHex), color(coreHex), smoothstep(0.38, 0.88, mask));
  mat.colorNode = col.mul(2.15);
  mat.opacityNode = clamp(smoothstep(0.04, 0.45, mask).mul(uOpacity), 0.0, 1.0);
  return { material: mat, uOpacity };
}
