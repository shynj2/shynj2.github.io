import * as THREE from 'three';
import { COMMON, NOISE, type Shared } from './glsl';

/**
 * Physically Based Architectural & Structural Material System:
 *  - 'stone'  : Geological carved basalt/granite with strata, Voronoi fractures, mortar seams, high roughness & cavity AO
 *  - 'metal'  : Anodized dark structural titanium/steel with machined hull seams, brushed grain, worn alloy edges & sky IBL
 *  - 'alloy'  : Precision brushed warm bronze/gold/electrum mechanical trim & astrolabe rings (high metallic reflectance)
 *  - 'basalt' : Chiseled monumental monolith slab with mineral veins & sharp specular-AA micro-facets
 */
export interface ArchOpts {
  kind?: 'stone' | 'metal' | 'alloy' | 'basalt';
  color?: [number, number, number];
  roughness?: number;
  metallic?: number;
  texScale?: number;
  bumpStrength?: number;
  wear?: number;
  windows?: number;
  windowScale?: number;
  bands?: number;
  bandColor?: [number, number, number];
  /** 0…1: density of glowing glyph inscriptions between band lines. */
  glyphs?: number;
  bandGlow?: number;
  emissive?: [number, number, number];
  spec?: number;
  side?: THREE.Side;
}

export function makeArch(shared: Shared, o: ArchOpts = {}) {
  const inferredKind = o.kind ?? ((o.spec ?? 0.25) >= 0.48 ? 'metal' : 'stone');
  const isMetal = inferredKind === 'metal' || inferredKind === 'alloy';
  const defaultRough =
    inferredKind === 'alloy' ? 0.24 : inferredKind === 'metal' ? 0.34 : inferredKind === 'basalt' ? 0.62 : 0.86;
  const defaultMetal =
    inferredKind === 'alloy' ? 0.92 : inferredKind === 'metal' ? 0.84 : inferredKind === 'basalt' ? 0.08 : 0.02;

  return new THREE.ShaderMaterial({
    side: o.side ?? THREE.FrontSide,
    uniforms: {
      ...shared,
      uColor: { value: new THREE.Vector3(...(o.color ?? [0.095, 0.09, 0.084])) },
      uRoughBase: { value: o.roughness ?? defaultRough },
      uMetalBase: { value: o.metallic ?? defaultMetal },
      uIsMetal: { value: isMetal ? 1.0 : 0.0 },
      uTexScale: { value: o.texScale ?? (isMetal ? 0.038 : 0.028) },
      uBump: { value: o.bumpStrength ?? (isMetal ? 0.42 : 0.78) },
      uWear: { value: o.wear ?? (isMetal ? 0.55 : 0.35) },
      uWin: { value: o.windows ?? 0 },
      uWinScale: { value: o.windowScale ?? 1 },
      uBands: { value: o.bands ?? 0 },
      uBandCol: { value: new THREE.Vector3(...(o.bandColor ?? [1.0, 0.64, 0.3])) },
      uGlyph: { value: o.glyphs ?? 0 },
      uBandGlow: { value: o.bandGlow ?? 0.75 },
      uEmit: { value: new THREE.Vector3(...(o.emissive ?? [0, 0, 0])) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vW;
      varying vec3 vN;
      varying vec3 vLocalP;
      varying vec3 vTint;
      varying float vSeed;
      void main() {
        mat4 m = modelMatrix;
        vTint = vec3(1.0);
        vSeed = 0.0;
        vLocalP = position;
        #ifdef USE_INSTANCING
          m = modelMatrix * instanceMatrix;
          vSeed = float(gl_InstanceID);
        #endif
        #ifdef USE_INSTANCING_COLOR
          vTint = instanceColor;
        #endif
        vec4 wp = m * vec4(position, 1.0);
        vW = wp.xyz;
        vN = normalize(mat3(m) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      ${NOISE}
      ${COMMON}
      uniform vec3 uColor, uBandCol, uEmit;
      uniform float uRoughBase, uMetalBase, uIsMetal, uTexScale, uBump, uWear;
      uniform float uWin, uWinScale, uBands, uGlyph, uBandGlow;
      varying vec3 vW;
      varying vec3 vN;
      varying vec3 vLocalP;
      varying vec3 vTint;
      varying float vSeed;

      /** Triplanar sampling in ring-aligned world coordinates (s, h, x) so vertical & horizontal faces never stretch. */
      vec4 sampleTriplanar(sampler2D tex, vec3 coords, vec3 wn) {
        vec3 w = pow(abs(wn), vec3(4.0));
        w /= max(w.x + w.y + w.z, 1e-4);
        return texture2D(tex, coords.yz) * w.x +
               texture2D(tex, coords.xz) * w.y +
               texture2D(tex, coords.xy) * w.z;
      }

      void main() {
        vec3 nGeom = normalize(vN);
        if (!gl_FrontFacing) nGeom = -nGeom;

        vec3 up = rUp(vW);
        vec3 fwd = rFwd(vW);
        float hA = rH(vW);
        float sA = rS(vW);
        float vert = 1.0 - abs(dot(nGeom, up));
        float dist = distance(vW, uCam);
        float nearFade = 1.0 - smoothstep(180.0, 2600.0, dist);

        // Ring-local orthonormal projection for distortion-free triplanar UVs anywhere around the arch
        vec3 rCoords = vec3(vW.x, hA, sA) * uTexScale + vSeed * 0.173;
        vec3 rNorm = vec3(nGeom.x, dot(nGeom, up), dot(nGeom, fwd));

        vec3 alb = uColor * vTint;
        float rough = uRoughBase;
        float metal = uMetalBase;
        float ao = 1.0;
        float heightDetail = 0.0;

        if (uIsMetal > 0.5) {
          // Machined structural plating + fine secondary brushed grain
          vec4 mMacro = sampleTriplanar(uMetalTex, rCoords, rNorm);
          vec4 mFine = sampleTriplanar(uMetalTex, rCoords * 3.7 + 0.31, rNorm);
          float panelH = mMacro.r * 0.72 + mFine.r * 0.28;
          float edgeWear = clamp(mMacro.g * uWear * 1.35, 0.0, 1.0);
          // Worn edges expose brighter, smoother raw titanium/steel alloy beneath dark coating
          vec3 wornAlloy = mix(alb * 1.9 + vec3(0.05, 0.055, 0.065), vec3(0.46, 0.44, 0.41), 0.35);
          alb = mix(alb * (0.82 + 0.32 * panelH), wornAlloy, edgeWear * 0.55);
          // Subtle rain/condensation weathering streaks along vertical faces
          float streak = vnoise(vec3(sA * 0.06 + vW.x * 0.06, hA * 0.015, 2.7));
          alb *= 0.88 + 0.22 * streak;
          rough = clamp(mix(uRoughBase, mMacro.b, 0.65) - edgeWear * 0.12 + (1.0 - streak) * 0.08, 0.08, 0.92);
          metal = clamp(uMetalBase + edgeWear * 0.12 - (1.0 - mMacro.a) * 0.25, 0.0, 1.0);
          ao = mix(1.0, mMacro.a * (0.75 + 0.25 * mFine.a), 0.85);
          heightDetail = panelH * 1.1;
        } else {
          // Geological dressed stone / basalt with fractures, strata, erosion & dampness near ground
          vec4 rMacro = sampleTriplanar(uRockTex, rCoords, rNorm);
          vec4 rFine = sampleTriplanar(uRockTex, rCoords * 4.3 + 0.47, rNorm);
          float rockH = rMacro.r * 0.68 + rFine.r * 0.32;
          float erosion = rMacro.g;
          // Ashlar block coursing & mineral colour variation
          float blockCourse = smoothstep(0.02, 0.06, abs(fract(hA / 14.0) - 0.5));
          float mineralTone = vnoise(vec3(sA * 0.018, hA * 0.032, vW.x * 0.018));
          vec3 warmMineral = alb * vec3(1.18, 1.06, 0.92);
          vec3 coolSlate = alb * vec3(0.84, 0.9, 1.02);
          alb = mix(coolSlate, warmMineral, mineralTone);
          alb *= (0.72 + 0.48 * rockH) * (0.86 + 0.14 * blockCourse);
          // Subtle ground-moisture darkening near foundation bases
          float damp = exp(-max(hA, 0.0) / 28.0) * uWear * 0.45;
          alb *= 1.0 - damp * 0.32;
          rough = clamp(mix(uRoughBase, rMacro.b, 0.7) + (1.0 - erosion) * 0.06 - damp * 0.28, 0.22, 0.97);
          metal = uMetalBase;
          ao = mix(1.0, rMacro.a * (0.7 + 0.3 * rFine.a) * (0.82 + 0.18 * blockCourse), 0.9);
          heightDetail = (rockH * 0.85 + erosion * 0.35) * blockCourse;
        }

        // Ground-contact ambient occlusion at structural bases
        ao *= 0.68 + 0.32 * smoothstep(0.0, 18.0, max(hA, 0.0));

        vec3 n = nGeom;
        if (nearFade > 0.005 && length(uEmit) < 0.5) {
          n = perturbNormal(nGeom, vW, heightDetail, uBump * nearFade);
        }

        vec3 col = shadePBR(alb, n, vW, rough, metal, ao);
        vec3 em = uEmit;

        // Multi-tier architectural fenestration (city towers & megastructures)
        if (uWin > 0.0 && vert > 0.68) {
          vec2 g = vec2((sA + vW.x) / (4.2 * uWinScale), hA / (5.2 * uWinScale));
          vec2 c = floor(g);
          vec2 f = fract(g);
          // Structural mullion bays: occasional dark mechanical floors every 12 storeys
          float mechFloor = step(0.09, fract(c.y / 12.0));
          float district = 0.55 + 0.45 * vnoise2(c * 0.06 + vSeed * 0.19);
          float h = hash12(c + vSeed * 0.37);
          float pane = step(0.16, f.x) * step(f.x, 0.84) * step(0.24, f.y) * step(f.y, 0.76);
          float on = step(1.0 - uWin * district, h) * pane * mechFloor;
          float fw = fwidth(g.y);
          on = mix(on, uWin * district * 0.26 * mechFloor, smoothstep(0.28, 1.25, fw));
          // Interior depth variation: warm tungsten, amber sodium, cool cleanroom cyan-white
          float temp = hash12(c + 7.7);
          vec3 wc = temp < 0.68
            ? mix(vec3(1.0, 0.58, 0.24), vec3(1.0, 0.78, 0.48), temp / 0.68)
            : mix(vec3(0.72, 0.86, 1.0), vec3(0.95, 0.96, 1.0), (temp - 0.68) / 0.32);
          em += wc * on * (0.55 + 0.75 * hash12(c + 3.3)) * 1.45;
        }

        // Precision recessed luminous conduits & glyphic inscriptions
        if (uBands > 0.0) {
          float b = abs(fract(hA / uBands) - 0.5) * uBands;
          float fw = fwidth(hA) + 0.01;
          float line = (1.0 - smoothstep(0.26, 0.26 + fw * 1.4, b)) * min(1.0, 0.58 / fw);
          float glyph = step(1.0 - uGlyph * 0.5, vnoise(vec3(sA * 0.85, floor(hA / uBands) * 3.1, vW.x * 0.85)));
          float ins = (1.0 - smoothstep(0.45, 0.45 + fw, abs(b - 1.55))) * glyph * vert * step(0.001, uGlyph);
          em += uBandCol * (line * uBandGlow + ins * 0.42);
        }

        col = applyHaze(col, vW);
        col += em * (1.0 - min(1.0 - exp(-dist * uFogDensity * 0.52), 0.84));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/** Additive glow: beams, halos, membranes. Fades along uv.y and at grazing angles. */
export function makeGlow(color: [number, number, number], opacity = 1, falloff = 1.5, fresnel = 1) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uColor: { value: new THREE.Vector3(...color) },
      uOpacity: { value: opacity },
      uFall: { value: falloff },
      uFres: { value: fresnel },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying float vF;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vec3 n = normalize(mat3(modelMatrix) * normal);
        vec3 v = normalize(cameraPosition - wp.xyz);
        vF = abs(dot(n, v));
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity, uFall, uFres;
      varying vec2 vUv;
      varying float vF;
      void main() {
        float a = pow(1.0 - vUv.y, uFall) * mix(1.0, vF, uFres) * uOpacity;
        gl_FragColor = vec4(uColor * a, a);
      }
    `,
  });
}

/** Crisp HDR radial sprite texture for distant beacons & navigation lights. */
let spriteTex: THREE.Texture | null = null;
export function glowTexture() {
  if (spriteTex) return spriteTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.09, 'rgba(255,244,228,0.82)');
  grd.addColorStop(0.28, 'rgba(255,202,150,0.22)');
  grd.addColorStop(0.65, 'rgba(255,175,110,0.04)');
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  spriteTex = new THREE.CanvasTexture(c);
  spriteTex.colorSpace = THREE.SRGBColorSpace;
  return spriteTex;
}

export function glowSprite(color: number, size: number, opacity = 1) {
  const s = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTexture(),
      color,
      transparent: true,
      opacity,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  s.scale.setScalar(size);
  return s;
}
