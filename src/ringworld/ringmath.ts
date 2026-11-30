import * as THREE from 'three';
import { RW, STATIONS } from './config';

/** Ring-coordinate helpers shared by geometry, landmarks, clouds, and the camera. */

export const R = RW.ring.radius;
export const W = RW.ring.halfWidth;
export const CIRC = Math.PI * 2 * R;

/** World position of ring coords (s along, x across, h above the surface). */
export function ringPos(s: number, x: number, h: number, out = new THREE.Vector3()) {
  const t = s / R;
  const r = R - h;
  return out.set(x, -r * Math.cos(t), r * Math.sin(t));
}

/** Local "up" (toward the axis) at arc length s. */
export function ringUp(s: number, out = new THREE.Vector3()) {
  const t = s / R;
  return out.set(0, Math.cos(t), -Math.sin(t));
}

/** Direction of travel along the ring at arc length s. */
export function ringFwd(s: number, out = new THREE.Vector3()) {
  const t = s / R;
  return out.set(0, Math.sin(t), Math.cos(t));
}

/** Quaternion mapping local (x = across, y = up, z = along) to world at arc length s. */
export function ringQuat(s: number, out = new THREE.Quaternion()) {
  const m = new THREE.Matrix4().makeBasis(new THREE.Vector3(1, 0, 0), ringUp(s), ringFwd(s));
  return out.setFromRotationMatrix(m);
}

/** Inverse: world → ring coords. */
export function toRing(p: THREE.Vector3) {
  const r = Math.hypot(p.y, p.z);
  return { s: Math.atan2(p.z, -p.y) * R, x: p.x, h: R - r };
}

/* ───────────── deterministic geological noise (JS) for terrain + zoning ───────────── */

