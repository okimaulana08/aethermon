/**
 * Shared deterministic terrain heightfield & lake-basin definition for the expanded 180m Sky Sanctuary.
 * Strictly flat (`y = 0.0`) inside `r <= 54m` so AVBD masonry physics & central courtyard remain flush.
 */

export const LAKE_CONFIG = {
  centerX: 84,
  centerZ: -48,
  radiusX: 39,
  radiusZ: 28,
  rotRad: 0.36,
  waterY: -0.35,
  maxDepth: 4.1,
  waterfallTopX: 114,
  waterfallTopZ: -69,
  waterfallSplashX: 103,
  waterfallSplashZ: -60,
} as const;

export interface HillPeak {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly height: number;
}

export const LANDMARK_HILLS: readonly HillPeak[] = [
  // North-East Waterfall Cliff Promontory directly behind the lake
  { x: 122, z: -78, radius: 34, height: 20.5 },
  // North-West Emerald Ridge (scenic forward-left vista beneath the Moon)
  { x: -86, z: -84, radius: 46, height: 17.5 },
  // Far North Watchtower Crest
  { x: 8, z: -124, radius: 42, height: 14.5 },
  // West Rolling Meadow Knoll
  { x: -116, z: 26, radius: 44, height: 14.0 },
  // East Pine Overlook (south of the lake)
  { x: 124, z: 34, radius: 38, height: 13.0 },
  // South-East & South-West Amphitheater Ridges behind spawn
  { x: 52, z: 118, radius: 44, height: 13.5 },
  { x: -56, z: 114, radius: 46, height: 15.0 },
];

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Normalized elliptical distance to the lake center (`< 1.0` inside lake shoreline). */
export function getLakeNormDist(x: number, z: number): number {
  const dx = x - LAKE_CONFIG.centerX;
  const dz = z - LAKE_CONFIG.centerZ;
  const c = Math.cos(LAKE_CONFIG.rotRad);
  const s = Math.sin(LAKE_CONFIG.rotRad);
  const lx = dx * c + dz * s;
  const lz = -dx * s + dz * c;
  // Subtle organic shoreline wobble so the lake reads as a natural alpine basin rather than a rigid oval
  const ang = Math.atan2(lz, lx);
  const wobble = 1 + Math.sin(ang * 3 + 0.5) * 0.08 + Math.cos(ang * 5 - 0.8) * 0.045;
  return Math.hypot(lx / (LAKE_CONFIG.radiusX * wobble), lz / (LAKE_CONFIG.radiusZ * wobble));
}

/** Returns `true` when `(x, z)` sits under or right along the water surface of the lake. */
export function isInLake(x: number, z: number, margin = 0.04): boolean {
  return getLakeNormDist(x, z) < 1.0 + margin;
}

/** Returns water depth in meters (`> 0` inside lake, `0` on dry land). */
export function getLakeDepth(x: number, z: number): number {
  const d = getLakeNormDist(x, z);
  if (d >= 1.0) return 0;
  return smoothstep(1.0, 0.25, d) * LAKE_CONFIG.maxDepth;
}

/**
 * Deterministic terrain elevation `y(x, z)` in world meters.
 * - `r <= 54m`: strictly `0.0` (flat AVBD masonry battle sanctuary)
 * - East/NE valley: carved natural lake basin (`y` down to `-4.45m`, water at `-0.35m`)
 * - Outer perimeter (`54m..178m`): rolling emerald hills & rocky ridges up to `+20.5m`
 */
export function getTerrainHeight(x: number, z: number): number {
  const r = Math.hypot(x, z);
  if (r <= 54.0) return 0;

  const outerMask = smoothstep(54.0, 74.0, r);
  const rimTaper = 1.0 - smoothstep(168.0, 181.0, r) * 0.55;

  // 1. Lake basin depression & valley clearing
  const lakeD = getLakeNormDist(x, z);
  const lakeCarve = 1.0 - smoothstep(0.18, 1.02, lakeD); // 1 at lake center -> 0 at shore
  const valleyClear = 1.0 - smoothstep(0.88, 1.38, lakeD); // keeps hills gently sloped toward shoreline

  // 2. Landmark hills (Waterfall Cliff keeps full height right behind NE shore!)
  let hillSum = 0;
  for (let i = 0; i < LANDMARK_HILLS.length; i++) {
    const h = LANDMARK_HILLS[i];
    const dist = Math.hypot(x - h.x, z - h.z);
    if (dist < h.radius) {
      const k = 1.0 - smoothstep(0.0, h.radius, dist);
      // Keep Waterfall Cliff (index 0) crisp behind the NE shore; clear others smoothly around lake basin
      const suppress = i === 0 ? 1.0 - lakeCarve * 0.92 : 1.0 - valleyClear * 0.88;
      hillSum += k * k * h.height * suppress;
    }
  }

  // 3. Gentle organic rolling meadow undulations across the outer plateau
  const rolling =
    (Math.sin(x * 0.031 + 0.6) * Math.cos(z * 0.029 - 0.4) * 3.4 +
      Math.sin((x - z) * 0.048) * 1.65 +
      Math.cos((x + z) * 0.022) * 1.45) *
    (1.0 - valleyClear * 0.92);

  // Keep gentle positive meadow swell (+1.8m) on non-lake uplands so the lake sits visibly nestled in a valley
  const baseElevation = (hillSum + Math.max(-0.4, rolling + 1.5)) * outerMask * rimTaper;
  const basinY = LAKE_CONFIG.waterY - lakeCarve * LAKE_CONFIG.maxDepth;

  // Blend smoothly from uplands down into the carved lake basin
  const blended = baseElevation * (1.0 - lakeCarve) + basinY * lakeCarve;
  // Slightly dip shoreline lip right around lakeD 0.95..1.05 so water edge meets sandy bank seamlessly
  const shoreLip = (1.0 - smoothstep(0.88, 1.15, lakeD)) * -0.45 * (1.0 - lakeCarve);
  return blended + shoreLip;
}

