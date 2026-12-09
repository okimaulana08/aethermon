import type { BiomeVoxelBlueprint } from '../../types/physics';
import type { SectorId } from '../../types/arena';
import { MasonryBuilder } from './masonryBuilder';

/**
 * SEC_01 Aether Sanctuary (Realistic Medieval-Fantasy Hamlet & Citadel):
 * - 2 Grand Fortified Limestone Castle Keeps with steep pyramidal slate roofs
 * - 2 Small-Magic-Style Timber-Framed Sanctuary Cottages with 38° pitched terracotta gable roofs
 * - 1 Grand Arched Stone Viaduct Bridge behind the Torii Shrine Gate
 * - 1 Handcrafted Vermilion & Cedar Sanctuary Torii Gate (all ground-anchored, 0 idle breaks!)
 */
function buildAetherSanctuary(): BiomeVoxelBlueprint {
  const b = new MasonryBuilder();
  const limestone = ['#e8dec8', '#dcd0b6', '#d1c3a7', '#e2d7be'];
  const slateRoof = ['#2c5166', '#36627a', '#234254', '#3f708a'];
  const plaster = ['#f2ead7', '#e7dec9', '#ebe3cf'];
  const terracotta = ['#b54a2c', '#c65836', '#9d3e24', '#cf6440'];

  // 1. Two Grand Fortified Stone Castle Keeps flanking North Sanctuary
  for (const cx of [-24, 24]) {
    b.addCastleKeep({
      cx,
      cz: -21,
      width: 9.6,
      depth: 9.6,
      courses: 13,
      brickH: 1.0,
      wallColors: limestone,
      quoinColor: '#767065',
      roofColors: slateRoof,
      timberColor: '#4c3424',
      windowGlow: '#fbbf24',
      finialColor: '#d4a13e',
    });
  }

  // 2. Two Handcrafted Timber-Framed Fantasy Sanctuary Cottages flanking South Courtyard
  b.addFantasyCottage({
    cx: -23,
    cz: 11,
    yaw: 0.42,
    width: 8.6,
    depth: 7.0,
    wallColors: plaster,
    plinthColor: '#787166',
    timberColor: '#4a3222',
    roofColors: terracotta,
    windowGlow: '#fbbf24',
  });
  b.addFantasyCottage({
    cx: 23,
    cz: 11,
    yaw: -0.42,
    width: 8.6,
    depth: 7.0,
    wallColors: plaster,
    plinthColor: '#787166',
    timberColor: '#4a3222',
    roofColors: terracotta,
    windowGlow: '#fbbf24',
  });

  // 3. Grand Arched Stone Viaduct Bridge spanning between North Castle Keeps
  b.addStoneBridge(-18.6, 18.6, -21, 8.2, limestone, '#767065', '#38bdf8');

  // 4. Ground-Anchored Vermilion & Dark-Slate Sanctuary Torii Shrine Gate (z = -9)
  const gateZ = -9;
  const pillarTops: number[] = [];
  for (const px of [-9.4, 9.4]) {
    const plinth = b.addBrick([px, 0.85, gateZ], [2.2, 1.7, 2.2], 'reinforced', '#3a404a', undefined, true);
    let prev = plinth;
    for (let s = 0; s < 8; s++) {
      const taper = 1.4 - s * 0.025;
      const seg = b.addBrick([px, 1.7 + s * 1.4 + 0.7, gateZ], [taper, 1.39, taper], 'reinforced', '#b53126');
      b.weld(seg, prev, 1.7);
      prev = seg;
    }
    pillarTops.push(prev);
  }

  let prevNuki = -1;
  let prevKasagi = -1;
  let prevRoof = -1;
  for (let i = -6; i <= 6; i++) {
    const x = i * 2.15;
    const wingCurve = Math.abs(i) >= 4 ? (Math.abs(i) - 3) * 0.25 : 0;
    const tilt = i >= 4 ? 0.15 : i <= -4 ? -0.15 : 0;
    const isKeystone = i === 0;

    if (Math.abs(i) <= 5) {
      const nuki = b.addBrick(
        [x, 10.6, gateZ],
        [2.13, 0.85, 1.05],
        isKeystone ? 'explosive' : 'reinforced',
        isKeystone ? '#fbbf24' : '#b53126',
      );
      if (prevNuki >= 0) b.weld(nuki, prevNuki, 1.6);
      if (i === -4) b.weld(nuki, pillarTops[0], 2.0);
      if (i === 4) b.weld(nuki, pillarTops[1], 2.0);
      prevNuki = nuki;
    }

    const kasagi = b.addBrick(
      [x, 13.4 + wingCurve, gateZ],
      [2.14, 0.9, 1.45],
      'reinforced',
      isKeystone ? '#d4a13e' : '#b53126',
      [0, 0, tilt],
    );
    const roofCap = b.addBrick(
      [x, 14.28 + wingCurve, gateZ],
      [2.18, 0.54, 2.1],
      'standard',
      '#283546',
      [0, 0, tilt],
    );
    b.weld(roofCap, kasagi, 1.5);
    if (prevKasagi >= 0) b.weld(kasagi, prevKasagi, 1.5);
    if (prevRoof >= 0) b.weld(roofCap, prevRoof, 1.4);
    if (i === -4) b.weld(kasagi, pillarTops[0], 2.2);
    if (i === 4) b.weld(kasagi, pillarTops[1], 2.2);
    prevKasagi = kasagi;
    prevRoof = roofCap;
  }

  return b.toBlueprint();
}

