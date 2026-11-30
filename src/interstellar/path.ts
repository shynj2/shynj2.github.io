import * as THREE from 'three';
import { CONFIG } from './config';

/**
 * THE RIBBON
 * ──────────
 * One long, gently curving strip — a section of a huge banked helix — carries the whole page.
 * Arc length `s` runs along it (0 = the departure end); `x` runs across it (+ = right);
 * `h` is height above the surface. Sections lie flat on it, top of the page = far end.
 *
 * The frame (p, t, n, b) at each s is integrated once from the curvature settings in
 * CONFIG.ribbon: t = forward, n = surface normal (up, banked), b = right.
 */

const RB = CONFIG.ribbon;
const D2R = THREE.MathUtils.DEG2RAD;

export const RIBBON_WIDTH = RB.width;
export const RIBBON_SURFACE = RB.width + 2 * RB.margin;
/** Precomputed range of the strip (long enough for the tallest portrait layout). */
export const RIBBON_S0 = -120;
export const RIBBON_S1 = 2200;
const STEP = 1;
const COUNT = Math.round((RIBBON_S1 - RIBBON_S0) / STEP) + 1;

const FP = new Float32Array(COUNT * 3);
const FT = new Float32Array(COUNT * 3);
const FN = new Float32Array(COUNT * 3);
const FB = new Float32Array(COUNT * 3);

const yawRate = (s: number) => RB.turnPer100 * 0.01 * D2R * THREE.MathUtils.smoothstep(s, -60, 160);
const riseRate = () => RB.risePer100 * 0.01 * D2R;
/** bank into the turn, plus a slow organic wobble */
const bankAt = (s: number) => -Math.sign(RB.turnPer100) * RB.bankDeg * D2R * (THREE.MathUtils.smoothstep(s, -60, 160) * 0.8 + 0.2 * Math.sin(s / 140));

(() => {
  const i0 = Math.round(-RIBBON_S0 / STEP);
  const write = (i: number, p: THREE.Vector3, t: THREE.Vector3, u: THREE.Vector3, r: THREE.Vector3, s: number) => {
    const phi = bankAt(s);
    const n = u.clone().applyAxisAngle(t, phi);
    const b = r.clone().applyAxisAngle(t, phi);
    p.toArray(FP, i * 3);
    t.toArray(FT, i * 3);
    n.toArray(FN, i * 3);
    b.toArray(FB, i * 3);
  };
  for (const dir of [1, -1]) {
    const p = new THREE.Vector3();
    const t = new THREE.Vector3(0, 0, -1);
    const u = new THREE.Vector3(0, 1, 0);
    const r = new THREE.Vector3(1, 0, 0);
    let i = i0;
    write(i, p, t, u, r, 0);
    while (dir > 0 ? i < COUNT - 1 : i > 0) {
      const s = RIBBON_S0 + i * STEP;
      const ds = STEP * dir;
      // yaw about the (unbanked) up axis: + turns left
      const a = yawRate(s) * ds;
      t.applyAxisAngle(u, a);
      r.applyAxisAngle(u, a);
      // rise about the right axis: + pitches the strip up (the inside of a huge ring)
      const c = riseRate() * ds;
      t.applyAxisAngle(r, c);
      u.applyAxisAngle(r, c);
      t.normalize();
      u.normalize();
      r.crossVectors(t, u).normalize();
      p.addScaledVector(t, ds);
      i += dir;
      write(i, p, t, u, r, s + ds);
    }
  }
})();

export interface Frame {
  p: THREE.Vector3;
  t: THREE.Vector3;
  n: THREE.Vector3;
  b: THREE.Vector3;
}
export const newFrame = (): Frame => ({ p: new THREE.Vector3(), t: new THREE.Vector3(), n: new THREE.Vector3(), b: new THREE.Vector3() });

const _ta = new THREE.Vector3();
function lerpArr(arr: Float32Array, i: number, f: number, out: THREE.Vector3) {
  out.fromArray(arr, i * 3);
  if (f > 0) out.lerp(_ta.fromArray(arr, (i + 1) * 3), f);
  return out;
}

