/**
 * Ringworld master configuration — monumental megastructure scale & physical parameters.
 *
 * Geometry: the ring's axis is world X. A point on the inner surface is addressed by ring
 * coordinates (s, x, h):
 *   s = distance along the ring (arc length, s = θ·R), x = across the ring (−W…W),
 *   h = height above the surface (toward the axis).
 * World position = (x, −(R−h)·cos θ, (R−h)·sin θ). "Up" anywhere is toward the axis, so the
 * surface ahead climbs into the sky as a colossal arch and the far side hangs overhead.
 */
export const RW = {
  ring: {
    /** Ring radius in world units (~30 km prototype-to-megastructure scale, ~188.5 km circumference). */
    radius: 30000,
    /** Half-width of the habitable inner valley (10.4 km total width between rim walls). */
    halfWidth: 5200,
    /** Height of the monolithic rim walls that hold the atmosphere in. */
    wallHeight: 2350,
    /** Adaptive mesh resolution: segments around the ring / across it (high / low tier). */
    segments: { high: [2400, 220], low: [1300, 120] } as Record<Tier, [number, number]>,
    /** Peak mountain height near the walls, and eroded hill/scarp amplitude on the plains. */
    mountains: 1480,
    hills: 54,
  },

  /** Instanced city towers & megastructures scattered across urban districts (high / low). */
  city: { count: { high: 24000, low: 8500 } as Record<Tier, number>, megaChance: 0.032 },

  /** Multi-altitude cloud architecture: valley mist, lower cumulus, volumetric main sea, high cirrus. */
  clouds: {
    mist: { height: 210, coverage: 0.27, opacity: 0.19 },
    low: { height: 1160, coverage: 0.39, opacity: 0.54 },
    main: { bottom: 1680, top: 2440, coverage: 0.61, density: 0.0040 },
    high: { height: 3480, coverage: 0.33, opacity: 0.28 },
  },

  /** Forest: instanced alien trees (high / low) across the explored sector + PBR canopy detail everywhere. */
  trees: { count: { high: 92000, low: 36000 } as Record<Tier, number>, arc: [-11500, 17500] as [number, number], wind: 1.0 },

  atmosphere: {
    /** Height of the breathable layer held by the rim walls. Above it, atmosphere thins to deep space. */
    top: 4400,
    scaleHeight: 1700,
    /** In-atmosphere sky: deep dusk zenith and warm horizon scatter. */
    zenith: [0.012, 0.028, 0.074] as [number, number, number],
    horizon: [0.21, 0.185, 0.17] as [number, number, number],
    /** Stars visible through the lower atmosphere. */
    starsInside: 0.08,
    /** Multi-layer Rayleigh/Mie aerial perspective density per world unit. */
    density: 0.000046,
    max: 0.78,
    /** Physical hemisphere irradiance: sky-facing vs ground-bounce. */
    ambientSky: [0.075, 0.105, 0.145] as [number, number, number],
    ambientGround: [0.032, 0.03, 0.022] as [number, number, number],
  },

  blackHole: {
    /** Framed beyond the +x rim wall: azimuth right of travel, elevation above horizon, distance. */
    azimuth: 34,
    elevation: 27,
    distance: 39000,
    /** World units per Schwarzschild radius. */
    scale: 760,
    influence: 22,
    steps: { high: 150, low: 90 } as Record<Tier, number>,
    diskIn: 2.6,
    diskOut: 12,
    brightness: 1.55,
    doppler: 0.45,
    tilt: 0.12,
    roll: -0.18,
    /** Warm solar-like illumination cast by the accretion disk across the Ringworld. */
    light: [1.0, 0.78, 0.56] as [number, number, number],
    lightIntensity: 1.58,
  },

  camera: {
    fov: 50,
    fovPortrait: 64,
    near: 2.5,
    far: 450000,
    /** Unrestricted horizontal yaw, nearly full vertical pitch (±87°) to inspect zenith arch & nadir. */
    lookPitch: 1.52,
    /** Subtle natural observer breathing sway and bank roll. */
    sway: 1.2,
    roll: 0.01,
    /** Direct station-to-station flight timing. */
    flightBase: 2.4,
    flightPerK: 0.28,
    flightMax: 7.2,
    flightLift: 0.16,
    flightLiftMax: 920,
    /** Scroll trajectory: 5 full descent stages (u = 0..5) + 4 surface inter-station legs (u = 5..9). */
    descentSpan: 5,
    wheelPerPx: 1 / 1150,
    damping: 3.6,
    snapDelay: 850,
    /** Free-roam observer speed (world units / sec) and boost multiplier. */
    moveSpeed: 540,
    boostMult: 3.2,
  },

  /** Restrained HDR bloom: highlights glow naturally without washing out PBR surface micro-detail. */
  bloom: { strength: 0.24, radius: 0.28, threshold: 1.06 },
  quality: { maxDpr: { high: 1.65, low: 1.2 } as Record<Tier, number> },
};

export type Tier = 'high' | 'low';

/**
 * Stations, in travel order.
 * Station 0 ('overview') sits at orbital high altitude above the cloud-covered megastructure.
 * Stations 1..5 stand on carved monumental plazas along an ~11 km continental arc.
 */
export interface StationDef {
  id: string;
  name: string;
  section: string;
  coord: string;
  anchor: [number, number];
  cam: [number, number, number];
  look: [number, number, number];
  /** Diegetic terminal placement in station view: [distance, right (−1…1), up (−1…1), width]. */
  holo?: [number, number, number, number];
}

export const STATIONS: StationDef[] = [
  {
    id: 'overview',
    name: 'The Ring',
    section: 'Orbital Overlook',
    coord: 'ARC −10.4° · ALT 8.8 KM',
    anchor: [-9800, -360],
    cam: [0, 0, 8800],
    look: [12500, -240, 2600],
  },
  {
    id: 'about',
    name: 'The Observatory',
    section: '01 · Chronicle & Principles',
    coord: 'ARC 00.0° · SECTOR I',
    anchor: [0, -1120],
    cam: [-520, -210, 72],
    look: [0, 0, 175],
    holo: [210, 0.5, 0.01, 132],
  },
  {
    id: 'skills',
    name: 'The Array',
    section: '02 · Constellations of Mastery',
    coord: 'ARC +05.0° · SECTOR II',
    anchor: [2600, 940],
    cam: [-560, 220, 92],
    look: [0, 0, 165],
    holo: [210, -0.52, 0.01, 132],
  },
  {
    id: 'projects',
    name: 'The Archive of Gates',
    section: '03 · Six Strongholds',
    coord: 'ARC +10.1° · SECTOR III',
    anchor: [5300, -700],
    cam: [-430, 0, 48],
    look: [220, 0, 96],
    holo: [150, -0.5, -0.06, 94],
  },
  {
    id: 'experience',
    name: 'The Waystones',
    section: '04 · Campaigns & Service',
    coord: 'ARC +15.3° · SECTOR IV',
    anchor: [8000, 1060],
    cam: [-460, 340, 76],
    look: [40, 0, 155],
    holo: [195, -0.5, 0.01, 124],
  },
  {
    id: 'contact',
    name: 'The Relay',
    section: '05 · Deep-Space Signal',
    coord: 'ARC +20.6° · SECTOR V',
    anchor: [10800, 660],
    cam: [-680, 240, 58],
    look: [80, -80, 440],
    holo: [185, -0.52, -0.04, 116],
  },
];