function hash2(i: number, j: number) {
  let h = (Math.imul(i, 374761393) + Math.imul(j, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

/** Quintic-smoothed value noise, periodic in u with integer period `pu`. */
function vnoise(u: number, v: number, pu: number) {
  const i = Math.floor(u);
  const j = Math.floor(v);
  const fu = u - i;
  const fv = v - j;
  const su = fu * fu * fu * (fu * (fu * 6 - 15) + 10);
  const sv = fv * fv * fv * (fv * (fv * 6 - 15) + 10);
  const i0 = ((i % pu) + pu) % pu;
  const i1 = (i0 + 1) % pu;
  const a = hash2(i0, j);
  const b = hash2(i1, j);
  const c = hash2(i0, j + 1);
  const d = hash2(i1, j + 1);
  return a + (b - a) * su + (c - a) * sv + (a - b - c + d) * su * sv;
}

/** fBm over (s, x) in world units with base wavelength `wl`, seamless around the ring. */
export function fbm(s: number, x: number, wl: number, oct = 4, seed = 0) {
  let sum = 0;
  let amp = 0.5;
  let f = 1;
  let norm = 0;
  for (let o = 0; o < oct; o++) {
    const pu = Math.max(1, Math.round((CIRC / wl) * f));
    const u = (((s / CIRC) * pu) % pu + pu) % pu;
    sum += amp * vnoise(u + seed * 17.3, (x / wl) * f + seed * 31.7 + o * 7.1, pu);
    norm += amp;
    amp *= 0.5;
    f *= 2;
  }
  return sum / norm;
}

/** Ridged multifractal fBm for sharp alpine crests, arêtes, and eroded canyons. */
export function ridgedFbm(s: number, x: number, wl: number, oct = 5, seed = 0) {
  let sum = 0;
  let amp = 0.5;
  let f = 1;
  let norm = 0;
  let weight = 1.0;
  for (let o = 0; o < oct; o++) {
    const pu = Math.max(1, Math.round((CIRC / wl) * f));
    const u = (((s / CIRC) * pu) % pu + pu) % pu;
    const raw = vnoise(u + seed * 23.1, (x / wl) * f + seed * 41.9 + o * 11.3, pu);
    let n = 1.0 - Math.abs(raw * 2.0 - 1.0);
    n = n * n * weight;
    weight = Math.min(1.0, Math.max(0.08, n * 1.9));
    sum += n * amp;
    norm += amp;
    amp *= 0.5;
    f *= 2.05;
  }
  return sum / norm;
}

const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Wrapped distance along the ring. */
export function dS(a: number, b: number) {
  let d = (((a - b) % CIRC) + CIRC) % CIRC;
  if (d > CIRC / 2) d -= CIRC;
  return d;
}

/** 0..1: how strongly a point belongs to a station's levelled monumental plaza. */
export function stationClear(s: number, x: number) {
  let m = 0;
  for (const st of STATIONS) {
    if (st.id === 'overview') continue;
    const ds = dS(s, st.anchor[0]);
    const dx = x - st.anchor[1];
    const d = Math.hypot(ds * 0.78, dx);
    m = Math.max(m, 1 - smooth(380, 980, d));
  }
  return m;
}

/** The grand glowing navigation/irrigation canal meandering along the ring. */
export function canalX(s: number) {
  return -2550 + 440 * Math.sin(s / 4900) + 175 * Math.sin(s / 1580);
}

/** Mag-rail transit corridor X position. */
export function railX(s: number) {
  return 1840 + 95 * Math.sin(s / 6200);
}

export interface Zone {
  city: number;
  sea: number;
  mountain: number;
  clear: number;
}

/** Biomes: dense alien forest canopy and terraced agricultural basins. */
export function biomeAt(s: number, x: number, z: Zone = zoneAt(s, x)) {
  const open = (1 - z.sea) * (1 - smooth(0.26, 0.70, z.city)) * (1 - smooth(0.38, 0.82, z.clear));
  const fn = fbm(s, x, 3600, 4, 11);
  const forest = smooth(0.20, 0.39, fn + (1 - z.mountain) * 0.09 - z.mountain * 0.10) * open * (1 - smooth(0.80, 0.97, z.mountain));
  const fieldsN = fbm(s, x, 5200, 3, 13);
  const fields = smooth(0.40, 0.54, fieldsN) * (1 - forest * 0.85) * open * (1 - smooth(0.40, 0.74, z.mountain));
  return { forest, fields };
}

export function zoneAt(s: number, x: number): Zone {
  const clear = stationClear(s, x);
  const edge = Math.abs(x) / W;
  // Foothills & towering mountain ranges flanking both rim walls + occasional interior massifs
  const wallMount = smooth(0.56, 0.92, edge + (fbm(s, x, 4600, 3, 4) - 0.5) * 0.28);
  const interiorCrag = smooth(0.76, 0.9, fbm(s, x, 6800, 3, 29)) * (1 - smooth(0.0, 0.45, clear)) * 0.48;
  const mountain = Math.min(1, Math.max(wallMount, interiorCrag));

  const seaN = fbm(s, x, 9600, 4, 9);
  const sea = smooth(0.59, 0.65, seaN) * (1 - smooth(0.15, 0.55, mountain)) * (1 - clear);

  const cityN = fbm(s, x, 3100, 4, 2);
  const nearCanal = 1 - smooth(180, 920, Math.abs(x - canalX(s)));
  let city = smooth(0.57, 0.74, cityN + nearCanal * 0.11);
  const outskirts = smooth(0.02, 0.28, clear) * (1 - smooth(0.44, 0.8, clear));
  city = Math.max(city, outskirts * 0.58);
  city *= (1 - mountain * 0.92) * (1 - sea) * (1 - smooth(0.55, 0.85, clear));
  return { city, sea, mountain, clear };
}

/**
 * Geological surface height at ring coords:
 *  - Sharp ridged alpine crests & eroded glacial valleys along the mountains
 *  - Stepped foothill scarps & natural rolling hills across plains
 *  - Carved canal channel & recessed inland sea basins
 */
export function heightAt(s: number, x: number, z: Zone = zoneAt(s, x)) {
  const ridgePrimary = ridgedFbm(s, x, 2400, 5, 5);
  const ridgeFine = ridgedFbm(s + 600, x * 1.15, 820, 4, 19);
  const gully = fbm(s, x, 1100, 3, 27);
  // Carve glacial erosion valleys between sharp arêtes
  const alpineProfile = (Math.pow(ridgePrimary, 1.35) * 0.76 + ridgeFine * 0.24) * (0.62 + 0.65 * smooth(0.25, 0.78, gully));
  const macroRange = 0.58 + 0.84 * fbm(s, x, 11000, 2, 3);
  const mount = Math.pow(z.mountain, 1.25) * alpineProfile * RW.ring.mountains * macroRange;

  // Natural scarp terraces & rocky outcrops on the plains (eliminating smooth uniform flatness)
  const rawHills = (fbm(s, x, 1450, 4, 6) - 0.48) * 2;
  const scarp = Math.tanh(rawHills * 2.4) * 0.6 + rawHills * 0.4;
  const microUndulation = ( ridgedFbm(s, x, 460, 3, 37) - 0.45 ) * 16 * (1 - z.city * 0.7);
  const hills = scarp * RW.ring.hills + microUndulation;

  const cd = Math.abs(x - canalX(s));
  const canal = cd < 120 ? -11 * (1 - cd / 120) : 0;

  return (mount + hills * (1 - z.sea)) * (1 - z.clear) - z.sea * 12 + canal;
}

/** Bake zoning & biome maps at crisp 2048 × 256 resolution. */
export function bakeZoneTexture(nu = 2048, nv = 256) {
  const data = new Uint8Array(nu * nv * 4);
  const bio = new Uint8Array(nu * nv * 4);
  for (let j = 0; j < nv; j++) {
    const x = (j / (nv - 1) - 0.5) * 2 * W;
    for (let i = 0; i < nu; i++) {
      const s = (i / nu) * CIRC;
      const z = zoneAt(s, x);
      const k = (j * nu + i) * 4;
      data[k] = z.city * 255;
      data[k + 1] = z.sea * 255;
      data[k + 2] = z.clear * 255;
      data[k + 3] = z.mountain * 255;
      const b = biomeAt(s, x, z);
      bio[k] = b.forest * 255;
      bio[k + 1] = b.fields * 255;
      bio[k + 3] = 255;
    }
  }
  const bioTex = new THREE.DataTexture(bio, nu, nv, THREE.RGBAFormat);
  bioTex.wrapS = THREE.RepeatWrapping;
  bioTex.wrapT = THREE.ClampToEdgeWrapping;
  bioTex.magFilter = THREE.LinearFilter;
  bioTex.minFilter = THREE.LinearFilter;
  bioTex.needsUpdate = true;

  const tex = new THREE.DataTexture(data, nu, nv, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;

  const sample = (s: number, x: number) => {
    const i = ((Math.floor((s / CIRC) * nu) % nu) + nu) % nu;
    const j = Math.min(nv - 1, Math.max(0, Math.round((x / W / 2 + 0.5) * (nv - 1))));
    const k = (j * nu + i) * 4;
    return { city: data[k] / 255, sea: data[k + 1] / 255, clear: data[k + 2] / 255, mountain: data[k + 3] / 255 };
  };
  const sampleBiome = (s: number, x: number) => {
    const i = ((Math.floor((s / CIRC) * nu) % nu) + nu) % nu;
    const j = Math.min(nv - 1, Math.max(0, Math.round((x / W / 2 + 0.5) * (nv - 1))));
    const k = (j * nu + i) * 4;
    return { forest: bio[k] / 255, fields: bio[k + 1] / 255 };
  };
  return { tex, bioTex, sample, sampleBiome };
}