/** Ribbon frame at arc length s (clamped to the precomputed range). */
export function ribbonFrame(s: number, out: Frame = newFrame()): Frame {
  const x = THREE.MathUtils.clamp((s - RIBBON_S0) / STEP, 0, COUNT - 1.0001);
  const i = Math.floor(x);
  const f = x - i;
  lerpArr(FP, i, f, out.p);
  lerpArr(FT, i, f, out.t).normalize();
  lerpArr(FN, i, f, out.n).normalize();
  out.b.crossVectors(out.t, out.n).normalize();
  return out;
}

const _f = newFrame();
/** World point on/above the strip: arc length s, lateral x, height h. */
export function ribbonPoint(s: number, x: number, h: number, out = new THREE.Vector3()) {
  ribbonFrame(s, _f);
  return out.copy(_f.p).addScaledVector(_f.b, x).addScaledVector(_f.n, h);
}

/* Gargantua and the planet hang beyond the end of the strip. Their positions depend on the
   layout (the strip is longer on phones), so they are mutable and updated by buildLayout(). */
export const BH_POS = new THREE.Vector3();
/** Disk orientation: local x → strip right, y → strip normal, z → back toward the strip. */
export const BH_BASIS = new THREE.Matrix4();
export const PLANET_POS = new THREE.Vector3();

function placeBeyond(end: number) {
  const f = ribbonFrame(end, newFrame());
  BH_POS.copy(f.p).addScaledVector(f.t, CONFIG.blackHole.distance).addScaledVector(f.n, CONFIG.blackHole.lift);
  BH_BASIS.makeBasis(f.b, f.n, f.t.clone().negate());
  const o = CONFIG.planet.offset;
  PLANET_POS.copy(f.p).addScaledVector(f.b, o[0]).addScaledVector(f.n, o[1]).addScaledVector(f.t, o[2]);
}
placeBeyond(800);

/** Smooth curve above the strip's centre line (dust motes are scattered along it). */
export const curve = new THREE.CatmullRomCurve3(
  Array.from({ length: Math.floor((1600 - RIBBON_S0) / 40) + 1 }, (_, i) => ribbonPoint(RIBBON_S0 + i * 40, 0, 16)),
  false,
  'centripetal',
);

/* ─────────────────────────── layout ─────────────────────────── */

export interface Stop {
  id: string;
  section: string;
  /** focus point on the strip (used to assign panels to stops) */
  s: number;
  /** camera: arc length, lateral offset, height above the surface */
  camS: number;
  camX: number;
  camH: number;
  /** look target in strip coordinates */
  lookS: number;
  lookX: number;
  lookH: number;
  weightAfter: number;
}

export interface PanelState {
  el: HTMLElement;
  kind: string;
  stop: number;
  /** strip coordinates of the panel centre */
  s: number;
  x: number;
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
  normal: THREE.Vector3;
  fwd: THREE.Vector3;
  pxW: number;
  pxH: number;
  scale: number; // world units per CSS px
  // runtime
  hover: THREE.Vector2;
  hoverTarget: THREE.Vector2;
  opacity: number;
  hidden: boolean;
}

export interface Layout {
  stops: Stop[];
  panels: PanelState[];
  portrait: boolean;
  sectionStop: Record<string, number>;
  /** where the strip ends for this layout */
  end: number;
  /** strip markings drawn by the ribbon shader */
  marks: { sections: number[]; timeline: [number, number]; timelineX: number; nodes: number[] };
  fov: number;
}

interface Item {
  el: HTMLElement;
  x: number; // px from the left edge of the content area
  y: number; // px from the top (far edge) of the block
  w: number;
  h: number;
}
interface Block {
  section: string;
  items: Item[];
  h: number; // px
  s0: number; // near edge (world s)
  s1: number; // far edge
  maxWindow?: number;
}

