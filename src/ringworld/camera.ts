import * as THREE from 'three';
import { RW, STATIONS } from './config';
import { CIRC, W, dS, heightAt, ringFwd, ringPos, ringUp, toRing } from './ringmath';

/**
 * Monumental Ringworld Camera Controller:
 *
 *  • Long 5-Stage Orbital-to-Surface Descent (u = 0 → 5):
 *      Stage 1: High Altitude (Orbital Overlook above cloud-shrouded megastructure, h ≈ 8.8 km)
 *      Stage 2: Cloud Approach (Descending past high cirrus toward towering cumulus tops)
 *      Stage 3: Cloud Penetration (Entering the 3D volumetric cloud sea, h ≈ 2.4 → 1.7 km)
 *      Stage 4: Cloud Exit (Breaking beneath the cloud ceiling to see the vast valley below)
 *      Stage 5: World Reveal (Sweeping low over canopy & canal toward The Observatory)
 *  • Surface Continental Route (u = 5 → 9): Stations 01..05
 *  • Unrestricted Observer Freedom:
 *      - Unlimited 360° horizontal yaw & full ±87° vertical pitch
 *      - Free 3D exploration via WASD + Q/E (Space/C) + Shift boost + Right/Middle-drag pan
 *      - Smooth acceleration/deceleration & terrain/wall/monument collision protection
 */

export interface RC {
  s: number;
  x: number;
  h: number;
}
export interface Pose {
  cam: RC;
  look: RC;
}

/** Station poses (indexed 0..5 matching STATIONS). */
export const POSES: Pose[] = STATIONS.map((st) => ({
  cam: { s: st.anchor[0] + st.cam[0], x: st.anchor[1] + st.cam[1], h: st.cam[2] },
  look: { s: st.anchor[0] + st.look[0], x: st.anchor[1] + st.look[1], h: st.look[2] },
}));

/** Route u coordinate corresponding to each station 0..5. */
export const STATION_U: number[] = [0, 5, 6, 7, 8, 9];
export const MAX_ROUTE_U = STATION_U[STATION_U.length - 1];

export interface DescentStageInfo {
  stage: number; // 1..5 during descent, 0 when on surface route
  label: string;
  altitudeKm: number;
}

/** Waypoints defining the continuous 13.5 km orbital descent spline for u ∈ [0, 5]. */
const DESCENT_WAYPOINTS: { u: number; cam: RC; look: RC; stage: number; label: string }[] = [
  {
    u: 0.0,
    cam: POSES[0].cam, // s: -9800, x: -360, h: 8800
    look: POSES[0].look,
    stage: 1,
    label: 'Stage I · High Altitude',
  },
  {
    u: 1.05,
    cam: { s: -7700, x: -560, h: 5750 },
    look: { s: 6800, x: -260, h: 2050 },
    stage: 1,
    label: 'Stage I · Orbital Descent',
  },
  {
    u: 2.05,
    cam: { s: -5650, x: -790, h: 3080 },
    look: { s: 3100, x: -420, h: 1580 },
    stage: 2,
    label: 'Stage II · Cloud Approach',
  },
  {
    u: 2.95,
    cam: { s: -3850, x: -980, h: 2060 },
    look: { s: 950, x: -720, h: 1320 },
    stage: 3,
    label: 'Stage III · Cloud Penetration',
  },
  {
    u: 3.85,
    cam: { s: -2200, x: -1150, h: 1320 },
    look: { s: 650, x: -960, h: 310 },
    stage: 4,
    label: 'Stage IV · Cloud Exit',
  },
  {
    u: 4.52,
    cam: { s: -1080, x: -1280, h: 420 },
    look: { s: 240, x: -1120, h: 190 },
    stage: 5,
    label: 'Stage V · World Reveal',
  },
  {
    u: 5.0,
    cam: POSES[1].cam, // The Observatory
    look: POSES[1].look,
    stage: 5,
    label: 'The Observatory · Arrival',
  },
];

const smoother = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
const sstep = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

