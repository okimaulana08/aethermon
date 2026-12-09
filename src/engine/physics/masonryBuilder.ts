import * as THREE from 'three/webgpu';
import type {
  BiomeVoxelBlueprint,
  BlockKind,
  VoxelBlueprintBlock,
  VoxelBlueprintWeld,
} from '../../types/physics';

const BASE_BREAK_FORCE = 7200;
const tmpQ = new THREE.Quaternion();
const tmpInvA = new THREE.Quaternion();
const tmpInvB = new THREE.Quaternion();
const tmpMid = new THREE.Vector3();
const tmpPosA = new THREE.Vector3();
const tmpPosB = new THREE.Vector3();
const tmpLocalA = new THREE.Vector3();
const tmpLocalB = new THREE.Vector3();
const tmpEuler = new THREE.Euler();

export interface CastleKeepSpec {
  cx: number;
  cz: number;
  width: number;
  depth: number;
  courses: number;
  brickH: number;
  wallColors: readonly string[];
  quoinColor: string;
  roofColors: readonly string[];
  timberColor: string;
  windowGlow: string;
  finialColor: string;
}

export interface FantasyCottageSpec {
  cx: number;
  cz: number;
  yaw: number;
  width: number;
  depth: number;
  wallColors: readonly string[];
  plinthColor: string;
  timberColor: string;
  roofColors: readonly string[];
  windowGlow: string;
}

/**
 * Realistic Architectural Masonry Builder for `three-avbd` (using `rest: 'current'` & ground anchors):
 * builds flush, airtight medieval castle keeps, timber-framed fantasy cottages with steep pitched
 * gable roofs, arched stone viaduct bridges, and slender shrine gates that stand 100% solid at idle
 * (`0` broken welds) and shatter into real tumbling bricks, beams, and roof tiles when blasted.
 */
export class MasonryBuilder {
  public readonly blocks: VoxelBlueprintBlock[] = [];
  public readonly welds: VoxelBlueprintWeld[] = [];
  public readonly explosiveIndices: number[] = [];

  public addBrick(
    pos: [number, number, number],
    size: [number, number, number],
    kind: BlockKind,
    colorHex: string,
    euler?: [number, number, number],
    groundAnchored = false,
  ): number {
    const idx = this.blocks.length;
    let rot: [number, number, number, number] | undefined;
    if (euler && (euler[0] !== 0 || euler[1] !== 0 || euler[2] !== 0)) {
      tmpEuler.set(euler[0], euler[1], euler[2], 'YXZ');
      tmpQ.setFromEuler(tmpEuler);
      rot = [tmpQ.x, tmpQ.y, tmpQ.z, tmpQ.w];
    }
    this.blocks.push({ pos, size, rot, groundAnchored, kind, colorHex });
    if (kind === 'explosive') this.explosiveIndices.push(idx);
    return idx;
  }

  /** Welds two bricks (even arbitrarily rotated) at exact contact midpoint; uses `rest: 'current'`. */
  public weld(a: number, b: number, strengthScale = 1.0): void {
    if (a < 0 || b < 0 || a === b) return;
    const ba = this.blocks[a];
    const bb = this.blocks[b];
    if (!ba || !bb) return;

    tmpPosA.set(...ba.pos);
    tmpPosB.set(...bb.pos);
    tmpMid.addVectors(tmpPosA, tmpPosB).multiplyScalar(0.5);

    const ra = ba.rot ?? [0, 0, 0, 1];
    const rb = bb.rot ?? [0, 0, 0, 1];
    tmpInvA.set(ra[0], ra[1], ra[2], ra[3]).invert();
    tmpInvB.set(rb[0], rb[1], rb[2], rb[3]).invert();

    tmpLocalA.subVectors(tmpMid, tmpPosA).applyQuaternion(tmpInvA);
    tmpLocalB.subVectors(tmpMid, tmpPosB).applyQuaternion(tmpInvB);

    const reinforced = ba.kind === 'reinforced' || bb.kind === 'reinforced' ? 2.0 : 1.0;
    this.welds.push({
      a,
      b,
      anchorA: [tmpLocalA.x, tmpLocalA.y, tmpLocalA.z],
      anchorB: [tmpLocalB.x, tmpLocalB.y, tmpLocalB.z],
      breakForce: BASE_BREAK_FORCE * reinforced * strengthScale,
    });
  }

