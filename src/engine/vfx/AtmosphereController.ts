import * as THREE from 'three/webgpu';
import {
  abs,
  atan,
  clamp,
  color,
  cos,
  dot,
  float,
  max,
  min,
  mix,
  mx_noise_float,
  normalize,
  positionLocal,
  pow,
  sin,
  smoothstep,
  sqrt,
  time,
  uniform,
  vec3,
} from 'three/tsl';
import type { BiomeConfig, ElementType, TimeOfDayMood } from '../../types/arena';
import { getTimeOfDayProfile, TIME_OF_DAY_ORDER } from './timeOfDayPresets';

export interface SkyDomeBundle {
  material: THREE.MeshBasicNodeMaterial;
  uBaseZenith: THREE.UniformNode<'color'>;
  uBaseMid: THREE.UniformNode<'color'>;
  uBaseHorizon: THREE.UniformNode<'color'>;
  uBaseSunColor: THREE.UniformNode<'color'>;
  uSunDir: THREE.UniformNode<'vec3'>;
  uMoodNight: THREE.UniformNode<'float'>;
  uSunVis: THREE.UniformNode<'float'>;
  uTakeoverZenith: THREE.UniformNode<'color'>;
  uTakeoverMid: THREE.UniformNode<'color'>;
  uTakeoverHorizon: THREE.UniformNode<'color'>;
  uTakeoverMix: THREE.UniformNode<'float'>;
  uStormFlash: THREE.UniformNode<'float'>;
}

interface TakeoverPalette {
  zenith: string;
  mid: string;
  horizon: string;
  fog: string;
  fogDensityMult: number;
  sunColor: string;
  sunIntensityMult: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensityMult: number;
  stormFlashes: boolean;
}

const TAKEOVER_PALETTES: Record<ElementType, TakeoverPalette> = {
  Fire: {
    zenith: '#2b0305',
    mid: '#8f160c',
    horizon: '#ff4b1f',
    fog: '#70140d',
    fogDensityMult: 1.45,
    sunColor: '#ff7b47',
    sunIntensityMult: 0.92,
    hemiSky: '#ff6e40',
    hemiGround: '#3d100a',
    hemiIntensityMult: 0.85,
    stormFlashes: false,
  },
  Thunder: {
    zenith: '#030714',
    mid: '#0c1c3e',
    horizon: '#1e3c72',
    fog: '#0d1b38',
    fogDensityMult: 1.55,
    sunColor: '#93c5fd',
    sunIntensityMult: 0.42,
    hemiSky: '#38bdf8',
    hemiGround: '#0f172a',
    hemiIntensityMult: 0.58,
    stormFlashes: true,
  },
  Dark: {
    zenith: '#070112',
    mid: '#280747',
    horizon: '#6d168f',
    fog: '#1e0633',
    fogDensityMult: 1.65,
    sunColor: '#e879f9',
    sunIntensityMult: 0.45,
    hemiSky: '#a855f7',
    hemiGround: '#11041c',
    hemiIntensityMult: 0.55,
    stormFlashes: true,
  },
};