const v1 = new THREE.Vector3();
const v2 = new THREE.Vector3();
const v3 = new THREE.Vector3();
const up = new THREE.Vector3();
const fwdTmp = new THREE.Vector3();

function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

function catmullRC(a: RC, b: RC, c: RC, d: RC, t: number, out: RC): RC {
  out.s = catmullRom(a.s, b.s, c.s, d.s, t);
  out.x = catmullRom(a.x, b.x, c.x, d.x, t);
  out.h = catmullRom(a.h, b.h, c.h, d.h, t);
  return out;
}

function slerpDir(a: THREE.Vector3, b: THREE.Vector3, t: number, axis: THREE.Vector3, out: THREE.Vector3) {
  const d = THREE.MathUtils.clamp(a.dot(b), -1, 1);
  const ang = Math.acos(d);
  if (ang < 1e-4) return out.copy(a);
  if (ang > Math.PI - 1e-3) return out.copy(a).applyAxisAngle(axis, Math.PI * t);
  const s = Math.sin(ang);
  return out
    .copy(a)
    .multiplyScalar(Math.sin((1 - t) * ang) / s)
    .addScaledVector(b, Math.sin(t * ang) / s)
    .normalize();
}

function camRC(A: Pose, B: Pose, e: number, out: RC) {
  out.s = A.cam.s + (B.cam.s - A.cam.s) * e;
  out.x = A.cam.x + (B.cam.x - A.cam.x) * e;
  const dist = Math.hypot(B.cam.s - A.cam.s, B.cam.x - A.cam.x);
  const lift = Math.min(dist * RW.camera.flightLift, RW.camera.flightLiftMax);
  out.h = A.cam.h + (B.cam.h - A.cam.h) * e + lift * Math.sin(Math.PI * e);
  return out;
}

const rcA: RC = { s: 0, x: 0, h: 0 };
const rcB: RC = { s: 0, x: 0, h: 0 };
const rcLook: RC = { s: 0, x: 0, h: 0 };
const pA = new THREE.Vector3();
const pB = new THREE.Vector3();

/** Sample direct station-to-station flight from pose A to pose B at linear time f ∈ [0,1]. */
export function sampleFlight(A: Pose, B: Pose, f: number, outPos: THREE.Vector3, outDir: THREE.Vector3) {
  const e = smoother(THREE.MathUtils.clamp(f, 0, 1));
  const rc = camRC(A, B, e, rcA);
  ringPos(rc.s, rc.x, rc.h, outPos);
  ringUp(rc.s, up);
  const dA = v1.copy(ringPos(A.look.s, A.look.x, A.look.h, pA)).sub(outPos).normalize();
  const dB = v2.copy(ringPos(B.look.s, B.look.x, B.look.h, pB)).sub(outPos).normalize();
  const base = slerpDir(dA, dB, sstep(0.28, 0.88, f), up, v3);
  const dist = Math.hypot(B.cam.s - A.cam.s, B.cam.x - A.cam.x, B.cam.h - A.cam.h);
  const wTravel = sstep(0, 0.28, f) * (1 - sstep(0.62, 0.96, f)) * sstep(220, 950, dist) * 0.9;
  if (wTravel > 0.001) {
    const e2 = smoother(Math.min(1, f + 0.04));
    const e1 = smoother(Math.max(0, f - 0.04));
    const a = ringPos(camRC(A, B, e1, rcB).s, rcB.x, rcB.h, pA);
    const b = ringPos(camRC(A, B, e2, rcB).s, rcB.x, rcB.h, pB);
    const travel = b.sub(a).normalize().addScaledVector(up, -0.04).normalize();
    slerpDir(base, travel, wTravel, up, outDir);
  } else outDir.copy(base);
  return { rc, e };
}