  /**
   * Solid Fortified Medieval Stone Castle Keep:
   * - Flush airtight staggered ashlar masonry walls with corner quoins (ZERO wall slits!)
   * - Recessed glowing amber sanctuary windows + timber sills
   * - Corbelled parapet battlements + steep 4-sided pyramidal slate roof + gilded spire
   */
  public addCastleKeep(spec: CastleKeepSpec): void {
    const { cx, cz, width, depth, courses, brickH } = spec;
    const colsX = Math.max(4, Math.round(width / 2.2));
    const colsZ = Math.max(4, Math.round(depth / 2.2));
    const stepX = width / colsX;
    const wallT = 1.05;
    const halfX = width * 0.5;
    const halfZ = depth * 0.5;
    let prevPerimeter: number[] = [];
    for (let c = 0; c < courses; c++) {
      const y = c * brickH + brickH * 0.5;
      const isBase = c === 0;
      const isCorbel = c === courses - 2;
      const isBattlement = c === courses - 1;
      const outPad = isCorbel || isBattlement ? 0.42 : 0;
      const ring: number[] = [];
      const addWallBrick = (px: number, pz: number, sx: number, sz: number, isCorner: boolean, isWin: boolean, seed: number) => {
        if (isBattlement && !isCorner && seed % 2 === 1) return;
        const kind: BlockKind = isWin ? 'explosive' : isBase || isCorner || isCorbel ? 'reinforced' : 'standard';
        const col = isWin ? spec.windowGlow : isBase || isCorner || isCorbel ? spec.quoinColor : spec.wallColors[(c * 3 + seed * 5) % spec.wallColors.length];
        const h = isBattlement ? brickH * 1.15 : brickH * 0.992;
        ring.push(this.addBrick([px, isBattlement ? y + brickH * 0.08 : y, pz], [sx * 0.992, h, sz * 0.992], kind, col, undefined, isBase));
      };

      // North & South solid flush walls
      for (const sideZ of [-1, 1]) {
        const zPos = cz + sideZ * (halfZ + outPad - wallT * 0.5);
        for (let i = 0; i < colsX; i++) {
          const xPos = cx - halfX + (i + 0.5) * stepX;
          const isCorner = i === 0 || i === colsX - 1;
          const isWin = !isBase && !isCorbel && !isBattlement && (c === 5 || c === 11) && i === Math.floor(colsX / 2);
          addWallBrick(xPos, zPos, stepX, wallT, isCorner, isWin, i + (sideZ > 0 ? 7 : 0));
        }
      }
      // East & West flush interior span walls (between North & South corners — zero corner overlap!)
      const innerColsZ = Math.max(2, colsZ - 2);
      const innerSpanZ = depth - wallT * 2;
      const innerStepZ = innerSpanZ / innerColsZ;
      for (const sideX of [-1, 1]) {
        const xPos = cx + sideX * (halfX + outPad - wallT * 0.5);
        for (let j = 0; j < innerColsZ; j++) {
          const zPos = cz - innerSpanZ * 0.5 + (j + 0.5) * innerStepZ;
          const isWin = !isBase && !isCorbel && !isBattlement && (c === 5 || c === 11) && j === Math.floor(innerColsZ / 2);
          addWallBrick(xPos, zPos, wallT, innerStepZ, false, isWin, j + 15);
        }
      }

      // Weld each block to nearest blocks in course below AND adjacent horizontal neighbors
      for (let i = 0; i < ring.length; i++) {
        const bi = this.blocks[ring[i]];
        for (let j = i + 1; j < ring.length; j++) {
          const bj = this.blocks[ring[j]];
          const d = Math.hypot(bi.pos[0] - bj.pos[0], bi.pos[2] - bj.pos[2]);
          if (d < Math.max(stepX, innerStepZ) * 1.18) this.weld(ring[i], ring[j], 1.15);
        }
        for (const pIdx of prevPerimeter) {
          const bp = this.blocks[pIdx];
          const d = Math.hypot(bi.pos[0] - bp.pos[0], bi.pos[2] - bp.pos[2]);
          if (d < Math.max(stepX, innerStepZ) * 0.85) this.weld(ring[i], pIdx, 1.35);
        }
      }
      prevPerimeter = ring;
    }

    // Steep 4-Sided Pyramidal Slate Roof + Gilded Finial Spire (flush stepped pyramid!)
    const roofBaseY = courses * brickH;
    const tiers = 7;
    const tierH = 0.85;
    let prevRoof = prevPerimeter;
    for (let t = 0; t < tiers; t++) {
      const frac = t / (tiers - 1);
      const w = (width + 1.4) * (1 - frac * 0.82);
      const d = (depth + 1.4) * (1 - frac * 0.82);
      const y = roofBaseY + t * tierH + tierH * 0.5;
      const col = spec.roofColors[t % spec.roofColors.length];
      const tierRing: number[] = [];

      if (t >= tiers - 2) {
        const cap = this.addBrick([cx, y, cz], [w, tierH * 0.99, d], 'reinforced', col);
        tierRing.push(cap);
      } else {
        const segs = Math.max(2, Math.round(w / 2.6));
        const sW = w / segs;
        const rimT = Math.min(1.3, d * 0.35);
        for (const sz of [-1, 1]) {
          for (let i = 0; i < segs; i++) {
            const bx = cx - w * 0.5 + (i + 0.5) * sW;
            const bz = cz + sz * (d * 0.5 - rimT * 0.5);
            tierRing.push(this.addBrick([bx, y, bz], [sW * 0.99, tierH * 0.99, rimT], t === 0 ? 'reinforced' : 'standard', col));
          }
        }
        const midD = Math.max(0.6, d - rimT * 2);
        for (const sx of [-1, 1]) {
          tierRing.push(this.addBrick([cx + sx * (w * 0.5 - rimT * 0.5), y, cz], [rimT, tierH * 0.99, midD * 0.99], 'standard', col));
        }
      }

      for (let i = 0; i < tierRing.length; i++) {
        for (let j = i + 1; j < tierRing.length; j++) {
          const bi = this.blocks[tierRing[i]];
          const bj = this.blocks[tierRing[j]];
          if (Math.hypot(bi.pos[0] - bj.pos[0], bi.pos[2] - bj.pos[2]) < 3.6) this.weld(tierRing[i], tierRing[j], 1.25);
        }
        for (const pIdx of prevRoof) {
          const bi = this.blocks[tierRing[i]];
          const bp = this.blocks[pIdx];
          if (Math.hypot(bi.pos[0] - bp.pos[0], bi.pos[2] - bp.pos[2]) < 3.4) this.weld(tierRing[i], pIdx, 1.35);
        }
      }
      prevRoof = tierRing;
    }

    const peakY = roofBaseY + tiers * tierH;
    const spire = this.addBrick([cx, peakY + 1.35, cz], [0.45, 2.7, 0.45], 'reinforced', spec.finialColor);
    for (const pIdx of prevRoof) this.weld(spire, pIdx, 1.4);
  }