/** SEC_02 Ignis Foundry: Fortified Obsidian Forge Bastions & Volcanic Citadel Keeps. */
function buildIgnisFoundry(): BiomeVoxelBlueprint {
  const b = new MasonryBuilder();
  const basalt = ['#2f2726', '#3d312e', '#261f1f', '#463733'];
  const ironRoof = ['#523226', '#6b3b28', '#3c2a26'];

  for (const [cx, cz] of [[-25, -20], [25, -20], [-25, 14], [25, 14]] as Array<[number, number]>) {
    b.addCastleKeep({
      cx,
      cz,
      width: 9.6,
      depth: 9.6,
      courses: 13,
      brickH: 1.0,
      wallColors: basalt,
      quoinColor: '#57534e',
      roofColors: ironRoof,
      timberColor: '#1c1917',
      windowGlow: '#ff6b1a',
      finialColor: '#fb923c',
    });
  }
  b.addStoneBridge(-19.5, 19.5, -20, 8.8, basalt, '#57534e', '#ff6b1a');
  return b.toBlueprint();
}

/** SEC_03 Abyssal Mainframe: Monolithic Obsidian Bastions & High-Altitude Data Viaduct. */
function buildAbyssalMainframe(): BiomeVoxelBlueprint {
  const b = new MasonryBuilder();
  const obsidian = ['#1a173b', '#242052', '#151230', '#2e2766'];
  const cyberRoof = ['#4c1d95', '#5b21b6', '#3b0764'];

  for (const [cx, cz] of [[-25, -22], [25, -22], [-25, 16], [25, 16]] as Array<[number, number]>) {
    b.addCastleKeep({
      cx,
      cz,
      width: 9.6,
      depth: 9.6,
      courses: 14,
      brickH: 1.0,
      wallColors: obsidian,
      quoinColor: '#4338ca',
      roofColors: cyberRoof,
      timberColor: '#312e81',
      windowGlow: '#e879f9',
      finialColor: '#22d3ee',
    });
  }
  b.addStoneBridge(-19.5, 19.5, -22, 11.5, obsidian, '#4338ca', '#22d3ee');
  return b.toBlueprint();
}

export function generateBiomeVoxels(sectorId: SectorId): BiomeVoxelBlueprint {
  if (sectorId === 'SEC_02') return buildIgnisFoundry();
  if (sectorId === 'SEC_03') return buildAbyssalMainframe();
  return buildAetherSanctuary();
}
