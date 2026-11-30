import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RW, type Tier } from './config';
import { COMMON, NOISE, type Shared } from './glsl';
import { glowSprite, makeArch } from './materials';
import { createClouds } from './clouds';
import { CIRC, R, W, bakeZoneTexture, canalX, heightAt, railX, ringPos, ringQuat, stationClear, zoneAt } from './ringmath';

/**
 * The Ringworld megastructure:
 *  - Adaptively tessellated inner surface with full PBR geological rock, scree, snow, canopy, and water
 *  - 2.35 km monolithic rim walls with structural buttresses, hanging gardens, spillways & crown towers
 *  - Colossal meridian pylons & far-arch megastructure silhouettes communicating extreme scale
 *  - Multi-layer volumetric & atmospheric cloud decks (expanded further in clouds.ts)
 */
export function createRing(shared: Shared, tier: Tier) {
  const group = new THREE.Group();
  const zone = bakeZoneTexture();

  /* ───────── 1. Adaptive high-detail surface mesh ───────── */
  const [N, M] = RW.ring.segments[tier];
  const pos = new Float32Array((N + 1) * (M + 1) * 3);
  const ring = new Float32Array((N + 1) * (M + 1) * 2);
  const p = new THREE.Vector3();

  // Concentrate vertex density 4.5x along the explored continental arc (s ≈ -10000 .. +15000)
  const sCenter = 2800;
  for (let i = 0; i <= N; i++) {
    const tau = i / N - 0.5; // [-0.5, 0.5]
    const sgn = tau < 0 ? -1 : 1;
    const ab = Math.abs(tau) * 2; // [0, 1]
    const warped = sgn * 0.5 * (0.21 * ab + 0.79 * Math.pow(ab, 2.25));
    const s = sCenter + warped * CIRC;

    for (let j = 0; j <= M; j++) {
      const u = j / M * 2 - 1; // [-1, 1]
      // Slightly denser rows in the mountain flanks near ±W while keeping crisp valley spacing
      const xNorm = 0.84 * u + 0.16 * u * u * u;
      const x = xNorm * W;
      const k = i * (M + 1) + j;
      const h = heightAt(s, x);
      ringPos(s, x, h, p);
      pos[k * 3] = p.x;
      pos[k * 3 + 1] = p.y;
      pos[k * 3 + 2] = p.z;
      ring[k * 2] = s;
      ring[k * 2 + 1] = x;
    }
  }

  const idx = new Uint32Array(N * M * 6);
  let ptr = 0;
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < M; j++) {
      const a = i * (M + 1) + j;
      const b = a + M + 1;
      idx[ptr++] = a;
      idx[ptr++] = a + 1;
      idx[ptr++] = b;
      idx[ptr++] = b;
      idx[ptr++] = a + 1;
      idx[ptr++] = b + 1;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aRing', new THREE.BufferAttribute(ring, 2));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.computeVertexNormals();
  {
    // Verify inward-facing normals toward the ring axis at s = sCenter
    const nAttr = geo.getAttribute('normal');
    const midI = Math.floor(N / 2);
    const midJ = Math.floor(M / 2);
    const k = midI * (M + 1) + midJ;
    const upTest = new THREE.Vector3(0, Math.cos(sCenter / R), -Math.sin(sCenter / R));
    const nTest = new THREE.Vector3(nAttr.getX(k), nAttr.getY(k), nAttr.getZ(k));
    if (nTest.dot(upTest) < 0) {
      const arr = geo.getIndex()!.array as Uint32Array;
      for (let q = 0; q < arr.length; q += 3) {
        const tmp = arr[q + 1];
        arr[q + 1] = arr[q + 2];
        arr[q + 2] = tmp;
      }
      geo.computeVertexNormals();
    }
  }
  geo.computeBoundingSphere();

  const surfaceMat = new THREE.ShaderMaterial({
    uniforms: {
      ...shared,
      uZone: { value: zone.tex },
      uBio: { value: zone.bioTex },
      uCirc: { value: CIRC },
    },
    vertexShader: /* glsl */ `
      attribute vec2 aRing;
      varying vec3 vW;
      varying vec3 vN;
      varying vec2 vRing;
      varying vec2 vZuv;
      uniform float uCirc, uW;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vW = wp.xyz;
        vN = normalize(mat3(modelMatrix) * normal);
        vRing = aRing;
        vZuv = vec2(aRing.x / uCirc, (aRing.y / uW + 1.0) * 0.5);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      ${NOISE}
      ${COMMON}
      uniform sampler2D uZone, uBio;
      varying vec3 vW;
      varying vec3 vN;
      varying vec2 vRing;
      varying vec2 vZuv;

      float lineAA(float d, float w, float fw) {
        return (1.0 - smoothstep(w, w + fw * 1.5, d)) * min(1.0, w / max(fw, 1e-3) * 2.0);
      }

      vec3 waterCol(vec3 up, vec3 p, float roughWave, float depthFactor) {
        vec3 V = normalize(uCam - p);
        vec3 L = lightDir(p);
        vec2 sx = vec2(rS(p), p.x);
        // Multi-scale capillary & swell wave normals
        vec2 w1 = vec2(vnoise2(sx / 18.0 + vec2(uTime * 0.16, uTime * 0.05)), vnoise2(sx / 18.0 - vec2(uTime * 0.12, -uTime * 0.08) + 7.3)) - 0.5;
        vec2 w2 = vec2(vnoise2(sx / 4.2 - uTime * 0.25 + 3.1), vnoise2(sx / 4.2 + uTime * 0.22 + 13.7)) - 0.5;
        float distFade = 1.0 - smoothstep(400.0, 9000.0, distance(p, uCam));
        vec2 wn = (w1 * 0.7 + w2 * 0.3 * distFade) * roughWave;
        vec3 nn = normalize(up + vec3(wn.x, 0.0, wn.y));

        vec3 rf = reflect(-V, nn);
        float NdotV = max(dot(V, nn), 0.0);
        float fres = 0.022 + 0.978 * pow(1.0 - NdotV, 5.0);
        float sh = wallShadow(p, L) * cloudShadow(p, L);
        // Crisp solar/disk glitter + broad forward sheen
        float spSharp = pow(max(dot(rf, L), 0.0), 420.0) * sh * 22.0;
        float spBroad = pow(max(dot(rf, L), 0.0), 36.0) * sh * 0.85;
        vec3 skyR = mix(uHorizon * 0.65, atmoSky(rf), uAtmo);

        // Shallow turquoise-jade shelf transitioning to deep abyssal ocean
        vec3 shallowWater = vec3(0.012, 0.048, 0.052) * (0.4 + 0.6 * sh);
        vec3 deepWater = vec3(0.003, 0.011, 0.019);
        vec3 bodyCol = mix(shallowWater, deepWater, depthFactor);
        return bodyCol + skyR * fres * 0.94 + uBHLight * (spSharp + spBroad) * (0.35 + 0.65 * fres);
      }

      void main() {
        vec4 z = texture2D(uZone, vZuv);
        vec4 bio = texture2D(uBio, vZuv);
        float city = z.r, sea = z.g, clear = z.b, mount = z.a;
        float forest = bio.r, fields = bio.g;

        vec3 n0 = normalize(vN);
        float s = vRing.x, x = vRing.y;
        vec2 sx = vec2(s, x);
        vec3 up = rUp(vW);
        float slope = clamp(1.0 - dot(n0, up), 0.0, 1.0);
        float fw = max(fwidth(s), fwidth(x)) + 1e-3;
        float nearF = 1.0 - smoothstep(4.0, 48.0, fw);
        float midF = 1.0 - smoothstep(35.0, 320.0, fw);
        float hA = rH(vW);

        // Hardware-mipmapped PBR detail samples at macro, meso, and micro geological scales
        vec4 gMacro = texture2D(uGroundTex, sx / 260.0);
        vec4 gMicro = texture2D(uGroundTex, sx / 28.0);
        vec4 rMacro = texture2D(uRockTex, vec2(s / 480.0, (x + hA * 2.2) / 360.0));
        vec4 rMeso  = texture2D(uRockTex, vec2(s / 78.0, (x + hA * 1.8) / 64.0));

        // ── 1. Natural Terrain Biomes (Lush Emerald Forest, Verdant Meadows, Riparian Belts & Fields)
        float nA = fbm2(sx / 950.0);
        float nB = fbm2(sx / 210.0 + 11.4);
        float hue = fbm2(sx / 1800.0 + 7.0);
        float edge = gMacro.r;

        // Lush riparian moisture along the canal and inland sea shores
        float cxcBio = -2550.0 + 440.0 * sin(s / 4900.0) + 175.0 * sin(s / 1580.0);
        float riparian = max(exp(-abs(x - cxcBio) / 620.0), smoothstep(0.0, 0.25, sea) * (1.0 - smoothstep(0.25, 0.55, sea)));

        float forestM = smoothstep(0.22, 0.54, forest + riparian * 0.22 + (edge - 0.5) * 0.48);
        float crowns = gMicro.g * 0.58 + gMacro.g * 0.42;
        float canopy = mix(0.54, crowns, midF);
        vec3 fDeep = vec3(0.011, 0.044, 0.017);
        vec3 fMid  = vec3(0.028, 0.104, 0.032);
        vec3 fLit  = vec3(0.064, 0.172, 0.046);
        vec3 forestCol = mix(fDeep, mix(fMid, fLit, smoothstep(0.48, 0.86, canopy)), smoothstep(0.20, 0.66, canopy));
        forestCol = mix(forestCol, vec3(0.016, 0.082, 0.062), smoothstep(0.52, 0.82, hue) * 0.52);
        forestCol = mix(forestCol, vec3(0.115, 0.072, 0.024), smoothstep(0.82, 0.94, fbm2(sx / 520.0 + 3.0)) * 0.24);

        // Lush lowland & foothill meadows with natural botanical variation
        vec3 lushGrass = vec3(0.044, 0.122, 0.034);
        vec3 springMeadow = vec3(0.068, 0.136, 0.042);
        vec3 drySteppe = vec3(0.102, 0.104, 0.048);
        vec3 earthLoam = vec3(0.054, 0.052, 0.034);
        vec3 meadow = mix(lushGrass, springMeadow, smoothstep(0.22, 0.65, hue));
        meadow = mix(meadow, drySteppe, smoothstep(0.58, 0.88, nA + (nB - 0.5) * 0.35) * (1.0 - riparian * 0.75));
        meadow = mix(meadow, earthLoam, smoothstep(0.74, 0.92, gMacro.r) * 0.22);
        meadow *= mix(1.0, 0.78 + 0.46 * gMicro.r, nearF);

        // Terraced agricultural plots with verdant crops, stone/hedge bunds & irrigation channels
        vec2 plotSz = vec2(145.0, 105.0);
        vec2 pc = floor(sx / plotSz);
        float ph = hash12(pc);
        vec3 crop = ph < 0.38 ? vec3(0.042, 0.132, 0.034)
                  : ph < 0.68 ? vec3(0.068, 0.148, 0.044)
                  : ph < 0.84 ? vec3(0.034, 0.105, 0.042)
                              : vec3(0.138, 0.132, 0.052);
        vec2 pf = fract(sx / plotSz);
        float furrow = 0.86 + 0.14 * sin((ph > 0.5 ? sx.x : sx.y) * 1.6);
        crop *= mix(1.0, furrow * (0.85 + 0.3 * gMicro.r), nearF);
        float hedge = 1.0 - smoothstep(0.0, 0.032 + fw / plotSz.x, min(min(pf.x, 1.0 - pf.x), min(pf.y, 1.0 - pf.y)));
        crop = mix(crop, fDeep * 1.35, hedge * 0.82);
        crop = mix(crop, meadow, smoothstep(45.0, 160.0, fw) * 0.45);

        // ── 2. Geological Bedrock, Sedimentary Strata, Erosion & Scree Talus
        float rockH = rMacro.r * 0.62 + rMeso.r * 0.38;
        float erosion = rMacro.g * 0.65 + rMeso.g * 0.35;
        float strataBand = 0.78 + 0.36 * sin(hA * 0.085 + rMacro.r * 4.2);
        vec3 darkBasalt = vec3(0.038, 0.037, 0.039);
        vec3 warmGranite = vec3(0.098, 0.086, 0.074);
        vec3 screeTalus = vec3(0.072, 0.067, 0.060) * (0.75 + 0.5 * gMicro.r);
        vec3 rockCol = mix(darkBasalt, warmGranite, clamp(nA * 0.7 + erosion * 0.45, 0.0, 1.0));
        rockCol *= strataBand * (0.68 + 0.58 * rockH);

        // Talus / scree aprons at cliff bases (gentle lower foothills stay lushly green!)
        float screeMask = smoothstep(0.10, 0.22, slope) * (1.0 - smoothstep(0.26, 0.44, slope)) * smoothstep(0.24, 0.70, mount);
        float cliffMask = max(smoothstep(0.58, 0.94, mount) * (1.0 - forestM * 0.82), smoothstep(0.19, 0.38, slope));
        rockCol = mix(rockCol, screeTalus, screeMask * 0.7);

        // Glacial snow & wind-scoured alpine ridges (steep vertical rock stays exposed!)
        float snowLine = 920.0 + (nA - 0.5) * 240.0 - erosion * 90.0;
        float snowM = smoothstep(snowLine, snowLine + 190.0, hA) * (1.0 - smoothstep(0.26, 0.44, slope));
        vec3 snowCol = vec3(0.74, 0.77, 0.83) * (0.9 + 0.16 * rMeso.r);

        // Shingle / sand coastline with wet low-roughness tidal fringe
        float shoreBand = smoothstep(0.015, 0.11, sea) * (1.0 - smoothstep(0.22, 0.48, sea));
        float wetShore = smoothstep(0.08, 0.28, sea) * (1.0 - smoothstep(0.32, 0.52, sea));
        vec3 sandCol = mix(vec3(0.17, 0.152, 0.118), vec3(0.065, 0.058, 0.048), wetShore) * (0.82 + 0.35 * gMicro.r);

        // Urban transit deck & dressed basalt foundations
        vec4 mUrban = texture2D(uMetalTex, sx / 95.0);
        vec3 paved = vec3(0.042, 0.044, 0.048) * (0.8 + 0.38 * mUrban.r);

        // Compose surface albedo, physical roughness, metallic & cavity AO
        vec3 alb = meadow;
        float rough = mix(0.88, 0.95, gMacro.b);
        float metal = 0.0;
        float ao = mix(0.75, 1.0, gMacro.a);

        alb = mix(alb, crop, fields);
        alb = mix(alb, forestCol, forestM);
        ao = mix(ao, mix(0.42, 1.0, canopy), forestM * midF);
        rough = mix(rough, 0.86, forestM);

        float cityM = smoothstep(0.24, 0.64, city);
        alb = mix(alb, paved, cityM);
        rough = mix(rough, mix(0.42, 0.72, mUrban.b), cityM);
        metal = mix(metal, 0.25 * mUrban.g, cityM);
        ao = mix(ao, mUrban.a, cityM * 0.7);

        alb = mix(alb, rockCol, cliffMask);
        rough = mix(rough, mix(0.74, 0.96, rMacro.b), cliffMask);
        ao = mix(ao, mix(0.35, 1.0, rMacro.a * (0.7 + 0.3 * rMeso.a)), cliffMask);

        alb = mix(alb, snowCol, snowM);
        rough = mix(rough, 0.52, snowM);

        alb = mix(alb, sandCol, shoreBand);
        rough = mix(rough, mix(0.86, 0.20, wetShore), shoreBand);

        // ── 3. Monumental Station Plazas: Chiseled Basalt Slabs + Brushed Bronze/Titanium Inlays
        float gx = abs(fract(s / 32.0) - 0.5) * 32.0;
        float gy = abs(fract(x / 32.0) - 0.5) * 32.0;
        float joint = max(lineAA(gx, 0.28, fw), lineAA(gy, 0.28, fw));
        float majorJoint = max(lineAA(abs(fract(s / 128.0) - 0.5) * 128.0, 0.55, fw), lineAA(abs(fract(x / 128.0) - 0.5) * 128.0, 0.55, fw));
        float slabHash = hash12(floor(sx / 32.0));
        vec3 slabCol = vec3(0.068, 0.065, 0.062) * (0.86 + 0.26 * slabHash) * (0.82 + 0.32 * rMeso.r);
        slabCol = mix(slabCol * (1.0 - joint * 0.42), vec3(0.24, 0.18, 0.11), majorJoint * 0.65);
        float pz = smoothstep(0.54, 0.88, clear + (edge - 0.5) * 0.16);
        alb = mix(alb, slabCol, pz);
        rough = mix(rough, mix(0.58 - 0.14 * slabHash, 0.26, majorJoint), pz);
        metal = mix(metal, majorJoint * 0.78, pz);
        ao = mix(ao, 1.0 - joint * 0.35, pz);

        // ── 4. Multi-scale Normal Perturbation (Canopy, Fractured Rock, Scree & Plaza Slabs)
        float relief = canopy * 2.4 * forestM
                     + (rockH * 2.8 + erosion * 1.4) * cliffMask
                     + gMicro.r * 0.65 * (1.0 - cityM)
                     - joint * 0.35 * pz;
        vec3 n = mix(n0, perturbNormal(n0, vW, relief, 0.95), midF * 0.88);

        vec3 col = shadePBR(alb, n, vW, rough, metal, ao);

        // ── 5. Hydrology: Inland Seas, Braided Rivers & The Grand Illuminated Canal
        float rv = fbm2(sx / 2800.0 + 40.0);
        float rw = abs(rv - 0.5);
        float rfw = fwidth(rv) + 1e-5;
        float river = (1.0 - smoothstep(0.0042, 0.0042 + rfw * 1.5, rw))
                    * (1.0 - smoothstep(0.28, 0.58, mount))
                    * (1.0 - pz)
                    * (1.0 - smoothstep(0.32, 0.7, city));
        float riverBank = (1.0 - smoothstep(0.0042, 0.011 + rfw, rw)) * (1.0 - river) * (1.0 - mount);
        col = mix(col, col * vec3(0.68, 0.82, 0.68), riverBank * 0.48);

        float cxc = -2550.0 + 440.0 * sin(s / 4900.0) + 175.0 * sin(s / 1580.0);
        float cd = abs(x - cxc);
        float canal = 1.0 - smoothstep(46.0, 46.0 + fw * 2.0, cd);
        float seaWater = smoothstep(0.14, 0.52, sea);
        float water = max(max(seaWater, river), canal);
        if (water > 0.001) {
          float depthF = clamp(smoothstep(0.2, 0.78, sea) + canal * 0.45, 0.0, 1.0);
          col = mix(col, waterCol(up, vW, mix(0.26, 0.09, seaWater), depthF), water);
        }

        // ── 6. Surface Emissions: Urban Grid, Arterial Transit, Canal Embankments & Mag-Rail
        vec3 em = vec3(0.0);
        float cellSz = 18.0;
        vec2 cc = floor(sx / cellSz);
        float h = hash12(cc);
        vec2 jit = vec2(hash12(cc + 1.7), hash12(cc + 4.1)) - 0.5;
        vec2 f = fract(sx / cellSz) - 0.5 - jit * 0.5;
        float pt = smoothstep(0.15, 0.0, length(f)) * step(1.0 - city * 0.52, h);
        float lights = mix(pt, city * 0.028, smoothstep(cellSz * 0.12, cellSz * 0.7, fw));
        em += mix(vec3(1.0, 0.58, 0.24), vec3(0.72, 0.86, 1.0), step(0.78, hash12(cc + 3.1))) * lights * 1.35 * city;

        float rs = abs(fract(s / 860.0) - 0.5) * 860.0;
        float rx = abs(fract((x + 45.0) / 640.0) - 0.5) * 640.0;
        float roadA = lineAA(rx, 2.4, fw), roadB = lineAA(rs, 2.4, fw);
        float laneId = floor((x + 45.0) / 640.0 + 0.5);
        float flowA = step(0.83, fract((s * sign(hash12(vec2(laneId, 1.0)) - 0.5) - uTime * 72.0) / 54.0 + hash12(vec2(laneId, 2.0))));
        float flowB = step(0.83, fract((x - uTime * 52.0) / 46.0 + hash12(vec2(floor(s / 860.0 + 0.5), 3.0))));
        float cityRoad = smoothstep(0.12, 0.42, city);
        em += vec3(1.0, 0.66, 0.36) * (roadA * (0.22 + flowA * 1.25) + roadB * (0.22 + flowB * 1.25)) * cityRoad;

        // Subtle engineered light-quays along the grand canal
        float quay = lineAA(abs(cd - 52.0), 1.8, fw);
        em += vec3(0.32, 0.74, 1.0) * (canal * 0.22 + quay * 0.55 + exp(-cd / (130.0 + fw * 2.0)) * 0.05);

        float rxc = 1840.0 + 95.0 * sin(s / 6200.0);
        float rail = lineAA(abs(x - rxc), 2.0, fw) * (1.0 - pz);
        float tph = fract((s - uTime * 620.0) / 11500.0);
        float train = smoothstep(0.0, 0.002, tph) * (1.0 - smoothstep(0.022, 0.025, tph));
        em += vec3(1.0, 0.82, 0.58) * rail * (0.32 + train * 3.2);

        col = applyHaze(col, vW);
        float d = distance(vW, uCam);
        col += em * (1.0 - min(1.0 - exp(-d * uFogDensity * 0.52), 0.84));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const surface = new THREE.Mesh(geo, surfaceMat);
  surface.frustumCulled = false;
  group.add(surface);

  /* ───────── 2. Colossal 2.35 km Rim Walls (Cyclopean Base + Machined Containment Armor) ───────── */
  const wallH = RW.ring.wallHeight;
  const NW = Math.round(N * 0.55);
  const wallGeo = (side: number) => {
    const rows: [number, number][] = [
      [W, -220],
      [W, wallH],
      [W + 220, wallH],
      [W + 280, -220],
    ];
    const vp: number[] = [];
    const va: number[] = [];
    for (let i = 0; i <= NW; i++) {
      const s = (i / NW) * CIRC;
      for (const [x, h] of rows) {
        ringPos(s, x * side, h, p);
        vp.push(p.x, p.y, p.z);
        va.push(s, h);
      }
    }
    const id: number[] = [];
    for (let i = 0; i < NW; i++) {
      for (let r = 0; r < rows.length - 1; r++) {
        const a = i * rows.length + r;
        const b = a + rows.length;
        if (side > 0) id.push(a, b, a + 1, a + 1, b, b + 1);
        else id.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(vp, 3));
    g.setAttribute('aWall', new THREE.Float32BufferAttribute(va, 2));
    g.setIndex(id);
    g.computeVertexNormals();
    return g;
  };

  const wallMat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { ...shared },
    vertexShader: /* glsl */ `
      attribute vec2 aWall;
      varying vec3 vW;
      varying vec3 vN;
      varying vec2 vWall;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vW = wp.xyz;
        vN = normalize(mat3(modelMatrix) * normal);
        vWall = aWall;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      ${NOISE}
      ${COMMON}
      varying vec3 vW;
      varying vec3 vN;
      varying vec2 vWall;
      void main() {
        vec3 nGeom = normalize(vN);
        if (dot(nGeom, uCam - vW) < 0.0) nGeom = -nGeom;
        float s = vWall.x, h = vWall.y;
        float fw = max(fwidth(s), fwidth(h)) + 1e-3;
        float dist = distance(vW, uCam);
        float midF = 1.0 - smoothstep(600.0, 9500.0, dist);

        // PBR metal plating + lower cyclopean stone foundation
        vec4 mPlate = texture2D(uMetalTex, vec2(s / 340.0, h / 220.0));
        vec4 mFine  = texture2D(uMetalTex, vec2(s / 68.0, h / 48.0));
        vec4 rStone = texture2D(uRockTex, vec2(s / 240.0, h / 180.0));

        float armorBlend = smoothstep(320.0, 780.0, h);
        float rib = abs(fract(s / 320.0) - 0.5) * 320.0;
        float ribSeam = 1.0 - smoothstep(4.0, 4.0 + fw * 1.5, rib);
        float tierSeam = 1.0 - smoothstep(2.5, 2.5 + fw * 1.5, abs(fract(h / 195.0) - 0.5) * 195.0);

        vec3 baseStone = vec3(0.045, 0.043, 0.042) * (0.65 + 0.65 * rStone.r);
        vec3 hullMetal = mix(vec3(0.036, 0.039, 0.045), vec3(0.085, 0.088, 0.095), mPlate.g * 0.55) * (0.72 + 0.45 * mPlate.r);
        vec3 alb = mix(baseStone, hullMetal, armorBlend);
        alb *= (1.0 - 0.48 * ribSeam) * (1.0 - 0.42 * tierSeam);

        float rough = mix(rStone.b, mix(0.32, 0.62, mPlate.b), armorBlend);
        float metal = mix(0.04, 0.84, armorBlend);
        float ao = mix(rStone.a, mPlate.a * mFine.a, armorBlend) * (1.0 - 0.45 * ribSeam);

        // Hanging terrace gardens climbing the lower inner wall
        float inner = 1.0 - step(8.0, abs(abs(vW.x) - uW));
        float veg = (1.0 - smoothstep(90.0, 760.0, h + (rStone.r - 0.5) * 480.0)) * inner;
        vec3 moss = mix(vec3(0.016, 0.042, 0.018), vec3(0.052, 0.088, 0.030), mFine.r);
        alb = mix(alb, moss, veg);
        rough = mix(rough, 0.90, veg);
        metal = mix(metal, 0.0, veg);

        float relief = mix(rStone.r, mPlate.r * 0.7 + mFine.r * 0.3, armorBlend) - ribSeam * 0.8;
        vec3 n = mix(nGeom, perturbNormal(nGeom, vW, relief, 0.75), midF);
        vec3 col = shadePBR(alb, n, vW, rough, metal, ao);

        // Monumental spillway waterfalls plunging 1.8+ km down the inner wall
        float seg = floor(s / 2800.0);
        float wfOn = step(0.52, hash12(vec2(seg, 7.0))) * inner;
        float wc = seg * 2800.0 + 600.0 + hash12(vec2(seg, 8.0)) * 1600.0;
        float ww = 42.0 + hash12(vec2(seg, 9.0)) * 85.0;
        float spread = ww * (0.68 + 0.55 * (1.0 - h / uWallH));
        float wf = wfOn * (1.0 - smoothstep(spread * 0.72, spread, abs(s - wc))) * step(h, uWallH - 180.0);
        float streak = vnoise(vec3((s - wc) / 4.5, (h + uTime * 155.0) / 55.0, 1.0)) * 0.6
                     + vnoise(vec3((s - wc) / 1.8, (h + uTime * 220.0) / 22.0, 4.0)) * 0.4;
        vec3 wfCol = shadePBR(vec3(0.52, 0.60, 0.66), nGeom, vW, 0.22, 0.0, 1.0) + uAmbSky * 0.65;
        col = mix(col, wfCol * (0.55 + 0.6 * streak), wf * (0.68 + 0.32 * streak));

        vec3 em = vec3(0.0);
        em += vec3(0.36, 0.44, 0.52) * wfOn * exp(-abs(s - wc) / (ww * 1.9)) * exp(-max(h, 0.0) / 220.0) * 0.52 * inner;
        for (int k = 1; k < 5; k++) {
          float y = uWallH * float(k) / 5.0;
          float l = 1.0 - smoothstep(2.2, 2.2 + fw * 1.5, abs(h - y));
          em += vec3(1.0, 0.64, 0.32) * l * 0.32;
        }
        // Habitation & engineering bay viewports cut into the upper wall
        vec2 g = vec2(s / 14.0, h / 11.0);
        vec2 c = floor(g);
        float wh = hash12(c);
        float wZone = smoothstep(0.56, 0.76, vnoise(vec3(s / 1200.0, h / 650.0, 3.0)));
        float on = step(0.986, wh) * wZone;
        on = mix(on, wZone * 0.014 * 0.4, smoothstep(0.4, 1.4, fwidth(g.y)));
        em += mix(vec3(1.0, 0.6, 0.28), vec3(0.7, 0.86, 1.0), step(0.84, hash12(c + 2.0))) * on * 0.92;

        // Atmospheric containment field crown along top rim
        float crown = 1.0 - smoothstep(0.0, 12.0 + fw * 2.0, abs(h - uWallH + 4.0));
        em += vec3(1.0, 0.80, 0.55) * crown * 0.82;

        col = applyHaze(col, vW);
        col += em * (1.0 - min(1.0 - exp(-dist * uFogDensity * 0.52), 0.82));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  for (const side of [1, -1]) {
    const m = new THREE.Mesh(wallGeo(side), wallMat);
    m.frustumCulled = false;
    group.add(m);
  }

  /* ───────── 3. Rim-Wall Structural Buttresses, Crown Spires & Colossal Meridian Megastructures ───────── */
  const metalStructMat = makeArch(shared, {
    kind: 'metal',
    color: [0.055, 0.058, 0.064],
    roughness: 0.32,
    metallic: 0.86,
    bands: 140,
    bandColor: [1.0, 0.68, 0.38],
    bandGlow: 0.48,
  });

  // Tapered stepped crown spire geometry (sharp architectural silhouette instead of plain cube!)
  const crownTowerGeo = mergeGeometries([
    new THREE.BoxGeometry(1, 0.45, 1).translate(0, 0.225, 0),
    new THREE.BoxGeometry(0.68, 0.38, 0.68).translate(0, 0.64, 0),
    new THREE.BoxGeometry(0.36, 0.28, 0.36).translate(0, 0.97, 0),
    new THREE.BoxGeometry(0.08, 0.32, 0.08).translate(0, 1.27, 0),
  ])!;

  const crownStep = 1850;
  const nCrown = Math.floor(CIRC / crownStep);
  const crowns = new THREE.InstancedMesh(crownTowerGeo, metalStructMat, nCrown * 2);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const sc = new THREE.Vector3();
  let ci = 0;
  for (let i = 0; i < nCrown; i++) {
    for (const side of [1, -1]) {
      const s = i * crownStep + (side > 0 ? 0 : crownStep / 2);
      ringPos(s, side * (W + 110), wallH - 12, p);
      ringQuat(s, q);
      const tall = 360 + (i % 4) * 145;
      sc.set(150, tall, 150);
      crowns.setMatrixAt(ci++, m4.compose(p, q, sc));
    }
  }
  crowns.frustumCulled = false;
  group.add(crowns);

  // Inner rim-wall structural buttress ribs clamping the 2.35 km walls to the bedrock
  const buttressGeo = mergeGeometries([
    new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0),
    new THREE.BoxGeometry(1.45, 0.38, 1.35).translate(0, 0.19, 0),
  ])!;
  const buttressStep = 2200;
  const nButt = Math.floor(CIRC / buttressStep);
  const buttresses = new THREE.InstancedMesh(buttressGeo, metalStructMat, nButt * 2);
  let bi = 0;
  for (let i = 0; i < nButt; i++) {
    for (const side of [1, -1]) {
      const s = i * buttressStep + (side > 0 ? 300 : 1400);
      ringPos(s, side * (W - 35), -80, p);
      ringQuat(s, q);
      sc.set(120, wallH + 90, 95);
      buttresses.setMatrixAt(bi++, m4.compose(p, q, sc));
    }
  }
  buttresses.frustumCulled = false;
  group.add(buttresses);

  // Colossal 1,050m Meridian Atmospheric Stabilizer Pylons marching up the Ringworld arch
  const pylonGeo = mergeGeometries([
    new THREE.CylinderGeometry(16, 36, 0.22, 8).translate(0, 0.11, 0),
    new THREE.CylinderGeometry(7, 15, 0.62, 8).translate(0, 0.53, 0),
    new THREE.CylinderGeometry(2.2, 6.5, 0.24, 6).translate(0, 0.96, 0),
    new THREE.TorusGeometry(22, 1.8, 6, 24).rotateX(Math.PI / 2).translate(0, 0.72, 0),
  ])!;
  const pylonMat = makeArch(shared, {
    kind: 'metal',
    color: [0.065, 0.064, 0.068],
    roughness: 0.28,
    metallic: 0.88,
    bands: 180,
    bandColor: [1.0, 0.66, 0.34],
    bandGlow: 0.55,
  });
  const pylonStep = 3400;
  const pylonList: { s: number; x: number; h: number; tall: number }[] = [];
  for (let s = 1200; s < CIRC; s += pylonStep) {
    for (const x of [-280, 3150, -3350]) {
      if (stationClear(s, x) > 0.04) continue;
      const z = zoneAt(s, x);
      if (z.sea > 0.25) continue;
      const tall = Math.abs(x) > 2000 ? 1120 : 880;
      pylonList.push({ s, x, h: heightAt(s, x, z), tall });
    }
  }
  const pylons = new THREE.InstancedMesh(pylonGeo, pylonMat, pylonList.length);
  const beaconGroup = new THREE.Group();
  pylonList.forEach((pl, i) => {
    ringPos(pl.s, pl.x, pl.h - 8, p);
    ringQuat(pl.s, q);
    sc.set(1.35, pl.tall, 1.35);
    pylons.setMatrixAt(i, m4.compose(p, q, sc));
    const b = glowSprite(0xffc890, 110, 0.85);
    ringPos(pl.s, pl.x, pl.h + pl.tall * 1.09, b.position);
    beaconGroup.add(b);
  });
  pylons.frustumCulled = false;
  group.add(pylons, beaconGroup);

  /* ───────── 4. Multi-Altitude Volumetric Cloud System ───────── */
  const cloudSys = createClouds(shared, tier, zone.tex);
  group.add(cloudSys.group);

  return { group, zone, surface, clouds: cloudSys.meshes, cloudSys };
}

export { R, canalX, railX };
