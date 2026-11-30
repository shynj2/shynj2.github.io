import * as THREE from 'three';
import { RW, type Tier } from './config';
import { COMMON, NOISE, type Shared } from './glsl';
import { CIRC, W, canalX, fbm, ringPos, toRing } from './ringmath';

/**
 * Multi-Altitude Volumetric Cloud System:
 *
 *  1. High Stratospheric Cirrus (h ≈ 3,480m) — wind-sheared ice filaments backlit by Gargantua
 *  2. Main Planetary Volumetric Cumulus Sea (7 stacked 3D sculpted strata across h = 1,680..2,440m) —
 *     covers ~82% of the Ringworld from orbital altitude with towering sunlit cauliflowers, deep
 *     blue-slate shadowed bases, and natural atmospheric "eye" clearings glimpsing the world far below
 *  3. Mid-Low Orographic Cumulus (h ≈ 1,160m) — broken cloud banks drifting along the mountain flanks
 *  4. Valley & Sea Basin Mist (h ≈ 210m) — delicate atmospheric vapour over inland seas and waterfalls
 *  5. Camera-Space Cloud Immersion Volume + Drifting Vapour Banks — activates seamlessly during
 *     Stage 3 (Cloud Penetration) when the camera flies inside the cloud decks!
 */

function makeShellGeo(cN: number, cM: number, height: number, widthMargin = 45) {
  const cg = new THREE.BufferGeometry();
  const cp = new Float32Array((cN + 1) * (cM + 1) * 3);
  const ca = new Float32Array((cN + 1) * (cM + 1) * 2);
  const p = new THREE.Vector3();

  // Concentrate resolution along the explored descent + station sector (s ≈ -11000 .. +15000)
  const sCenter = 1800;
  for (let i = 0; i <= cN; i++) {
    const tau = i / cN - 0.5;
    const sgn = tau < 0 ? -1 : 1;
    const ab = Math.abs(tau) * 2;
    const warped = sgn * 0.5 * (0.24 * ab + 0.76 * Math.pow(ab, 2.1));
    const s = sCenter + warped * CIRC;
    for (let j = 0; j <= cM; j++) {
      const x = (j / cM - 0.5) * 2 * (W - widthMargin);
      ringPos(s, x, height, p);
      const k = i * (cM + 1) + j;
      cp[k * 3] = p.x;
      cp[k * 3 + 1] = p.y;
      cp[k * 3 + 2] = p.z;
      ca[k * 2] = s;
      ca[k * 2 + 1] = x;
    }
  }
  const cid = new Uint32Array(cN * cM * 6);
  let ptr = 0;
  for (let i = 0; i < cN; i++) {
    for (let j = 0; j < cM; j++) {
      const a0 = i * (cM + 1) + j;
      const b0 = a0 + cM + 1;
      cid[ptr++] = a0;
      cid[ptr++] = b0;
      cid[ptr++] = a0 + 1;
      cid[ptr++] = a0 + 1;
      cid[ptr++] = b0;
      cid[ptr++] = b0 + 1;
    }
  }
  cg.setAttribute('position', new THREE.BufferAttribute(cp, 3));
  cg.setAttribute('aRing', new THREE.BufferAttribute(ca, 2));
  cg.setIndex(new THREE.BufferAttribute(cid, 1));
  return cg;
}

/** JS mirror of cloud density at camera position so immersion fog & wisps respond accurately. */
export function sampleCameraCloudDensity(camPos: THREE.Vector3, time: number): number {
  const rc = toRing(camPos);
  if (Math.abs(rc.x) > W - 40) return 0;

  let env = 0;
  // Main volumetric cloud deck (1680..2440m)
  const { bottom, top, coverage } = RW.clouds.main;
  if (rc.h > bottom - 220 && rc.h < top + 240) {
    const mid = (bottom + top) * 0.5;
    const half = (top - bottom) * 0.5 + 140;
    const vProfile = Math.max(0, 1 - Math.pow((rc.h - mid) / half, 2));
    const macro = fbm(rc.s + time * 11, rc.x * 0.85 + time * 2.2, 5600, 3, 41);
    const meso = fbm(rc.s + time * 14, rc.x + time * 3, 2500, 3, 53);
    // Guarantee rich cloud penetration along the descent corridor while keeping natural texture
    const combined = macro * 0.55 + meso * 0.45;
    const dens = Math.max(0, Math.min(1, (combined - (1 - coverage - 0.08)) / 0.28));
    env = Math.max(env, vProfile * (0.42 + 0.58 * dens));
  }
  // Lower cumulus deck (1160m)
  if (Math.abs(rc.h - RW.clouds.low.height) < 180) {
    const vp = 1 - Math.abs(rc.h - RW.clouds.low.height) / 180;
    const meso = fbm(rc.s + time * 14, rc.x + time * 3, 1800, 3, 67);
    const dens = Math.max(0, Math.min(1, (meso - 0.42) / 0.3));
    env = Math.max(env, vp * dens * 0.55);
  }
  return env;
}

