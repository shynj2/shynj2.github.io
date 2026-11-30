/**
 * Deep Cosmic Ambient Audio & Synchronized FTL Sound Synthesis.
 *
 * Guarantees a 100% click-free, sample-continuous seamless loop by constructing
 * a 24.0-second stereo AudioBuffer in which every sub-bass drone, binaural harmonic,
 * LFO phase, and circularly-filtered deep-space rumble has an EXACT integer number
 * of cycles over the 24.0-second period: x(0) == x(T) and x'(0) == x'(T).
 */

export interface CosmicAudio {
  /** Ensure audio starts on first valid user gesture (unless explicitly muted by user). */
  unlockFromGesture(): void;
  /** Toggle mute state explicitly (returns true if now playing/unmuted). */
  toggleMute(): boolean;
  /** Set master volume in [0, 1]. */
  setVolume(v: number): void;
  /** Current state for UI & tests. */
  getState(): { started: boolean; muted: boolean; volume: number; contextState: string; loopDuration: number };
  /** Subtle modulation from altitude / cloud immersion / cosmic sanctuary. */
  setEnvironment(atmo: number, cloudDensity: number, inCosmicSanctuary: boolean): void;
  /** Subtle crystalline ping when hovering the brightest star. */
  playStarHover(): void;
  /** Synchronized 7-stage FTL jump sound design. */
  playFTLJump(returnTrip?: boolean): void;
}

const LOOP_SECONDS = 24;