/** Safe minimum height above ground OR lake surface for flying monsters & cameras. */
export function getTerrainSurfaceY(x: number, z: number): number {
  return Math.max(getTerrainHeight(x, z), isInLake(x, z, 0.02) ? LAKE_CONFIG.waterY : -10);
}

const HILLTOP_RUIN_SITES: ReadonlyArray<readonly [number, number]> = [
  [-86, -84],
  [8, -124],
  [-116, 26],
];

/**
 * Distance to the winding flagstone sanctuary path leading from East Courtyard (18,-3)
 * out to the Wooden Lake Pier entrance (48,-35.5). Matches the ground shader curve exactly!
 */
export function distToLakeFlagstonePath(x: number, z: number): number {
  const ax = 18.0, az = -3.0;
  const bx = 48.0, bz = -35.5;
  const sx = bx - ax, sz = bz - az;
  const lenSq = sx * sx + sz * sz;
  const t = Math.max(0, Math.min(1, ((x - ax) * sx + (z - az) * sz) / lenSq));
  const curve = Math.sin(t * Math.PI) * 3.6;
  const px = ax + sx * t + curve * 0.55;
  const pz = az + sz * t + curve * 0.85;
  return Math.hypot(x - px, z - pz);
}

/**
 * Strict ground validity filter for grass clumps & meadow wildflowers:
 * Guarantees ZERO blades/flowers ever float on the Lake, sandy shore, Wooden Pier,
 * stone walkways, flagstone lake path, building footprints, hilltop ruins, or steep rocky crags.
 */
export function isValidMeadowSpot(
  x: number,
  z: number,
  isSanctuary: boolean,
  obstacles: ReadonlyArray<{ x: number; z: number; radius: number }>,
): { valid: boolean; y: number } {
  const r = Math.hypot(x, z);
  if (r < 18.4 || r > 168.0) return { valid: false, y: 0 };

  // 1. Strict Lake + sandy beach + shoreline boulder margin + Wooden Pier footprint
  if (isInLake(x, z, 0.24)) return { valid: false, y: 0 };
  if (Math.hypot(x - 53.5, z + 37.5) < 11.2) return { valid: false, y: 0 };

  const y = getTerrainHeight(x, z);
  // Reject underwater/sandy lake dips or rocky high-altitude mountain peaks
  if (r > 54.0 && y < 0.4) return { valid: false, y };
  if (y > 10.8) return { valid: false, y };

  // 2. Reject steep rocky cliff slopes where terrain shader renders cliff stone
  const slopeX = Math.abs(getTerrainHeight(x + 1.5, z) - y);
  const slopeZ = Math.abs(getTerrainHeight(x, z + 1.5) - y);
  if (slopeX > 0.52 || slopeZ > 0.52) return { valid: false, y };

  // 3. Reject cardinal stone walkways & curved flagstone path to the Lake Pier
  if (isSanctuary) {
    if ((Math.abs(x) < 3.9 || Math.abs(z) < 3.9) && r < 37.5) return { valid: false, y };
    if (distToLakeFlagstonePath(x, z) < 3.7) return { valid: false, y };
  }

  // 4. Reject Sanctuary castles, cottages, Torii gates & hilltop ruins
  for (let i = 0; i < obstacles.length; i++) {
    const ob = obstacles[i];
    const clear = ob.radius + 2.45;
    const dx = x - ob.x;
    const dz = z - ob.z;
    if (dx * dx + dz * dz < clear * clear) return { valid: false, y };
  }
  for (let i = 0; i < HILLTOP_RUIN_SITES.length; i++) {
    const [rx, rz] = HILLTOP_RUIN_SITES[i];
    if (Math.hypot(x - rx, z - rz) < 8.5) return { valid: false, y };
  }
  return { valid: true, y };
}