export function createSkyDomeMaterial(biome: BiomeConfig): SkyDomeBundle {
  const mat = new THREE.MeshBasicNodeMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });

  const sunVec = new THREE.Vector3(...biome.sunPosition).normalize();
  const uBaseZenith = uniform(new THREE.Color(biome.skyZenith));
  const uBaseMid = uniform(new THREE.Color(biome.skyMid));
  const uBaseHorizon = uniform(new THREE.Color(biome.skyHorizon));
  const uBaseSunColor = uniform(new THREE.Color(biome.sunColor));
  const uSunDir = uniform(sunVec.clone());
  const uMoodNight = uniform(biome.id === 'SEC_03' ? 1.0 : 0.0);
  const uSunVis = uniform(1.0);
  const uTakeoverZenith = uniform(new THREE.Color('#2b0305'));
  const uTakeoverMid = uniform(new THREE.Color('#8f160c'));
  const uTakeoverHorizon = uniform(new THREE.Color('#ff4b1f'));
  const uTakeoverMix = uniform(0.0);
  const uStormFlash = uniform(0.0);

  const dir = normalize(positionLocal);
  const h = clamp(dir.y, 0.0, 1.0);

  const zenith = mix(uBaseZenith, uTakeoverZenith, uTakeoverMix);
  const mid = mix(uBaseMid, uTakeoverMid, uTakeoverMix);
  const horizon = mix(uBaseHorizon, uTakeoverHorizon, uTakeoverMix);
  const sunCol = mix(uBaseSunColor, uTakeoverHorizon, uTakeoverMix.mul(0.65));

  const lowerMix = mix(horizon, mid, smoothstep(0.0, 0.26, h));
  const skyGradient = mix(lowerMix, zenith, smoothstep(0.22, 0.8, h));

  // ── 1. Radiant Multi-Layered Sun (Photosphere + Scattering Corona + Subtle Solar Rays) ──
  const worldUp = new THREE.Vector3(0, 1, 0);
  const sunRightV = new THREE.Vector3().crossVectors(worldUp, sunVec).normalize();
  const sunUpV = new THREE.Vector3().crossVectors(sunVec, sunRightV).normalize();
  const sunDir = normalize(uSunDir);
  const sunRight = vec3(sunRightV.x, sunRightV.y, sunRightV.z);
  const sunUp = vec3(sunUpV.x, sunUpV.y, sunUpV.z);

  const sunDot = max(dot(dir, sunDir), 0.0);
  const sunVisibility = float(1.0).sub(uTakeoverMix.mul(0.55)).mul(uSunVis);
  const sunCore = smoothstep(0.998, 0.9994, sunDot);
  const sunLimb = smoothstep(0.9958, 0.9988, sunDot).sub(sunCore).max(0.0);
  const sunInnerCorona = pow(sunDot, 220.0).mul(1.1);
  const sunOuterHalo = pow(sunDot, 28.0).mul(0.36).add(pow(sunDot, 6.5).mul(0.12));

  // Subtle animated golden solar rays radiating from the sun disc
  const sunAngle = atan(dot(dir, sunUp), dot(dir, sunRight));
  const rayA = pow(cos(sunAngle.mul(6.0).add(time.mul(0.09))).mul(0.5).add(0.5), 4.0);
  const rayB = pow(cos(sunAngle.mul(10.0).sub(time.mul(0.06))).mul(0.5).add(0.5), 5.0);
  const sunRays = rayA.mul(0.6).add(rayB.mul(0.4)).mul(pow(sunDot, 72.0)).mul(0.45);
  const solarColor = color('#fffef2')
    .mul(sunCore.mul(1.95))
    .add(mix(sunCol, color('#ffc857'), 0.68).mul(sunLimb.mul(1.45).add(sunInnerCorona).add(sunRays)))
    .add(mix(sunCol, color('#ffe2a8'), 0.45).mul(sunOuterHalo))
    .mul(sunVisibility);

  // ── 2. High-Art Cratered Lunar Moon (3D Sphere Normal + Lunar Maria + Impact Craters + Phase Terminator) ──
  const moonVec = new THREE.Vector3(
    biome.id === 'SEC_01' ? -0.62 : -0.54,
    biome.id === 'SEC_01' ? 0.39 : 0.44,
    -0.68,
  ).normalize();
  const moonRightV = new THREE.Vector3().crossVectors(worldUp, moonVec).normalize();
  const moonUpV = new THREE.Vector3().crossVectors(moonVec, moonRightV).normalize();
  const moonLightV = new THREE.Vector3().copy(sunVec).lerp(moonVec, 0.32).normalize();
  const moonDir = vec3(moonVec.x, moonVec.y, moonVec.z);
  const moonRight = vec3(moonRightV.x, moonRightV.y, moonRightV.z);
  const moonUp = vec3(moonUpV.x, moonUpV.y, moonUpV.z);
  const moonLightDir = vec3(moonLightV.x, moonLightV.y, moonLightV.z);

  const moonAngRadius = float(biome.id === 'SEC_03' ? 0.066 : 0.058);
  const mU = dot(dir, moonRight).div(moonAngRadius);
  const mV = dot(dir, moonUp).div(moonAngRadius);
  const mZ = dot(dir, moonDir);
  const mR2 = mU.mul(mU).add(mV.mul(mV));
  const mR = sqrt(mR2);
  const moonDisc = smoothstep(1.01, 0.96, mR).mul(smoothstep(0.0, 0.25, mZ));

  const sphereZ = sqrt(max(float(0.001), float(1.0).sub(min(mR2, float(0.999)))));
  const moonNormal = normalize(moonRight.mul(mU).add(moonUp.mul(mV)).add(moonDir.mul(sphereZ)));
  const moonSurf = vec3(mU, mV, sphereZ);

  // Authentic lunar basalt maria + layered crater rims & highland dust
  const mariaBase = mx_noise_float(moonSurf.mul(2.35).add(vec3(0.4, -0.2, 0.8)))
    .mul(0.62)
    .add(mx_noise_float(moonSurf.mul(5.1).add(vec3(-1.1, 0.6, 0.3))).mul(0.38));
  const mariaMask = smoothstep(-0.08, 0.38, mariaBase);
  const craterField = abs(mx_noise_float(moonSurf.mul(9.2).add(vec3(2.4, -1.7, 0.9))));
  const craterRim = smoothstep(0.14, 0.04, craterField).mul(0.24);
  const craterPit = smoothstep(0.04, 0.0, craterField).mul(0.22);
  const microDust = mx_noise_float(moonSurf.mul(18.5)).mul(0.07);

  const moonHighland = biome.id === 'SEC_03' ? color('#eef2ff') : color('#f6f8ff');
  const moonMaria = biome.id === 'SEC_03' ? color('#6e7aa8') : color('#8e9cb8');
  const moonAlbedo = mix(moonMaria, moonHighland, mariaMask)
    .add(vec3(craterRim, craterRim, craterRim))
    .sub(vec3(craterPit, craterPit, craterPit))
    .add(vec3(microDust, microDust, microDust));

  // Waxing gibbous 3D spherical lighting facing the Sun + soft night earthshine
  const nightFactor = max(uMoodNight, uTakeoverMix);
  const sunPhaseDot = dot(moonNormal, moonLightDir);
  const moonLit = smoothstep(-0.18, 0.48, sunPhaseDot);
  const moonTint = mix(
    biome.id === 'SEC_02' ? color('#ffe4cc') : color('#f2f6ff'),
    color('#e9d5ff'),
    nightFactor.mul(0.5),
  );
  const moonLimbGlow = pow(float(1.0).sub(sphereZ), 2.5).mul(moonLit).mul(0.32);
  const moonSurfaceCol = moonAlbedo
    .mul(moonTint)
    .mul(moonLit.mul(mix(float(1.18), float(1.52), nightFactor)).add(nightFactor.mul(0.18)))
    .add(moonTint.mul(moonLimbGlow));

  // In daytime sky, shadowed crescent fades gently into sky blue like a real daytime moon; at night/eclipse, full disc pops!
  const moonAlpha = moonDisc.mul(mix(moonLit.mul(0.92).add(0.1), float(0.99), nightFactor));
  const moonDot = max(mZ, 0.0);
  const moonHalo = pow(moonDot, 48.0)
    .mul(mix(float(0.22), float(0.62), nightFactor))
    .add(pow(moonDot, 10.0).mul(nightFactor.mul(0.16)));
  const moonHaloCol = mix(color('#dbeafe'), color('#c4b5fd'), nightFactor).mul(moonHalo);

  // ── 3. Subtle Crisp Upper-Sky Starfield (twinkles in Moonlit Night, Cyber-Night & Sky Takeovers) ──
  const starRaw = mx_noise_float(dir.mul(92.0).add(vec3(1.7, 3.1, -2.4)));
  const starSparkle = pow(smoothstep(0.64, 0.86, starRaw), 3.5);
  const starTwinkle = sin(time.mul(2.4).add(dir.x.mul(55.0)).add(dir.z.mul(41.0))).mul(0.3).add(0.7);
  const starVis = max(uMoodNight.mul(0.9), uTakeoverMix.mul(0.75))
    .mul(smoothstep(0.1, 0.45, h))
    .mul(float(1.0).sub(moonDisc));
  const starCol = color('#e2e8ff').mul(starSparkle).mul(starTwinkle).mul(starVis).mul(1.75);

  const c1 = mx_noise_float(vec3(dir.x.mul(3.2).add(time.mul(0.018)), dir.z.mul(3.2), 1.4));
  const c2 = mx_noise_float(vec3(dir.x.mul(6.8).sub(time.mul(0.025)), dir.z.mul(6.8), 4.1));
  const cirrus = smoothstep(0.14, 0.72, c1.mul(0.65).add(c2.mul(0.35)))
    .mul(smoothstep(0.05, 0.34, h))
    .mul(smoothstep(0.9, 0.42, h));
  const cloudColor = mix(mix(color('#fffdf5'), uBaseHorizon.mul(1.15), uMoodNight.mul(0.7)), uTakeoverHorizon.mul(1.4), uTakeoverMix);
  const cloudStrength = mix(float(biome.id === 'SEC_01' ? 0.3 : 0.12), float(0.58), uTakeoverMix);
  const horizonGlow = pow(float(1.0).sub(abs(dir.y)), 5.5).mul(mix(float(0.22), float(0.48), uTakeoverMix));

  // Dramatic lightning-lit storm clouds flash across the sky dome during Thunder/Dark cataclysms
  const stormPatch = smoothstep(0.35, 0.82, c2.mul(0.5).add(0.5)).mul(smoothstep(0.08, 0.55, h));
  const flashCol = mix(uTakeoverHorizon, color('#e0f2fe'), float(0.55))
    .mul(uStormFlash)
    .mul(stormPatch.mul(0.75).add(0.25));

  const baseSky = skyGradient
    .add(starCol)
    .add(moonHaloCol)
    .add(horizon.mul(horizonGlow));
  const skyWithMoon = mix(baseSky, moonSurfaceCol, clamp(moonAlpha, 0.0, 1.0));

  mat.colorNode = skyWithMoon
    .add(cloudColor.mul(cirrus).mul(cloudStrength))
    .add(solarColor)
    .add(flashCol);

  return {
    material: mat, uBaseZenith, uBaseMid, uBaseHorizon, uBaseSunColor, uSunDir, uMoodNight, uSunVis,
    uTakeoverZenith, uTakeoverMid, uTakeoverHorizon, uTakeoverMix, uStormFlash,
  };
}

