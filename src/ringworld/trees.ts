import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RW, type Tier } from './config';
import { COMMON, NOISE, type Shared } from './glsl';
import { W, heightAt, ringPos, ringQuat } from './ringmath';

/**
 * Monumental Ringworld flora: tens of thousands of instanced multi-tiered alien trees —
 * layered canopy broadleaves, tiered alpine conifers, and colossal flat-topped savanna giants —
 * rendered with PBR foliage roughness, self-occlusion, bark fissures, and backlit subsurface scatter.
 */

type Kind = 'broad' | 'spire' | 'umbrella';

function treeGeometry(kind: Kind) {
  const parts: THREE.BufferGeometry[] = [];
  const tag = (g: THREE.BufferGeometry, part: number, centre?: THREE.Vector3) => {
    const ng = g.index ? g.toNonIndexed() : g;
    const n = ng.getAttribute('position').count;
    ng.setAttribute('aPart', new THREE.Float32BufferAttribute(new Array(n).fill(part), 1));
    if (centre) {
      const pos = ng.getAttribute('position');
      const nor = ng.getAttribute('normal');
      const v = new THREE.Vector3();
      for (let i = 0; i < n; i++) {
        v.fromBufferAttribute(pos, i).sub(centre).normalize();
        nor.setXYZ(i, v.x, v.y, v.z);
      }
    }
    ng.deleteAttribute('uv');
    parts.push(ng);
  };

  if (kind === 'broad') {
    tag(new THREE.CylinderGeometry(0.032, 0.068, 0.42, 5).translate(0, 0.21, 0), 0);
    const c1 = new THREE.Vector3(0, 0.64, 0);
    tag(new THREE.IcosahedronGeometry(0.42, 1).scale(1.05, 0.78, 1.05).translate(c1.x, c1.y, c1.z), 1, c1);
    const c2 = new THREE.Vector3(0.22, 0.48, 0.12);
    tag(new THREE.IcosahedronGeometry(0.27, 1).scale(1.0, 0.82, 1.0).translate(c2.x, c2.y, c2.z), 1, c2);
    const c3 = new THREE.Vector3(-0.19, 0.52, -0.14);
    tag(new THREE.IcosahedronGeometry(0.25, 1).scale(1.0, 0.8, 1.0).translate(c3.x, c3.y, c3.z), 1, c3);
  } else if (kind === 'spire') {
    tag(new THREE.CylinderGeometry(0.024, 0.052, 0.28, 5).translate(0, 0.14, 0), 0);
    // Multi-tiered conifer boughs instead of a single melted cone
    tag(new THREE.ConeGeometry(0.26, 0.38, 7, 1).translate(0, 0.38, 0), 1, new THREE.Vector3(0, 0.30, 0));
    tag(new THREE.ConeGeometry(0.20, 0.36, 7, 1).translate(0, 0.60, 0), 1, new THREE.Vector3(0, 0.52, 0));
    tag(new THREE.ConeGeometry(0.13, 0.34, 6, 1).translate(0, 0.82, 0), 1, new THREE.Vector3(0, 0.74, 0));
  } else {
    tag(new THREE.CylinderGeometry(0.028, 0.075, 0.86, 6).translate(0, 0.43, 0), 0);
    const c = new THREE.Vector3(0, 0.82, 0);
    tag(new THREE.CylinderGeometry(0.52, 0.32, 0.14, 9).translate(0, 0.84, 0), 1, c);
    tag(new THREE.CylinderGeometry(0.34, 0.18, 0.10, 8).translate(0, 0.95, 0), 1, c);
  }
  return mergeGeometries(parts)!;
}