export function buildLayout(els: HTMLElement[], vw: number, vh: number): Layout {
  const aspect = vw / vh;
  const portrait = aspect < 0.82;
  const fov = portrait ? CONFIG.camera.fovPortrait : CONFIG.camera.fov;
  const tanV = Math.tan((fov / 2) * D2R);
  const tanHh = tanV * aspect;
  const Wpx = portrait ? THREE.MathUtils.clamp(vw, 340, 480) : RB.contentPx;
  const scale = RIBBON_WIDTH / Wpx;

  const byKind = (k: string) => els.filter((e) => e.dataset.panel === k);
  const [hero] = byKind('hero');
  const [about] = byKind('about');
  const [skills] = byKind('skills');
  const [projects] = byKind('projects');
  const cards = byKind('card');
  const jobs = byKind('job');
  const [contact] = byKind('contact');

  const measure = (el: HTMLElement, w: number) => {
    el.style.width = `${Math.round(w)}px`;
    return el.offsetHeight;
  };
  const item = (el: HTMLElement, x: number, y: number, w: number): Item => ({ el, x, y, w, h: measure(el, w) });
  const centred = (el: HTMLElement, frac: number) => {
    const w = Wpx * frac;
    return item(el, (Wpx - w) / 2, 0, w);
  };

  /* ── blocks (page-like layouts on the strip, y down = toward the viewer) ── */
  const blocks: Block[] = [];
  const pushBlock = (section: string, items: Item[]) => {
    const h = Math.max(...items.map((it) => it.y + it.h));
    blocks.push({ section, items, h, s0: 0, s1: 0 });
  };

  pushBlock('hero', [centred(hero, portrait ? 1 : 0.9)]);
  pushBlock('about', [centred(about, portrait ? 1 : 0.9)]);
  pushBlock('skills', [centred(skills, 1)]);
  {
    const its: Item[] = [];
    const title = centred(projects, portrait ? 1 : 0.72);
    its.push(title);
    const gap = Math.round(Wpx * (portrait ? 0.05 : 0.03));
    const cols = portrait ? 1 : 3;
    const cw = (Wpx - gap * (cols - 1)) / cols;
    let y = title.h + gap;
    for (let r = 0; r < Math.ceil(cards.length / cols); r++) {
      const row = cards.slice(r * cols, r * cols + cols).map((el, c) => item(el, c * (cw + gap), y, cw));
      const rh = Math.max(...row.map((it) => it.h));
      its.push(...row);
      y += rh + gap;
    }
    pushBlock('projects', its);
  }
  {
    // experience: a zig-zag timeline either side of a luminous centre line (desktop)
    const its: Item[] = [];
    const w = portrait ? Wpx : Wpx * 0.46;
    let y = 0;
    jobs.forEach((el, i) => {
      const x = portrait ? 0 : i % 2 === 0 ? 0 : Wpx - w;
      const it = item(el, x, y, w);
      its.push(it);
      y += portrait ? it.h + Wpx * 0.06 : it.h * 0.62 + Wpx * 0.02;
    });
    pushBlock('experience', its);
  }
  pushBlock('contact', [portrait ? centred(contact, 1) : item(contact, 0, 0, Wpx * 0.6)]);

  /* ── lay blocks along the strip ── */
  const gap = portrait ? RB.gap.portrait : RB.gap.desktop;
  let s = RB.startPad;
  blocks.forEach((b) => {
    b.s0 = s;
    b.s1 = s + b.h * scale;
    s = b.s1 + gap;
  });
  const end = blocks[blocks.length - 1].s1 + RB.endPad;
  placeBeyond(end);

  /* ── panels ── */
  const panels: PanelState[] = [];
  const fr = newFrame();
  const m = new THREE.Matrix4();
  blocks.forEach((b) => {
    b.items.forEach((it) => {
      const sc = b.s1 - (it.y + it.h / 2) * scale;
      const xc = (it.x + it.w / 2 - Wpx / 2) * scale;
      ribbonFrame(sc, fr);
      const pos = fr.p.clone().addScaledVector(fr.b, xc).addScaledVector(fr.n, 0.04);
      // element +x → strip right, +y (page up) → forward/far, +z → surface normal
      const quat = new THREE.Quaternion().setFromRotationMatrix(m.makeBasis(fr.b, fr.t, fr.n));
      panels.push({
        el: it.el,
        kind: it.el.dataset.panel || '',
        stop: 0,
        s: sc,
        x: xc,
        pos,
        quat,
        normal: fr.n.clone(),
        fwd: fr.t.clone(),
        pxW: it.w,
        pxH: it.h,
        scale,
        hover: new THREE.Vector2(),
        hoverTarget: new THREE.Vector2(),
        opacity: 0,
        hidden: false,
      });
    });
  });

  /* ── camera stops: frame each block (split tall ones into several windows) ── */
  const stops: Stop[] = [];
  const sectionStop: Record<string, number> = {};
  /**
   * Frame a window [a, b] of the strip, content half-width hw, viewed at angle alpha.
   * Flat-strip projection: a point d along the strip from the look point lands at
   *   ndcY = d·sinα / ((d·cosα + ρ)·tanV),  ndcX = x / ((d·cosα + ρ)·tanH).
   */
  const fitWindow = (a: number, bS: number, hw: number, alphaDeg: number) => {
    const al = alphaDeg * D2R;
    const sa = Math.sin(al);
    const ca = Math.cos(al);
    let best = { s: a, rho: Infinity, score: Infinity };
    for (let q = 0.1; q <= 0.8; q += 0.02) {
      const sl = a + (bS - a) * q;
      const n = sl - a;
      const f = bS - sl;
      const rho = Math.max(
        hw / (1.0 * tanHh) + n * ca, // near edge fits across
        n * (sa / (0.86 * tanV) + ca), // near edge above the bottom
        f * (sa / (0.74 * tanV) - ca), // far edge below the HUD
        RIBBON_WIDTH * 0.55,
      );
      const yN = (-n * sa) / ((rho - n * ca) * tanV);
      const yF = (f * sa) / ((f * ca + rho) * tanV);
      // closest camera, with the content's vertical centre near the middle of the frame
      const score = rho * (1 + 0.9 * Math.abs((yN + yF) / 2 + 0.06));
      if (score < best.score) best = { s: sl, rho, score };
    }
    return best;
  };
  const maxRho = RIBBON_WIDTH * (portrait ? 2.6 : 1.6);
  const D = (deg: number) => deg * D2R;
  blocks.forEach((b) => {
    const xs = b.items.map((it) => [(it.x - Wpx / 2) * scale, (it.x + it.w - Wpx / 2) * scale]);
    const cx = (Math.min(...xs.map((v) => v[0])) + Math.max(...xs.map((v) => v[1]))) / 2;
    const hw = (Math.max(...xs.map((v) => v[1])) - Math.min(...xs.map((v) => v[0]))) / 2;
    const push = (st: Omit<Stop, 'weightAfter' | 'section'>) => {
      if (!(b.section in sectionStop)) sectionStop[b.section] = stops.length;
      stops.push({ ...st, section: b.section, weightAfter: 1 });
    };

    if (b.section === 'hero' || b.section === 'contact') {
      // Vista stops — Departure and Arrival: low over the strip, looking down its length toward
      // Gargantua. The section lies in the lower part of the frame; the strip and the black hole
      // fill the sky above it.
      const isHero = b.section === 'hero';
      const pitchDeg = isHero ? (portrait ? RB.alpha.heroPortrait : RB.alpha.hero) : portrait ? RB.alpha.contactPortrait : RB.alpha.contact;
      const pitch = D(pitchDeg); // view direction below the horizon
      const bottom = pitch + D(fov / 2) * 0.8; // the section's near edge sits a little above the frame bottom
      const top = pitch - D(fov / 2) * (portrait ? 0.02 : isHero ? 0.1 : 0.2);
      const depth = b.s1 - b.s0;
      // (floor: elements can measure 0px tall mid-move, e.g. during the HTML-in-canvas fallback)
      let h = Math.max(4, depth / (1 / Math.tan(top) - 1 / Math.tan(bottom)));
      // …but back off far enough that the near edge fits across the frame
      const nearDist = () => Math.hypot(h, h / Math.tan(bottom));
      for (let guard = 0; guard < 80 && hw > nearDist() * Math.cos(bottom - pitch) * tanHh * 0.98; guard++) h *= 1.04;
      const cs = b.s0 - h / Math.tan(bottom);
      const lx = isHero || portrait ? cx * 0.3 : cx + RB.contactLookRight;
      push({ id: b.section, s: (b.s0 + b.s1) / 2, camS: cs, camX: cx * 0.6, camH: h, lookS: cs + 300, lookX: lx, lookH: h - 300 * Math.tan(pitch) });
      return;
    }

    const alpha = portrait ? RB.alpha.portrait : RB.alpha.desktop;
    let nWin = 1;
    while (nWin < 6 && fitWindow(b.s1 - (b.s1 - b.s0) / nWin, b.s1, hw, alpha).rho > maxRho) nWin++;
    for (let w = 0; w < nWin; w++) {
      const a = b.s0 + ((b.s1 - b.s0) * w) / nWin;
      const c = b.s0 + ((b.s1 - b.s0) * (w + 1)) / nWin;
      const f = fitWindow(a, c, hw, alpha);
      const al = D(alpha);
      const lx = cx;
      push({
        id: w === 0 ? b.section : `${b.section}-${w}`,
        s: f.s,
        camS: f.s - f.rho * Math.cos(al),
        camX: lx * 0.6,
        camH: f.rho * Math.sin(al),
        lookS: f.s,
        lookX: lx,
        lookH: 0,
      });
    }
  });
  // each panel belongs to the stop whose look point is nearest
  panels.forEach((p) => {
    let bi = 0;
    let bd = Infinity;
    stops.forEach((st, i) => {
      const d = Math.abs(st.s - p.s);
      if (d < bd) {
        bd = d;
        bi = i;
      }
    });
    p.stop = bi;
  });
  // scroll weight ∝ distance the camera travels
  for (let i = 0; i < stops.length - 1; i++) {
    const d = Math.abs(stops[i + 1].camS - stops[i].camS);
    stops[i].weightAfter = THREE.MathUtils.clamp(CONFIG.scroll.base + d * CONFIG.scroll.perUnit, 0.6, 2.6);
  }
  stops[stops.length - 1].weightAfter = 0;

  /* ── strip markings ── */
  const expBlock = blocks.find((b) => b.section === 'experience')!;
  const jobPanels = panels.filter((p) => p.kind === 'job');
  const marks = {
    sections: blocks.map((b) => b.s0 - 2.5),
    timeline: [expBlock.s0 - 6, expBlock.s1 + 4] as [number, number],
    timelineX: portrait ? -(RIBBON_WIDTH / 2 + RB.margin * 0.5) : 0,
    nodes: jobPanels.map((p) => p.s),
  };

  return { stops, panels, portrait, sectionStop, end, marks, fov };
}

