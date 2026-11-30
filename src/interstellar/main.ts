import './style.css';
import { setupSound } from './audio';

/**
 * Entry point. Keeps the initial bundle tiny: the semantic page renders immediately,
 * then the 3D world (three.js) is imported lazily once the browser is idle.
 */

type Mode = 'hic' | 'css' | 'static';

const root = document.documentElement;
const loader = document.getElementById('loader');
const pct = document.getElementById('loader-pct');
const params = new URLSearchParams(location.search);
const forced = params.get('mode') as Mode | null;
const reducedMQ = window.matchMedia('(prefers-reduced-motion: reduce)');
const reduced = params.get('motion') === 'reduced' || (params.get('motion') !== 'full' && reducedMQ.matches);

function setProgress(v: number) {
  if (pct) pct.textContent = String(Math.round(v * 100));
}

function finishLoader() {
  setProgress(1);
  loader?.classList.add('is-done');
}

function webglOK(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!c.getContext('webgl2');
  } catch {
    return false;
  }
}

/** HTML-in-canvas (WICG) feature detection: canvas.requestPaint + a WebGL element upload method. */
export function hicSupported(): boolean {
  const C = HTMLCanvasElement.prototype as unknown as Record<string, unknown>;
  const G = (window.WebGL2RenderingContext?.prototype ?? {}) as unknown as Record<string, unknown>;
  return 'requestPaint' in C && ('texElementSubImage2D' in G || 'texElementImage2D' in G);
}

function pickMode(): Mode {
  if (forced === 'static') return 'static';
  if (!webglOK()) return 'static';
  if (forced === 'css') return 'css';
  if (hicSupported()) return 'hic';
  return 'css';
}

async function boot() {
  setupSound();
  const mode = pickMode();
  if (mode === 'static') {
    finishLoader();
    return;
  }
  if (reduced) root.classList.add('is-reduced');
  setProgress(0.12);
  try {
    const fontsReady = (document.fonts?.ready ?? Promise.resolve()).then(() => setProgress(0.35));
    const mod = await import('./world');
    setProgress(0.6);
    await Promise.race([fontsReady, new Promise((r) => setTimeout(r, 2500))]);
    const world = await mod.createWorld({ mode, reduced, onProgress: setProgress });
    (window as unknown as { __world: unknown }).__world = world;
    finishLoader();
  } catch (err) {
    console.warn('[interstellar] 3D unavailable, showing the static résumé.', err);
    root.classList.remove('is-3d', 'mode-css', 'mode-hic');
    finishLoader();
  }
}

const start = () => {
  // let the first paint of the semantic page happen before heavy work
  const idle = (window as unknown as { requestIdleCallback?: (cb: () => void, o?: object) => void }).requestIdleCallback;
  if (idle) idle(() => boot(), { timeout: 600 });
  else setTimeout(boot, 60);
};

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
else start();