/**
 * Manages live sky-dome, fog, and sun/hemisphere atmosphere takeovers for Cataclysm & Sovereign spells:
 * - Fire Meteor / Solar Sun: transforms sky into blazing apocalyptic crimson red
 * - Thunder Storm Judgment / Supernova: darkens arena into brooding lightning-flashing indigo storm
 * - Dark Eclipse / Singularity: plunges sky into violet eclipse twilight
 */
export class AtmosphereController {
  private skyMesh: THREE.Mesh | null = null;
  private skyBundle: SkyDomeBundle | null = null;
  private biome: BiomeConfig | null = null;
  private fogRef: THREE.FogExp2 | null = null;
  private hemiRef: THREE.HemisphereLight | null = null;
  private sunRef: THREE.DirectionalLight | null = null;

  private activeElement: ElementType = 'Fire';
  private timeOfDay: TimeOfDayMood = 'day';
  private baseSunIntensity = 2.55;
  private baseHemiIntensity = 1.05;
  private baseFogDensity = 0.00078;
  private targetMix = 0;
  private currentMix = 0;
  private holdRemaining = 0;
  private flashIntensity = 0;
  private flashCooldown = 0;

  private readonly baseFogColor = new THREE.Color();
  private readonly targetFogColor = new THREE.Color();
  private readonly baseSunColor = new THREE.Color();
  private readonly targetSunColor = new THREE.Color();
  private readonly baseHemiSky = new THREE.Color();
  private readonly targetHemiSky = new THREE.Color();
  private readonly baseHemiGround = new THREE.Color();
  private readonly targetHemiGround = new THREE.Color();

