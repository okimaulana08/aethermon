import * as THREE from 'three/webgpu';
import type { ElementType } from '../../types/arena';

export type MagicSealLayer = 'outer' | 'star' | 'inner';

const TEX_SIZE = 1024;
const HALF = TEX_SIZE / 2;
const textureCache = new Map<string, THREE.CanvasTexture>();

function strokeCircle(ctx: CanvasRenderingContext2D, r: number, lw: number, alpha = 1): void {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.arc(HALF, HALF, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function strokePolygon(ctx: CanvasRenderingContext2D, sides: number, r: number, rot: number, lw: number, alpha = 1): void {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.lineWidth = lw;
  ctx.beginPath();
  for (let i = 0; i <= sides; i++) {
    const a = rot + (i / sides) * Math.PI * 2;
    const x = HALF + Math.cos(a) * r;
    const y = HALF + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.stroke();
  ctx.restore();
}

function strokeStarPolygon(ctx: CanvasRenderingContext2D, points: number, step: number, r: number, rot: number, lw: number): void {
  ctx.save();
  ctx.lineWidth = lw;
  ctx.beginPath();
  for (let i = 0; i <= points; i++) {
    const idx = (i * step) % points;
    const a = rot + (idx / points) * Math.PI * 2;
    const x = HALF + Math.cos(a) * r;
    const y = HALF + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.stroke();
  ctx.restore();
}

/** Draws razor-sharp geometric arcane/cyber runic characters around a circular band. */
function drawArcaneGlyphRing(ctx: CanvasRenderingContext2D, radius: number, count: number, size: number, seedOffset: number): void {
  ctx.save();
  ctx.lineCap = 'square';
  ctx.lineJoin = 'miter';
  ctx.lineWidth = Math.max(2.5, size * 0.14);

  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2;
    const g = (i * 7 + seedOffset) % 10;
    ctx.save();
    ctx.translate(HALF + Math.cos(angle) * radius, HALF + Math.sin(angle) * radius);
    ctx.rotate(angle + Math.PI / 2);
    const s = size * 0.48;
    ctx.beginPath();
    // Vertical rune stem + angular geometric strokes (authentic Frieren/Genshin sigil aesthetic)
    if (g === 0) {
      ctx.moveTo(0, -s); ctx.lineTo(0, s);
      ctx.moveTo(0, -s * 0.6); ctx.lineTo(s * 0.7, -s * 0.1);
      ctx.moveTo(0, s * 0.2); ctx.lineTo(-s * 0.65, -s * 0.3);
    } else if (g === 1) {
      ctx.moveTo(-s * 0.6, s); ctx.lineTo(0, -s); ctx.lineTo(s * 0.6, s);
      ctx.moveTo(-s * 0.45, 0.15 * s); ctx.lineTo(s * 0.45, 0.15 * s);
    } else if (g === 2) {
      ctx.moveTo(-s * 0.55, -s); ctx.lineTo(s * 0.55, 0); ctx.lineTo(-s * 0.55, s);
      ctx.moveTo(0, -s); ctx.lineTo(0, s);
    } else if (g === 3) {
      ctx.moveTo(-s * 0.6, -s * 0.8); ctx.lineTo(s * 0.6, -s * 0.8);
      ctx.moveTo(0, -s * 0.8); ctx.lineTo(0, s);
      ctx.moveTo(-s * 0.5, s * 0.35); ctx.lineTo(s * 0.5, -s * 0.2);
    } else if (g === 4) {
      ctx.moveTo(0, -s); ctx.lineTo(s * 0.65, 0); ctx.lineTo(0, s); ctx.lineTo(-s * 0.65, 0); ctx.closePath();
      ctx.moveTo(0, -s * 0.45); ctx.lineTo(0, s * 0.45);
    } else if (g === 5) {
      ctx.moveTo(-s * 0.6, -s); ctx.lineTo(-s * 0.6, s);
      ctx.moveTo(s * 0.6, -s); ctx.lineTo(s * 0.6, s);
      ctx.moveTo(-s * 0.6, -s * 0.3); ctx.lineTo(s * 0.6, s * 0.3);
    } else if (g === 6) {
      ctx.moveTo(-s * 0.6, -s * 0.5); ctx.lineTo(0, -s); ctx.lineTo(s * 0.6, -s * 0.5);
      ctx.moveTo(0, -s); ctx.lineTo(0, s);
      ctx.moveTo(-s * 0.45, s * 0.65); ctx.lineTo(s * 0.45, s * 0.65);
    } else if (g === 7) {
      ctx.moveTo(-s * 0.55, -s); ctx.lineTo(s * 0.55, s);
      ctx.moveTo(s * 0.55, -s); ctx.lineTo(-s * 0.55, s);
      ctx.moveTo(-s * 0.65, 0); ctx.lineTo(s * 0.65, 0);
    } else if (g === 8) {
      ctx.moveTo(s * 0.5, -s * 0.8); ctx.lineTo(-s * 0.5, -s * 0.8); ctx.lineTo(-s * 0.5, s * 0.8); ctx.lineTo(s * 0.5, s * 0.8);
      ctx.moveTo(-s * 0.5, 0); ctx.lineTo(s * 0.4, 0);
    } else {
      ctx.moveTo(-s * 0.55, s); ctx.lineTo(-s * 0.55, -s * 0.6); ctx.lineTo(s * 0.55, -s); ctx.lineTo(s * 0.55, s * 0.4);
      ctx.moveTo(-s * 0.2, 0); ctx.lineTo(s * 0.2, 0);
    }
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}

function drawOuterLayer(ctx: CanvasRenderingContext2D, element: ElementType): void {
  const spokes = element === 'Fire' ? 6 : element === 'Thunder' ? 8 : 5;
  strokeCircle(ctx, 486, 6, 1.0);
  strokeCircle(ctx, 470, 2.5, 0.82);
  strokeCircle(ctx, 404, 5, 0.95);
  strokeCircle(ctx, 390, 2, 0.65);

  // 72 Precision compass degree ticks around rim
  ctx.save();
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * Math.PI * 2;
    const major = i % 6 === 0;
    const r0 = major ? 452 : 462;
    const r1 = 482;
    ctx.lineWidth = major ? 4.5 : 2;
    ctx.globalAlpha = major ? 0.95 : 0.6;
    ctx.beginPath();
    ctx.moveTo(HALF + Math.cos(a) * r0, HALF + Math.sin(a) * r0);
    ctx.lineTo(HALF + Math.cos(a) * r1, HALF + Math.sin(a) * r1);
    ctx.stroke();
  }
  ctx.restore();

  // Sharp arcane runic script band
  drawArcaneGlyphRing(ctx, 434, element === 'Thunder' ? 32 : 28, 34, element === 'Fire' ? 1 : element === 'Thunder' ? 4 : 7);

  // Cardinal vertex medallions & ornamental spikes
  for (let i = 0; i < spokes; i++) {
    const a = (i / spokes) * Math.PI * 2 - Math.PI / 2;
    const cx = HALF + Math.cos(a) * 404;
    const cy = HALF + Math.sin(a) * 404;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(a);
    ctx.fillStyle = '#000000';
    ctx.beginPath(); ctx.arc(0, 0, 26, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(0, 0, 26, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(0, 0, 14, 0, Math.PI * 2); ctx.stroke();
    // Outer sharp spear crest pointing outward
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(26, -9); ctx.lineTo(96, 0); ctx.lineTo(26, 9); ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}

function drawStarLayer(ctx: CanvasRenderingContext2D, element: ElementType): void {
  strokeCircle(ctx, 372, 4.5, 0.95);
  strokeCircle(ctx, 356, 2, 0.7);
  strokeCircle(ctx, 214, 4, 0.9);

  if (element === 'Fire') {
    // Double-bordered crisp Hexagram (two opposing equilateral triangles) + 12 radiant solar rays
    strokePolygon(ctx, 3, 368, -Math.PI / 2, 7.5, 1.0);
    strokePolygon(ctx, 3, 344, -Math.PI / 2, 3.0, 0.75);
    strokePolygon(ctx, 3, 368, Math.PI / 2, 7.5, 1.0);
    strokePolygon(ctx, 3, 344, Math.PI / 2, 3.0, 0.75);
    strokePolygon(ctx, 6, 368, -Math.PI / 2, 3.5, 0.75);
    // 12 Radiant sun spikes between inner and outer circle
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      ctx.save();
      ctx.translate(HALF, HALF);
      ctx.rotate(a);
      ctx.lineWidth = i % 2 === 0 ? 4 : 2.5;
      ctx.beginPath();
      ctx.moveTo(214, 0);
      ctx.lineTo(i % 2 === 0 ? 356 : 318, 0);
      ctx.stroke();
      ctx.restore();
    }
  } else if (element === 'Thunder') {
    // Double-bordered crisp Octagram (two rotated squares) + hexagonal cyber-circuit chevrons
    strokePolygon(ctx, 4, 370, 0, 7.5, 1.0);
    strokePolygon(ctx, 4, 346, 0, 3.0, 0.75);
    strokePolygon(ctx, 4, 370, Math.PI / 4, 7.5, 1.0);
    strokePolygon(ctx, 4, 346, Math.PI / 4, 3.0, 0.75);
    strokePolygon(ctx, 8, 304, Math.PI / 8, 3.2, 0.8);
    // Cyber-circuit lightning chevrons radiating across the 8 axes
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      ctx.save();
      ctx.translate(HALF, HALF);
      ctx.rotate(a);
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(214, 0); ctx.lineTo(256, -18); ctx.lineTo(298, 18); ctx.lineTo(356, 0);
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(368, 0, 9, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
  } else {
    // Sharp 5-point Pentagram + inverted pentagon + eclipse crescent moons
    strokeStarPolygon(ctx, 5, 2, 370, -Math.PI / 2, 7.5);
    strokeStarPolygon(ctx, 5, 2, 344, -Math.PI / 2, 3.0);
    strokePolygon(ctx, 5, 368, Math.PI / 2, 4.0, 0.85);
    strokePolygon(ctx, 10, 295, -Math.PI / 2, 2.5, 0.65);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 - Math.PI / 2;
      ctx.save();
      ctx.translate(HALF + Math.cos(a) * 316, HALF + Math.sin(a) * 316);
      ctx.rotate(a);
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(0, 0, 22, -Math.PI * 0.72, Math.PI * 0.72); ctx.stroke();
      ctx.beginPath(); ctx.arc(9, 0, 17, -Math.PI * 0.62, Math.PI * 0.62); ctx.stroke();
      ctx.restore();
    }
  }
}

function drawInnerLayer(ctx: CanvasRenderingContext2D, element: ElementType): void {
  const spokes = element === 'Fire' ? 6 : element === 'Thunder' ? 8 : 5;
  strokeCircle(ctx, 210, 5.5, 1.0);
  strokeCircle(ctx, 192, 2.5, 0.75);
  strokeCircle(ctx, 126, 4.5, 0.95);
  strokeCircle(ctx, 64, 3.5, 0.9);
  drawArcaneGlyphRing(ctx, 158, 16, 28, element === 'Fire' ? 2 : element === 'Thunder' ? 5 : 9);

  // Sharp inner compass needles & core diamond
  for (let i = 0; i < spokes; i++) {
    const a = (i / spokes) * Math.PI * 2;
    ctx.save();
    ctx.translate(HALF, HALF);
    ctx.rotate(a);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(64, -7); ctx.lineTo(132, 0); ctx.lineTo(64, 7); ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}

/** Generates and caches razor-sharp 1024x1024 monochrome Sacred Geometry textures per element & layer. */
export function getMagicSealTexture(element: ElementType, layer: MagicSealLayer): THREE.CanvasTexture {
  const key = `${element}_${layer}`;
  const cached = textureCache.get(key);
  if (cached) return cached;

  const canvas = document.createElement('canvas');
  canvas.width = TEX_SIZE;
  canvas.height = TEX_SIZE;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, TEX_SIZE, TEX_SIZE);
  ctx.strokeStyle = '#ffffff';
  ctx.fillStyle = '#ffffff';
  ctx.shadowColor = 'rgba(255, 255, 255, 0.65)';
  ctx.shadowBlur = 10;

  if (layer === 'outer') drawOuterLayer(ctx, element);
  else if (layer === 'star') drawStarLayer(ctx, element);
  else drawInnerLayer(ctx, element);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  textureCache.set(key, tex);
  return tex;
}