/** Sample the continuous scroll route across u ∈ [0, 9] (smooth spline descent + inter-station arcs). */
export function sampleRoute(uVal: number, outPos: THREE.Vector3, outDir: THREE.Vector3): { rc: RC } {
  const uClamped = THREE.MathUtils.clamp(uVal, 0, MAX_ROUTE_U);
  if (uClamped <= 5.0) {
    const WPs = DESCENT_WAYPOINTS;
    let idx = 0;
    while (idx < WPs.length - 2 && uClamped > WPs[idx + 1].u) idx++;
    const w0 = WPs[Math.max(0, idx - 1)];
    const w1 = WPs[idx];
    const w2 = WPs[idx + 1];
    const w3 = WPs[Math.min(WPs.length - 1, idx + 2)];
    const segT = THREE.MathUtils.clamp((uClamped - w1.u) / Math.max(1e-4, w2.u - w1.u), 0, 1);
    // Gentle ease right at final arrival into Observatory (idx === WPs.length - 2)
    const t = idx === WPs.length - 2 ? segT * (1 - 0.18 * (1 - segT)) + smoother(segT) * 0.18 * (1 - segT) : segT;
    catmullRC(w0.cam, w1.cam, w2.cam, w3.cam, t, rcA);
    catmullRC(w0.look, w1.look, w2.look, w3.look, t, rcLook);
    ringPos(rcA.s, rcA.x, rcA.h, outPos);
    ringPos(rcLook.s, rcLook.x, rcLook.h, pA);
    outDir.copy(pA).sub(outPos).normalize();
    return { rc: rcA };
  }

  // Surface route between stations 1..5 (u ∈ [5, 9])
  const stIdx = Math.min(POSES.length - 2, Math.floor(uClamped - 4));
  const f = uClamped - 4 - stIdx;
  const { rc } = sampleFlight(POSES[stIdx], POSES[stIdx + 1], f, outPos, outDir);
  return { rc };
}

/** Landmark solid collision cylinders (station index 1..5 -> local radius & height). */
const LANDMARK_COLLIDERS: { s: number; x: number; r: number; h: number }[] = [
  { s: STATIONS[1].anchor[0], x: STATIONS[1].anchor[1], r: 195, h: 240 }, // Observatory dome
  { s: STATIONS[2].anchor[0], x: STATIONS[2].anchor[1], r: 175, h: 310 }, // Array core
  { s: STATIONS[3].anchor[0] + 380, x: STATIONS[3].anchor[1], r: 95, h: 290 }, // Archive vault
  { s: STATIONS[4].anchor[0], x: STATIONS[4].anchor[1], r: 115, h: 250 }, // Waystones
  { s: STATIONS[5].anchor[0], x: STATIONS[5].anchor[1], r: 165, h: 780 }, // Relay base & tower
];

function enforceCollision(rc: RC) {
  // 1. Rim-wall containment when inside atmosphere wall height (above wallH + 55m, free orbital flight!)
  const wallLimit = W - 62;
  if (rc.h < RW.ring.wallHeight + 55) {
    if (rc.x > wallLimit) rc.x = wallLimit;
    if (rc.x < -wallLimit) rc.x = -wallLimit;
  } else {
    rc.x = THREE.MathUtils.clamp(rc.x, -W * 3.2, W * 3.2);
  }

  // 2. Monumental structure solid-core collision push-out
  for (const col of LANDMARK_COLLIDERS) {
    const ds = dS(rc.s, col.s);
    const dx = rc.x - col.x;
    const dist = Math.hypot(ds, dx);
    const ground = heightAt(col.s, col.x);
    if (dist < col.r && rc.h < ground + col.h) {
      const push = col.r / Math.max(dist, 1.0);
      rc.s = col.s + ds * push;
      rc.x = col.x + dx * push;
    }
  }

  // 3. Terrain & ocean surface clearance (only inside the ring surface width)
  if (Math.abs(rc.x) <= W + 120) {
    const surfH = Math.max(heightAt(rc.s, Math.min(W, Math.max(-W, rc.x))), -4);
    const minH = surfH + 16;
    if (rc.h < minH) rc.h = minH;
  }

  // 4. Upper ceiling near ring axis (prevent crossing R singularity)
  if (rc.h > RW.ring.radius * 0.62) rc.h = RW.ring.radius * 0.62;
}

