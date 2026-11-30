import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { CSS3DObject, CSS3DRenderer } from 'three/examples/jsm/renderers/CSS3DRenderer.js';
import { RW, STATIONS, type Tier } from './config';
import { createShared } from './glsl';
import { createRing } from './ring';
import { createCity } from './city';
import { createLandmarks } from './landmarks';
import { createBlackHole, createSky } from './sky';
import { createTrees } from './trees';
import { createLife } from './life';
import { POSES, RingCamera, sampleFlight } from './camera';
import { heightAt, ringFwd, ringPos, ringUp, toRing } from './ringmath';
import { createCosmicAudio } from './audio';
import { createCosmicSanctuary } from './gigachads';
import { createFTLSystem } from './ftl';
import { sampleCameraCloudDensity } from './clouds';

export interface WorldOpts {
  tier: Tier;
  reduced: boolean;
  onProgress?: (v: number) => void;
}

const tick = () => new Promise((r) => setTimeout(r, 0));

export async function createWorld(opts: WorldOpts) {
  const { tier, reduced } = opts;
  const root = document.documentElement;

  /* ───────── renderer ───────── */
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, RW.quality.maxDpr[tier]));
  renderer.setSize(innerWidth, innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.92;
  renderer.domElement.id = 'world';
  renderer.domElement.setAttribute('aria-hidden', 'true');
  document.body.prepend(renderer.domElement);

  const portrait = innerHeight > innerWidth;
  const camera = new THREE.PerspectiveCamera(
    portrait ? RW.camera.fovPortrait : RW.camera.fov,
    innerWidth / innerHeight,
    RW.camera.near,
    RW.camera.far,
  );
  const scene = new THREE.Scene();

  /* ───────── black hole placement (framed from the Relay) ───────── */
  const B = RW.blackHole;
  const contact = STATIONS.find((s) => s.id === 'contact')!;
  const cs = contact.anchor[0];
  const az = THREE.MathUtils.degToRad(B.azimuth);
  const el = THREE.MathUtils.degToRad(B.elevation);
  const bhDir = new THREE.Vector3(1, 0, 0)
    .multiplyScalar(-Math.sin(az) * Math.cos(el))
    .addScaledVector(ringUp(cs), Math.sin(el))
    .addScaledVector(ringFwd(cs), Math.cos(az) * Math.cos(el));
  const bhPos = ringPos(cs, contact.anchor[1], 0).addScaledVector(bhDir, B.distance);
  const shared = createShared(bhPos, renderer.capabilities.getMaxAnisotropy());

  opts.onProgress?.(0.45);
  await tick();

  /* ───────── the world ───────── */
  const sky = createSky(shared);
  scene.add(sky);
  const viewFrom = ringPos(POSES[0].cam.s, POSES[0].cam.x, POSES[0].cam.h);
  const bh = createBlackHole(tier, bhPos, viewFrom, shared);
  scene.add(bh.mesh);

  const ring = createRing(shared, tier);
  ring.cloudSys.setPixelRatio(renderer.getPixelRatio());
  scene.add(ring.group);
  opts.onProgress?.(0.7);
  await tick();
  const city = createCity(shared, tier, ring.zone.sample);
  scene.add(city.mesh);
  const marks = createLandmarks(shared, bhPos);
  scene.add(marks.group);
  const trees = createTrees(shared, tier, ring.zone.sampleBiome, ring.zone.sample);
  scene.add(trees.group);
  const life = createLife(shared);
  scene.add(life.group);
  opts.onProgress?.(0.85);
  await tick();

  // Drifting atmospheric motes near the camera
  const moteCount = tier === 'high' ? 900 : 400;
  const moteGeo = new THREE.BufferGeometry();
  const mp = new Float32Array(moteCount * 3);
  for (let i = 0; i < mp.length; i++) mp[i] = Math.random() * 500;
  moteGeo.setAttribute('position', new THREE.BufferAttribute(mp, 3));
  const moteMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uCam: shared.uCam, uPx: { value: renderer.getPixelRatio() } },
    vertexShader: /* glsl */ `
      uniform vec3 uCam;
      uniform float uPx;
      varying float vA;
      void main() {
        vec3 w = uCam + mod(position - uCam, 500.0) - 250.0;
        vec4 mv = viewMatrix * vec4(w, 1.0);
        float d = -mv.z;
        vA = smoothstep(250.0, 120.0, length(w - uCam)) * smoothstep(2.0, 12.0, d);
        gl_PointSize = clamp(160.0 / d, 1.0, 3.0) * uPx;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vA;
      void main() {
        float r = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.0, r) * vA * 0.18;
        gl_FragColor = vec4(vec3(1.0, 0.86, 0.7) * a, a);
      }
    `,
  });
  const motes = new THREE.Points(moteGeo, moteMat);
  motes.frustumCulled = false;
  scene.add(motes);

  /* ───────── postprocessing (4x MSAA HalfFloat HDR + Subtle Controlled Bloom) ───────── */
  const pr = renderer.getPixelRatio();
  const glCtx = renderer.getContext();
  const dbgExt = glCtx.getExtension('WEBGL_debug_renderer_info');
  const glRendererStr = dbgExt ? String(glCtx.getParameter(dbgExt.UNMASKED_RENDERER_WEBGL)) : '';
  const isSoftwareGL = /swiftshader|llvmpipe|software/i.test(glRendererStr);
  const msaaTarget = new THREE.WebGLRenderTarget(
    Math.max(1, Math.floor(innerWidth * pr)),
    Math.max(1, Math.floor(innerHeight * pr)),
    {
      type: THREE.HalfFloatType,
      samples: tier === 'high' && !isSoftwareGL ? 4 : 0,
    },
  );
  const composer = new EffectComposer(renderer, msaaTarget);
  composer.addPass(new RenderPass(scene, camera));
  const sanitize = new ShaderPass({
    uniforms: { tDiffuse: { value: null } },
    vertexShader:
      'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      uniform sampler2D tDiffuse;
      varying vec2 vUv;
      bool bad(float v) { return !(v >= 0.0 && v <= 65000.0); }
      void main() {
        vec4 c = texture2D(tDiffuse, vUv);
        if (bad(c.r) || bad(c.g) || bad(c.b) || isnan(c.r + c.g + c.b)) c.rgb = vec3(0.0);
        gl_FragColor = vec4(min(max(c.rgb, 0.0), vec3(48.0)), 1.0);
      }
    `,
  });
  if (tier === 'high' || new URLSearchParams(location.search).get('bloom') === '1') composer.addPass(sanitize);
  const bloom = new UnrealBloomPass(
    new THREE.Vector2(innerWidth / 2, innerHeight / 2),
    RW.bloom.strength,
    RW.bloom.radius,
    RW.bloom.threshold,
  );
  if (tier === 'high' || new URLSearchParams(location.search).get('bloom') === '1') composer.addPass(bloom);
  composer.addPass(new OutputPass());

  /* ───────── camera rig (5-Stage Orbital Descent + Unrestricted Free Camera) ───────── */
  const rig = new RingCamera(camera, reduced);
  const startAt = Math.max(0, STATIONS.findIndex((s) => '#' + s.id === location.hash));
  rig.jumpTo(startAt);

  /* ───────── Cosmic Audio & Hidden Brightest-Star FTL Easter Egg ───────── */
  const audio = createCosmicAudio();
  const sanctuary = createCosmicSanctuary();
  scene.add(sanctuary.group);

  const initCamPos = new THREE.Vector3();
  const initCamDir = new THREE.Vector3();
  sampleFlight(POSES[0], POSES[0], 1, initCamPos, initCamDir);
  const initUp = ringUp(POSES[0].cam.s);

  const setRingworldVisible = (vis: boolean) => {
    ring.group.visible = vis;
    city.mesh.visible = vis;
    marks.group.visible = vis;
    trees.group.visible = vis;
    life.group.visible = vis;
    motes.visible = vis;
    bh.mesh.visible = vis;
  };

  const ftl = createFTLSystem({
    camera,
    rig,
    sanctuary,
    audio,
    initialCamDir: initCamDir,
    initialUp: initUp,
    setRingworldVisible,
  });
  scene.add(ftl.starMesh);
  scene.add(ftl.tunnelGroup);

  /* ───────── Audio Console UI Wiring ───────── */
  const audioToggleBtn = document.getElementById('audio-toggle');
  const audioLabel = document.getElementById('audio-label');
  const audioVolSlider = document.getElementById('audio-volume') as HTMLInputElement | null;

  const syncAudioUi = () => {
    const st = audio.getState();
    const active = st.started && !st.muted;
    audioToggleBtn?.setAttribute('aria-pressed', String(active));
    if (audioLabel) audioLabel.textContent = active ? 'Audio Live' : 'Muted';
  };
  audioToggleBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    audio.toggleMute();
    syncAudioUi();
  });
  audioVolSlider?.addEventListener('input', () => {
    audio.unlockFromGesture();
    audio.setVolume(Number(audioVolSlider.value) / 100);
    syncAudioUi();
  });
  const unlockOnce = () => {
    audio.unlockFromGesture();
    syncAudioUi();
  };

  /* ───────── Diegetic Sci-Fi Terminals (CSS3D) ───────── */
  const css = new CSS3DRenderer();
  css.setSize(innerWidth, innerHeight);
  css.domElement.className = 'holo-layer';
  document.body.appendChild(css.domElement);
  const cssScene = new THREE.Scene();
  const holoEls = new Map<string, HTMLElement>();
  const tmpPos = new THREE.Vector3();
  const tmpDir = new THREE.Vector3();
  const holoObjs: { i: number; obj: CSS3DObject }[] = [];
  STATIONS.forEach((st, i) => {
    const el = document.querySelector<HTMLElement>(`.holo[data-station="${st.id}"]`);
    if (!el || !st.holo) return;
    holoEls.set(st.id, el);
    const obj = new CSS3DObject(el);
    cssScene.add(obj);
    holoObjs.push({ i, obj });
  });

  const placeHolos = () => {
    const portraitNow = innerHeight > innerWidth;
    for (const { i, obj } of holoObjs) {
      let [dist, rx, ry, width] = STATIONS[i].holo!;
      sampleFlight(POSES[i], POSES[i], 1, tmpPos, tmpDir);
      const up = ringUp(POSES[i].cam.s);
      const right = new THREE.Vector3().crossVectors(tmpDir, up).normalize();
      const camUp = new THREE.Vector3().crossVectors(right, tmpDir).normalize();
      const vHalf = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * dist;
      const hHalf = vHalf * camera.aspect;
      if (portraitNow) {
        rx = 0;
        ry = -0.32;
        width = Math.min(width, hHalf * 1.84);
      }
      obj.position
        .copy(tmpPos)
        .addScaledVector(tmpDir, dist)
        .addScaledVector(right, rx * hHalf)
        .addScaledVector(camUp, ry * vHalf);
      obj.up.copy(camUp);
      obj.lookAt(obj.position.clone().sub(tmpDir));
      obj.scale.setScalar(width / 640);
    }
  };
  placeHolos();

  /* ───────── In-World Landmarks Beacons ───────── */
  const labels = [...document.querySelectorAll<HTMLButtonElement>('.beacon')];
  const labelPos = labels.map((b) => {
    const st = STATIONS.find((s) => s.id === b.dataset.station)!;
    const lm = marks.landmarks.find((l) => l.id === st.id);
    const [s, x] = st.anchor;
    return ringPos(s, x, heightAt(s, x) + (lm?.labelH ?? 300));
  });

  /* ───────── HUD + Unrestricted Exploration Input ───────── */
  const navBtns = [...document.querySelectorAll<HTMLButtonElement>('[data-go]')];
  const locKicker = document.getElementById('loc-kicker');
  const locName = document.getElementById('loc-name');
  const locSection = document.getElementById('loc-section');
  const altValue = document.getElementById('alt-value');
  const altFill = document.getElementById('alt-fill');
  const altStage = document.getElementById('alt-stage');
  const resetViewBtn = document.getElementById('reset-view') as HTMLButtonElement | null;

  const go = (i: number) => {
    unlockOnce();
    if (ftl.mode !== 'ringworld') return;
    rig.flyTo(i);
  };
  navBtns.forEach((b) => b.addEventListener('click', () => go(Number(b.dataset.go))));
  labels.forEach((b) => b.addEventListener('click', () => go(STATIONS.findIndex((s) => s.id === b.dataset.station))));
  document.querySelectorAll<HTMLButtonElement>('[data-return]').forEach((b) => b.addEventListener('click', () => go(0)));
  document
    .querySelectorAll<HTMLButtonElement>('[data-go-next]')
    .forEach((b) => b.addEventListener('click', () => go(Number(b.dataset.goNext))));
  resetViewBtn?.addEventListener('click', () => rig.resetExploration());

  window.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      unlockOnce();
      const dy = e.deltaMode === 1 ? e.deltaY * 32 : e.deltaY;
      if (ftl.onWheel(dy)) return;
      rig.wheel(dy);
    },
    { passive: false },
  );

  const ROAM_CODES = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'Space', 'KeyC', 'ShiftLeft', 'ShiftRight']);
  window.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    unlockOnce();
    if (ftl.mode !== 'ringworld') return;

    if (ROAM_CODES.has(e.code)) {
      rig.keys.add(e.code);
      if (e.code === 'Space') e.preventDefault();
      return;
    }
    if (e.code === 'KeyR') {
      rig.resetExploration();
      return;
    }
    const n = rig.nearest;
    if (['ArrowRight', 'ArrowDown', 'PageDown'].includes(e.key)) go(n + 1);
    else if (['ArrowLeft', 'ArrowUp', 'PageUp'].includes(e.key)) go(n - 1);
    else if (e.key === 'Escape' || e.key === 'Home') go(0);
    else if (e.key === 'End') go(POSES.length - 1);
    else return;
    e.preventDefault();
  });
  window.addEventListener('keyup', (e) => rig.keys.delete(e.code));
  window.addEventListener('blur', () => rig.keys.clear());

  renderer.domElement.addEventListener('contextmenu', (e) => e.preventDefault());

  // Drag to look (left click), right/middle/shift-drag to pan in 3D, click brightest star for FTL
  let drag: { x: number; y: number; startX: number; startY: number; id: number; touch: boolean; panMode: boolean } | null =
    null;

  renderer.domElement.addEventListener('pointerdown', (e) => {
    unlockOnce();
    const panMode = e.button === 1 || e.button === 2 || e.shiftKey;
    drag = {
      x: e.clientX,
      y: e.clientY,
      startX: e.clientX,
      startY: e.clientY,
      id: e.pointerId,
      touch: e.pointerType === 'touch',
      panMode,
    };
    renderer.domElement.setPointerCapture(e.pointerId);
    root.classList.add('is-dragging');
  });

  window.addEventListener('pointermove', (e) => {
    if (!drag) {
      ftl.onPointerMove(e.clientX, e.clientY);
      return;
    }
    if (e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    drag.x = e.clientX;
    drag.y = e.clientY;
    if (drag.panMode) {
      if (!ftl.onPanDrag(dx, dy)) rig.pan(dx, dy);
    } else if (drag.touch) {
      if (!ftl.onLookDrag(dx, dy)) {
        rig.look(dx, 0);
        rig.wheel(-dy * 2.2);
      }
    } else {
      if (!ftl.onLookDrag(dx, dy)) rig.look(dx, dy);
    }
  });

  const endDrag = (e: PointerEvent) => {
    if (drag && e.pointerId === drag.id) {
      const moved = Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY);
      if (moved < 6 && e.button === 0) {
        ftl.onPointerClick(e.clientX, e.clientY);
      }
    }
    drag = null;
    root.classList.remove('is-dragging');
  };
  renderer.domElement.addEventListener('pointerup', endDrag);
  renderer.domElement.addEventListener('pointercancel', endDrag);

  let sizedW = 0;
  let sizedH = 0;
  const fit = () => {
    if (innerWidth === sizedW && innerHeight === sizedH) return;
    sizedW = innerWidth;
    sizedH = innerHeight;
    camera.aspect = innerWidth / innerHeight;
    if (ftl.mode === 'ringworld') {
      camera.fov = innerHeight > innerWidth ? RW.camera.fovPortrait : RW.camera.fov;
    }
    camera.updateProjectionMatrix();
    const dpr = renderer.getPixelRatio();
    renderer.setSize(innerWidth, innerHeight);
    msaaTarget.setSize(Math.max(1, Math.floor(innerWidth * dpr)), Math.max(1, Math.floor(innerHeight * dpr)));
    composer.setSize(innerWidth, innerHeight);
    css.setSize(innerWidth, innerHeight);
    ring.cloudSys.setPixelRatio(dpr);
    placeHolos();
  };
  window.addEventListener('resize', fit);
  fit();

  let lastActive = -2;
  let lastNear = -1;
  const proj = new THREE.Vector3();
  const stageShort = ['SURFACE', 'ORBIT', 'APPROACH', 'CLOUD SEA', 'EMERGE', 'SURFACE'];

  const updateHud = () => {
    if (ftl.mode !== 'ringworld') return;

    const info = rig.getStageInfo();
    const altKm = Math.max(0.01, info.altitudeKm);
    if (altValue) altValue.textContent = altKm.toFixed(2);
    if (altFill) {
      const pct = THREE.MathUtils.clamp(1 - info.altitudeKm / 8.8, 0, 1) * 100;
      altFill.style.height = `${pct.toFixed(1)}%`;
    }
    if (altStage) altStage.textContent = stageShort[info.stage] ?? 'SURFACE';

    if (locKicker) {
      if (rig.u < 4.78) {
        locKicker.textContent = info.label.toUpperCase();
      } else {
        locKicker.textContent = `RINGWORLD ARCHIVE · SECTOR 0${rig.nearest}`;
      }
    }

    if (resetViewBtn) {
      resetViewBtn.hidden = !rig.isExploring;
    }

    const active = rig.resting ?? -1;
    const near = rig.nearest;
    if (near !== lastNear) {
      lastNear = near;
      const st = STATIONS[near];
      if (locName) locName.textContent = st.name;
      if (locSection) locSection.textContent = st.section;
      navBtns.forEach((b) => b.setAttribute('aria-current', String(Number(b.dataset.go) === near)));
      if (history.replaceState) {
        history.replaceState(null, '', near === 0 ? location.pathname + location.search : '#' + st.id);
      }
    }
    if (active !== lastActive) {
      lastActive = active;
      root.classList.toggle('is-moving', active === -1);
      root.dataset.station = active >= 0 ? STATIONS[active].id : '';
      holoEls.forEach((el, id) => {
        const open = active >= 0 && STATIONS[active].id === id;
        el.classList.toggle('is-open', open);
        el.setAttribute('aria-hidden', String(!open));
      });
    }

    labels.forEach((b, i) => {
      const ahead = proj.copy(labelPos[i]).applyMatrix4(camera.matrixWorldInverse).z < 0;
      proj.copy(labelPos[i]).project(camera);
      const id = b.dataset.station!;
      const atIt = active >= 0 && STATIONS[active].id === id;
      const atOther = active > 0 && !atIt;
      const vis = ahead && Math.abs(proj.x) < 1.1 && Math.abs(proj.y) < 1.1 && !atIt && !atOther && rig.u > 3.1;
      b.classList.toggle('is-visible', vis);
      if (vis) {
        b.style.transform = `translate3d(${((proj.x + 1) / 2) * innerWidth}px, ${((1 - proj.y) / 2) * innerHeight}px, 0)`;
      }
    });
  };

  /* ───────── Main Render Loop ───────── */
  let last = performance.now();
  let t = 0;
  let frames = 0;
  let ftAvg = 16;
  let running = true;

  const step = (dt: number, doRender = true) => {
    fit();
    t += dt;
    frames++;
    ftAvg += (dt * 1000 - ftAvg) * 0.05;

    rig.update(dt);
    ftl.update(t, dt, shared.uAtmo.value);
    camera.updateMatrixWorld();

    shared.uCam.value.copy(camera.position);
    shared.uTime.value = t;
    bh.uniforms.uTime.value = t;
    sky.position.copy(camera.position);

    let cloudDens = 0;
    if (ring.group.visible) {
      marks.update(t, reduced ? dt * 0.3 : dt);
      life.update(t, reduced ? dt * 0.3 : dt);
      ring.cloudSys.update(camera.position, t, dt);
      const rcNow = toRing(camera.position);
      cloudDens = sampleCameraCloudDensity(camera.position, t);
      const top = RW.atmosphere.top;
      const k = THREE.MathUtils.clamp((rcNow.h - top * 0.55) / (top * 1.45 - top * 0.55), 0, 1);
      shared.uAtmo.value = 1 - k * k * (3 - 2 * k);
    } else {
      shared.uAtmo.value = 0;
    }

    sanctuary.update(t, dt, camera.position);
    audio.setEnvironment(shared.uAtmo.value, cloudDens, ftl.mode === 'sanctuary');

    if (doRender) {
      composer.render();
      if (ftl.mode === 'ringworld') {
        css.render(cssScene, camera);
      }
      updateHud();
    }
  };

  const loop = () => {
    if (!running) return;
    const now = performance.now();
    step(Math.min((now - last) / 1000, 0.1));
    last = now;
    requestAnimationFrame(loop);
  };
  opts.onProgress?.(1);
  requestAnimationFrame(loop);

  /* ───────── Diagnostic & Verification API ───────── */
  const api = {
    rig,
    camera,
    ftl,
    audio,
    go,
    jump(i: number) {
      rig.paused = false;
      rig.jumpTo(i);
    },
    /** Jump directly to any continuous route coordinate u ∈ [0, 9] (0..5 = 5-stage orbital descent). */
    setU(uVal: number) {
      rig.paused = false;
      rig.jumpToRouteU(uVal);
    },
    freeze(a: number, b: number, f: number) {
      rig.jumpTo(a);
      rig.flight = { from: POSES[a], to: b, t: f, dur: 1 };
      rig.paused = true;
    },
    still(n = 2, dt = 1 / 30) {
      running = false;
      const t0 = performance.now();
      for (let i = 0; i < n; i++) step(dt, i === n - 1);
      renderer.getContext().finish();
      return performance.now() - t0;
    },
    advance(seconds: number, dt = 0.05) {
      running = false;
      const steps = Math.max(1, Math.round(seconds / dt));
      const actualDt = seconds / steps;
      for (let i = 0; i < steps; i++) step(actualDt, i === steps - 1);
      renderer.getContext().finish();
    },
    resume() {
      if (running) return;
      running = true;
      last = performance.now();
      requestAnimationFrame(loop);
    },
    show(name: string, on: boolean) {
      const map: Record<string, THREE.Object3D> = {
        sky,
        bh: bh.mesh,
        ring: ring.group,
        city: city.mesh,
        marks: marks.group,
        motes,
        trees: trees.group,
        life: life.group,
        clouds: ring.cloudSys.group,
      };
      if (map[name]) map[name].visible = on;
    },
    uni(name: string, v: number | number[]) {
      const u = (shared as Record<string, { value: unknown }>)[name];
      if (!u) return;
      if (typeof v === 'number') u.value = v;
      else (u.value as THREE.Vector3).set(v[0], v[1], v[2]);
    },
    look(yaw: number, pitch: number) {
      rig.yawT = rig.yaw = yaw;
      rig.pitchT = rig.pitch = pitch;
    },
    /** Screen-space projection of the Brightest Star for automated testing. */
    starScreenPos() {
      const v = camera.position.clone().addScaledVector(ftl.starDir, 210000).project(camera);
      return {
        x: +(((v.x + 1) * 0.5) * innerWidth).toFixed(1),
        y: +(((1 - v.y) * 0.5) * innerHeight).toFixed(1),
        inView: v.z < 1 && Math.abs(v.x) < 1 && Math.abs(v.y) < 1,
      };
    },
    state() {
      const p = camera.position;
      const bhDirCur = bhPos.clone().sub(p);
      const dist = bhDirCur.length();
      const inView = (() => {
        const v = bhPos.clone().project(camera);
        return v.z < 1 && Math.abs(v.x) < 1 && Math.abs(v.y) < 1;
      })();
      const bl = bhPos.clone().applyMatrix4(camera.matrixWorldInverse);
      const stageInfo = rig.getStageInfo();
      return {
        mode: ftl.mode,
        stage: stageInfo.stage,
        stageLabel: stageInfo.label,
        bhYaw: +THREE.MathUtils.radToDeg(Math.atan2(bl.x, -bl.z)).toFixed(1),
        bhPitch: +THREE.MathUtils.radToDeg(Math.atan2(bl.y, Math.hypot(bl.x, bl.z))).toFixed(1),
        u: +rig.u.toFixed(3),
        flying: !!rig.flight,
        resting: rig.resting,
        rc: { s: +rig.rc.s.toFixed(1), x: +rig.rc.x.toFixed(1), h: +rig.rc.h.toFixed(1) },
        freeOffset: [+rig.freeOffset.s.toFixed(1), +rig.freeOffset.x.toFixed(1), +rig.freeOffset.h.toFixed(1)],
        bhDist: Math.round(dist),
        bhSizeDeg: +THREE.MathUtils.radToDeg(2 * Math.atan((B.diskOut * B.scale) / dist)).toFixed(1),
        bhInView: inView,
        frames,
        frameMs: +ftAvg.toFixed(1),
        city: city.count,
        audio: audio.getState(),
      };
    },
  };
  (window as unknown as { __rw: typeof api }).__rw = api;
  return api;
}
