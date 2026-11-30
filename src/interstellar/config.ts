/**
 * ─────────────────────────────────────────────────────────────
 *  TUNABLE CONSTANTS — everything you might want to tweak lives here.
 * ─────────────────────────────────────────────────────────────
 */
export const CONFIG = {
  camera: {
    fov: 50,
    /** Vertical field of view on portrait phones (wider so the ribbon fits). */
    fovPortrait: 64,
    near: 0.1,
    far: 6000,
    /** Mouse parallax offset (world units) — 0 disables. */
    pointerParallax: 0.7,
    /** Sway (world units) and roll (radians) added in proportion to scroll speed. */
    sway: 0.9,
    swayRoll: 0.035,
  },

  ribbon: {
    /** Width of the content area on the strip (world units). */
    width: 40,
    /** Extra dark margin on each side of the content before the glowing rim. */
    margin: 4,
    /** CSS pixel width the sections are laid out at (desktop; phones use the viewport width). */
    contentPx: 1000,
    /** Empty strip between sections (world units) — the "flight" between stops. */
    gap: { desktop: 120, portrait: 95 },
    /** Strip before the first section / after the last one. */
    startPad: 8,
    endPad: 14,
    /** Gentle curvature, per 100 world units of strip: yaw (+ = left), rise and bank (degrees). */
    turnPer100: 3.2,
    risePer100: 0.55,
    bankDeg: 7,
    /** Camera viewing angle onto the strip at a section (degrees above the surface).
     *  hero / contact = pitch of the departure / arrival view below the horizon (low → Gargantua stays in frame). */
    alpha: { desktop: 46, portrait: 54, hero: 17, heroPortrait: 22, contact: 24, contactPortrait: 28 },
    /** At the arrival the camera turns this far (world units) to the right, toward the planet. */
    contactLookRight: 9,
    /** In transit the camera lifts and glances this far ahead along the strip. */
    transitLift: 6,
    transitLookAhead: 170,
  },

  scroll: {
    /** Exponential damping rate (1/s). Lower = heavier, more cinematic lag. */
    damping: 2.4,
    /** 0..1 — how long the camera "dwells" at each section stop (0 = linear). */
    hold: 0.3,
    /** Viewport heights of scroll per segment (index = segment that starts at that stop). */
    segmentWeight: 1.0,
    /** Viewport heights of scroll per world unit the camera travels (plus a base per stop). */
    perUnit: 1 / 95,
    base: 0.5,
  },

  blackHole: {
    /** Distance of Gargantua's centre beyond the end of the ribbon, along the strip's direction. */
    distance: 430,
    /** Lift above the strip's plane (world units; 0 = the ribbon runs into the disk plane). */
    lift: -55,
    /** World units per Schwarzschild radius (Rs). Overall size of the black hole. */
    worldScale: 10,
    /** Tilt of the disk plane towards the camera (radians). ~0 = perfectly edge-on. */
    tilt: 0.085,
    /** Slight roll of the disk (radians). */
    roll: -0.06,
  },

  disk: {
    /** Overall accretion-disk brightness multiplier. */
    brightness: 1.35,
    /** Inner/outer disk radius in Rs (inner ~ ISCO). */
    innerRadius: 2.6,
    outerRadius: 12.0,
    /** Angular speed multiplier of the swirling gas. */
    rotationSpeed: 0.45,
    /** 0 = no relativistic beaming asymmetry, 1 = full. Interstellar toned it down. */
    doppler: 0.45,
    /** Brightness of the thin photon ring. */
    photonRing: 0.55,
    /** Soft volumetric haze around the disk. */
    glow: 0.85,
    /** Tone-mapping exposure for the black hole pass. */
    exposure: 1.15,
  },

  lensing: {
    /** Multiplier on the gravitational bending (1 = Schwarzschild). */
    strength: 1.0,
    /** Region (in Rs) where rays are integrated; beyond it light is straight. */
    influenceRadius: 30,
    /** Ray-march steps per pixel (high / low tier). */
    steps: { high: 200, low: 120 },
    /** Resolution of the black-hole pass relative to the canvas. */
    resolutionScale: { high: 0.6, low: 0.4 },
  },

  stars: {
    /** Total star count across the three parallax layers (high / low tier). */
    count: { high: 9000, low: 3200 },
    /** Near layer: a tube of stars around the ribbon [min, max radius] — this is what parallaxes. */
    tube: [22, 230] as [number, number],
    /** Seconds of "exposure" used for velocity streaks (warp feel). */
    streak: 0.055,
    /** Hard cap on streak length in CSS pixels. */
    maxStreakPx: 150,
    /** Twinkle amount 0..1. */
    twinkle: 0.35,
    /** Overall star brightness. */
    brightness: 1.0,
  },

  sky: {
    milkyWay: 0.6,
    nebula: 0.55,
    galaxies: 1.0,
  },

  planet: {
    /** Placement relative to the end of the ribbon: [right, up, ahead] in world units. */
    offset: [34, -16, 46] as [number, number, number],
    radius: 9,
    atmosphere: 1.0,
  },

  panels: {
    /** Hover tilt of project tiles towards the cursor (radians). */
    hoverTilt: 0.2,
    /** How far a hovered/focused tile lifts off the strip (world units). */
    hoverLift: 0.8,
    /** Sections fade in from this far ahead of the camera (world units). */
    fadeIn: [260, 190] as [number, number],
  },

  quality: {
    /** devicePixelRatio caps (high / low tier). */
    maxDpr: { high: 1.75, low: 1.3 },
    /** Dust motes in the foreground. */
    dust: { high: 600, low: 220 },
    /** If average frame time exceeds this (ms) we step quality down. */
    adaptiveBudgetMs: 23,
  },
} as const;

export type Tier = 'high' | 'low';