export class RingCamera {
  /** Continuous position on the route: 0 = orbital overlook, 0..5 = 5-stage descent, 5..9 = stations 1..5. */
  u = 0;
  uTarget = 0;
  flight: { from: Pose; to: number; t: number; dur: number } | null = null;

  /** Unrestricted 360° yaw and wide ±87° pitch. */
  yaw = 0;
  pitch = 0;
  yawT = 0;
  pitchT = 0;
  roll = 0;

  /** Free-observer exploration offset & velocity in ring coordinates (s, x, h). */
  freeOffset: RC = { s: 0, x: 0, h: 0 };
  private freeVel: RC = { s: 0, x: 0, h: 0 };
  readonly keys = new Set<string>();

  private lastDir = new THREE.Vector3(0, 0, 1);
  private lastWheel = 0;
  private wheelDir = 0;
  private time = 0;
  readonly pos = new THREE.Vector3();
  readonly dir = new THREE.Vector3(0, 0, 1);
  rc: RC = { s: 0, x: 0, h: 0 };
  onArrive?: (i: number) => void;
  /** Freeze camera updates (used by deterministic screenshot hooks & FTL cinematic override). */
  paused = false;
  /** External override when FTL / cosmic Easter egg takes control of the camera. */
  externalControl = false;

  constructor(private camera: THREE.PerspectiveCamera, private reduced: boolean) {}

  get stationCount() {
    return POSES.length;
  }

  get isExploring(): boolean {
    return (
      Math.hypot(this.freeOffset.s, this.freeOffset.x, this.freeOffset.h) > 8 ||
      Math.abs(this.yaw) > 0.25 ||
      Math.abs(this.pitch) > 0.25
    );
  }

  /** Map route u to station index 0..5 if resting cleanly at that station, else null. */
  get resting(): number | null {
    if (this.flight || this.externalControl) return null;
    if (Math.hypot(this.freeOffset.s, this.freeOffset.x, this.freeOffset.h) > 28) return null;
    for (let i = 0; i < STATION_U.length; i++) {
      const su = STATION_U[i];
      if (Math.abs(this.u - su) < 0.018 && Math.abs(this.uTarget - su) < 0.018) return i;
    }
    return null;
  }

  /** Nearest station index 0..5 (for HUD / dock highlighting). */
  get nearest(): number {
    if (this.flight) return this.flight.t / this.flight.dur > 0.5 ? this.flight.to : this.uToStationIndex(this.u);
    return this.uToStationIndex(this.u);
  }

  private uToStationIndex(uVal: number): number {
    if (uVal < 3.6) return 0;
    if (uVal < 5.5) return 1;
    return THREE.MathUtils.clamp(Math.round(uVal) - 4, 1, POSES.length - 1);
  }

  /** Current descent stage & altitude telemetry for the HUD. */
  getStageInfo(): DescentStageInfo {
    const altKm = +(this.rc.h / 1000).toFixed(2);
    if (this.u < 4.92 && !this.flight) {
      for (let i = DESCENT_WAYPOINTS.length - 2; i >= 0; i--) {
        if (this.u >= DESCENT_WAYPOINTS[i].u - 0.01) {
          return { stage: DESCENT_WAYPOINTS[i].stage, label: DESCENT_WAYPOINTS[i].label, altitudeKm: altKm };
        }
      }
    }
    return { stage: 0, label: STATIONS[this.nearest].section, altitudeKm: altKm };
  }

  private snapshot(): Pose {
    const look = toRing(v1.copy(this.pos).addScaledVector(this.dir, 600));
    return { cam: { ...this.rc }, look: { s: look.s, x: look.x, h: look.h } };
  }

