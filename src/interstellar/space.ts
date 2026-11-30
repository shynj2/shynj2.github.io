import * as THREE from 'three';
import { CONFIG, type Tier } from './config';
import { RIBBON_S0, newFrame, ribbonFrame } from './path';

export const NOISE_GLSL = /* glsl */ `
  float hash13(vec3 p3) {
    p3 = fract(p3 * 0.1031);
    p3 += dot(p3, p3.zyx + 31.32);
    return fract((p3.x + p3.y) * p3.z);
  }
  float vnoise(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(hash13(i), hash13(i + vec3(1,0,0)), f.x), mix(hash13(i + vec3(0,1,0)), hash13(i + vec3(1,1,0)), f.x), f.y),
      mix(mix(hash13(i + vec3(0,0,1)), hash13(i + vec3(1,0,1)), f.x), mix(hash13(i + vec3(0,1,1)), hash13(i + vec3(1,1,1)), f.x), f.y),
      f.z);
  }
  float fbm(vec3 p) {
    float s = 0.0, a = 0.5;
    for (int i = 0; i < 5; i++) { s += a * vnoise(p); p = p * 2.03 + 17.1; a *= 0.5; }
    return s;
  }
  float fbm3(vec3 p) {
    float s = 0.0, a = 0.5;
    for (int i = 0; i < 3; i++) { s += a * vnoise(p); p = p * 2.07 + 11.3; a *= 0.5; }
    return s;
  }
`;

/* ───────────────────────── Stars: instanced streak quads ───────────────────────── */

