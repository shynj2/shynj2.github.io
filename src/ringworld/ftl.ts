import * as THREE from 'three';
import type { CosmicAudio } from './audio';
import type { RingCamera } from './camera';
import type { CosmicSanctuary } from './gigachads';

/**
 * Brightest Star Easter Egg, 7-Step Faster-Than-Light (FTL) Cinematic Journey,
 * Deep-Space Sanctuary Camera Controller, and Return Warp Transition.
 */

export type FTLMode = 'ringworld' | 'outbound' | 'sanctuary' | 'inbound';

export interface FTLSystem {
  starMesh: THREE.Mesh;
  tunnelGroup: THREE.Group;
  starDir: THREE.Vector3;
  readonly mode: FTLMode;
  onPointerMove(clientX: number, clientY: number): void;
  onPointerClick(clientX: number, clientY: number): boolean;
  onWheel(dy: number): boolean;
  onLookDrag(dx: number, dy: number): boolean;
  onPanDrag(dx: number, dy: number): boolean;
  triggerOutbound(): void;
  triggerReturn(): void;
  update(t: number, dt: number, atmo: number): void;
}

export function createFTLSystem(opts: {
  camera: THREE.PerspectiveCamera;
  rig: RingCamera;
  sanctuary: CosmicSanctuary;
  audio: CosmicAudio;
  initialCamDir: THREE.Vector3;
  initialUp: THREE.Vector3;
  setRingworldVisible: (vis: boolean) => void;
}): FTLSystem {
  const { camera, rig, sanctuary, audio, setRingworldVisible } = opts;
  const root = document.documentElement;
  const reticle = document.getElementById('star-reticle');
  const cosmicUi = document.getElementById('cosmic-ui');
  const returnBtn = document.getElementById('cosmic-return');

  /* ───── 1. Place the Brightest Star in the Deep Celestial Sky Outside the Ring Arch ───── */
  // Positioned in the dark cosmic starfield to the upper-left of the Ringworld arch at Orbital Overlook
  const right0 = new THREE.Vector3().crossVectors(opts.initialCamDir, opts.initialUp).normalize();
  const camUp0 = new THREE.Vector3().crossVectors(right0, opts.initialCamDir).normalize();
  const starDir = opts.initialCamDir
    .clone()
    .addScaledVector(right0, -0.56)
    .addScaledVector(camUp0, 0.17)
    .normalize();
  const STAR_DIST = 210000;

  const starMat = new THREE.ShaderMaterial({
    transparent: true,
    depthTest: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uHover: { value: 0 },
      uCharge: { value: 0 },
      uAtmo: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv * 2.0 - 1.0;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform float uTime;
      uniform float uHover;
      uniform float uCharge;
      uniform float uAtmo;
      varying vec2 vUv;

      void main() {
        vec2 p = vUv;
        float r = length(p);
        if (r > 1.0) discard;

        // Subtle organic multi-harmonic stellar breathing
        float pulse = 0.88 + 0.12 * sin(uTime * 1.95) * cos(uTime * 0.78 + 0.6);
        pulse *= 1.0 + uHover * 0.28 + uCharge * 1.65;

        // Intense white-sapphire stellar core + warm golden Airy halo
        float core = exp(-r * r * 310.0) * 3.8;
        float innerHalo = exp(-r * 16.5) * 1.15;
        float outerHalo = exp(-r * 4.8) * 0.34 * smoothstep(1.0, 0.05, r);

        // Delicate 6-point optical diffraction spikes (looks astronomical, never like a UI button)
        float rot = uTime * 0.018;
        float ca = cos(rot), sa = sin(rot);
        vec2 pr = mat2(ca, -sa, sa, ca) * p;
        float spkWidth = mix(78.0, 105.0, uHover);
        float spikeMain = exp(-abs(pr.x) * spkWidth) * exp(-abs(pr.y) * 5.2)
                        + exp(-abs(pr.y) * spkWidth) * exp(-abs(pr.x) * 5.2);
        // Subtle 60-degree secondary spikes
        vec2 p60 = mat2(0.5, -0.866025, 0.866025, 0.5) * pr;
        float spikeSec = exp(-abs(p60.x) * (spkWidth * 1.25)) * exp(-abs(p60.y) * 7.5) * 0.48;

        // Subtle astronomical focus ring during charge/hover
        float airy = exp(-pow((r - 0.16) * 28.0, 2.0)) * (0.06 + uHover * 0.16 + uCharge * 0.45);

        vec3 coreCol = vec3(0.96, 0.98, 1.0);
        vec3 haloCol = mix(vec3(0.72, 0.86, 1.0), vec3(1.0, 0.84, 0.62), 0.42);
        vec3 col = coreCol * (core + spikeMain * 1.35)
                 + haloCol * (innerHalo + outerHalo + spikeSec + airy);

        col *= pulse * mix(1.0, 0.72, uAtmo);
        float a = clamp(core + innerHalo + outerHalo + spikeMain + spikeSec + airy, 0.0, 1.0);
        gl_FragColor = vec4(col, a);
      }
    `,
  });

  const starMesh = new THREE.Mesh(new THREE.PlaneGeometry(29500, 29500), starMat);
  starMesh.renderOrder = -6;
  starMesh.frustumCulled = false;

  /* ───── 2. GPU Relativistic 3D Star-Streak Tunnel & Warp Plasma Veil ───── */
  const tunnelGroup = new THREE.Group();
  tunnelGroup.visible = false;
  tunnelGroup.frustumCulled = false;

  const STREAK_COUNT = 2600;
  const baseRibbon = new THREE.PlaneGeometry(1, 1);
  const instGeo = new THREE.InstancedBufferGeometry();
  instGeo.index = baseRibbon.index;
  instGeo.attributes.position = baseRibbon.attributes.position;
  instGeo.attributes.uv = baseRibbon.attributes.uv;

  const aSeed = new Float32Array(STREAK_COUNT * 4); // radius, angle, zOffset, hueSeed
  for (let i = 0; i < STREAK_COUNT; i++) {
    // Cylindrical shell around flight axis (avoid exact center so camera doesn't clip quads)
    const rad = 3.2 + Math.pow(Math.random(), 0.72) * 86.0;
    const ang = Math.random() * Math.PI * 2;
    const zOff = Math.random() * 480.0;
    const hue = Math.random();
    aSeed[i * 4 + 0] = rad;
    aSeed[i * 4 + 1] = ang;
    aSeed[i * 4 + 2] = zOff;
    aSeed[i * 4 + 3] = hue;
  }
  instGeo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(aSeed, 4));
  instGeo.instanceCount = STREAK_COUNT;

  const streakMat = new THREE.ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTravel: { value: 0 },
      uStretch: { value: 0 },
      uOpacity: { value: 0 },
    },
    vertexShader: /* glsl */ `
      attribute vec4 aSeed;
      uniform float uTravel;
      uniform float uStretch;
      varying vec2 vUv;
      varying float vHue;
      varying float vFade;

      void main() {
        vUv = uv;
        vHue = aSeed.w;
        float rad = aSeed.x;
        float ang = aSeed.y;
        // Wrap z continuously in [-440, 40] in camera-forward space (-Z is forward!)
        float span = 480.0;
        float z = -mod(aSeed.z - uTravel, span) + 40.0;

        float len = mix(0.28, 68.0 * (0.55 + 0.75 * fract(vHue * 13.7)), uStretch);
        float thick = mix(0.07, 0.13, uStretch) * (0.55 + rad * 0.009);

        vec3 radialDir = vec3(cos(ang), sin(ang), 0.0);
        vec3 sideDir = vec3(-sin(ang), cos(ang), 0.0);

        vec3 center = radialDir * rad + vec3(0.0, 0.0, z);
        // Stretch ribbon along Z (flight axis) and face radially toward axis
        vec3 localPos = center + sideDir * (position.x * thick) + vec3(0.0, 0.0, position.y * len);

        vFade = smoothstep(-440.0, -340.0, z) * smoothstep(38.0, 4.0, z);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(localPos, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform float uOpacity;
      uniform float uStretch;
      varying vec2 vUv;
      varying float vHue;
      varying float vFade;

      void main() {
        float across = abs(vUv.x - 0.5) * 2.0;
        float along = vUv.y;
        // Bright leading head (+Z toward viewer), smooth luminous relativistic wake behind
        float profile = exp(-across * across * 7.5) * sin(along * 3.14159265);
        float head = exp(-across * across * 12.0) * smoothstep(0.55, 0.98, along) * 1.4;

        vec3 cSapphire = vec3(0.58, 0.82, 1.0);
        vec3 cGold = vec3(1.0, 0.82, 0.56);
        vec3 cViolet = vec3(0.76, 0.66, 1.0);
        vec3 tint = vHue < 0.55 ? mix(cSapphire, vec3(0.95, 0.98, 1.0), vHue / 0.55)
                  : (vHue < 0.82 ? cGold : cViolet);

        // Relativistic Doppler blueshift at peak speed
        tint = mix(tint, vec3(0.72, 0.90, 1.0), uStretch * 0.45);

        float I = (profile * 0.72 + head * 0.85) * vFade * uOpacity * (0.55 + uStretch * 0.92);
        gl_FragColor = vec4(tint * I * 0.95, clamp(I, 0.0, 1.0));
      }
    `,
  });
  const streakMesh = new THREE.Mesh(instGeo, streakMat);
  streakMesh.frustumCulled = false;
  streakMesh.renderOrder = 20;
  tunnelGroup.add(streakMesh);

  // Relativistic Hyperspace Plasma Veil & Arrival Flash Cone
  const veilMat = new THREE.ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    side: THREE.BackSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uTunnel: { value: 0 },
      uFlash: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform float uTime;
      uniform float uTunnel;
      uniform float uFlash;
      varying vec3 vDir;

      float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y);
      }

      void main() {
        vec3 d = normalize(vDir);
        float forward = clamp(-d.z, 0.0, 1.0);
        float ring = sin(acos(clamp(-d.z, -1.0, 1.0)) * 2.0);
        float ang = atan(d.y, d.x);
        float streak = n(vec2(ang * 7.0, d.z * 8.0 + uTime * 9.5)) * 0.65
                     + n(vec2(ang * 16.0, d.z * 18.0 + uTime * 15.0)) * 0.35;

        vec3 plasma = mix(vec3(0.08, 0.28, 0.78), vec3(0.88, 0.64, 0.36), streak * 0.45)
                    * pow(ring, 2.2) * streak * uTunnel * 0.24;
        vec3 flashCol = mix(vec3(0.65, 0.84, 1.0), vec3(1.0, 0.90, 0.74), forward) * uFlash * (0.35 + 0.55 * pow(forward, 2.5));
        vec3 col = plasma + flashCol;
        gl_FragColor = vec4(col, clamp(length(col), 0.0, 0.95));
      }
    `,
  });
  const veilSphere = new THREE.Mesh(new THREE.SphereGeometry(28, 32, 24), veilMat);
  veilSphere.frustumCulled = false;
  veilSphere.renderOrder = 21;
  tunnelGroup.add(veilSphere);

  /* ───── 3. State Machine & Sanctuary Orbit/Roam Controls ───── */
  let mode: FTLMode = 'ringworld';
  let seqTime = 0;
  let travelPhase = 0;
  let hoverTarget = 0;
  let hoverVal = 0;

  // Saved Ringworld camera state for seamless restoration on return
  const savedRingPos = new THREE.Vector3();
  const savedRingQuat = new THREE.Quaternion();
  let savedFov = 50;

  // Sanctuary free-orbit + pan + WASD inspection state
  let sancYaw = 0;
  let sancPitch = 0.05;
  let sancDist = 94;
  let sancYawT = 0;
  let sancPitchT = 0.05;
  let sancDistT = 94;
  const sancFocus = new THREE.Vector3(0, 0.5, 0);
  const sancFocusT = new THREE.Vector3(0, 0.5, 0);
  const sancKeys = new Set<string>();

  window.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    sancKeys.add(e.code);
    if (e.key === 'Escape' && mode === 'sanctuary') {
      e.preventDefault();
      triggerReturn();
    }
  });
  window.addEventListener('keyup', (e) => sancKeys.delete(e.code));

  returnBtn?.addEventListener('click', () => triggerReturn());

  const projTmp = new THREE.Vector3();
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();

  function isStarHit(clientX: number, clientY: number): boolean {
    if (mode !== 'ringworld') return false;
    ndc.set((clientX / innerWidth) * 2 - 1, -(clientY / innerHeight) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    const cosAng = raycaster.ray.direction.dot(starDir);
    // ~2.7 degrees angular capture cone around the brightest star
    return cosAng > Math.cos(THREE.MathUtils.degToRad(2.7));
  }

  function onPointerMove(clientX: number, clientY: number) {
    if (mode !== 'ringworld') {
      hoverTarget = 0;
      root.classList.remove('is-star-hover');
      reticle?.classList.remove('is-active');
      return;
    }
    const hit = isStarHit(clientX, clientY);
    if (hit && hoverTarget === 0) audio.playStarHover();
    hoverTarget = hit ? 1 : 0;
    root.classList.toggle('is-star-hover', hit);
    if (reticle) {
      reticle.classList.toggle('is-active', hit);
      if (hit) {
        projTmp.copy(camera.position).addScaledVector(starDir, STAR_DIST).project(camera);
        const sx = ((projTmp.x + 1) * 0.5) * innerWidth;
        const sy = ((1 - projTmp.y) * 0.5) * innerHeight;
        reticle.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0)`;
      }
    }
  }

  function onPointerClick(clientX: number, clientY: number): boolean {
    if (mode !== 'ringworld') return false;
    if (!isStarHit(clientX, clientY)) return false;
    triggerOutbound();
    return true;
  }

  function triggerOutbound() {
    if (mode !== 'ringworld') return;
    mode = 'outbound';
    seqTime = 0;
    hoverTarget = 0;
    root.classList.remove('is-star-hover');
    root.classList.add('is-ftl');
    reticle?.classList.remove('is-active');

    savedRingPos.copy(camera.position);
    savedRingQuat.copy(camera.quaternion);
    savedFov = camera.fov;

    rig.externalControl = true;
    tunnelGroup.visible = true;
    audio.playFTLJump(false);
  }

  function triggerReturn() {
    if (mode !== 'sanctuary') return;
    mode = 'inbound';
    seqTime = 0;
    root.classList.remove('is-cosmic');
    root.classList.add('is-ftl');
    if (cosmicUi) {
      cosmicUi.hidden = true;
      cosmicUi.setAttribute('aria-hidden', 'true');
    }
    tunnelGroup.visible = true;
    audio.playFTLJump(true);
  }

  function onWheel(dy: number): boolean {
    if (mode === 'outbound' || mode === 'inbound') return true;
    if (mode === 'sanctuary') {
      sancDistT = THREE.MathUtils.clamp(sancDistT + dy * 0.048, 12, 225);
      return true;
    }
    return false;
  }

  function onLookDrag(dx: number, dy: number): boolean {
    if (mode === 'outbound' || mode === 'inbound') return true;
    if (mode === 'sanctuary') {
      sancYawT -= dx * 0.0042;
      sancPitchT = THREE.MathUtils.clamp(sancPitchT + dy * 0.0036, -1.25, 1.25);
      return true;
    }
    return false;
  }

  function onPanDrag(dx: number, dy: number): boolean {
    if (mode === 'outbound' || mode === 'inbound') return true;
    if (mode === 'sanctuary') {
      const scale = sancDist * 0.0018;
      const right = new THREE.Vector3(Math.cos(sancYaw), 0, -Math.sin(sancYaw));
      sancFocusT.addScaledVector(right, -dx * scale);
      sancFocusT.y = THREE.MathUtils.clamp(sancFocusT.y + dy * scale, -45, 55);
      return true;
    }
    return false;
  }

  const targetLockQuat = new THREE.Quaternion();
  const lookMat = new THREE.Matrix4();
  const worldZero = new THREE.Vector3(0, 0, 0);
  const upY = new THREE.Vector3(0, 1, 0);

  function smoothstep(a: number, b: number, x: number) {
    const t = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  }

  function update(t: number, dt: number, atmo: number) {
    // Keep brightest star locked on celestial dome around camera
    hoverVal += (hoverTarget - hoverVal) * Math.min(1, dt * 8);
    starMat.uniforms.uTime.value = t;
    starMat.uniforms.uHover.value = hoverVal;
    starMat.uniforms.uAtmo.value = atmo;
    starMesh.position.copy(camera.position).addScaledVector(starDir, STAR_DIST);
    starMesh.quaternion.copy(camera.quaternion);
    starMesh.visible = mode === 'ringworld' || (mode === 'outbound' && seqTime < 2.2);

    /* ───── Outbound 7-Step FTL Journey (6.8 seconds) ───── */
    if (mode === 'outbound') {
      seqTime += dt;
      const OUT_DUR = 6.8;

      // Step 1 (0.00–0.75s): Smooth camera lock onto Brightest Star
      const lockK = smoothstep(0.0, 0.75, seqTime);
      lookMat.lookAt(worldZero, starDir, upY);
      targetLockQuat.setFromRotationMatrix(lookMat);

      // Step 2 (0.65–1.30s): Short anticipation phase (star charge + subtle FOV compression)
      const antic = smoothstep(0.55, 1.25, seqTime) * (1 - smoothstep(1.25, 1.85, seqTime));
      starMat.uniforms.uCharge.value = smoothstep(0.3, 1.45, seqTime);

      // Step 3–5 (1.25–5.35s): Acceleration -> Star Trails -> High-speed Interstellar Tunnel
      const accel = smoothstep(1.22, 2.25, seqTime);
      const decel = 1 - smoothstep(5.05, 6.65, seqTime);
      const warpIntensity = accel * decel;

      // Integrate star-tunnel velocity
      const speed = 18 + warpIntensity * 680;
      travelPhase += speed * dt;

      streakMat.uniforms.uTravel.value = travelPhase;
      streakMat.uniforms.uStretch.value = smoothstep(1.30, 2.35, seqTime) * (1 - smoothstep(4.95, 6.35, seqTime));
      streakMat.uniforms.uOpacity.value = smoothstep(1.15, 1.85, seqTime) * (1 - smoothstep(5.55, 6.70, seqTime));

      // Transition flashes at warp entry (~1.45s) and sanctuary arrival (~5.15s)
      const flashEntry = Math.exp(-Math.pow((seqTime - 1.48) * 3.8, 2));
      const flashSwap = Math.exp(-Math.pow((seqTime - 3.6) * 2.4, 2)) * 0.45;
      const flashArrive = Math.exp(-Math.pow((seqTime - 5.25) * 2.6, 2)) * 0.72;
      veilMat.uniforms.uTime.value = t;
      veilMat.uniforms.uTunnel.value = warpIntensity;
      veilMat.uniforms.uFlash.value = Math.max(flashEntry, flashSwap, flashArrive);

      // Dynamic relativistic FOV curve
      const fovCompressed = savedFov - 8.5 * antic;
      const fovWarp = THREE.MathUtils.lerp(fovCompressed, 94, warpIntensity);
      const fovFinal = THREE.MathUtils.lerp(fovWarp, 46, smoothstep(5.1, 6.8, seqTime));
      camera.fov = fovFinal;
      camera.updateProjectionMatrix();

      if (seqTime < 1.72) {
        // Hurtling away from Ringworld into deep space along starDir
        camera.quaternion.slerpQuaternions(savedRingQuat, targetLockQuat, lockK);
        const distOut = Math.pow(Math.max(0, seqTime - 1.15), 3.1) * 4200;
        camera.position.copy(savedRingPos).addScaledVector(starDir, distOut);
      } else if (seqTime < 4.15) {
        // Pure deep-space relativistic star-streak tunnel!
        setRingworldVisible(false);
        camera.quaternion.copy(targetLockQuat);
        const shake = warpIntensity * 0.28;
        camera.position.set(Math.sin(t * 37) * shake, Math.cos(t * 43) * shake, 900);
      } else {
        // Reveal the hidden Celestial Sanctuary ahead as we decelerate smoothly!
        if (!sanctuary.group.visible) {
          setRingworldVisible(false);
          sanctuary.group.visible = true;
          sancYaw = sancYawT = 0;
          sancPitch = sancPitchT = 0.04;
          sancDist = sancDistT = 96;
          sancFocus.set(0, 0.5, 0);
          sancFocusT.set(0, 0.5, 0);
        }
        const arrK = smoothstep(4.15, 6.8, seqTime);
        const zCur = THREE.MathUtils.lerp(340, sancDistT, arrK);
        const shake = warpIntensity * 0.22;
        camera.position.set(
          Math.sin(t * 37) * shake,
          sancFocus.y + Math.sin(sancPitchT) * zCur + Math.cos(t * 43) * shake,
          Math.cos(sancPitchT) * zCur,
        );
        camera.lookAt(sancFocus);
      }

      // Attach warp tunnel directly to camera pose
      tunnelGroup.position.copy(camera.position);
      tunnelGroup.quaternion.copy(camera.quaternion);

      if (seqTime >= OUT_DUR) {
        mode = 'sanctuary';
        tunnelGroup.visible = false;
        starMat.uniforms.uCharge.value = 0;
        root.classList.remove('is-ftl');
        root.classList.add('is-cosmic');
        if (cosmicUi) {
          cosmicUi.hidden = false;
          cosmicUi.setAttribute('aria-hidden', 'false');
        }
      }
      return;
    }

    /* ───── Sanctuary Interactive Exploration Mode ───── */
    if (mode === 'sanctuary') {
      // WASD + Q/E free roaming inside the Cosmic Sanctuary
      const sprint = sancKeys.has('ShiftLeft') || sancKeys.has('ShiftRight') ? 2.4 : 1.0;
      const moveSpd = 34 * sprint * dt;
      const fwd = new THREE.Vector3(-Math.sin(sancYaw), 0, -Math.cos(sancYaw));
      const rgt = new THREE.Vector3(Math.cos(sancYaw), 0, -Math.sin(sancYaw));
      if (sancKeys.has('KeyW')) sancDistT = Math.max(12, sancDistT - moveSpd * 0.9);
      if (sancKeys.has('KeyS')) sancDistT = Math.min(225, sancDistT + moveSpd * 0.9);
      if (sancKeys.has('KeyA')) sancFocusT.addScaledVector(rgt, -moveSpd);
      if (sancKeys.has('KeyD')) sancFocusT.addScaledVector(rgt, moveSpd);
      if (sancKeys.has('KeyE') || sancKeys.has('Space')) sancFocusT.y += moveSpd * 0.8;
      if (sancKeys.has('KeyQ') || sancKeys.has('KeyC')) sancFocusT.y -= moveSpd * 0.8;
      if (sancKeys.has('KeyR')) {
        sancYawT = 0;
        sancPitchT = 0.04;
        sancDistT = 94;
        sancFocusT.set(0, 0.5, 0);
      }
      sancFocusT.x = THREE.MathUtils.clamp(sancFocusT.x, -95, 95);
      sancFocusT.y = THREE.MathUtils.clamp(sancFocusT.y, -48, 58);
      sancFocusT.z = THREE.MathUtils.clamp(sancFocusT.z, -65, 65);
      void fwd;

      const damp = 1 - Math.exp(-7.5 * dt);
      sancYaw += (sancYawT - sancYaw) * damp;
      sancPitch += (sancPitchT - sancPitch) * damp;
      sancDist += (sancDistT - sancDist) * damp;
      sancFocus.lerp(sancFocusT, damp);

      const cp = Math.cos(sancPitch);
      camera.position.set(
        sancFocus.x + Math.sin(sancYaw) * cp * sancDist,
        sancFocus.y + Math.sin(sancPitch) * sancDist,
        sancFocus.z + Math.cos(sancYaw) * cp * sancDist,
      );
      camera.lookAt(sancFocus);
      return;
    }

    /* ───── Return FTL Journey Back to the Ringworld (4.6 seconds) ───── */
    if (mode === 'inbound') {
      seqTime += dt;
      const IN_DUR = 4.6;
      const accel = smoothstep(0.0, 1.15, seqTime);
      const decel = 1 - smoothstep(3.15, 4.5, seqTime);
      const warpIntensity = accel * decel;

      travelPhase += (24 + warpIntensity * 640) * dt;
      streakMat.uniforms.uTravel.value = travelPhase;
      streakMat.uniforms.uStretch.value = warpIntensity;
      streakMat.uniforms.uOpacity.value = smoothstep(0.05, 0.65, seqTime) * (1 - smoothstep(3.55, 4.55, seqTime));

      const flashMid = Math.exp(-Math.pow((seqTime - 2.2) * 2.8, 2)) * 0.78;
      veilMat.uniforms.uTime.value = t;
      veilMat.uniforms.uTunnel.value = warpIntensity;
      veilMat.uniforms.uFlash.value = flashMid;

      camera.fov = THREE.MathUtils.lerp(
        THREE.MathUtils.lerp(46, 90, accel),
        savedFov,
        smoothstep(3.0, 4.6, seqTime),
      );
      camera.updateProjectionMatrix();

      if (seqTime < 2.2) {
        // Pull back and launch into return FTL
        const pull = Math.pow(seqTime, 2.4) * 55;
        camera.position.z += pull * dt * 8;
      } else {
        if (sanctuary.group.visible) {
          sanctuary.group.visible = false;
          setRingworldVisible(true);
        }
        const kBack = smoothstep(2.2, 4.6, seqTime);
        camera.position.copy(savedRingPos).addScaledVector(starDir, (1 - kBack) * 6800);
        camera.quaternion.copy(savedRingQuat);
      }

      tunnelGroup.position.copy(camera.position);
      tunnelGroup.quaternion.copy(camera.quaternion);

      if (seqTime >= IN_DUR) {
        mode = 'ringworld';
        tunnelGroup.visible = false;
        rig.externalControl = false;
        camera.fov = savedFov;
        camera.updateProjectionMatrix();
        root.classList.remove('is-ftl');
      }
    }
  }

  return {
    starMesh,
    tunnelGroup,
    starDir,
    get mode() {
      return mode;
    },
    onPointerMove,
    onPointerClick,
    onWheel,
    onLookDrag,
    onPanDrag,
    triggerOutbound,
    triggerReturn,
    update,
  };
}