  flyTo(i: number) {
    if (this.externalControl) return;
    i = THREE.MathUtils.clamp(i, 0, POSES.length - 1);
    if (this.resting === i && !this.flight) {
      this.resetExploration();
      return;
    }
    const from = this.snapshot();
    const B = POSES[i];
    const dist = Math.hypot(dS(B.cam.s, from.cam.s), B.cam.x - from.cam.x, B.cam.h - from.cam.h);
    const C = RW.camera;
    let dur = Math.min(C.flightMax, C.flightBase + (C.flightPerK * dist) / 1000);
    if (this.reduced) dur = Math.min(2.4, dur * 0.5);
    this.flight = { from, to: i, t: 0, dur };
    this.freeOffset.s = this.freeOffset.x = this.freeOffset.h = 0;
    this.freeVel.s = this.freeVel.x = this.freeVel.h = 0;
    // Smoothly unwind yaw to nearest 2π multiple so rotation never spins wildly
    this.yaw -= Math.round(this.yaw / (Math.PI * 2)) * Math.PI * 2;
    this.yawT = 0;
    this.pitchT = 0;
  }

  resetExploration() {
    this.freeOffset.s = this.freeOffset.x = this.freeOffset.h = 0;
    this.freeVel.s = this.freeVel.x = this.freeVel.h = 0;
    this.yaw -= Math.round(this.yaw / (Math.PI * 2)) * Math.PI * 2;
    this.yawT = 0;
    this.pitchT = 0;
  }

  wheel(deltaPx: number) {
    if (this.externalControl) return;
    if (this.flight) {
      // Allow user scroll to smoothly take over if near end of flight, otherwise ignore
      if (this.flight.t / this.flight.dur < 0.85) return;
      this.u = this.uTarget = STATION_U[this.flight.to];
      this.flight = null;
    }
    this.uTarget = THREE.MathUtils.clamp(this.uTarget + deltaPx * RW.camera.wheelPerPx, 0, MAX_ROUTE_U);
    this.lastWheel = performance.now();
    this.wheelDir = Math.sign(deltaPx);
    // Gently bleed back free-roam positional offset as the user scrolls along the guided descent/route
    this.freeOffset.s *= 0.96;
    this.freeOffset.x *= 0.96;
    this.freeOffset.h *= 0.96;
  }

  /** Unrestricted 360° horizontal look + wide ±87° vertical look. */
  look(dx: number, dy: number) {
    if (this.externalControl) return;
    const C = RW.camera;
    this.yawT -= dx * 0.0034;
    this.pitchT = THREE.MathUtils.clamp(this.pitchT + dy * 0.0028, -C.lookPitch, C.lookPitch);
  }

  /** Direct 3D pan (right-click drag / two-finger pan) in camera-local right & up axes. */
  pan(dx: number, dy: number) {
    if (this.externalControl || this.flight) return;
    const altScale = Math.max(0.45, Math.min(4.5, this.rc.h / 450));
    ringUp(this.rc.s, up);
    ringFwd(this.rc.s, fwdTmp);
    const viewDir = this.computeLookDir(v3);
    const right = v2.crossVectors(viewDir, up).normalize();
    // Map screen drag onto ring coordinates (s, x, h)
    const moveWorld = v1.copy(right).multiplyScalar(-dx * 1.6 * altScale);
    this.freeOffset.x += moveWorld.x;
    this.freeOffset.s += moveWorld.dot(fwdTmp);
    this.freeOffset.h += dy * 1.4 * altScale;
  }

  /** Jump instantly to station index i (0..5). */
  jumpTo(i: number) {
    this.flight = null;
    const cl = THREE.MathUtils.clamp(i, 0, POSES.length - 1);
    this.u = this.uTarget = STATION_U[cl];
    this.freeOffset.s = this.freeOffset.x = this.freeOffset.h = 0;
    this.freeVel.s = this.freeVel.x = this.freeVel.h = 0;
    this.yaw = this.yawT = 0;
    this.pitch = this.pitchT = 0;
  }

  /** Jump directly to any continuous route u ∈ [0, 9] (useful for testing all 5 descent stages). */
  jumpToRouteU(uVal: number) {
    this.flight = null;
    this.u = this.uTarget = THREE.MathUtils.clamp(uVal, 0, MAX_ROUTE_U);
    this.freeOffset.s = this.freeOffset.x = this.freeOffset.h = 0;
    this.freeVel.s = this.freeVel.x = this.freeVel.h = 0;
    this.yaw = this.yawT = 0;
    this.pitch = this.pitchT = 0;
  }