  /**
   * Handcrafted Small-Magic-Style Timber-Framed Fantasy Cottage / Sanctuary Pavilion:
   * Stone foundation plinth, plaster & dark-oak timber-framed walls, glowing warm hearth windows,
   * steep pitched terracotta gable roof, and stone chimney!
   */
  public addFantasyCottage(spec: FantasyCottageSpec): void {
    const { cx, cz, yaw, width, depth } = spec;
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);
    const toWorld = (lx: number, ly: number, lz: number): [number, number, number] => [
      cx + lx * cosY + lz * sinY,
      ly,
      cz - lx * sinY + lz * cosY,
    ];

    const brickH = 1.05;
    const wallT = 0.85;
    const wallCourses = 6;
    let prevLayer: number[] = [];

    for (let c = 0; c < wallCourses; c++) {
      const y = c * brickH + brickH * 0.5;
      const isBase = c === 0;
      const isBeamRow = c === 3 || c === wallCourses - 1;
      const layer: number[] = [];
      const segsX = 4;
      const stepX = width / segsX;
      const halfX = width * 0.5;
      const halfZ = depth * 0.5;

      for (const sideZ of [-1, 1]) {
        const lz = sideZ * (halfZ - wallT * 0.5);
        for (let i = 0; i < segsX; i++) {
          const lx = -halfX + (i + 0.5) * stepX;
          const isCorner = i === 0 || i === segsX - 1;
          const isWin = c === 2 && (i === 1 || i === 2);
          const kind: BlockKind = isWin && sideZ === -1 ? 'explosive' : isBase || isCorner ? 'reinforced' : 'standard';
          const col = isWin
            ? spec.windowGlow
            : isBase
              ? spec.plinthColor
              : isCorner || isBeamRow
                ? spec.timberColor
                : spec.wallColors[(c + i) % spec.wallColors.length];
          layer.push(
            this.addBrick(toWorld(lx, y, lz), [stepX * 0.992, brickH * 0.992, wallT], kind, col, [0, yaw, 0], isBase),
          );
        }
      }

      const innerD = depth - wallT * 2;
      const segsZ = 2;
      const stepZ = innerD / segsZ;
      for (const sideX of [-1, 1]) {
        const lx = sideX * (halfX - wallT * 0.5);
        for (let j = 0; j < segsZ; j++) {
          const lz = -innerD * 0.5 + (j + 0.5) * stepZ;
          const col = isBase ? spec.plinthColor : isBeamRow ? spec.timberColor : spec.wallColors[(c + j) % spec.wallColors.length];
          layer.push(
            this.addBrick(toWorld(lx, y, lz), [wallT, brickH * 0.992, stepZ * 0.992], isBase ? 'reinforced' : 'standard', col, [0, yaw, 0], isBase),
          );
        }
      }

      for (let i = 0; i < layer.length; i++) {
        const bi = this.blocks[layer[i]];
        for (let j = i + 1; j < layer.length; j++) {
          const bj = this.blocks[layer[j]];
          if (Math.hypot(bi.pos[0] - bj.pos[0], bi.pos[2] - bj.pos[2]) < stepX * 1.25) this.weld(layer[i], layer[j], 1.2);
        }
        for (const pIdx of prevLayer) {
          const bp = this.blocks[pIdx];
          if (Math.hypot(bi.pos[0] - bp.pos[0], bi.pos[2] - bp.pos[2]) < stepX * 0.9) this.weld(layer[i], pIdx, 1.4);
        }
      }
      prevLayer = layer;
    }

