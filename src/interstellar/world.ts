import * as THREE from 'three';
import { CONFIG, type Tier } from './config';
import { createBlackHole, createComposite } from './blackhole';
import { createPlanet } from './planet';
import { createDust, createSky, createStars } from './space';
import { BH_BASIS, BH_POS, PLANET_POS, buildLayout, cameraPose, curve, type Layout, type PoseOut } from './path';
import { createRibbon } from './ribbon';
import { CSSPanels, HICPanels, PanelRig, type PanelRenderer } from './panels';

interface WorldOptions {
  mode: 'hic' | 'css';
  reduced: boolean;
  onProgress?: (v: number) => void;
}

function detectTier(): Tier {
  const q = new URLSearchParams(location.search).get('quality');
  if (q === 'low' || q === 'high') return q;
  const coarse = matchMedia('(pointer: coarse)').matches;
  const small = Math.min(screen.width, screen.height) < 820;
  const mem = (navigator as unknown as { deviceMemory?: number }).deviceMemory ?? 8;
  const cores = navigator.hardwareConcurrency ?? 8;
  return (coarse && small) || mem <= 4 || cores <= 4 ? 'low' : 'high';
}

export async function createWorld(opts: WorldOptions) {
  const { reduced } = opts;
  let mode = opts.mode;
  const tier = detectTier();
  const root = document.documentElement;
  const main = document.getElementById('main')!;
  const spacer = document.getElementById('scroll-spacer')!;
  const progressEl = document.getElementById('progress')!;
  const progressLabel = document.getElementById('progress-label')!;
  const navLinks = Array.from(document.querySelectorAll<HTMLAnchorElement>('.hud__nav a'));
  const panelEls = Array.from(main.querySelectorAll<HTMLElement>(':scope > .panel'));

  root.classList.add('is-3d', `mode-${mode}`);
  history.scrollRestoration = 'manual';

  /* ─────────── renderer ─────────── */
  const canvas = document.createElement('canvas');
  canvas.className = 'webgl';
  if (mode === 'hic') {
    canvas.setAttribute('layoutsubtree', '');
    canvas.setAttribute('content', 'drawable');
    main.prepend(canvas);
  } else {
    canvas.setAttribute('aria-hidden', 'true');
    document.body.prepend(canvas);
  }
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, stencil: false, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.autoClear = false;
  let dpr = Math.min(window.devicePixelRatio || 1, CONFIG.quality.maxDpr[tier]);
  let bhScale: number = CONFIG.lensing.resolutionScale[tier];
  renderer.setPixelRatio(dpr);

  const camera = new THREE.PerspectiveCamera(CONFIG.camera.fov, innerWidth / innerHeight, CONFIG.camera.near, CONFIG.camera.far);
  const bgScene = new THREE.Scene();
  const fgScene = new THREE.Scene();
  const orthoCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const rtOpts = { depthBuffer: false, stencilBuffer: false, type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
  const bgRT = new THREE.WebGLRenderTarget(4, 4, rtOpts);
  const bhRT = new THREE.WebGLRenderTarget(4, 4, { ...rtOpts, count: 2 });

  opts.onProgress?.(0.68);

  /* ─────────── space ─────────── */
  const sky = createSky();
  bgScene.add(sky.mesh);
  const stars = createStars(tier);
  bgScene.add(stars.mesh);
  const bh = createBlackHole(tier);
  const composite = createComposite();
  composite.uniforms.uBg.value = bgRT.texture;
  composite.uniforms.uBH.value = bhRT.textures[0];
  composite.uniforms.uLens.value = bhRT.textures[1];
  const planet = createPlanet();
  fgScene.add(planet.group);
  const dust = createDust(tier, curve);
  fgScene.add(dust.points);

  // the ribbon: one long strip carrying every section
  const ribbon = createRibbon();
  fgScene.add(ribbon.group);
  fgScene.add(stars.nearMesh);

  opts.onProgress?.(0.78);

  /* ─────────── panels ─────────── */
  const rig = new PanelRig(reduced);
  let panels!: PanelRenderer;
  let layout!: Layout;
  let paintSeen = false;

  const relayout = () => {
    layout = buildLayout(panelEls, innerWidth, innerHeight);
    ribbon.setLayout(layout);
    bh.place(BH_POS, BH_BASIS);
    planet.group.position.copy(PLANET_POS);
    camera.fov = layout.fov;
    camera.updateProjectionMatrix();
    panels.attach(layout);
    rig.bindPointer(layout.panels);
    // scroll space
    const vh = innerHeight;
    stopScroll = [0];
    layout.stops.forEach((s, i) => {
      if (i < layout.stops.length - 1) stopScroll.push(stopScroll[i] + s.weightAfter * vh);
    });
    spacer.style.height = `${stopScroll[stopScroll.length - 1] + vh}px`;
  };

  let stopScroll: number[] = [0];

  const startCSS = () => {
    mode = 'css';
    root.classList.remove('mode-hic');
    root.classList.add('mode-css');
    canvas.removeAttribute('layoutsubtree');
    canvas.removeAttribute('content');
    canvas.setAttribute('aria-hidden', 'true');
    document.body.prepend(canvas);
    // After a failed HTML-in-canvas attempt the panels are still children of the (now plain)
    // canvas, where they have no layout box and measure 0px tall — put them back in <main>
    // so relayout() measures real heights (CSS3D re-parents them on its first render).
    panelEls.forEach((el) => {
      if (el.parentElement === canvas) main.appendChild(el);
    });
    panels = new CSSPanels(main, panelEls);
    panels.setSize(innerWidth, innerHeight);
  };

  if (mode === 'hic') {
    try {
      panels = new HICPanels(canvas as never, renderer, fgScene, panelEls);
      panels.setSize(innerWidth, innerHeight);
    } catch (e) {
      console.warn('[interstellar] HTML-in-canvas setup failed, using CSS3D.', e);
      startCSS();
    }
  } else {
    startCSS();
  }
  relayout();

  /* ─────────── scroll → progress ─────────── */
  const scrollToK = (y: number) => {
    for (let i = 0; i < stopScroll.length - 1; i++) {
      if (y < stopScroll[i + 1]) return i + (y - stopScroll[i]) / Math.max(1, stopScroll[i + 1] - stopScroll[i]);
    }
    return stopScroll.length - 1;
  };
  const kToScroll = (k: number) => {
    const i = Math.min(Math.floor(k), stopScroll.length - 2);
    if (i < 0) return 0;
    return stopScroll[i] + (k - i) * (stopScroll[i + 1] - stopScroll[i]);
  };

  let kTarget = scrollToK(scrollY);
  let k = kTarget;

  // deep links (#skills …)
  const sectionOfId = (id: string) => (id === 'hero' || id === 'main' ? 'hero' : id);
  const goTo = (id: string, focus: boolean) => {
    const sec = sectionOfId(id);
    const idx = layout.sectionStop[sec];
    if (idx === undefined) return;
    window.scrollTo({ top: kToScroll(idx) + 1, behavior: 'instant' as ScrollBehavior });
    kTarget = idx;
    if (focus) {
      const heading = document.querySelector<HTMLElement>(`#${sec} h1, #${sec} h2`);
      setTimeout(() => heading?.focus({ preventScroll: true }), 50);
    }
    history.replaceState(null, '', `#${id}`);
  };
  document.addEventListener('click', (e) => {
    const a = (e.target as HTMLElement).closest?.('a[href^="#"]') as HTMLAnchorElement | null;
    if (!a) return;
    const id = a.getAttribute('href')!.slice(1);
    if (!id) return;
    e.preventDefault();
    goTo(id, true);
  });
  if (location.hash.length > 1) {
    const id = location.hash.slice(1);
    const sec = sectionOfId(id);
    if (layout.sectionStop[sec] !== undefined) {
      const idx = layout.sectionStop[sec];
      window.scrollTo(0, kToScroll(idx) + 1);
      k = kTarget = idx;
    }
  } else {
    window.scrollTo(0, 0);
    k = kTarget = 0;
  }

  // keyboard focus flies the camera to the panel that owns the focused element
  document.addEventListener('focusin', (e) => {
    const el = (e.target as HTMLElement).closest?.('.panel') as HTMLElement | null;
    if (!el) return;
    const st = layout.panels.find((p) => p.el === el);
    if (!st) return;
    if (Math.abs(st.stop - kTarget) > 0.35) window.scrollTo({ top: kToScroll(st.stop) + 1, behavior: 'instant' as ScrollBehavior });
    main.scrollTop = 0;
  });

  /* ─────────── pointer parallax ─────────── */
  const pointer = new THREE.Vector2();
  const pointerS = new THREE.Vector2();
  window.addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerType !== 'mouse') return;
      pointer.set((e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1);
    },
    { passive: true },
  );

  /* ─────────── resize ─────────── */
  const sizeTargets = () => {
    const w = innerWidth;
    const h = innerHeight;
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    const pw = Math.floor(w * dpr);
    const ph = Math.floor(h * dpr);
    bgRT.setSize(pw, ph);
    // the lensing pass is sized from CSS pixels (not device pixels): retina screens don't pay 3× for it
    bhRT.setSize(Math.max(2, Math.floor(w * bhScale)), Math.max(2, Math.floor(h * bhScale)));
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    panels.setSize(w, h);
    stars.material.uniforms.uRes.value.set(pw, ph);
    stars.material.uniforms.uDpr.value = dpr;
    dust.material.uniforms.uDpr.value = dpr;
  };
  sizeTargets();
  let resizeT = 0;
  let lastW = innerWidth;
  let lastH = innerHeight;
  window.addEventListener('resize', () => {
    sizeTargets();
    clearTimeout(resizeT);
    resizeT = window.setTimeout(() => {
      // phones fire resize when the URL bar shows/hides: only re-layout on real changes
      if (innerWidth === lastW && Math.abs(innerHeight - lastH) < 140) return;
      lastW = innerWidth;
      lastH = innerHeight;
      const kKeep = kTarget;
      relayout();
      window.scrollTo(0, kToScroll(kKeep));
      kTarget = kKeep;
    }, 160);
  });

  /* ─────────── HUD ─────────── */
  let lastSection = '';
  const updateHud = (kNow: number) => {
    const total = layout.stops.length - 1;
    progressEl.style.setProperty('--p', String(THREE.MathUtils.clamp(kNow / total, 0, 1)));
    const s = layout.stops[Math.round(THREE.MathUtils.clamp(kNow, 0, total))];
    if (s && s.section !== lastSection) {
      lastSection = s.section;
      navLinks.forEach((a) => a.setAttribute('aria-current', String(a.getAttribute('href') === `#${s.section}`)));
      const link = navLinks.find((a) => a.getAttribute('href') === `#${s.section}`);
      progressLabel.textContent = link ? `${link.querySelector('.hud__num')?.textContent} — ${link.querySelector('.hud__label')?.textContent}` : '';
    }
  };

  /* ─────────── frame ─────────── */
  const camPos = new THREE.Vector3();
  const look = new THREE.Vector3();
  const prevCam = new THREE.Vector3();
  const vel = new THREE.Vector3();
  const velS = new THREE.Vector3();
  const right = new THREE.Vector3();
  const upV = new THREE.Vector3();
  const fwdV = new THREE.Vector3();
  const pose: PoseOut = { pos: new THREE.Vector3(), look: new THREE.Vector3(), up: new THREE.Vector3(0, 1, 0), transit: 0, s: 0 };
  let speedS = 0;
  let swayT = 0;
  let last = performance.now();
  let time = 0;
  let roll = 0;
  let ema = 16;
  let warm = 0;
  let downgrades = 0;
  let firstFrame = true;

  const frame = () => {
    const now = performance.now();
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    if (document.hidden) return;
    time += dt;

    // progress (continuous in both modes; calm mode just damps harder and drops the theatrics)
    kTarget = scrollToK(scrollY);
    const damping = reduced ? CONFIG.scroll.damping * 2.2 : CONFIG.scroll.damping;
    k += (kTarget - k) * (1 - Math.exp(-damping * dt));
    if (Math.abs(kTarget - k) < 1e-4) k = kTarget;

    cameraPose(layout, k, CONFIG.scroll.hold, reduced, pose);
    camPos.copy(pose.pos);
    look.copy(pose.look);
    camera.up.copy(pose.up);
    camera.position.copy(camPos);
    camera.lookAt(look);
    camera.updateMatrixWorld();
    right.setFromMatrixColumn(camera.matrixWorld, 0);
    upV.setFromMatrixColumn(camera.matrixWorld, 1);

    // velocity → star streaks, sway and roll
    if (firstFrame) prevCam.copy(camPos);
    vel.copy(camPos).sub(prevCam).divideScalar(Math.max(dt, 1e-3));
    prevCam.copy(camPos);
    if (vel.length() > 1500) vel.set(0, 0, 0); // a jump (deep link / resize), not a flight
    velS.lerp(vel, 1 - Math.exp(-dt * 6));
    const speed = velS.length();
    speedS += (Math.min(speed / 160, 1.5) - speedS) * (1 - Math.exp(-dt * 3));

    if (!reduced) {
      pointerS.lerp(pointer, 1 - Math.exp(-dt * 2.5));
      swayT += dt * (0.6 + speedS * 1.4);
      const sw = CONFIG.camera.sway * speedS;
      camPos
        .addScaledVector(right, pointerS.x * CONFIG.camera.pointerParallax + Math.sin(swayT * 1.3) * sw)
        .addScaledVector(upV, -pointerS.y * CONFIG.camera.pointerParallax * 0.6 + Math.sin(swayT * 0.9 + 1.1) * sw * 0.5);
      camera.position.copy(camPos);
      camera.lookAt(look);
      const lateral = velS.dot(right);
      const rollTarget = THREE.MathUtils.clamp(-lateral * 0.0012, -0.05, 0.05) + Math.sin(swayT * 0.7) * CONFIG.camera.swayRoll * speedS;
      roll += (rollTarget - roll) * (1 - Math.exp(-dt * 3));
      camera.rotateZ(roll);
    }
    camera.updateMatrixWorld();

    stars.material.uniforms.uVel.value.copy(reduced ? vel.set(0, 0, 0) : velS).multiplyScalar(reduced ? 0 : CONFIG.stars.streak);
    stars.material.uniforms.uTime.value = reduced ? 0 : time;
    sky.mesh.position.copy(camera.position);
    const bhDist = camera.position.distanceTo(BH_POS);
    camera.getWorldDirection(fwdV);
    // stars nearer than the black hole's influence sphere are drawn unlensed in front
    stars.material.uniforms.uBHDepth.value = Math.max(1, BH_POS.clone().sub(camera.position).dot(fwdV) - CONFIG.lensing.influenceRadius * CONFIG.blackHole.worldScale * 0.5);
    dust.material.uniforms.uTime.value = time;
    dust.material.uniforms.uHeat.value = THREE.MathUtils.clamp(1 - (bhDist - 400) / 900, 0, 1);
    planet.update(time, BH_POS, camera.position);
    bh.update(camera, reduced ? 0 : time, bgRT.texture);
    composite.uniforms.uWarm.value = THREE.MathUtils.clamp(1 - (bhDist - 400) / 1100, 0, 1);
    ribbon.update(time, composite.uniforms.uWarm.value, reduced);

    // panels
    rig.update(layout, k, dt, time, camera, panels.holders);
    panels.sync(layout, camera);

    // render: background → lensing pass → composite → foreground
    renderer.setRenderTarget(bgRT);
    renderer.setClearColor(0x000000, 1);
    renderer.clear();
    renderer.render(bgScene, camera);
    renderer.setRenderTarget(bhRT);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(bh.scene, orthoCam);
    renderer.setRenderTarget(null);
    renderer.setClearColor(0x000000, 1);
    renderer.clear();
    renderer.render(composite.scene, orthoCam);
    renderer.clearDepth();
    renderer.render(fgScene, camera);
    panels.render(camera);

    updateHud(k);

    // adaptive quality
    if (firstFrame) {
      firstFrame = false;
    } else {
      ema += (dt * 1000 - ema) * 0.05;
      warm += dt;
      if (warm > 2.5 && ema > CONFIG.quality.adaptiveBudgetMs && downgrades < 3) {
        downgrades++;
        warm = 0;
        bhScale = Math.max(0.3, bhScale * 0.78);
        dpr = Math.max(1, dpr - 0.25);
        (bh.uniforms.uSteps as { value: number }).value = Math.max(100, bh.uniforms.uSteps.value - 20);
        sizeTargets();
        console.info(`[interstellar] quality step ${downgrades}: dpr ${dpr}, bh ${bhScale.toFixed(2)}`);
      }
    }
  };

  /* ─────────── loop: rAF (CSS3D) or canvas paint events (HTML-in-canvas) ─────────── */
  let rafId = 0;
  let hicPaint: (() => void) | null = null;
  const rafLoop = () => {
    frame();
    hicPaint?.(); // ask for fresh element snapshots for the next frame
    rafId = requestAnimationFrame(rafLoop);
  };

  /* The render loop is ALWAYS requestAnimationFrame. In HTML-in-canvas mode the canvas paint
     event only refreshes element snapshots — it never drives the camera (paint events are not
     guaranteed to keep firing, which used to freeze the scene). */
  if (mode === 'hic' && panels!.kind === 'hic') {
    const hc = canvas as HTMLCanvasElement & { requestPaint: () => void; onpaint: ((e: Event & { changedElements?: Element[] }) => void) | null };
    const hic = panels as HICPanels;
    let verified = false;
    const ok = await new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => resolve(false), 2600);
      hc.onpaint = (e) => {
        try {
          const changed = (!paintSeen ? panelEls : e.changedElements ? Array.from(e.changedElements) : []) as HTMLElement[];
          changed.forEach((el) => hic.upload(el));
          hic.refreshStale(performance.now());
          if (!paintSeen) {
            paintSeen = true;
            hc.requestPaint();
          } else if (!verified) {
            // second paint: snapshots from the first are in — make sure they aren't empty
            verified = true;
            const v = hic.verify();
            clearTimeout(timer);
            if (!v.ok) {
              console.warn('[interstellar] HTML-in-canvas returned empty snapshots (' + v.blank.join(', ') + '); falling back to CSS3D.');
              hc.onpaint = null;
              resolve(false);
              return;
            }
            resolve(true);
          }
        } catch (err) {
          console.warn('[interstellar] HTML-in-canvas paint failed, falling back to CSS3D.', err);
          hc.onpaint = null;
          clearTimeout(timer);
          resolve(false);
        }
      };
      hc.requestPaint();
    });
    if (!ok) {
      hc.onpaint = null;
      panels.dispose();
      startCSS();
      relayout();
      sizeTargets();
    } else {
      console.info('[interstellar] Rendering panels with HTML-in-canvas.');
      hicPaint = () => hc.requestPaint();
    }
  }
  rafLoop();

  opts.onProgress?.(0.95);

  return {
    /** debug snapshot of panel textures (tests / tooling) */
    debugPanels() {
      if (!panels || panels.kind !== 'hic') return null;
      const hp = panels as HICPanels;
      const hc = canvas as unknown as { getElementImageDefaultSize?: (el: Element) => { width: number; height: number } };
      return panelEls.map((el) => {
        const m = hp.holders.get(el as HTMLElement) as THREE.Mesh | undefined;
        const r = el.getBoundingClientRect();
        let size: unknown = null;
        try { size = hc.getElementImageDefaultSize?.(el); } catch (e) { size = String(e); }
        const u = m ? ((m.material as THREE.ShaderMaterial).uniforms.uReady?.value) : null;
        return { id: (el as HTMLElement).dataset.panel, vis: m?.visible, ready: u, size, box: [r.x | 0, r.y | 0, r.width | 0, r.height | 0], op: getComputedStyle(el).opacity };
      });
    },
    get mode() {
      return mode;
    },
    get camera() {
      return camera;
    },
    /** scene handles (debug only) */
    get layers() {
      return { sky: sky.mesh, stars: stars.mesh, ribbon: ribbon.group, planet: planet.group, dust: dust.points };
    },
    /** live numbers for debugging / tests */
    debugState() {
      const total = layout.stops.length - 1;
      const bhNdc = BH_POS.clone().project(camera);
      const plNdc = PLANET_POS.clone().project(camera);
      const fwd = new THREE.Vector3();
      camera.getWorldDirection(fwd);
      const inView = (p: THREE.Vector3, n: THREE.Vector3) => p.clone().sub(camera.position).dot(fwd) > 0 && Math.abs(n.x) < 1.1 && Math.abs(n.y) < 1.1;
      const bhR = (CONFIG.blackHole.worldScale * CONFIG.disk.outerRadius) / camera.position.distanceTo(BH_POS);
      return {
        mode,
        scrollY: Math.round(scrollY),
        scrollMax: document.documentElement.scrollHeight - innerHeight,
        progress: +(k / total).toFixed(3),
        k: +k.toFixed(3),
        cam: camera.position.toArray().map((v) => +v.toFixed(1)),
        camS: +pose.s.toFixed(1),
        speed: +velS.length().toFixed(1),
        bhDist: +camera.position.distanceTo(BH_POS).toFixed(0),
        bhAngularDeg: +(2 * THREE.MathUtils.radToDeg(Math.atan(bhR))).toFixed(2),
        bhInView: inView(BH_POS, bhNdc),
        planetInView: inView(PLANET_POS, plNdc),
        planetDist: +camera.position.distanceTo(PLANET_POS).toFixed(0),
        stop: layout.stops[Math.round(THREE.MathUtils.clamp(k, 0, total))]?.id,
      };
    },
    tier,
    get k() {
      return k;
    },
    get layout() {
      return layout;
    },
    goTo,
    /** jump to a fractional progress (tests / tooling) */
    goToK(kk: number) {
      window.scrollTo({ top: kToScroll(kk), behavior: 'instant' as ScrollBehavior });
      k = kTarget = kk;
    },
    /** jump to a stop index (used by tests / tooling) */
    goToStop(i: number, instant = false) {
      window.scrollTo({ top: kToScroll(i) + 1, behavior: 'instant' as ScrollBehavior });
      kTarget = i;
      if (instant) k = i;
    },
    stop() {
      cancelAnimationFrame(rafId);
    },
  };
}
