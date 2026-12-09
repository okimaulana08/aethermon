import * as THREE from 'three/webgpu';
import { getMagicSealTexture } from '../shaders/magicCircleTextures';

export interface ShowcaseStudioRig {
  envTex: THREE.CanvasTexture;
  floorTex: THREE.CanvasTexture;
  accentLight: THREE.PointLight;
  ringOuter: THREE.Mesh;
  ringInner: THREE.Mesh;
  ringMat: THREE.MeshBasicNodeMaterial;
}

/**
 * Generates a WebGPU-native Equirectangular Studio Softbox reflection map (no WebGL PMREM needed).
 * Gives metallic armor, gold trim, obsidian plates, and crystals rich sculptural specular depth.
 */
export function createStudioSoftboxEnvTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  // Deep smooth slate studio cyclorama gradient
  const bg = ctx.createLinearGradient(0, 0, 0, 256);
  bg.addColorStop(0.0, '#1e293b');
  bg.addColorStop(0.42, '#131d31');
  bg.addColorStop(0.55, '#0b1222');
  bg.addColorStop(1.0, '#050811');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 256);

  const drawSoftbox = (cx: number, cy: number, rx: number, ry: number, core: string, mid: string) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, ry / rx);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
    g.addColorStop(0, core);
    g.addColorStop(0.45, mid);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  // Overhead warm-white main softbox + cool side fill + crisp rear rim softbox
  drawSoftbox(155, 58, 95, 34, 'rgba(255,250,242,0.92)', 'rgba(255,244,225,0.28)');
  drawSoftbox(365, 86, 85, 32, 'rgba(186,230,253,0.68)', 'rgba(125,211,252,0.18)');
  drawSoftbox(256, 32, 130, 24, 'rgba(226,232,240,0.45)', 'rgba(148,163,184,0.1)');

  const tex = new THREE.CanvasTexture(canvas);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Smooth dark studio floor vignette fading seamlessly into the cyclorama backdrop. */
export function createStudioFloorTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(256, 256, 20, 256, 256, 252);
  g.addColorStop(0.0, 'rgba(30,41,59,0.55)');
  g.addColorStop(0.45, 'rgba(15,23,42,0.25)');
  g.addColorStop(1.0, 'rgba(7,12,26,0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 512);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Builds balanced 3-point sculptural lighting, softbox IBL, and holographic pedestal deck. */
export function buildShowcaseStudioRig(scene: THREE.Scene, stageRoot: THREE.Group): ShowcaseStudioRig {
  const envTex = createStudioSoftboxEnvTexture();
  scene.environment = envTex;
  scene.environmentIntensity = 0.8;

  const hemi = new THREE.HemisphereLight('#dbeafe', '#111827', 0.56);
  const key = new THREE.DirectionalLight('#fff8f0', 1.62);
  key.position.set(6.5, 10.5, 9.5);
  const fill = new THREE.DirectionalLight('#93c5fd', 0.48);
  fill.position.set(-8, 4.5, 6.5);
  const backRim = new THREE.DirectionalLight('#e0f2fe', 0.92);
  backRim.position.set(-4, 7.5, -10);
  const accentLight = new THREE.PointLight('#f97316', 2.2, 9.5, 1.8);
  accentLight.position.set(0, 0.28, 0);
  scene.add(hemi, key, fill, backRim, accentLight);

  const baseMat = new THREE.MeshStandardNodeMaterial({ color: '#0f172a', roughness: 0.42, metalness: 0.62 });
  const trimMat = new THREE.MeshStandardNodeMaterial({ color: '#1e293b', roughness: 0.28, metalness: 0.78 });
  const basePlinth = new THREE.Mesh(new THREE.CylinderGeometry(4.4, 5.1, 0.55, 48), baseMat);
  basePlinth.position.y = -0.28;
  const innerDeck = new THREE.Mesh(new THREE.CylinderGeometry(3.6, 3.85, 0.16, 48), trimMat);
  innerDeck.position.y = 0.06;

  const ringMat = new THREE.MeshBasicNodeMaterial({
    map: getMagicSealTexture('Fire', 'star'),
    color: new THREE.Color('#f97316').multiplyScalar(1.35),
    transparent: true, opacity: 0.72, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  });
  const ringOuter = new THREE.Mesh(new THREE.PlaneGeometry(8.4, 8.4), ringMat);
  ringOuter.rotation.x = -Math.PI / 2;
  ringOuter.position.y = 0.16;

  const innerMat = new THREE.MeshBasicNodeMaterial({
    map: getMagicSealTexture('Fire', 'inner'),
    color: new THREE.Color('#fde047').multiplyScalar(1.15),
    transparent: true, opacity: 0.52, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  });
  const ringInner = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 4.6), innerMat);
  ringInner.rotation.x = -Math.PI / 2;
  ringInner.position.y = 0.18;

  const floorTex = createStudioFloorTexture();
  const floorMat = new THREE.MeshBasicNodeMaterial({ map: floorTex, transparent: true, depthWrite: false });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(36, 36), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.55;

  stageRoot.add(floor, basePlinth, innerDeck, ringOuter, ringInner);
  return { envTex, floorTex, accentLight, ringOuter, ringInner, ringMat };
}