export function createStars(tier: Tier) {
  const total = CONFIG.stars.count[tier];
  const layers = [
    { share: 0.34, size: 1.25 }, // near — a tube around the ribbon: streams past, streaks the most
    { share: 0.33, size: 1.0 }, // mid shell
    { share: 0.33, size: 0.85 }, // far shell — barely moves
  ];
  const pos: number[] = [];
  const col: number[] = [];
  const meta: number[] = []; // size, phase, twinkle speed, layer
  const tmp = new THREE.Vector3();
  const fr = newFrame();
  const centre = new THREE.Vector3();
  ribbonFrame(700, fr);
  centre.copy(fr.p);
  const [tubeMin, tubeMax] = CONFIG.stars.tube;

  const palette = [
    [0.78, 0.86, 1.0],
    [0.9, 0.94, 1.0],
    [1.0, 1.0, 1.0],
    [1.0, 0.92, 0.8],
    [1.0, 0.8, 0.6],
    [0.7, 0.8, 1.0],
  ];

  layers.forEach((L, li) => {
    const n = Math.floor(total * L.share);
    for (let i = 0; i < n; i++) {
      if (li === 0) {
        // anywhere along the strip (and beyond, toward Gargantua), at a radius from its centre line
        const s = RIBBON_S0 + Math.random() * (2000 - RIBBON_S0);
        ribbonFrame(s, fr);
        const a = Math.random() * Math.PI * 2;
        const r = tubeMin + Math.pow(Math.random(), 0.8) * (tubeMax - tubeMin);
        tmp.copy(fr.p).addScaledVector(fr.b, Math.cos(a) * r).addScaledVector(fr.n, Math.sin(a) * r);
      } else {
        tmp.set(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1);
        if (tmp.lengthSq() > 1 || tmp.lengthSq() < 0.01) {
          i--;
          continue;
        }
        tmp.normalize();
        const r = li === 1 ? 300 + Math.random() * 800 : 1200 + Math.random() * 1500;
        tmp.multiplyScalar(r).add(centre);
      }
      pos.push(tmp.x, tmp.y, tmp.z);
      const p = palette[(Math.random() * palette.length) | 0];
      const warm = Math.random() < 0.08;
      const b = 0.45 + Math.pow(Math.random(), 3.0) * 1.4;
      col.push(p[0] * b, (warm ? p[1] * 0.85 : p[1]) * b, (warm ? p[2] * 0.7 : p[2]) * b);
      const sz = L.size * (0.6 + Math.pow(Math.random(), 6.0) * 2.6);
      meta.push(sz, Math.random() * 6.283, 0.6 + Math.random() * 2.4, li);
    }
  });

  const count = pos.length / 3;
  const quad = new THREE.InstancedBufferGeometry();
  // corner.x: 0 = head, 1 = tail; corner.y: side -1..1
  quad.setAttribute(
    'corner',
    new THREE.Float32BufferAttribute([0, -1, 1, -1, 1, 1, 0, -1, 1, 1, 0, 1].map((v) => v), 2),
  );
  // three needs a 'position' attribute for draw counts; reuse corners in xy
  quad.setAttribute('position', new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, -1, 0, 1, 1, 0, 0, 1, 0], 3));
  quad.setAttribute('aPos', new THREE.InstancedBufferAttribute(new Float32Array(pos), 3));
  quad.setAttribute('aCol', new THREE.InstancedBufferAttribute(new Float32Array(col), 3));
  quad.setAttribute('aMeta', new THREE.InstancedBufferAttribute(new Float32Array(meta), 4));
  quad.instanceCount = count;

  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uVel: { value: new THREE.Vector3() },
      uTime: { value: 0 },
      uRes: { value: new THREE.Vector2(1, 1) },
      uDpr: { value: 1 },
      uMaxStreak: { value: CONFIG.stars.maxStreakPx },
      uTwinkle: { value: CONFIG.stars.twinkle },
      uBright: { value: CONFIG.stars.brightness },
      uBHDepth: { value: 1e9 },
      uSplit: { value: 1 },
    },
    vertexShader: /* glsl */ `
      attribute vec2 corner;
      attribute vec3 aPos;
      attribute vec3 aCol;
      attribute vec4 aMeta;
      uniform vec3 uVel;
      uniform float uTime, uDpr, uMaxStreak, uTwinkle;
      uniform vec2 uRes;
      uniform float uBHDepth, uSplit;
      varying vec3 vCol;
      varying vec2 vLocal;
      varying float vLen, vW;
      void main() {
        vec4 c0 = projectionMatrix * viewMatrix * vec4(aPos, 1.0);
        vec4 c1 = projectionMatrix * viewMatrix * vec4(aPos + uVel, 1.0);
        if (c0.w <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
        // split at Gargantua's depth: the lensed pass draws only stars beyond it (uSplit = 1),
        // the foreground pass only stars in front of it (uSplit = -1) — those must not be lensed
        if ((c0.w - uBHDepth) * uSplit < 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
        vec2 s0 = c0.xy / c0.w * 0.5 * uRes;
        vec2 s1 = c1.w > 0.0 ? c1.xy / c1.w * 0.5 * uRes : s0;
        vec2 d = s1 - s0;
        float len = length(d);
        float maxL = uMaxStreak * uDpr;
        if (len > maxL) { d *= maxL / len; len = maxL; }
        vec2 along = len > 0.001 ? d / len : vec2(1.0, 0.0);
        vec2 perp = vec2(-along.y, along.x);
        float dist = c0.w;
        float size = aMeta.x * uDpr * clamp(260.0 / dist, 0.85, 2.4) + 0.6 * uDpr;
        float w = size;
        // extend the quad by the radius at both ends
        float x = mix(-w, len + w, corner.x);
        vec2 p = s0 + along * x + perp * corner.y * w;
        gl_Position = vec4(p / (0.5 * uRes) * c0.w, c0.z, c0.w);
        float tw = 1.0 - uTwinkle * 0.5 * (1.0 + sin(uTime * aMeta.z + aMeta.y)) * step(1.5, aMeta.w);
        float fadeNear = smoothstep(4.0, 30.0, dist);
        // conserve energy when streaking
        float energy = 1.0 / (1.0 + len / (w * 1.6));
        vCol = aCol * tw * fadeNear * mix(1.0, energy, 0.85);
        vLocal = vec2(x, corner.y * w);
        vLen = len;
        vW = w;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uBright;
      varying vec3 vCol;
      varying vec2 vLocal;
      varying float vLen, vW;
      void main() {
        // distance to segment [0, len] along x
        float cx = clamp(vLocal.x, 0.0, vLen);
        float d = length(vec2(vLocal.x - cx, vLocal.y)) / vW;
        float core = exp(-d * d * 5.5);
        float halo = exp(-d * 2.6) * 0.18;
        float tail = vLen > 0.0 ? mix(1.0, 0.35, clamp(cx / max(vLen, 1.0), 0.0, 1.0)) : 1.0;
        gl_FragColor = vec4(vCol * (core + halo) * tail * uBright, 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(quad, material);
  mesh.frustumCulled = false;
  // foreground twin: same geometry and (shared) uniforms, but only stars nearer than Gargantua,
  // depth-tested so the ribbon hides the ones beneath it
  const nearUniforms = { ...material.uniforms, uSplit: { value: -1 } };
  const nearMaterial = new THREE.ShaderMaterial({
    uniforms: nearUniforms,
    vertexShader: material.vertexShader,
    fragmentShader: material.fragmentShader,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
  });
  const nearMesh = new THREE.Mesh(quad, nearMaterial);
  nearMesh.frustumCulled = false;
  nearMesh.renderOrder = 2;
  return { mesh, nearMesh, material, count };
}

/* ───────────────── Sky sphere: Milky Way band, nebulae, galaxies, micro-stars ───────────────── */

export function createSky() {
  const geo = new THREE.SphereGeometry(4000, 48, 32);
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    uniforms: {
      uMilky: { value: CONFIG.sky.milkyWay },
      uNebula: { value: CONFIG.sky.nebula },
      uGal: { value: CONFIG.sky.galaxies },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = p.xyww;
      }
    `,
    fragmentShader: /* glsl */ `
      ${NOISE_GLSL}
      uniform float uMilky, uNebula, uGal, uTime;
      varying vec3 vDir;

      vec3 galaxy(vec3 d, vec3 c, vec3 major, float size, float flat_, vec3 tint) {
        float cd = dot(d, c);
        if (cd < 0.995) return vec3(0.0);
        vec3 t = d - c * cd;
        vec3 minor = normalize(cross(c, major));
        float x = dot(t, major) / size;
        float y = dot(t, minor) / (size * flat_);
        float r = length(vec2(x, y));
        float core = exp(-r * r * 9.0);
        float disk = exp(-r * 2.6);
        float ang = atan(y, x);
        float arms = 0.65 + 0.35 * sin(ang * 2.0 - log(r + 0.03) * 4.0);
        return tint * (core * 1.4 + disk * arms * 0.35);
      }

      void main() {
        vec3 d = normalize(vDir);
        vec3 col = vec3(0.0);

        // Milky Way band around a tilted great circle
        vec3 N = normalize(vec3(0.32, 0.88, 0.34));
        float lat = dot(d, N);
        float band = exp(-lat * lat * 22.0);
        float wide = exp(-lat * lat * 5.0);
        float n1 = fbm(d * 3.2);
        float n2 = fbm(d * 9.0 + 4.0);
        float lanes = smoothstep(0.42, 0.72, fbm(d * 6.5 + 9.0)) * exp(-lat * lat * 60.0);
        float mw = band * (0.35 + 0.9 * n1 * n1) * (1.0 - 0.85 * lanes) + wide * 0.06 * n2;
        vec3 mwCol = mix(vec3(0.62, 0.7, 0.9), vec3(0.95, 0.78, 0.6), smoothstep(0.3, 0.75, n1));
        col += mwCol * mw * 0.11 * uMilky;

        // granular star clouds inside the band
        float grains = pow(vnoise(d * 220.0), 14.0) * band;
        col += vec3(0.9, 0.92, 1.0) * grains * 0.6 * uMilky;

        // volumetric-looking nebulae (dust-brown + cold blue), very faint
        float neb = fbm(d * 1.6 + vec3(2.0, 0.0, 5.0));
        float nebMask = smoothstep(0.52, 0.8, neb);
        vec3 nebCol = mix(vec3(0.36, 0.22, 0.14), vec3(0.18, 0.26, 0.42), fbm3(d * 2.4 + 7.0));
        col += nebCol * nebMask * (0.35 + 0.65 * fbm3(d * 7.0)) * 0.12 * uNebula;

        // micro-stars: dense procedural dust of distant suns
        vec3 cell = floor(d * 520.0);
        float h = hash13(cell);
        if (h > 0.985) {
          vec3 cp = (cell + 0.5 + (vec3(hash13(cell + 1.3), hash13(cell + 2.7), hash13(cell + 5.1)) - 0.5) * 0.6) / 520.0;
          float dd = length(d - normalize(cp)) * 520.0;
          float s = exp(-dd * dd * 7.0) * (h - 0.985) * 60.0;
          col += mix(vec3(0.75, 0.82, 1.0), vec3(1.0, 0.85, 0.7), hash13(cell + 9.0)) * s * 0.45;
        }

        // a few distant galaxies
        col += galaxy(d, normalize(vec3(-0.55, 0.32, -0.77)), normalize(vec3(0.8, 0.5, -0.2)), 0.012, 0.38, vec3(0.95, 0.85, 0.75)) * uGal * 0.55;
        col += galaxy(d, normalize(vec3(0.62, -0.18, -0.76)), normalize(vec3(0.2, 0.9, 0.3)), 0.008, 0.62, vec3(0.75, 0.85, 1.0)) * uGal * 0.45;
        col += galaxy(d, normalize(vec3(-0.2, 0.62, 0.76)), normalize(vec3(0.9, 0.1, 0.4)), 0.016, 0.3, vec3(1.0, 0.88, 0.76)) * uGal * 0.4;
        col += galaxy(d, normalize(vec3(0.85, 0.35, 0.39)), normalize(vec3(0.1, 0.4, 0.9)), 0.006, 0.8, vec3(0.85, 0.9, 1.0)) * uGal * 0.5;
        col += galaxy(d, normalize(vec3(-0.9, -0.3, 0.3)), normalize(vec3(0.3, 0.95, 0.1)), 0.01, 0.45, vec3(1.0, 0.9, 0.8)) * uGal * 0.35;

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return { mesh, material };
}

/* ───────────────────────── Foreground dust motes ───────────────────────── */

export function createDust(tier: Tier, curve: THREE.Curve<THREE.Vector3>) {
  const n = CONFIG.quality.dust[tier];
  const pos = new Float32Array(n * 3);
  const seed = new Float32Array(n);
  const p = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    curve.getPointAt(Math.random(), p);
    pos[i * 3] = p.x + (Math.random() - 0.5) * 90;
    pos[i * 3 + 1] = p.y + (Math.random() - 0.5) * 60;
    pos[i * 3 + 2] = p.z + (Math.random() - 0.5) * 90;
    seed[i] = Math.random();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uDpr: { value: 1 }, uHeat: { value: 0 } },
    vertexShader: /* glsl */ `
      attribute float seed;
      uniform float uTime, uDpr;
      varying float vA;
      varying float vSeed;
      void main() {
        vec3 p = position + vec3(sin(uTime * 0.1 + seed * 40.0), cos(uTime * 0.13 + seed * 20.0), 0.0) * 1.5;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        float d = -mv.z;
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp((14.0 + seed * 18.0) / d, 0.0, 6.0) * uDpr * 2.0;
        vA = smoothstep(1.5, 8.0, d) * (1.0 - smoothstep(70.0, 120.0, d));
        vSeed = seed;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uHeat;
      varying float vA;
      varying float vSeed;
      void main() {
        float r = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.0, r) * vA;
        vec3 c = mix(vec3(0.55, 0.43, 0.33), vec3(1.0, 0.7, 0.42), uHeat * vSeed);
        gl_FragColor = vec4(c * a * 0.35, 1.0);
      }
    `,
  });
  const points = new THREE.Points(geo, material);
  points.frustumCulled = false;
  return { points, material };
}
