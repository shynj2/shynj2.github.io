import './style.css';

/**
 * Ringworld prototype entry. The DOM (HUD + holograms) renders immediately; the world
 * (three.js) loads lazily behind a loader. No WebGL2 → the holograms are shown as a plain list.
 */
const root = document.documentElement;
const params = new URLSearchParams(location.search);
const pct = document.getElementById('loader-pct');
const loader = document.getElementById('loader');
const setP = (v: number) => {
  if (pct) pct.textContent = String(Math.round(v * 100)).padStart(2, '0');
};
const reduced =
  params.get('motion') === 'reduced' || (params.get('motion') !== 'full' && matchMedia('(prefers-reduced-motion: reduce)').matches);
const coarse = matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 600;
const tier = (params.get('quality') as 'high' | 'low' | null) ?? (coarse || (navigator.hardwareConcurrency ?? 8) <= 4 ? 'low' : 'high');

function webgl2() {
  try {
    return !!document.createElement('canvas').getContext('webgl2');
  } catch {
    return false;
  }
}

function showStaticView() {
  root.classList.add('no-webgl');
  document.querySelectorAll('#holos [aria-hidden="true"]').forEach((el) => {
    if (el instanceof HTMLElement && el.classList.contains('holo')) el.removeAttribute('aria-hidden');
  });
  loader?.classList.add('is-done');
}

async function boot() {
  root.classList.add('js');
  if (reduced) root.classList.add('is-reduced');
  if (params.get('view') === 'static' || !webgl2()) {
    showStaticView();
    return;
  }
  setP(0.1);
  // Fonts must never hold the entire experience on the loading screen indefinitely.
  await Promise.race([document.fonts?.ready, new Promise((resolve) => setTimeout(resolve, 3000))]);
  setP(0.25);
  const { createWorld } = await import('./world');
  await createWorld({ tier, reduced, onProgress: (v) => setP(0.25 + v * 0.75) });
  root.classList.add('is-3d');
  setTimeout(() => loader?.classList.add('is-done'), 200);
}

boot().catch((e) => {
  console.error('[ringworld] failed to start', e);
  showStaticView();
});