  public setBiome(
    scene: THREE.Scene,
    biome: BiomeConfig,
    hemiLight: THREE.HemisphereLight | null,
    sunLight: THREE.DirectionalLight | null,
  ): void {
    this.disposeSky(scene);
    this.biome = biome;
    this.hemiRef = hemiLight;
    this.sunRef = sunLight;

    const skyGeo = new THREE.SphereGeometry(680, 40, 28);
    this.skyBundle = createSkyDomeMaterial(biome);
    this.skyMesh = new THREE.Mesh(skyGeo, this.skyBundle.material);
    scene.add(this.skyMesh);

    const fog = new THREE.FogExp2(biome.fogColor, biome.fogDensity);
    scene.fog = fog;
    this.fogRef = fog;

    this.currentMix = 0;
    this.targetMix = 0;
    this.holdRemaining = 0;
    this.flashIntensity = 0;
    this.setTimeOfDay(this.timeOfDay);
  }

  public getTimeOfDay(): TimeOfDayMood { return this.timeOfDay; }

  public cycleTimeOfDay(): TimeOfDayMood {
    const idx = TIME_OF_DAY_ORDER.indexOf(this.timeOfDay);
    this.setTimeOfDay(TIME_OF_DAY_ORDER[(idx + 1) % TIME_OF_DAY_ORDER.length]);
    return this.timeOfDay;
  }