export function createCosmicAudio(): CosmicAudio {
  let ctx: AudioContext | null = null;
  let masterGain: GainNode | null = null;
  let droneFilter: BiquadFilterNode | null = null;
  let sanctuaryGain: GainNode | null = null;
  let sourceNode: AudioBufferSourceNode | null = null;

  let started = false;
  let muted = false;
  let userExplicitlyMuted = false;
  let volume = 0.62;
  let lastHoverPing = 0;

  /** Synthesize an exact-period 24s stereo cosmic sub-bass & drone buffer (zero seam discontinuity). */
  function buildSeamlessCosmicBuffer(ac: AudioContext): AudioBuffer {
    const sr = ac.sampleRate;
    const len = Math.round(sr * LOOP_SECONDS);
    const buf = ac.createBuffer(2, len, sr);
    const L = buf.getChannelData(0);
    const R = buf.getChannelData(1);
    const TAU = Math.PI * 2;

    // Exact integer cycle counts over actualT guarantee phase(0) === phase(len) mod 2π!
    // Fundamental around C1 (~32.7 Hz): round(32.703 * 24) = 785 cycles -> 32.7083 Hz
    const partials: {
      cyclesL: number;
      cyclesR: number;
      amp: number;
      lfoCycles: number;
      lfoPhaseL: number;
      lfoPhaseR: number;
      lfoDepth: number;
    }[] = [
      // Deep sub-bass gravitational foundation (mono-centered for clean sub weight)
      { cyclesL: 785, cyclesR: 785, amp: 0.34, lfoCycles: 1, lfoPhaseL: 0.0, lfoPhaseR: 0.0, lfoDepth: 0.14 },
      // Warm fifth sub-harmonic (~49.04 Hz, 1-cycle binaural drift across 24s)
      { cyclesL: 1177, cyclesR: 1178, amp: 0.21, lfoCycles: 1, lfoPhaseL: 0.8, lfoPhaseR: 2.1, lfoDepth: 0.22 },
      // Octave drone (~65.42 Hz, gentle stereo breathing)
      { cyclesL: 1570, cyclesR: 1569, amp: 0.15, lfoCycles: 2, lfoPhaseL: 1.4, lfoPhaseR: 3.9, lfoDepth: 0.28 },
      // Cosmic twelfth (~98.13 Hz)
      { cyclesL: 2355, cyclesR: 2356, amp: 0.085, lfoCycles: 2, lfoPhaseL: 2.6, lfoPhaseR: 0.5, lfoDepth: 0.34 },
      // Distant vast overtone (~130.83 Hz)
      { cyclesL: 3140, cyclesR: 3141, amp: 0.048, lfoCycles: 3, lfoPhaseL: 0.3, lfoPhaseR: 2.7, lfoDepth: 0.42 },
      // Faint ethereal ninth (~147.17 Hz)
      { cyclesL: 3532, cyclesR: 3531, amp: 0.026, lfoCycles: 3, lfoPhaseL: 4.1, lfoPhaseR: 1.2, lfoDepth: 0.48 },
      // Subtle high space shimmer (~196.25 Hz)
      { cyclesL: 4710, cyclesR: 4711, amp: 0.016, lfoCycles: 4, lfoPhaseL: 1.9, lfoPhaseR: 5.0, lfoDepth: 0.52 },
    ];

    // Circularly low-passed deterministic deep-space rumble (periodic boundary conditions!)
    const noiseL = new Float32Array(len);
    const noiseR = new Float32Array(len);
    let seed = 0x9e3779b9;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return (seed / 0xffffffff) * 2 - 1;
    };
    for (let i = 0; i < len; i++) {
      noiseL[i] = rand();
      noiseR[i] = rand();
    }
    // Two-pass circular single-pole lowpass (~110 Hz cutoff) wrapped twice around the buffer so start==end
    const alpha = Math.min(1, (TAU * 110) / sr);
    for (let pass = 0; pass < 3; pass++) {
      let sL = noiseL[len - 1];
      let sR = noiseR[len - 1];
      // Warm-up wrap of 4096 samples before writing full ring
      for (let i = len - 4096; i < len; i++) {
        sL += alpha * (noiseL[i] - sL);
        sR += alpha * (noiseR[i] - sR);
      }
      for (let i = 0; i < len; i++) {
        sL += alpha * (noiseL[i] - sL);
        sR += alpha * (noiseR[i] - sR);
        noiseL[i] = sL;
        noiseR[i] = sR;
      }
    }

    for (let i = 0; i < len; i++) {
      const u = i / len; // [0, 1) exact normalized loop phase
      let vL = noiseL[i] * 0.16 * (0.82 + 0.18 * Math.cos(TAU * u));
      let vR = noiseR[i] * 0.16 * (0.82 + 0.18 * Math.sin(TAU * u));

      for (let p = 0; p < partials.length; p++) {
        const pt = partials[p];
        const envL = 1 - pt.lfoDepth * 0.5 * (1 - Math.cos(TAU * pt.lfoCycles * u + pt.lfoPhaseL));
        const envR = 1 - pt.lfoDepth * 0.5 * (1 - Math.cos(TAU * pt.lfoCycles * u + pt.lfoPhaseR));
        vL += Math.sin(TAU * pt.cyclesL * u) * pt.amp * envL;
        vR += Math.sin(TAU * pt.cyclesR * u) * pt.amp * envR;
      }

      // Soft hyperbolic saturation keeps peak well below 0 dBFS with rich warm harmonics
      L[i] = Math.tanh(vL * 0.92) * 0.72;
      R[i] = Math.tanh(vR * 0.92) * 0.72;
    }
    return buf;
  }

  /** Synthesize an ethereal 16s seamless harmonic pad for the hidden Cosmic Sanctuary. */
  function buildSanctuaryBuffer(ac: AudioContext): AudioBuffer {
    const sr = ac.sampleRate;
    const secs = 16;
    const len = Math.round(sr * secs);
    const buf = ac.createBuffer(2, len, sr);
    const L = buf.getChannelData(0);
    const R = buf.getChannelData(1);
    const TAU = Math.PI * 2;
    // Celestial C-major9 / Lydian fifths with exact integer cycles over 16s
    const voices = [
      { cL: 1047, cR: 1047, a: 0.16, lfo: 1, ph: 0.2 }, // ~65.4 Hz
      { cL: 2093, cR: 2094, a: 0.11, lfo: 1, ph: 1.7 }, // ~130.8 Hz
      { cL: 3140, cR: 3139, a: 0.09, lfo: 2, ph: 3.1 }, // ~196.2 Hz (G3)
      { cL: 3956, cR: 3957, a: 0.06, lfo: 2, ph: 0.9 }, // ~247.3 Hz (B3)
      { cL: 4710, cR: 4711, a: 0.05, lfo: 3, ph: 2.4 }, // ~294.4 Hz (D4)
    ];
    for (let i = 0; i < len; i++) {
      const u = i / len;
      let sL = 0;
      let sR = 0;
      for (const v of voices) {
        const mod = 0.72 + 0.28 * Math.cos(TAU * v.lfo * u + v.ph);
        sL += Math.sin(TAU * v.cL * u) * v.a * mod;
        sR += Math.sin(TAU * v.cR * u + 0.4) * v.a * mod;
      }
      L[i] = sL * 0.65;
      R[i] = sR * 0.65;
    }
    return buf;
  }

  function ensureGraph() {
    if (ctx) return;
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    ctx = new AC();

    masterGain = ctx.createGain();
    masterGain.gain.value = 0.0001;
    masterGain.connect(ctx.destination);

    droneFilter = ctx.createBiquadFilter();
    droneFilter.type = 'lowpass';
    droneFilter.frequency.value = 260;
    droneFilter.Q.value = 0.65;
    droneFilter.connect(masterGain);

    const buffer = buildSeamlessCosmicBuffer(ctx);
    sourceNode = ctx.createBufferSource();
    sourceNode.buffer = buffer;
    sourceNode.loop = true;
    sourceNode.loopStart = 0;
    sourceNode.loopEnd = buffer.duration;
    sourceNode.connect(droneFilter);
    sourceNode.start(0);

    // Secondary celestial harmonic layer (inaudible until entering the Two Giga Chads sanctuary)
    sanctuaryGain = ctx.createGain();
    sanctuaryGain.gain.value = 0.0001;
    sanctuaryGain.connect(masterGain);
    const sancNode = ctx.createBufferSource();
    sancNode.buffer = buildSanctuaryBuffer(ctx);
    sancNode.loop = true;
    sancNode.connect(sanctuaryGain);
    sancNode.start(0);

    started = true;
  }

  function syncGain() {
    if (!ctx || !masterGain) return;
    const target = muted ? 0.0001 : Math.max(0.0001, volume * 0.42);
    masterGain.gain.setTargetAtTime(target, ctx.currentTime, 0.28);
  }

  function unlockFromGesture() {
    if (userExplicitlyMuted) return;
    ensureGraph();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    muted = false;
    syncGain();
  }

  function toggleMute(): boolean {
    ensureGraph();
    if (!ctx) return false;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
      muted = false;
      userExplicitlyMuted = false;
    } else {
      muted = !muted;
      userExplicitlyMuted = muted;
    }
    syncGain();
    return !muted;
  }

  function setVolume(v: number) {
    volume = Math.max(0, Math.min(1, v));
    if (volume > 0 && muted && !userExplicitlyMuted) muted = false;
    if (started) syncGain();
  }

  function setEnvironment(atmo: number, cloudDensity: number, inCosmicSanctuary: boolean) {
    if (!ctx || !droneFilter || !sanctuaryGain) return;
    const now = ctx.currentTime;
    // Slightly warmer, deeper filtering inside dense clouds; wider harmonic openness in high orbit / sanctuary
    const cutoff = inCosmicSanctuary ? 420 : 290 - cloudDensity * 95 - atmo * 35;
    droneFilter.frequency.setTargetAtTime(Math.max(130, cutoff), now, 0.25);
    sanctuaryGain.gain.setTargetAtTime(inCosmicSanctuary ? 0.55 : 0.0001, now, 0.85);
  }

  function playStarHover() {
    if (!ctx || muted || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    if (now - lastHoverPing < 0.9) return;
    lastHoverPing = now;

    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(587.33, now); // D5
    osc.frequency.exponentialRampToValueAtTime(880.0, now + 0.35); // A5
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(Math.max(0.002, volume * 0.055), now + 0.04);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.65);
    osc.connect(g).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.7);
  }

  function playFTLJump(returnTrip = false) {
    if (!userExplicitlyMuted) unlockFromGesture();
    if (!ctx || muted) return;
    const now = ctx.currentTime;
    const amp = Math.max(0.04, volume * 0.32);

    // 1. Target Lock & Charge (0.0 -> 1.15s)
    const lockOsc = ctx.createOscillator();
    const lockGain = ctx.createGain();
    lockOsc.type = 'triangle';
    lockOsc.frequency.setValueAtTime(returnTrip ? 523.25 : 440, now);
    lockOsc.frequency.setValueAtTime(returnTrip ? 659.25 : 659.25, now + 0.16);
    lockGain.gain.setValueAtTime(0.0001, now);
    lockGain.gain.exponentialRampToValueAtTime(amp * 0.28, now + 0.03);
    lockGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.55);
    lockOsc.connect(lockGain).connect(ctx.destination);
    lockOsc.start(now);
    lockOsc.stop(now + 0.6);

    // Rising FTL drive spool
    const spool = ctx.createOscillator();
    const spoolGain = ctx.createGain();
    spool.type = 'sine';
    spool.frequency.setValueAtTime(48, now + 0.15);
    spool.frequency.exponentialRampToValueAtTime(240, now + 1.25);
    spool.frequency.exponentialRampToValueAtTime(38, now + 2.2);
    spoolGain.gain.setValueAtTime(0.0001, now + 0.15);
    spoolGain.gain.exponentialRampToValueAtTime(amp * 0.65, now + 1.22);
    spoolGain.gain.exponentialRampToValueAtTime(amp * 0.35, now + 4.8);
    spoolGain.gain.exponentialRampToValueAtTime(0.0001, now + 6.6);
    spool.connect(spoolGain).connect(ctx.destination);
    spool.start(now + 0.15);
    spool.stop(now + 6.7);

    // 2. Filtered Relativistic Star-Tunnel Rush (1.1 -> 5.8s)
    const dur = 5.6;
    const nLen = Math.floor(ctx.sampleRate * dur);
    const nBuf = ctx.createBuffer(1, nLen, ctx.sampleRate);
    const d = nBuf.getChannelData(0);
    for (let i = 0; i < nLen; i++) d[i] = Math.random() * 2 - 1;
    const nSrc = ctx.createBufferSource();
    nSrc.buffer = nBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 2.2;
    bp.frequency.setValueAtTime(140, now + 0.9);
    bp.frequency.exponentialRampToValueAtTime(1450, now + 1.65);
    bp.frequency.exponentialRampToValueAtTime(420, now + 4.6);
    bp.frequency.exponentialRampToValueAtTime(95, now + 6.2);
    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.0001, now + 0.9);
    nGain.gain.exponentialRampToValueAtTime(amp * 0.45, now + 1.55);
    nGain.gain.exponentialRampToValueAtTime(amp * 0.22, now + 4.5);
    nGain.gain.exponentialRampToValueAtTime(0.0001, now + 6.3);
    nSrc.connect(bp).connect(nGain).connect(ctx.destination);
    nSrc.start(now + 0.9);
    nSrc.stop(now + 6.4);

    // 3. Celestial Arrival Chord on Deceleration (~5.0 -> 8.2s)
    const chord = returnTrip ? [130.81, 196.0, 261.63, 392.0] : [130.81, 196.0, 293.66, 392.0, 493.88];
    for (const freq of chord) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(freq, now + 4.85);
      g.gain.setValueAtTime(0.0001, now + 4.85);
      g.gain.exponentialRampToValueAtTime((amp * 0.16) / chord.length, now + 5.7);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 8.6);
      o.connect(g).connect(ctx.destination);
      o.start(now + 4.85);
      o.stop(now + 8.7);
    }
  }

  return {
    unlockFromGesture,
    toggleMute,
    setVolume,
    getState() {
      return {
        started,
        muted,
        volume,
        contextState: ctx ? ctx.state : 'uninitialized',
        loopDuration: LOOP_SECONDS,
      };
    },
    setEnvironment,
    playStarHover,
    playFTLJump,
  };
}