  private computeLookDir(out: THREE.Vector3): THREE.Vector3 {
    ringUp(this.rc.s, up);
    const rightBase = v2.crossVectors(this.dir, up);
    if (rightBase.lengthSq() < 1e-6) rightBase.set(1, 0, 0);
    else rightBase.normalize();
    out.copy(this.dir).applyAxisAngle(up, this.yaw);
    const rightYawed = v1.copy(rightBase).applyAxisAngle(up, this.yaw);
    return out.applyAxisAngle(rightYawed, this.pitch).normalize();
  }

  private updateFreeMovement(dt: number) {
    if (this.flight || this.paused) return;
    const k = this.keys;
    let fwdIn = 0;
    let rightIn = 0;
    let upIn = 0;
    if (k.has('KeyW') || k.has('ArrowUp')) fwdIn += 1;
    if (k.has('KeyS') || k.has('ArrowDown')) fwdIn -= 1;
    if (k.has('KeyD') || k.has('ArrowRight')) rightIn += 1;
    if (k.has('KeyA') || k.has('ArrowLeft')) rightIn -= 1;
    if (k.has('KeyE') || k.has('Space')) upIn += 1;
    if (k.has('KeyQ') || k.has('KeyC')) upIn -= 1;

    const boost = k.has('ShiftLeft') || k.has('ShiftRight') ? RW.camera.boostMult : 1;
    // Scale speed naturally with altitude so orbital exploration feels sweeping and surface exploration feels grounded
    const altMult = THREE.MathUtils.clamp(0.45 + this.rc.h / 1400, 0.48, 3.6);
    const maxSpd = RW.camera.moveSpeed * boost * altMult;

    let targetVS = 0;
    let targetVX = 0;
    let targetVH = 0;

    if (fwdIn !== 0 || rightIn !== 0 || upIn !== 0) {
      ringUp(this.rc.s, up);
      ringFwd(this.rc.s, fwdTmp);
      const lookD = this.computeLookDir(v3);
      const rightWorld = v2.crossVectors(lookD, up);
      if (rightWorld.lengthSq() < 1e-6) rightWorld.set(1, 0, 0);
      else rightWorld.normalize();

      // Move in 3D look direction (including pitch!) when pressing W/S, plus explicit vertical Q/E
      const moveVec = v1
        .copy(lookD)
        .multiplyScalar(fwdIn)
        .addScaledVector(rightWorld, rightIn)
        .addScaledVector(up, upIn);
      if (moveVec.lengthSq() > 1e-6) moveVec.normalize().multiplyScalar(maxSpd);

      targetVX = moveVec.x;
      targetVS = moveVec.dot(fwdTmp);
      targetVH = moveVec.dot(up);
    }

    const accel = 1 - Math.exp(-dt * (fwdIn || rightIn || upIn ? 5.5 : 4.2));
    this.freeVel.s += (targetVS - this.freeVel.s) * accel;
    this.freeVel.x += (targetVX - this.freeVel.x) * accel;
    this.freeVel.h += (targetVH - this.freeVel.h) * accel;

    if (Math.hypot(this.freeVel.s, this.freeVel.x, this.freeVel.h) > 0.05) {
      this.freeOffset.s = (((this.freeOffset.s + this.freeVel.s * dt + CIRC / 2) % CIRC) + CIRC) % CIRC - CIRC / 2;
      this.freeOffset.x += this.freeVel.x * dt;
      this.freeOffset.h += this.freeVel.h * dt;
    }
  }