/* ─────────────────── camera pose for a continuous progress k ─────────────────── */

export function hold(f: number, h: number) {
  return f - (h * Math.sin(2 * Math.PI * f)) / (2 * Math.PI);
}

const _fa = newFrame();
const _fb = newFrame();

export interface PoseOut {
  pos: THREE.Vector3;
  look: THREE.Vector3;
  up: THREE.Vector3;
  /** 0 at a stop, 1 mid-flight */
  transit: number;
  /** arc length under the camera */
  s: number;
}

export function cameraPose(layout: Layout, k: number, holdStrength: number, calm: boolean, out: PoseOut) {
  const S = layout.stops;
  const kk = THREE.MathUtils.clamp(k, 0, S.length - 1);
  const i = Math.min(Math.floor(kk), Math.max(0, S.length - 2));
  const a = S[i];
  const b = S[Math.min(i + 1, S.length - 1)];
  const f = S.length === 1 ? 0 : kk - i;
  const fh = hold(f, holdStrength);
  const e = fh * fh * (3 - 2 * fh);
  const L = THREE.MathUtils.lerp;

  let cs = L(a.camS, b.camS, fh);
  let ch = L(a.camH, b.camH, e);
  const cx = L(a.camX, b.camX, e);
  let ls = L(a.lookS, b.lookS, fh);
  let lh = L(a.lookH, b.lookH, e);
  const lx = L(a.lookX, b.lookX, e);
  // in flight: lift a little and glance far down the strip (toward Gargantua)
  const sameSection = a.section === b.section;
  const tr = calm ? 0 : Math.pow(Math.sin(Math.PI * fh), 1.3) * (sameSection ? 0.25 : 1);
  ch += tr * CONFIG.ribbon.transitLift;
  const ahead = cs + CONFIG.ribbon.transitLookAhead;
  ls = L(ls, ahead, tr * 0.8);
  lh = L(lh, ch * 0.35, tr * 0.8);
  cs = Math.min(cs, layout.end + 30);

  ribbonFrame(cs, _fa);
  out.pos.copy(_fa.p).addScaledVector(_fa.b, cx).addScaledVector(_fa.n, ch);
  ribbonFrame(ls, _fb);
  out.look.copy(_fb.p).addScaledVector(_fb.b, lx).addScaledVector(_fb.n, lh);
  out.up.copy(_fa.n).lerp(_fb.n, 0.5).normalize();
  out.transit = tr;
  out.s = cs;
  return out;
}