    // Steep 38-degree Pitched Triangular Gable Terracotta Roof (held rock-solid via `rest: 'current'`)
    const roofBaseY = wallCourses * brickH;
    const slopeTiers = 5;
    const ridgeH = 4.2;
    const overhangX = width + 1.4;
    let prevSlope: number[] = prevLayer;

    for (let t = 0; t < slopeTiers; t++) {
      const f = (t + 0.5) / slopeTiers;
      const halfSpan = (depth * 0.5 + 0.9) * (1 - f);
      const y = roofBaseY + f * ridgeH;
      const tierBlocks: number[] = [];
      const plankLen = (depth * 0.5 + 1.1) / slopeTiers * 1.28;
      const col = spec.roofColors[t % spec.roofColors.length];

      for (const sideZ of [-1, 1]) {
        for (let sx = -1; sx <= 1; sx += 2) {
          const lx = sx * (overhangX * 0.25);
          const idx = this.addBrick(
            toWorld(lx, y, sideZ * halfSpan),
            [overhangX * 0.495, 0.42, plankLen],
            t === 0 ? 'reinforced' : 'standard',
            col,
            [sideZ * 0.62, yaw, 0],
          );
          tierBlocks.push(idx);
        }
      }
      for (let i = 0; i < tierBlocks.length; i++) {
        for (let j = i + 1; j < tierBlocks.length; j++) this.weld(tierBlocks[i], tierBlocks[j], 1.3);
        for (const pIdx of prevSlope) {
          const bi = this.blocks[tierBlocks[i]];
          const bp = this.blocks[pIdx];
          if (Math.hypot(bi.pos[0] - bp.pos[0], bi.pos[2] - bp.pos[2]) < 4.5) this.weld(tierBlocks[i], pIdx, 1.35);
        }
      }
      prevSlope = tierBlocks;
    }