  public setTimeOfDay(mood: TimeOfDayMood): void {
    this.timeOfDay = mood;
    if (!this.biome || !this.skyBundle) return;
    const p = getTimeOfDayProfile(this.biome, mood);
    this.skyBundle.uBaseZenith.value.set(p.skyZenith);
    this.skyBundle.uBaseMid.value.set(p.skyMid);
    this.skyBundle.uBaseHorizon.value.set(p.skyHorizon);
    this.skyBundle.uBaseSunColor.value.set(p.sunColor);
    this.skyBundle.uSunDir.value.set(...p.sunPosition).normalize();
    this.skyBundle.uMoodNight.value = p.nightFactor;
    this.skyBundle.uSunVis.value = p.sunVisibility;

    this.baseFogColor.set(p.fogColor);
    this.baseSunColor.set(p.sunColor);
    this.baseHemiSky.set(p.hemiSky);
    this.baseHemiGround.set(p.hemiGround);
    this.baseSunIntensity = p.sunIntensity;
    this.baseHemiIntensity = p.hemiIntensity;
    this.baseFogDensity = this.biome.fogDensity * p.fogDensityMult;

    if (this.fogRef) { this.fogRef.color.set(p.fogColor); this.fogRef.density = this.baseFogDensity; }
    if (this.hemiRef) {
      this.hemiRef.color.set(p.hemiSky);
      this.hemiRef.groundColor.set(p.hemiGround);
      this.hemiRef.intensity = p.hemiIntensity;
    }
    if (this.sunRef) {
      this.sunRef.color.set(p.sunColor);
      this.sunRef.intensity = p.sunIntensity;
      this.sunRef.position.set(...p.sunPosition);
    }
  }

  public triggerTakeover(element: ElementType, intensity = 0.92, holdSec = 3.2): void {
    this.activeElement = element;
    this.targetMix = Math.max(this.targetMix, Math.min(1, intensity));
    this.holdRemaining = Math.max(this.holdRemaining, holdSec);

    const pal = TAKEOVER_PALETTES[element];
    if (this.skyBundle) {
      this.skyBundle.uTakeoverZenith.value.set(pal.zenith);
      this.skyBundle.uTakeoverMid.value.set(pal.mid);
      this.skyBundle.uTakeoverHorizon.value.set(pal.horizon);
    }
    this.targetFogColor.set(pal.fog);
    this.targetSunColor.set(pal.sunColor);
    this.targetHemiSky.set(pal.hemiSky);
    this.targetHemiGround.set(pal.hemiGround);
  }

  public pulseSkyFlash(strength = 1.0): void {
    this.flashIntensity = Math.max(this.flashIntensity, strength);
  }

  public reset(): void {
    this.targetMix = 0;
    this.holdRemaining = 0;
    this.flashIntensity = 0;
  }

  public update(dt: number): void {
    if (!this.biome || !this.skyBundle) return;

    if (this.holdRemaining > 0) {
      this.holdRemaining = Math.max(0, this.holdRemaining - dt);
      if (this.holdRemaining <= 0) this.targetMix = 0;
    }

    const rate = this.targetMix > this.currentMix ? 2.4 : 0.72;
    this.currentMix += (this.targetMix - this.currentMix) * Math.min(1, dt * rate);
    if (this.currentMix < 0.002 && this.targetMix === 0) this.currentMix = 0;

    const pal = TAKEOVER_PALETTES[this.activeElement];
    if (pal.stormFlashes && this.currentMix > 0.35) {
      this.flashCooldown -= dt;
      if (this.flashCooldown <= 0) {
        this.flashIntensity = Math.max(this.flashIntensity, 0.55 + Math.random() * 0.65);
        this.flashCooldown = 0.45 + Math.random() * 1.1;
      }
    }
    this.flashIntensity = Math.max(0, this.flashIntensity - dt * 4.8);

    const m = this.currentMix;
    this.skyBundle.uTakeoverMix.value = m;
    this.skyBundle.uStormFlash.value = this.flashIntensity;

    if (this.fogRef) {
      this.fogRef.color.copy(this.baseFogColor).lerp(this.targetFogColor, m);
      this.fogRef.density = this.baseFogDensity * (1 + (pal.fogDensityMult - 1) * m);
    }
    if (this.sunRef) {
      this.sunRef.color.copy(this.baseSunColor).lerp(this.targetSunColor, m);
      const flashBoost = this.flashIntensity * (pal.stormFlashes ? 1.4 : 0.35);
      this.sunRef.intensity = this.baseSunIntensity * (1 + (pal.sunIntensityMult - 1) * m) + flashBoost;
    }
    if (this.hemiRef) {
      this.hemiRef.color.copy(this.baseHemiSky).lerp(this.targetHemiSky, m);
      this.hemiRef.groundColor.copy(this.baseHemiGround).lerp(this.targetHemiGround, m);
      this.hemiRef.intensity = this.baseHemiIntensity * (1 + (pal.hemiIntensityMult - 1) * m) + this.flashIntensity * 0.4;
    }
  }

  public disposeSky(scene: THREE.Scene): void {
    if (this.skyMesh) {
      scene.remove(this.skyMesh);
      this.skyMesh.geometry.dispose();
      this.skyBundle?.material.dispose();
      this.skyMesh = null;
      this.skyBundle = null;
    }
  }
}