  update(dt: number) {
    if (this.externalControl) return;
    this.time += dt;
    const C = RW.camera;
    const now = performance.now();

    if (this.flight) {
      const F = this.flight;
      if (!this.paused) F.t = Math.min(F.dur, F.t + dt);
      const f = F.t / F.dur;
      const { rc } = sampleFlight(F.from, POSES[F.to], f, this.pos, this.dir);
      this.rc = { ...rc };
      if (f >= 1 && !this.paused) {
        this.u = this.uTarget = STATION_U[F.to];
        this.flight = null;
        this.onArrive?.(F.to);
      }
    } else {
      // Gentle station magnetic alignment ONLY when near a surface station (u >= 4.78) or right at orbital top (u < 0.12).
      // Throughout the 5-stage orbital descent (0.12 <= u < 4.78), the camera NEVER snaps prematurely!
      if (now - this.lastWheel > C.snapDelay) {
        if (this.uTarget < 0.12) {
          this.uTarget = 0;
        } else if (this.uTarget >= 4.78) {
          const nearStU = Math.round(this.uTarget);
          if (Math.abs(this.uTarget - nearStU) < 0.24) {
            this.uTarget = nearStU;
          } else if (this.uTarget > 5.0) {
            // Between surface stations 1..5, settle smoothly to the intended station after pausing scroll
            const fl = Math.floor(this.uTarget);
            const fr = this.uTarget - fl;
            const r = this.wheelDir > 0 ? (fr > 0.35 ? fl + 1 : fl) : this.wheelDir < 0 ? (fr < 0.65 ? fl : fl + 1) : Math.round(this.uTarget);
            this.uTarget = THREE.MathUtils.clamp(r, 5, MAX_ROUTE_U);
          }
        }
      }

      const k = 1 - Math.exp(-dt * (this.reduced ? C.damping * 2 : C.damping));
      this.u += (this.uTarget - this.u) * k;
      if (Math.abs(this.uTarget - this.u) < 1e-4) this.u = this.uTarget;

      const { rc } = sampleRoute(this.u, this.pos, this.dir);
      this.rc = { ...rc };
    }

    // Apply free-observer movement & collision detection
    this.updateFreeMovement(dt);
    if (Math.hypot(this.freeOffset.s, this.freeOffset.x, this.freeOffset.h) > 1e-3 || !this.flight) {
      const targetS = this.rc.s + this.freeOffset.s;
      const targetX = this.rc.x + this.freeOffset.x;
      const targetH = this.rc.h + this.freeOffset.h;
      const candidate: RC = { s: targetS, x: targetX, h: targetH };
      enforceCollision(candidate);
      // Write back clamped collision adjustments into freeOffset so camera doesn't accumulate hidden penetration
      this.freeOffset.s = candidate.s - this.rc.s;
      this.freeOffset.x = candidate.x - this.rc.x;
      this.freeOffset.h = candidate.h - this.rc.h;
      this.rc = candidate;
      ringPos(this.rc.s, this.rc.x, this.rc.h, this.pos);
    }

    // Smooth look interpolation (unrestricted 360° yaw + ±87° pitch)
    const kl = 1 - Math.exp(-dt * 7.5);
    this.yaw += (this.yawT - this.yaw) * kl;
    this.pitch += (this.pitchT - this.pitch) * kl;

    ringUp(this.rc.s, up);
    const d = this.computeLookDir(v3);

    // Subtle banking into turns
    const turn = v1.crossVectors(this.lastDir, d).dot(up) / Math.max(dt, 1e-3);
    this.lastDir.copy(d);
    const rollT = THREE.MathUtils.clamp(-turn * 0.28, -0.12, 0.12);
    this.roll += (rollT - this.roll) * (1 - Math.exp(-dt * 3.2));

    // Natural observer breathing sway
    const sw = this.reduced ? 0 : C.sway;
    const rightNow = v2.crossVectors(d, up);
    if (rightNow.lengthSq() < 1e-6) rightNow.set(1, 0, 0);
    else rightNow.normalize();
    const camUp = new THREE.Vector3().crossVectors(rightNow, d).normalize();

    const p = this.camera.position.copy(this.pos);
    p.addScaledVector(up, Math.sin(this.time * 0.52) * sw).addScaledVector(rightNow, Math.sin(this.time * 0.35) * sw * 0.55);
    const rollNow = this.roll + (this.reduced ? 0 : Math.sin(this.time * 0.27) * C.roll);
    this.camera.up.copy(camUp).applyAxisAngle(d, rollNow);
    this.camera.lookAt(v1.copy(p).add(d));
  }
}