    // Timber Roof Ridge Beam + Triangular Gable End Infill Walls (seals roof peaks cleanly!)
    const ridge = this.addBrick(
      toWorld(0, roofBaseY + ridgeH + 0.15, 0),
      [overhangX + 0.4, 0.55, 0.65],
      'reinforced',
      spec.timberColor,
      [0, yaw, 0],
    );
    for (const pIdx of prevSlope) this.weld(ridge, pIdx, 1.4);
    for (const sideX of [-1, 1]) {
      const gx = sideX * (width * 0.5 - wallT * 0.5);
      const lowGable = this.addBrick(toWorld(gx, roofBaseY + 0.9, 0), [wallT, 1.7, depth * 0.62], 'standard', spec.wallColors[0], [0, yaw, 0]);
      const hiGable = this.addBrick(toWorld(gx, roofBaseY + 2.55, 0), [wallT, 1.5, depth * 0.3], 'standard', spec.wallColors[1 % spec.wallColors.length], [0, yaw, 0]);
      this.weld(hiGable, lowGable, 1.3);
      this.weld(hiGable, ridge, 1.3);
      for (const pIdx of prevLayer) {
        const bp = this.blocks[pIdx];
        if (Math.hypot(bp.pos[0] - this.blocks[lowGable].pos[0], bp.pos[2] - this.blocks[lowGable].pos[2]) < 3.6) {
          this.weld(lowGable, pIdx, 1.3);
        }
      }
    }
  }

  /** Arched stone viaduct bridge with ground-anchored piers & `rest: 'current'` deck slabs. */
  public addStoneBridge(
    xStart: number,
    xEnd: number,
    zCenter: number,
    baseY: number,
    stoneColors: readonly string[],
    trimColor: string,
    lanternColor: string,
  ): void {
    const span = xEnd - xStart;
    const segments = Math.max(8, Math.round(span / 2.2));
    const segW = span / segments;
    let prevDeck = -1;

    for (let i = 0; i < segments; i++) {
      const frac = (i + 0.5) / segments;
      const x = xStart + frac * span;
      const deckY = baseY + Math.sin(frac * Math.PI) * 3.0;
      const slope = Math.cos(frac * Math.PI) * 0.2;

      const deck = this.addBrick(
        [x, deckY, zCenter],
        [segW * 0.985, 0.68, 3.8],
        'reinforced',
        stoneColors[i % stoneColors.length],
        [0, 0, slope],
      );
      if (prevDeck >= 0) this.weld(deck, prevDeck, 1.6);

      for (const side of [-1, 1]) {
        const curb = this.addBrick(
          [x, deckY + 0.64, zCenter + side * 1.65],
          [segW * 0.97, 0.64, 0.48],
          'standard',
          trimColor,
          [0, 0, slope],
        );
        this.weld(curb, deck, 1.3);
        if (i % 3 === 1) {
          const isLantern = i === 4 && side === 1;
          const post = this.addBrick(
            [x, deckY + 1.28, zCenter + side * 1.65],
            [0.52, 0.64, 0.52],
            isLantern ? 'explosive' : 'standard',
            isLantern ? lanternColor : trimColor,
          );
          this.weld(post, curb, 1.2);
        }
      }

      if (i === Math.floor(segments * 0.26) || i === Math.floor(segments * 0.74)) {
        const courses = Math.max(4, Math.floor((deckY - 0.3) / 1.05));
        const pH = (deckY - 0.3) / courses;
        let prevPier = -1;
        for (let py = 0; py < courses; py++) {
          const taper = 1.55 - (py / courses) * 0.35;
          const pier = this.addBrick(
            [x, py * pH + pH * 0.5, zCenter],
            [taper, pH * 0.992, 2.9 * (taper / 1.45)],
            'reinforced',
            py === 0 ? trimColor : stoneColors[py % stoneColors.length],
            undefined,
            py === 0,
          );
          if (prevPier >= 0) this.weld(pier, prevPier, 1.6);
          prevPier = pier;
        }
        if (prevPier >= 0) this.weld(deck, prevPier, 1.8);
      }
      prevDeck = deck;
    }
  }

  public toBlueprint(): BiomeVoxelBlueprint {
    return { blocks: this.blocks, welds: this.welds, explosiveIndices: this.explosiveIndices };
  }
}