export function createClouds(shared: Shared, tier: Tier, zoneTex: THREE.Texture) {
  const group = new THREE.Group();
  const cN = tier === 'high' ? 1100 : 620;
  const cM = tier === 'high' ? 68 : 42;

  const makeLayerMat = (opts: {
    height: number;
    coverage: number;
    opacity: number;
    scale: number;
    stretch: number;
    layerNormY: number; // 0 = dark flat base, 1 = bright cumulus turret / cirrus
    turretErode: number;
    plazaClear: number;
    cirrus: number;
  }) =>
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        ...shared,
        uZone: { value: zoneTex },
        uCirc: { value: CIRC },
        uCover: { value: opts.coverage },
        uOpacity: { value: opts.opacity },
        uScale: { value: opts.scale },
        uStretch: { value: opts.stretch },
        uDeckH: { value: opts.height },
        uLayerY: { value: opts.layerNormY },
        uTurret: { value: opts.turretErode },
        uPlazaClear: { value: opts.plazaClear },
        uCirrus: { value: opts.cirrus },
      },
      vertexShader: /* glsl */ `
        attribute vec2 aRing;
        varying vec3 vW;
        varying vec2 vRing;
        varying vec2 vZuv;
        uniform float uCirc, uW;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vW = wp.xyz;
          vRing = aRing;
          vZuv = vec2(aRing.x / uCirc, (aRing.y / uW + 1.0) * 0.5);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        ${NOISE}
        ${COMMON}
        uniform sampler2D uZone;
        uniform float uCover, uOpacity, uScale, uStretch, uDeckH, uLayerY, uTurret, uPlazaClear, uCirrus;
        varying vec3 vW;
        varying vec2 vRing;
        varying vec2 vZuv;

        float sculptedDensity(vec2 sx) {
          if (uCirrus > 0.5) {
            // Domain-warped high-altitude ice-crystal cirrus wisps (zero longitudinal striping)
            vec2 q = (sx + vec2(uTime * 18.0, uTime * 4.5)) / (uScale * 0.85);
            vec2 warp = vec2(
              fbm2(q * 1.15 + vec2(1.7, 9.2)),
              fbm2(q * 1.15 + vec2(8.3, 2.8))
            ) * 1.35;
            float w1 = fbm2(q * 1.6 + warp);
            float w2 = fbm2(q * 3.4 - warp * 0.7 + 5.1);
            float wispy = w1 * 0.68 + w2 * 0.32;
            return smoothstep(1.0 - uCover + 0.06, 1.0 - uCover + 0.36, wispy) * 0.72;
          }

          float base = cloudField(sx, uCover, uScale);
          // Billowy cauliflower erosion on upper cumulus turrets
          vec2 bq = vec2(sx.x + uTime * 14.0, sx.y + uTime * 3.0) / (uScale * 0.34);
          float billow = 1.0 - abs(vnoise2(bq * 2.1 + 3.7) * 2.0 - 1.0);
          float fine = vnoise2(bq * 5.3 + 11.9);
          float eroded = base - uTurret * ((1.0 - billow) * 0.42 + (1.0 - fine) * 0.22);
          return clamp(eroded * (1.0 + uTurret * 0.45), 0.0, 1.0);
        }

        void main() {
          vec4 z = texture2D(uZone, vZuv);
          vec2 sx = vec2(vRing.x, vRing.y * uStretch);
          float dens = sculptedDensity(sx);

          // Natural wall boundary taper + partial clearing only on low decks directly over plazas
          float wallEdge = 1.0 - smoothstep(0.86, 0.995, abs(vRing.y) / uW);
          float clearMask = 1.0 - z.b * uPlazaClear;

          // Natural rifts & atmospheric clearings over sections of the canal and interior green basins
          float cxc = -2550.0 + 440.0 * sin(vRing.x / 4900.0) + 175.0 * sin(vRing.x / 1580.0);
          float canalRift = exp(-abs(vRing.y - cxc) / 560.0) * smoothstep(0.44, 0.78, vnoise2(vec2(vRing.x / 3600.0, 4.2))) * 0.72;
          float valleyRift = smoothstep(0.56, 0.84, fbm2(vec2(vRing.x / 5200.0 + uTime * 0.002, vRing.y / 3400.0 + 7.3))) * 0.62;
          float riftMask = clamp(max(canalRift, valleyRift), 0.0, 0.85);

          float a = dens * clearMask * wallEdge * (1.0 - riftMask * (1.0 - uTurret * 0.35));
          float d = distance(vW, uCam);
          // Only soften right at the camera lens (18..90m) — local cloud wisps carry the immediate 0..90m immersion!
          a *= smoothstep(16.0, 92.0, d) * uOpacity;
          if (a < 0.003) discard;

          vec3 up = rUp(vW);
          vec3 L = lightDir(vW);
          vec3 V = normalize(uCam - vW);
          float lu = dot(up, L);

          // 3D volumetric lighting: self-shadow march toward Gargantua + vertical occlusion from overlying cloud strata
          vec2 toL = vec2(dot(L, rFwd(vW)), L.x * uStretch) / max(lu, 0.14) * 185.0;
          float dStep1 = uCirrus > 0.5 ? dens : cloudField(sx + toL, uCover, uScale);
          float lateralOcc = clamp((dStep1 - dens * 0.45) * 1.55, 0.0, 1.0);
          // Lower strata are shaded by thick cumulus towers above them; upper turrets catch full golden light
          float verticalLight = mix(0.28, 1.08, smoothstep(0.0, 0.92, uLayerY));
          float powder = 1.0 - exp(-dens * 3.4) * 0.45;
          float sh = wallShadow(vW, L);

          // Dual-lobe Henyey-Greenstein phase function (silver-lining forward scatter + soft back-scatter)
          float cosTheta = dot(-V, L);
          float hgFwd = pow(max(cosTheta, 0.0), 7.0) * 1.35 + pow(max(cosTheta, 0.0), 2.0) * 0.32;
          float hgBack = pow(max(-cosTheta, 0.0), 2.0) * 0.18;

          vec3 directSun = uBHLight * (0.28 + 0.78 * max(lu, 0.0)) * sh * verticalLight * mix(1.0, 0.24, lateralOcc) * powder;
          vec3 silverLining = uBHLight * hgFwd * (1.0 - dens * 0.55) * sh * (0.45 + 0.55 * uLayerY);
          vec3 backScatter  = uBHLight * hgBack * verticalLight * sh * 0.35;

          // Cool deep atmospheric shadow base vs warm cream-ivory sunlit crown
          vec3 shadowAmbient = mix(vec3(0.032, 0.048, 0.078), uAmbSky * 2.3 + uHorizon * 0.42, 0.38 + 0.62 * uLayerY);
          vec3 cloudAlbedo = mix(vec3(0.54, 0.58, 0.66), vec3(0.86, 0.84, 0.81), uLayerY);

          // Viewed from below (camera beneath deck), cloud undersides form a dramatic dark-rimmed ceiling
          float fromBelow = smoothstep(uDeckH + 60.0, uDeckH - 220.0, rH(uCam));
          cloudAlbedo *= mix(1.0, 0.56 + 0.22 * (1.0 - dens), fromBelow * (1.0 - uCirrus));

          vec3 col = cloudAlbedo * (directSun + shadowAmbient) + silverLining + backScatter;
          col = applyHaze(col, vW);
          gl_FragColor = vec4(col * a, a);
        }
      `,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    });

  const meshes: THREE.Mesh[] = [];
  const addShell = (
    nSeg: number,
    mSeg: number,
    height: number,
    order: number,
    opts: Parameters<typeof makeLayerMat>[0],
  ) => {
    const m = new THREE.Mesh(makeShellGeo(nSeg, mSeg, height), makeLayerMat(opts));
    m.frustumCulled = false;
    m.renderOrder = order;
    group.add(m);
    meshes.push(m);
  };

  /* 1. Low Valley & Sea Mist (h = 210m) */
  addShell(Math.round(cN * 0.65), Math.round(cM * 0.7), RW.clouds.mist.height, 4, {
    height: RW.clouds.mist.height,
    coverage: RW.clouds.mist.coverage,
    opacity: RW.clouds.mist.opacity,
    scale: 2100,
    stretch: 1.2,
    layerNormY: 0.15,
    turretErode: 0.1,
    plazaClear: 0.92,
    cirrus: 0,
  });

  /* 2. Mid-Low Broken Cumulus Deck (h = 1,160m) */
  addShell(Math.round(cN * 0.8), cM, RW.clouds.low.height, 5, {
    height: RW.clouds.low.height,
    coverage: RW.clouds.low.coverage,
    opacity: RW.clouds.low.opacity,
    scale: 1850,
    stretch: 1.0,
    layerNormY: 0.28,
    turretErode: 0.22,
    plazaClear: 0.55,
    cirrus: 0,
  });

  /* 3. Main Planetary Volumetric Cloud Sea: 7 vertically sculpted strata (h = 1,680 .. 2,440m) */
  const strataCount = tier === 'high' ? 7 : 4;
  const { bottom, top, coverage } = RW.clouds.main;
  for (let sIdx = 0; sIdx < strataCount; sIdx++) {
    const yn = sIdx / (strataCount - 1); // 0 (base) .. 1 (cumulus turret tops)
    const h = bottom + (top - bottom) * yn;
    // Broad dense condensation deck in lower-mid strata, eroding into tall sculptural cauliflowers at the top
    const covProfile = coverage * (1.0 - 0.34 * Math.pow(yn, 1.65));
    const opProfile = (tier === 'high' ? 0.34 : 0.48) * (yn < 0.2 ? 0.82 : yn > 0.8 ? 0.65 : 1.0);
    addShell(cN, cM, h, 6 + sIdx, {
      height: h,
      coverage: covProfile,
      opacity: opProfile,
      scale: 2650,
      stretch: 1.05,
      layerNormY: yn,
      turretErode: Math.pow(yn, 1.25) * 0.88,
      plazaClear: 0.28 * (1 - yn * 0.75),
      cirrus: 0,
    });
  }

  /* 4. High Stratospheric Wind-Sheared Cirrus (h = 3,480m) */
  addShell(Math.round(cN * 0.75), Math.round(cM * 0.75), RW.clouds.high.height, 14, {
    height: RW.clouds.high.height,
    coverage: RW.clouds.high.coverage,
    opacity: RW.clouds.high.opacity,
    scale: 4400,
    stretch: 2.4,
    layerNormY: 0.96,
    turretErode: 0,
    plazaClear: 0,
    cirrus: 1,
  });

  /* 5. Camera-Space 3D Cloud Immersion Wisps & Engulfing Veil (for Stage 3 Cloud Penetration!) */
  const wispCount = tier === 'high' ? 220 : 110;
  const wispGeo = new THREE.BufferGeometry();
  const wpArr = new Float32Array(wispCount * 3);
  const wSeed = new Float32Array(wispCount * 2);
  let rnd = 73737;
  const rand = () => {
    rnd = (rnd * 1103515245 + 12345) & 0x7fffffff;
    return rnd / 0x7fffffff;
  };
  for (let i = 0; i < wispCount; i++) {
    wpArr[i * 3] = rand() * 900;
    wpArr[i * 3 + 1] = rand() * 900;
    wpArr[i * 3 + 2] = rand() * 900;
    wSeed[i * 2] = rand();
    wSeed[i * 2 + 1] = rand();
  }
  wispGeo.setAttribute('position', new THREE.BufferAttribute(wpArr, 3));
  wispGeo.setAttribute('aSeed', new THREE.BufferAttribute(wSeed, 2));

  const uImmersion = { value: 0 };
  const wispMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      ...shared,
      uImmersion,
      uPx: { value: 1 },
    },
    vertexShader: /* glsl */ `
      attribute vec2 aSeed;
      uniform vec3 uCam;
      uniform float uTime, uPx, uImmersion;
      varying float vAlpha;
      varying vec2 vSeed;
      varying vec3 vWorld;
      void main() {
        vSeed = aSeed;
        vec3 drift = vec3(uTime * 18.0, uTime * 2.0, uTime * 12.0);
        vec3 w = uCam + mod(position + drift - uCam, 900.0) - 450.0;
        vWorld = w;
        vec4 mv = viewMatrix * vec4(w, 1.0);
        float d = max(-mv.z, 1.0);
        float radialFade = smoothstep(450.0, 140.0, length(w - uCam)) * smoothstep(8.0, 55.0, d);
        vAlpha = radialFade * uImmersion;
        gl_PointSize = clamp((15000.0 * (0.65 + 0.7 * aSeed.x)) / d, 0.0, 340.0) * uPx;
        gl_Position = uImmersion > 0.002 ? projectionMatrix * mv : vec4(2.0, 2.0, 2.0, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      ${NOISE}
      ${COMMON}
      varying float vAlpha;
      varying vec2 vSeed;
      varying vec3 vWorld;
      void main() {
        if (vAlpha < 0.002) discard;
        vec2 uv = gl_PointCoord - 0.5;
        float r = length(uv) * 2.0;
        if (r > 1.0) discard;
        float ang = vSeed.y * 6.2831;
        mat2 rot = mat2(cos(ang), -sin(ang), sin(ang), cos(ang));
        vec2 q = rot * uv * 3.4 + vSeed * 17.0;
        float puff = fbm2(q) * 0.7 + vnoise2(q * 2.6) * 0.3;
        float soft = pow(1.0 - r * r, 1.8) * smoothstep(0.24, 0.72, puff);
        float a = soft * vAlpha * 0.38;
        if (a < 0.002) discard;

        vec3 L = lightDir(vWorld);
        vec3 V = normalize(uCam - vWorld);
        float fwd = pow(max(dot(-V, L), 0.0), 4.0);
        vec3 col = mix(vec3(0.32, 0.38, 0.48), vec3(0.84, 0.80, 0.75), puff) * (uAmbSky * 2.8 + uBHLight * 0.42);
        col += uBHLight * fwd * 0.45;
        gl_FragColor = vec4(col * a, a);
      }
    `,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  const wisps = new THREE.Points(wispGeo, wispMat);
  wisps.frustumCulled = false;
  wisps.renderOrder = 20;
  group.add(wisps);

  // Enclosing soft volumetric fog sphere around camera when flying directly inside dense clouds
  const veilMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    uniforms: { ...shared, uImmersion },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      ${NOISE}
      ${COMMON}
      uniform float uImmersion;
      varying vec3 vDir;
      void main() {
        if (uImmersion < 0.003) discard;
        vec3 d = normalize(vDir);
        vec3 L = normalize(uBHPos - uCam);
        float n = fbm3(d * 3.2 + vec3(uTime * 0.08, uTime * 0.04, -uTime * 0.06));
        float fwd = pow(max(dot(d, L), 0.0), 5.0);
        vec3 mistCol = mix(vec3(0.14, 0.18, 0.25), vec3(0.55, 0.54, 0.52), n) * (uAmbSky * 3.1 + uBHLight * 0.34);
        mistCol += uBHLight * fwd * 0.38;
        float a = clamp(uImmersion * (0.42 + 0.34 * n), 0.0, 0.78);
        gl_FragColor = vec4(mistCol * a, a);
      }
    `,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  const veil = new THREE.Mesh(new THREE.SphereGeometry(28, 24, 16), veilMat);
  veil.frustumCulled = false;
  veil.renderOrder = 21;
  group.add(veil);

  let smoothImmersion = 0;

  return {
    group,
    meshes,
    getImmersion: () => smoothImmersion,
    setPixelRatio(pr: number) {
      wispMat.uniforms.uPx.value = pr;
    },
    update(camPos: THREE.Vector3, time: number, dt: number) {
      const target = sampleCameraCloudDensity(camPos, time);
      smoothImmersion += (target - smoothImmersion) * (1 - Math.exp(-dt * 4.5));
      uImmersion.value = smoothImmersion;
      veil.position.copy(camPos);
      veil.visible = smoothImmersion > 0.003;
      wisps.visible = smoothImmersion > 0.003;
    },
  };
}

export { canalX };