export function createTrees(
  shared: Shared,
  tier: Tier,
  sampleBiome: (s: number, x: number) => { forest: number; fields: number },
  sampleZone: (s: number, x: number) => { city: number; sea: number; clear: number; mountain: number },
) {
  const total = RW.trees.count[tier];
  const [s0, s1] = RW.trees.arc;
  const kinds: { kind: Kind; share: number; h: [number, number]; w: number }[] = [
    { kind: 'broad', share: 0.56, h: [22, 52], w: 0.78 },
    { kind: 'spire', share: 0.35, h: [30, 74], w: 0.56 },
    { kind: 'umbrella', share: 0.09, h: [42, 92], w: 0.82 },
  ];

  const material = new THREE.ShaderMaterial({
    uniforms: { ...shared, uWind: { value: RW.trees.wind } },
    vertexShader: /* glsl */ `
      attribute float aPart;
      uniform float uTime, uWind;
      varying vec3 vW;
      varying vec3 vN;
      varying vec3 vTint;
      varying float vPart;
      varying float vY;
      void main() {
        mat4 m = modelMatrix * instanceMatrix;
        vec3 pos = position;
        vec3 base = (m * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        float ph = dot(base, vec3(0.013, 0.017, 0.011));
        float gust = 0.6 + 0.4 * sin(uTime * 0.21 + base.z * 0.0009);
        float sway = (sin(uTime * 1.15 + ph) + 0.45 * sin(uTime * 2.7 + ph * 1.7)) * 0.032 * pos.y * pos.y * uWind * gust;
        pos.x += sway;
        pos.z += sway * 0.55;
        vec4 wp = m * vec4(pos, 1.0);
        vW = wp.xyz;
        vN = normalize(mat3(m) * normal);
        vTint = vec3(1.0);
        #ifdef USE_INSTANCING_COLOR
          vTint = instanceColor;
        #endif
        vPart = aPart;
        vY = position.y;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      ${NOISE}
      ${COMMON}
      varying vec3 vW;
      varying vec3 vN;
      varying vec3 vTint;
      varying float vPart;
      varying float vY;
      void main() {
        vec3 n = normalize(vN);
        vec3 L = lightDir(vW);
        vec3 V = normalize(uCam - vW);
        vec4 gDet = texture2D(uGroundTex, vec2(vW.x + vW.z, vW.y) * 0.08);
        float leaf = gDet.g * 0.65 + vnoise(vW * 1.4) * 0.35;
        vec3 bark = vec3(0.044, 0.032, 0.023) * (0.7 + 0.6 * gDet.r);
        vec3 alb = vPart > 0.5 ? vTint * (0.58 + 0.68 * leaf) : bark;
        float ao = vPart > 0.5 ? mix(0.38, 1.0, smoothstep(0.28, 0.95, vY)) * (0.7 + 0.3 * gDet.a) : 0.65;
        float rough = vPart > 0.5 ? mix(0.76, 0.92, gDet.b) : 0.94;
        vec3 col = shadePBR(alb, n, vW, rough, 0.0, ao);
        // Subsurface leaf translucency when backlit by Gargantua
        float sh = wallShadow(vW, L) * cloudShadow(vW, L);
        col += vTint * uBHLight * pow(max(dot(-V, L), 0.0), 3.6) * 0.34 * sh * vPart;
        col = applyHaze(col, vW);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const meshes: THREE.InstancedMesh[] = [];
  let rnd = 98765;
  const rand = () => {
    rnd = (rnd * 1103515245 + 12345) & 0x7fffffff;
    return rnd / 0x7fffffff;
  };
  const m4 = new THREE.Matrix4();
  const p = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const qy = new THREE.Quaternion();
  const sc = new THREE.Vector3();
  const col = new THREE.Color();
  const palette = [
    [0.058, 0.185, 0.052], // lush emerald broadleaf
    [0.042, 0.148, 0.062], // deep forest pine
    [0.088, 0.205, 0.054], // sunlit spring canopy
    [0.036, 0.152, 0.095], // jade-cypress alien bough
    [0.105, 0.178, 0.048], // warm olive-moss crown
    [0.175, 0.112, 0.032], // occasional golden-amber accent tree (<5%)
  ];
  let placed = 0;
  for (const k of kinds) {
    const target = Math.round(total * k.share);
    const mesh = new THREE.InstancedMesh(treeGeometry(k.kind), material, target);
    let n = 0;
    let tries = 0;
    while (n < target && tries < target * 60) {
      tries++;
      const s = s0 + rand() * (s1 - s0);
      const x = (rand() * 2 - 1) * W * 0.96;
      const b = sampleBiome(s, x);
      const z = sampleZone(s, x);
      const meadowTree = 0.068 * (1 - b.fields * 0.7) * (1 - z.city) * (1 - z.sea) * (1 - z.clear);
      const pr = Math.pow(b.forest, 1.12) + meadowTree + (k.kind === 'spire' ? z.mountain * 0.36 * (1 - z.sea) : 0);
      if (rand() > pr) continue;
      if (z.sea > 0.08 || z.clear > 0.45 || z.city > 0.45) continue;
      const H = k.h[0] + Math.pow(rand(), 1.6) * (k.h[1] - k.h[0]);
      const g = heightAt(s, x);
      if (g > 980) continue;
      ringPos(s, x, g - 0.8, p);
      ringQuat(s, q);
      qy.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * Math.PI * 2);
      q.multiply(qy);
      const wv = H * k.w * (0.8 + rand() * 0.4);
      sc.set(wv, H, wv);
      mesh.setMatrixAt(n, m4.compose(p, q, sc));
      const c = palette[Math.floor(Math.pow(rand(), 1.45) * (palette.length - (rand() < 0.95 ? 1 : 0)))];
      const v = 0.78 + rand() * 0.44;
      col.setRGB(c[0] * v, c[1] * v, c[2] * v);
      mesh.setColorAt(n, col);
      n++;
    }
    mesh.count = n;
    mesh.frustumCulled = false;
    placed += n;
    meshes.push(mesh);
  }
  const group = new THREE.Group();
  meshes.forEach((m) => group.add(m));
  return { group, count: placed };
}
