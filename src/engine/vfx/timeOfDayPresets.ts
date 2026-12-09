import type { BiomeConfig, TimeOfDayMood } from '../../types/arena';

export interface TimeOfDayProfile {
  skyZenith: string;
  skyMid: string;
  skyHorizon: string;
  sunColor: string;
  sunPosition: [number, number, number];
  fogColor: string;
  fogDensityMult: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  sunIntensity: number;
  nightFactor: number;
  sunVisibility: number;
}

export const TIME_OF_DAY_ORDER: readonly TimeOfDayMood[] = ['day', 'sunset', 'night'];

/** Computes curated sky, fog, directional light & celestial profiles for Day / Golden Sunset / Moonlit Night. */
export function getTimeOfDayProfile(biome: BiomeConfig, mood: TimeOfDayMood): TimeOfDayProfile {
  if (mood === 'sunset') {
    return {
      skyZenith: biome.id === 'SEC_03' ? '#12082b' : '#211c54',
      skyMid: biome.id === 'SEC_02' ? '#9e2618' : '#d95d54',
      skyHorizon: '#ffbe66',
      sunColor: '#ff9d42',
      sunPosition: [142, 32, -84],
      fogColor: '#e59d6e',
      fogDensityMult: 1.06,
      hemiSky: '#ffba7a',
      hemiGround: '#3d251b',
      hemiIntensity: 0.96,
      sunIntensity: 2.95,
      nightFactor: 0.45,
      sunVisibility: 1.15,
    };
  }
  if (mood === 'night') {
    return {
      skyZenith: '#030617',
      skyMid: '#0b1b42',
      skyHorizon: '#1c396e',
      sunColor: '#a6ccff',
      // Moonlight casts cool silver shadows straight from the Cratered Supermoon in the NW sky!
      sunPosition: [-102, 74, -108],
      fogColor: '#12244a',
      fogDensityMult: 1.15,
      hemiSky: '#3b5b9e',
      hemiGround: '#0a1628',
      hemiIntensity: 0.74,
      sunIntensity: 1.55,
      nightFactor: 1.0,
      sunVisibility: 0.0,
    };
  }
  return {
    skyZenith: biome.skyZenith,
    skyMid: biome.skyMid,
    skyHorizon: biome.skyHorizon,
    sunColor: biome.sunColor,
    sunPosition: biome.sunPosition,
    fogColor: biome.fogColor,
    fogDensityMult: 1.0,
    hemiSky: biome.hemiSky,
    hemiGround: biome.hemiGround,
    hemiIntensity: biome.hemiIntensity,
    sunIntensity: biome.sunIntensity,
    nightFactor: biome.id === 'SEC_03' ? 1.0 : 0.0,
    sunVisibility: 1.0,
  };
}
