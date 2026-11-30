import * as THREE from 'three';

/**
 * Procedural high-definition PBR detail maps generated deterministically at startup.
 * Zero external image dependencies, hardware-mipmapped + anisotropically filtered.
 *
 *  • rockTex   (512² RGBA): R = fractured strata & Voronoi rock height, G = erosion micro-detail,
 *                           B = physical roughness, A = crevice ambient occlusion
 *  • metalTex  (512² RGBA): R = machined hull panel & bevel height, G = brushed grain / edge wear,
 *                           B = physical roughness, A = seam & fastener ambient occlusion
 *  • groundTex (512² RGBA): R = scree / soil clast height, G = organic foliage/tussock height,
 *                           B = physical roughness, A = micro-cavity ambient occlusion
 */

function hash2i(ix: number, iy: number, seed: number): number {
  let h = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function tileNoise(u: number, v: number, period: number, seed: number): number {
  const x = u * period;
  const y = v * period;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const sx = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const sy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const x0 = ((ix % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const y0 = ((iy % period) + period) % period;
  const y1 = (y0 + 1) % period;
  const a = hash2i(x0, y0, seed);
  const b = hash2i(x1, y0, seed);
  const c = hash2i(x0, y1, seed);
  const d = hash2i(x1, y1, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

function tileFbm(u: number, v: number, basePeriod: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let p = basePeriod;
  for (let o = 0; o < octaves; o++) {
    sum += amp * tileNoise(u, v, p, seed + o * 31);
    norm += amp;
    amp *= 0.5;
    p *= 2;
  }
  return sum / norm;
}

function tileRidged(u: number, v: number, basePeriod: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let weight = 1.0;
  let p = basePeriod;
  for (let o = 0; o < octaves; o++) {
    let n = 1.0 - Math.abs(tileNoise(u, v, p, seed + o * 47) * 2.0 - 1.0);
    n = n * n * weight;
    weight = Math.min(1.0, Math.max(0.0, n * 1.8));
    sum += n * amp;
    norm += amp;
    amp *= 0.5;
    p *= 2;
  }
  return Math.min(1.0, sum / norm);
}

/** Periodic Voronoi F1 and edge distance (F2 - F1) for sharp rock fractures & clasts. */
function tileVoronoi(u: number, v: number, cells: number, seed: number): { f1: number; edge: number; id: number } {
  const x = u * cells;
  const y = v * cells;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  let d1 = 99;
  let d2 = 99;
  let bestId = 0;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const cx = (((ix + dx) % cells) + cells) % cells;
      const cy = (((iy + dy) % cells) + cells) % cells;
      const jx = hash2i(cx, cy, seed);
      const jy = hash2i(cx, cy, seed + 17);
      const px = ix + dx + 0.15 + jx * 0.7 - x;
      const py = iy + dy + 0.15 + jy * 0.7 - y;
      const d = Math.hypot(px, py);
      if (d < d1) {
        d2 = d1;
        d1 = d;
        bestId = hash2i(cx, cy, seed + 53);
      } else if (d < d2) {
        d2 = d;
      }
    }
  }
  return { f1: Math.min(1, d1), edge: Math.min(1, d2 - d1), id: bestId };
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smoothstep = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

export interface PBRDetailMaps {
  rock: THREE.DataTexture;
  metal: THREE.DataTexture;
  ground: THREE.DataTexture;
}

let cached: PBRDetailMaps | null = null;

export function createPBRDetailMaps(maxAnisotropy = 8): PBRDetailMaps {
  if (cached) return cached;
  const S = 512;
  const rockBuf = new Uint8Array(S * S * 4);
  const metalBuf = new Uint8Array(S * S * 4);
  const groundBuf = new Uint8Array(S * S * 4);

  for (let y = 0; y < S; y++) {
    const v = y / S;
    for (let x = 0; x < S; x++) {
      const u = x / S;
      const idx = (y * S + x) * 4;

      /* ── 1. Geological Rock Map (strata + Voronoi fractures + erosion + AO) ── */
      const warpU = u + (tileFbm(u, v, 4, 3, 101) - 0.5) * 0.09;
      const warpV = v + (tileFbm(u, v, 4, 3, 202) - 0.5) * 0.06;
      const vor = tileVoronoi(warpU, warpV, 9, 303);
      const vorFine = tileVoronoi(warpU, warpV, 24, 404);
      const crack = smoothstep(0.0, 0.085, vor.edge) * (0.7 + 0.3 * smoothstep(0.0, 0.09, vorFine.edge));
      const strata = 0.5 + 0.5 * Math.sin((warpV * 14.0 + tileFbm(u, v, 6, 3, 505) * 1.8) * Math.PI * 2.0);
      const strataStep = 0.65 * strata + 0.35 * Math.floor(strata * 5.0) / 5.0;
      const ridge = tileRidged(u, v, 8, 4, 606);
      const micro = tileFbm(u, v, 32, 3, 707);

      const rockH = clamp01((0.36 * strataStep + 0.34 * ridge + 0.16 * vor.id + 0.14 * micro) * (0.35 + 0.65 * crack));
      const erosion = clamp01(tileRidged(u + 0.17, v * 1.5, 12, 4, 808) * 0.7 + micro * 0.3);
      const rockRough = clamp01(0.94 - 0.22 * smoothstep(0.55, 0.9, ridge) + 0.08 * (1.0 - crack) - 0.1 * vor.id);
      const rockAO = clamp01(0.28 + 0.72 * crack * (0.65 + 0.35 * smoothstep(0.15, 0.75, rockH)));

      rockBuf[idx] = Math.round(rockH * 255);
      rockBuf[idx + 1] = Math.round(erosion * 255);
      rockBuf[idx + 2] = Math.round(rockRough * 255);
      rockBuf[idx + 3] = Math.round(rockAO * 255);

      /* ── 2. Architectural Machined Metal & Structural Plating Map ── */
      // Asymmetric precision panel grid with staggered seams, bevels, brushed grain & edge wear
      const row = Math.floor(v * 6);
      const uShift = (row % 2) * 0.37;
      const pu = ((u + uShift) * 4) % 1;
      const pv = (v * 6) % 1;
      const panelId = hash2i(Math.floor((u + uShift) * 4) % 4, row % 6, 909);
      const seamX = Math.min(pu, 1 - pu) * 4;
      const seamY = Math.min(pv, 1 - pv) * 6;
      const seamMin = Math.min(seamX, seamY);
      const seamMask = smoothstep(0.018, 0.055, seamMin);
      // Sub-panel rib channels
      const subRib = smoothstep(0.015, 0.035, Math.abs(((v * 24) % 1) - 0.5));
      const bevel = seamMask * (0.82 + 0.18 * subRib);
      // Fastener / conduit pits near corners
      const cornerDist = Math.hypot(Math.min(pu, 1 - pu) - 0.06, Math.min(pv, 1 - pv) - 0.08);
      const rivet = 1.0 - 0.45 * (1.0 - smoothstep(0.012, 0.024, cornerDist));
      // Brushed anisotropic micro-grain along U + subtle wear at panel bevel edges
      const brush = tileNoise(u, v * 0.12, 96, 1111) * 0.65 + tileNoise(u, v * 0.25, 192, 1212) * 0.35;
      const edgeZone = smoothstep(0.02, 0.06, seamMin) * (1.0 - smoothstep(0.06, 0.16, seamMin));
      const wearNoise = tileFbm(u, v, 16, 3, 1313);
      const edgeWear = clamp01(edgeZone * smoothstep(0.38, 0.72, wearNoise) * 1.35 + (brush - 0.5) * 0.18 + 0.15);
      const metalH = clamp01((0.72 + 0.18 * panelId + 0.06 * brush) * bevel * rivet);
      const grime = (1.0 - seamMask) * 0.6 + tileFbm(u, v, 8, 3, 1414) * 0.22;
      const metalRough = clamp01(0.34 - 0.16 * edgeWear + 0.36 * grime + (brush - 0.5) * 0.08);
      const metalAO = clamp01(0.25 + 0.75 * bevel * rivet);

      metalBuf[idx] = Math.round(metalH * 255);
      metalBuf[idx + 1] = Math.round(edgeWear * 255);
      metalBuf[idx + 2] = Math.round(metalRough * 255);
      metalBuf[idx + 3] = Math.round(metalAO * 255);

      /* ── 3. Natural Terrain Scree / Soil / Canopy Micro-Detail Map ── */
      const pebbles = tileVoronoi(u, v, 28, 1515);
      const soilFbm = tileFbm(u, v, 12, 4, 1616);
      const screeH = clamp01((1.0 - pebbles.f1 * 0.85) * 0.5 + soilFbm * 0.5);
      const clump = tileVoronoi(u + 0.31, v + 0.19, 18, 1717);
      const leafH = clamp01((1.0 - clump.f1 * 0.9) * 0.6 + tileFbm(u, v, 36, 3, 1818) * 0.4);
      const groundRough = clamp01(0.76 + 0.2 * tileFbm(u, v, 20, 3, 1919) - 0.1 * (1.0 - pebbles.f1));
      const groundAO = clamp01(0.42 + 0.58 * smoothstep(0.0, 0.16, pebbles.edge) * (0.65 + 0.35 * screeH));

      groundBuf[idx] = Math.round(screeH * 255);
      groundBuf[idx + 1] = Math.round(leafH * 255);
      groundBuf[idx + 2] = Math.round(groundRough * 255);
      groundBuf[idx + 3] = Math.round(groundAO * 255);
    }
  }

  const buildTex = (buf: Uint8Array) => {
    const t = new THREE.DataTexture(buf, S, S, THREE.RGBAFormat);
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.anisotropy = Math.min(16, Math.max(1, maxAnisotropy));
    t.needsUpdate = true;
    return t;
  };

  cached = {
    rock: buildTex(rockBuf),
    metal: buildTex(metalBuf),
    ground: buildTex(groundBuf),
  };
  return cached;
}
