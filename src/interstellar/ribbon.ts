import * as THREE from 'three';
import { RIBBON_S0, RIBBON_S1, RIBBON_SURFACE, RIBBON_WIDTH, newFrame, ribbonFrame, type Layout } from './path';

/**
 * The strip itself: a dark, faintly gridded surface with a glowing rim and a thin edge wall,
 * so it reads as a structure floating in space. Section markers, the experience timeline and
 * its nodes are painted in the shader from uniforms (no rebuild on relayout).
 */
export function createRibbon() {
  const half = RIBBON_SURFACE / 2;
  const glow = 3.2; // rim glow spills this far outside the edge
  const ds = 2;
  const rows = Math.ceil((RIBBON_S1 - RIBBON_S0) / ds) + 1;
  const xs = [-half - glow, -half, -half + 0.6, -RIBBON_WIDTH / 2, 0, RIBBON_WIDTH / 2, half - 0.6, half, half + glow];
  const cols = xs.length;
  const pos = new Float32Array(rows * cols * 3);
  const st = new Float32Array(rows * cols * 2);
  const idx: number[] = [];
  const f = newFrame();
  const v = new THREE.Vector3();
  for (let r = 0; r < rows; r++) {
    const s = RIBBON_S0 + r * ds;
    ribbonFrame(s, f);
    for (let c = 0; c < cols; c++) {
      v.copy(f.p).addScaledVector(f.b, xs[c]);
      v.toArray(pos, (r * cols + c) * 3);
      st[(r * cols + c) * 2] = s;
      st[(r * cols + c) * 2 + 1] = xs[c];
    }
    if (r > 0) {
      for (let c = 0; c < cols - 1; c++) {
        const a = (r - 1) * cols + c;
        const b = a + 1;
        const d = r * cols + c;
        const e = d + 1;
        idx.push(a, d, b, b, d, e);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('st', new THREE.BufferAttribute(st, 2));
  geo.setIndex(idx);

  const uniforms = {
    uEnd: { value: 800 },
    uHalf: { value: half },
    uContent: { value: RIBBON_WIDTH / 2 },
    uSections: { value: new Array(8).fill(-1e4) as number[] },
    uTimeline: { value: new THREE.Vector3(-1e4, -1e4, 0) },
    uNodes: { value: [-1e4, -1e4, -1e4, -1e4] as number[] },
    uCamS: { value: 0 },
    uWarm: { value: 0 },
    uTime: { value: 0 },
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: true,
    side: THREE.DoubleSide,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: /* glsl */ `
      attribute vec2 st;
      varying vec2 vST;
      varying float vDist;
      void main() {
        vST = st;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vDist = -mv.z;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uEnd, uHalf, uContent, uCamS, uWarm, uTime;
      uniform float uSections[8];
      uniform vec3 uTimeline;
      uniform float uNodes[4];
      varying vec2 vST;
      varying float vDist;

      float line(float d, float w) {
        float fw = max(fwidth(d), 1e-4);
        return 1.0 - smoothstep(w, w + fw * 1.5, abs(d));
      }

      void main() {
        float s = vST.x;
        float x = vST.y;
        float ax = abs(x);
        vec3 amber = vec3(1.0, 0.62, 0.30);
        vec3 pale = vec3(1.0, 0.86, 0.66);

        // the strip starts just behind the departure point and ends past the arrival
        float startFade = smoothstep(${(RIBBON_S0 + 30).toFixed(1)}, -20.0, s);
        float endCut = 1.0 - smoothstep(uEnd, uEnd + 0.6, s);
        float far = 1.0 - smoothstep(1100.0, 1700.0, vDist);
        float vis = startFade * endCut * far;
        if (vis < 0.002) discard;

        float inside = 1.0 - smoothstep(uHalf - 0.02, uHalf + 0.02, ax);
        // surface: near-black with a whisper of dust-brown, warming toward Gargantua
        float t = clamp(s / max(uEnd, 1.0), 0.0, 1.0);
        vec3 base = mix(vec3(0.020, 0.018, 0.017), vec3(0.034, 0.024, 0.017), t * t) * (1.0 + uWarm * 0.6);
        // faint grid: transverse every 8 units, lanes at the content edges
        float grid = line(fract(s / 8.0 + 0.5) - 0.5, 0.012) * 0.05 * (1.0 - smoothstep(60.0, 420.0, vDist));
        float lanes = line(ax - uContent, 0.03) * 0.22;
        // section thresholds: an amber bar across the strip with brighter ticks at the edges
        float marks = 0.0;
        for (int i = 0; i < 8; i++) {
          float d = s - uSections[i];
          marks += line(d, 0.06) * (0.18 + 0.55 * smoothstep(uContent - 1.5, uContent, ax));
          marks += line(d - 1.2, 0.03) * 0.08;
        }
        // experience timeline: a luminous line with a soft glow and burning nodes
        float inTL = step(uTimeline.x, s) * step(s, uTimeline.y);
        float tlEdge = smoothstep(uTimeline.x, uTimeline.x + 6.0, s) * (1.0 - smoothstep(uTimeline.y - 6.0, uTimeline.y, s));
        float dx = x - uTimeline.z;
        float tl = inTL * tlEdge * (line(dx, 0.05) * 0.9 + exp(-dx * dx * 0.9) * 0.25);
        float nodes = 0.0;
        for (int i = 0; i < 4; i++) {
          float r = length(vec2(s - uNodes[i], dx));
          nodes += exp(-r * r * 2.2) * 1.4 + line(r - 1.6, 0.03) * 0.6;
        }

        vec3 col = base + amber * (grid + lanes * 0.6 + marks) + pale * tl + mix(amber, pale, 0.5) * nodes;
        float alpha = inside * 0.95;

        // rim: a hot thin edge line, a soft inner glow and a halo spilling into space
        float edge = ax - uHalf;
        float rimLine = line(edge, 0.05);
        float innerGlow = inside * exp(-max(-edge, 0.0) * 1.6) * 0.28;
        float halo = (1.0 - inside) * exp(-max(edge, 0.0) * 1.35) * 0.55;
        float pulse = 0.85 + 0.15 * sin(s * 0.05 - uTime * 0.8);
        vec3 rim = mix(amber, pale, 0.35) * (rimLine * 1.35 + innerGlow + halo * pulse);
        // the end of the strip: a bright threshold
        float cap = line(s - (uEnd - 0.4), 0.08) * inside * 1.4;
        col += rim + pale * cap;
        col *= vis;
        gl_FragColor = vec4(col, alpha * vis);
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;

  // thin edge walls hanging below the rim — the strip has thickness
  const wallGeo = new THREE.BufferGeometry();
  {
    const wp: number[] = [];
    const ws: number[] = [];
    const wi: number[] = [];
    const depth = 0.9;
    let vi = 0;
    for (const side of [-1, 1]) {
      for (let r = 0; r < rows; r++) {
        const s = RIBBON_S0 + r * ds;
        ribbonFrame(s, f);
        const top = f.p.clone().addScaledVector(f.b, side * half);
        const bot = top.clone().addScaledVector(f.n, -depth);
        wp.push(top.x, top.y, top.z, bot.x, bot.y, bot.z);
        ws.push(s, 0, s, 1);
        if (r > 0) wi.push(vi - 2, vi, vi - 1, vi - 1, vi, vi + 1);
        vi += 2;
      }
    }
    wallGeo.setAttribute('position', new THREE.Float32BufferAttribute(wp, 3));
    wallGeo.setAttribute('st', new THREE.Float32BufferAttribute(ws, 2));
    wallGeo.setIndex(wi);
  }
  const wallMat = new THREE.ShaderMaterial({
    uniforms: { uEnd: uniforms.uEnd },
    side: THREE.DoubleSide,
    transparent: true,
    vertexShader: /* glsl */ `
      attribute vec2 st;
      varying vec2 vST;
      void main() { vST = st; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,
    fragmentShader: /* glsl */ `
      uniform float uEnd;
      varying vec2 vST;
      void main() {
        if (vST.x > uEnd || vST.x < ${(RIBBON_S0 + 30).toFixed(1)}) discard;
        float lit = exp(-vST.y * 5.0);
        gl_FragColor = vec4(vec3(0.045, 0.034, 0.026) + vec3(1.0, 0.6, 0.3) * lit * 0.35, 1.0);
      }
    `,
  });
  const walls = new THREE.Mesh(wallGeo, wallMat);
  walls.frustumCulled = false;

  const group = new THREE.Group();
  group.add(mesh, walls);

  return {
    group,
    uniforms,
    setLayout(layout: Layout) {
      uniforms.uEnd.value = layout.end;
      const secs = layout.marks.sections.slice(0, 8);
      while (secs.length < 8) secs.push(-1e4);
      uniforms.uSections.value = secs;
      uniforms.uTimeline.value.set(layout.marks.timeline[0], layout.marks.timeline[1], layout.marks.timelineX);
      const nodes = layout.marks.nodes.slice(0, 4);
      while (nodes.length < 4) nodes.push(-1e4);
      uniforms.uNodes.value = nodes;
    },
    update(time: number, warm: number, reduced: boolean) {
      uniforms.uTime.value = reduced ? 0 : time;
      uniforms.uWarm.value = warm;
    },
  };
}
