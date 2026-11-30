/**
 * Optional ambient drone — muted by default, synthesised with WebAudio (no files).
 * A low organ-like fifth, slow filter breathing and a whisper of brown noise.
 */
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let on = false;

function build() {
  const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = 0;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 380;
  filter.Q.value = 0.7;
  filter.connect(master);
  master.connect(ctx.destination);

  const freqs = [43.65, 65.4, 87.3, 130.8];
  freqs.forEach((f, i) => {
    const o = ctx!.createOscillator();
    o.type = i % 2 ? 'sine' : 'triangle';
    o.frequency.value = f;
    o.detune.value = (i - 1.5) * 4;
    const g = ctx!.createGain();
    g.gain.value = [0.5, 0.32, 0.16, 0.06][i];
    o.connect(g).connect(filter);
    o.start();
  });

  // slow breathing of the filter
  const lfo = ctx.createOscillator();
  lfo.frequency.value = 0.045;
  const lfoGain = ctx.createGain();
  lfoGain.gain.value = 160;
  lfo.connect(lfoGain).connect(filter.frequency);
  lfo.start();

  // brown noise bed
  const len = ctx.sampleRate * 4;
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) {
    const w = Math.random() * 2 - 1;
    last = (last + 0.02 * w) / 1.02;
    d[i] = last * 3.2;
  }
  const noise = ctx.createBufferSource();
  noise.buffer = buf;
  noise.loop = true;
  const ng = ctx.createGain();
  ng.gain.value = 0.18;
  noise.connect(ng).connect(filter);
  noise.start();
}

export function setupSound() {
  const btn = document.getElementById('sound-toggle') as HTMLButtonElement | null;
  if (!btn || !('AudioContext' in window || 'webkitAudioContext' in window)) return;
  btn.hidden = false;
  const label = btn.querySelector('.hud__sound-label');
  btn.addEventListener('click', () => {
    if (!ctx) build();
    on = !on;
    ctx!.resume();
    const t = ctx!.currentTime;
    master!.gain.cancelScheduledValues(t);
    master!.gain.setValueAtTime(master!.gain.value, t);
    master!.gain.linearRampToValueAtTime(on ? 0.22 : 0, t + (on ? 2.5 : 0.8));
    btn.setAttribute('aria-pressed', String(on));
    if (label) label.textContent = on ? 'Sound on' : 'Sound off';
  });
}
