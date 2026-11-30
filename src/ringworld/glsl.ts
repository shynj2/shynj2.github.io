import * as THREE from 'three';
import { RW } from './config';
import { CIRC, R, W } from './ringmath';
import { createPBRDetailMaps } from './pbrTextures';

/** GLSL shared by every ringworld material: noise, procedural sky, Cook-Torrance PBR, and multi-layer atmospheric perspective. */

export const NOISE = /* glsl */ `
  float hash13(vec3 p3) {
    p3 = fract(p3 * 0.1031);
    p3 += dot(p3, p3.zyx + 31.32);
    return fract((p3.x + p3.y) * p3.z);
  }
  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }
  float vnoise(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    return mix(
      mix(mix(hash13(i), hash13(i + vec3(1,0,0)), f.x), mix(hash13(i + vec3(0,1,0)), hash13(i + vec3(1,1,0)), f.x), f.y),
      mix(mix(hash13(i + vec3(0,0,1)), hash13(i + vec3(1,0,1)), f.x), mix(hash13(i + vec3(0,1,1)), hash13(i + vec3(1,1,1)), f.x), f.y),
      f.z);
  }
  float vnoise2(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    return mix(mix(hash12(i), hash12(i + vec2(1, 0)), f.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), f.x), f.y);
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
  float fbm2(vec2 p) {
    float s = 0.0, a = 0.5;
    for (int i = 0; i < 4; i++) { s += a * vnoise2(p); p = p * 2.03 + 7.7; a *= 0.5; }
    return s;
  }
  float ridged2(vec2 p) {
    float s = 0.0, a = 0.5, w = 1.0;
    for (int i = 0; i < 4; i++) {
      float n = 1.0 - abs(vnoise2(p) * 2.0 - 1.0);
      n = n * n * w;
      w = clamp(n * 1.85, 0.05, 1.0);
      s += n * a;
      p = p * 2.09 + 13.7;
      a *= 0.5;
    }
    return s;
  }
`;

/** Deep sky: Milky Way band, dust nebulae, distant spiral galaxies, and crisp multi-scale starfield. */
export const SKY = /* glsl */ `
  vec3 galaxy(vec3 d, vec3 c, vec3 major, float size, float flat_, vec3 tint) {
    float cd = dot(d, c);
    if (cd < 0.99) return vec3(0.0);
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

  vec3 skyCol(vec3 d) {
    vec3 col = vec3(0.0);
    vec3 N = normalize(vec3(0.25, 0.42, 0.87));
    float lat = dot(d, N);
    float band = exp(-lat * lat * 18.0);
    float wide = exp(-lat * lat * 4.0);
    float n1 = fbm(d * 3.2);
    float n2 = fbm3(d * 9.0 + 4.0);
    float lanes = smoothstep(0.42, 0.72, fbm3(d * 6.5 + 9.0)) * exp(-lat * lat * 50.0);
    float mw = band * (0.35 + 0.95 * n1 * n1) * (1.0 - 0.86 * lanes) + wide * 0.07 * n2;
    vec3 mwCol = mix(vec3(0.56, 0.67, 0.92), vec3(0.96, 0.77, 0.58), smoothstep(0.3, 0.75, n1));
    col += mwCol * mw * 0.17;
    {
      vec3 c2 = floor(d * 950.0);
      float h2 = hash13(c2 + 17.0);
      vec3 j2 = vec3(hash13(c2 + 3.1), hash13(c2 + 6.2), hash13(c2 + 8.4)) - 0.5;
      float d2 = length(d * 950.0 - (c2 + 0.5 + j2 * 0.5));
      col += vec3(0.85, 0.89, 1.0) * exp(-d2 * d2 * 5.5) * step(1.0 - band * 0.36, h2) * 0.36;
    }

    float neb = fbm3(d * 1.7 + vec3(2.0, 0.0, 5.0));
    float nebMask = smoothstep(0.5, 0.78, neb);
    vec3 nebCol = mix(vec3(0.38, 0.21, 0.12), vec3(0.14, 0.24, 0.46), vnoise(d * 2.4 + 7.0));
    col += nebCol * nebMask * (0.4 + 0.6 * vnoise(d * 7.0)) * 0.15;

    vec3 cell = floor(d * 440.0);
    float h = hash13(cell);
    if (h > 0.977) {
      vec3 jit = vec3(hash13(cell + 1.3), hash13(cell + 2.7), hash13(cell + 5.1)) - 0.5;
      float dd = length(d * 440.0 - (cell + 0.5 + jit * 0.6));
      float s = exp(-dd * dd * 6.4) * (h - 0.977) * 52.0;
      col += mix(vec3(0.7, 0.81, 1.0), vec3(1.0, 0.84, 0.66), hash13(cell + 9.0)) * s * 0.5;
    }
    col += galaxy(d, normalize(vec3(-0.55, 0.62, -0.47)), normalize(vec3(0.8, 0.5, -0.2)), 0.02, 0.38, vec3(0.95, 0.85, 0.75)) * 0.6;
    col += galaxy(d, normalize(vec3(0.3, 0.75, 0.6)), normalize(vec3(0.2, 0.9, 0.3)), 0.012, 0.6, vec3(0.75, 0.85, 1.0)) * 0.5;
    col += galaxy(d, normalize(vec3(-0.75, 0.25, 0.6)), normalize(vec3(0.9, 0.1, 0.4)), 0.026, 0.3, vec3(1.0, 0.86, 0.74)) * 0.45;
    col += galaxy(d, normalize(vec3(0.85, 0.5, -0.15)), normalize(vec3(0.1, 0.4, 0.9)), 0.01, 0.8, vec3(0.85, 0.9, 1.0)) * 0.5;
    return col;
  }
`;

export const COMMON = /* glsl */ `
  uniform vec3 uBHPos, uBHLight, uCam, uAmbSky, uAmbGround, uZenith, uHorizon;
  uniform float uFogDensity, uFogMax, uTime, uR, uW, uWallH, uAtmo, uAtmoTop, uAtmoScaleH;
  uniform sampler2D uRockTex, uMetalTex, uGroundTex;

  vec3 rUp(vec3 p) { return normalize(vec3(0.0, -p.y, -p.z)); }
  vec3 rFwd(vec3 p) { vec3 u = rUp(p); return vec3(0.0, -u.z, u.y); }
  float rH(vec3 p) { return uR - length(p.yz); }
  float rS(vec3 p) { return uR * atan(p.z, -p.y); }
  vec3 lightDir(vec3 p) { return normalize(uBHPos - p); }

  /** Rim-wall shadow with realistic penumbra proportional to distance from wall edge. */
  float wallShadow(vec3 p, vec3 L) {
    vec3 up = rUp(p);
    float lu = dot(L, up);
    if (lu <= 0.0) return 0.0;
    float lx = L.x;
    if (abs(lx) < 1e-4) return 1.0;
    float t = (sign(lx) * uW - p.x) / lx;
    if (t < 0.0) return 1.0;
    float hAt = rH(p) + t * lu;
    float penumbra = 45.0 + min(260.0, t * 0.032);
    return smoothstep(uWallH - penumbra, uWallH + penumbra, hAt) * smoothstep(0.0, 0.045, lu);
  }

  /**
   * Synoptic planetary cloud density field at ring coords (s, x):
   * Combines macro cyclone bands, swirling frontal banks, and billowy cumulus cells,
   * while carving natural clearings ("eyes") so glimpses of the world appear from orbit.
   */
  float synopticCloudMask(vec2 sx) {
    // Slow-drifting macro weather systems across the Ringworld
    vec2 m = vec2(sx.x + uTime * 11.0, sx.y * 0.85 + uTime * 2.2) / 5600.0;
    float swirl = fbm2(m * 1.4 + 4.3);
    float band = fbm2(m + vec2(swirl * 0.85, -swirl * 0.55));
    // Occasional natural atmospheric clearings ("eye" gaps)
    vec2 eyeUv = vec2(sx.x - uTime * 6.0, sx.y * 1.15) / 4100.0;
    float eyeCell = vnoise2(eyeUv * 1.35 + 19.2);
    float clearing = smoothstep(0.73, 0.91, eyeCell);
    return clamp(band * 1.18 * (1.0 - clearing * 0.88), 0.0, 1.0);
  }

  float cloudField(vec2 sx, float cover, float scale) {
    vec2 q = vec2(sx.x + uTime * 14.0, sx.y + uTime * 3.0) / scale;
    vec2 warp = vec2(fbm2(q * 1.6 + 3.1), fbm2(q * 1.35 + 9.4)) * 0.75;
    float macro = synopticCloudMask(sx);
    float meso = fbm2(q + warp);
    float billow = 1.0 - abs(vnoise2(q * 3.8 + warp * 1.6 + 7.2) * 2.0 - 1.0);
    float detail = vnoise2(q * 8.5 + 15.3);
    float combined = macro * 0.50 + meso * 0.32 + billow * 0.12 + detail * 0.06;
    float thresh = 1.0 - cover;
    return smoothstep(thresh - 0.04, thresh + 0.24, combined);
  }

  /** Dual-altitude cloud shadow cast onto the Ringworld surface and monuments. */
  float cloudShadow(vec3 p, vec3 L) {
    vec3 up = rUp(p);
    float lu = dot(L, up);
    if (lu <= 0.02) return 1.0;
    float hP = rH(p);
    float sh = 1.0;
    // Main planetary cloud deck shadow
    float hMain = ${((RW.clouds.main.bottom + RW.clouds.main.top) * 0.5).toFixed(1)};
    if (hP < hMain) {
      float tM = (hMain - hP) / lu;
      vec2 sxM = vec2(rS(p) + dot(L, rFwd(p)) * tM, p.x + L.x * tM);
      if (sxM.x < 0.0) sxM.x += ${CIRC.toFixed(1)};
      sh *= 1.0 - 0.46 * cloudField(sxM, ${(RW.clouds.main.coverage * 0.84).toFixed(3)}, 2600.0);
    }
    // Lower cumulus shadow
    float hLow = ${RW.clouds.low.height.toFixed(1)};
    if (hP < hLow) {
      float tL = (hLow - hP) / lu;
      vec2 sxL = vec2(rS(p) + dot(L, rFwd(p)) * tL, p.x + L.x * tL);
      if (sxL.x < 0.0) sxL.x += ${CIRC.toFixed(1)};
      sh *= 1.0 - 0.32 * cloudField(sxL, ${RW.clouds.low.coverage.toFixed(3)}, 1750.0);
    }
    return max(sh, 0.28);
  }

  /** Physical atmospheric scattering along view direction v. */
  vec3 atmoSky(vec3 v) {
    vec3 up = rUp(uCam);
    float mu = dot(v, up);
    vec3 Ls = normalize(uBHPos - uCam);
    float cs = max(dot(v, Ls), 0.0);
    float hor = pow(1.0 - clamp(mu, 0.0, 1.0), 4.6);
    vec3 rayleigh = mix(uZenith, uHorizon * vec3(0.88, 0.96, 1.12), hor);
    rayleigh *= 1.0 - 0.38 * smoothstep(0.0, -0.45, mu);
    // Mie golden aureole around Gargantua's accretion disk
    vec3 mie = uBHLight * (pow(cs, 10.0) * 0.075 + pow(cs, 75.0) * 0.26 + pow(cs, 3.0) * hor * 0.085);
    return rayleigh + mie;
  }

  /** Screen-space cotangent-frame normal perturbation from scalar height field. */
  vec3 perturbNormal(vec3 n, vec3 wp, float hVal, float strength) {
    vec3 dpdx = dFdx(wp);
    vec3 dpdy = dFdy(wp);
    float dhx = dFdx(hVal);
    float dhy = dFdy(hVal);
    vec3 r1 = cross(dpdy, n);
    vec3 r2 = cross(n, dpdx);
    float det = dot(dpdx, r1);
    if (abs(det) < 1e-10) return n;
    vec3 grad = sign(det) * (dhx * r1 + dhy * r2);
    return normalize(abs(det) * n - grad * strength);
  }

  /**
   * Cook-Torrance Microfacet PBR Shading:
   *  - GGX normal distribution + Smith geometry + Schlick Fresnel
   *  - Specular anti-aliasing from screen-space normal derivatives
   *  - Separate dielectric vs metallic reflectance + physical sky IBL + cavity AO
   */
  vec3 shadePBR(vec3 albedo, vec3 n, vec3 p, float roughness, float metallic, float ao) {
    vec3 L = lightDir(p);
    vec3 V = normalize(uCam - p);
    vec3 up = rUp(p);

    // Geometric specular anti-aliasing (eliminates sub-pixel aliasing on sharp metals/ridges)
    vec3 dndx = dFdx(n);
    vec3 dndy = dFdy(n);
    float normVar = dot(dndx, dndx) + dot(dndy, dndy);
    float rough = clamp(sqrt(roughness * roughness + min(0.16, normVar * 0.5)), 0.05, 1.0);
    float alpha = rough * rough;
    float alpha2 = alpha * alpha;

    float NdotL = max(dot(n, L), 0.0);
    float NdotV = max(dot(n, V), 1e-4);
    vec3 H = normalize(L + V);
    float NdotH = max(dot(n, H), 0.0);
    float VdotH = max(dot(V, H), 0.0);

    vec3 F0 = mix(vec3(0.04), albedo, metallic);
    vec3 F = F0 + (1.0 - F0) * pow(1.0 - VdotH, 5.0);

    // Trowbridge-Reitz GGX D
    float denomD = NdotH * NdotH * (alpha2 - 1.0) + 1.0;
    float D = alpha2 / max(3.14159265 * denomD * denomD, 1e-5);

    // Schlick-GGX Smith G
    float k = (rough + 1.0) * (rough + 1.0) * 0.125;
    float Gv = NdotV / (NdotV * (1.0 - k) + k);
    float Gl = NdotL / (NdotL * (1.0 - k) + k);
    float G = Gv * Gl;

    vec3 specBRDF = (D * G * F) / max(4.0 * NdotV * NdotL, 1e-4);
    vec3 kD = (vec3(1.0) - F) * (1.0 - metallic);

    // Subtle micro-roughness wrap on very rough mineral/foliage surfaces
    float diffWrap = mix(NdotL, max(dot(n, L) + 0.18, 0.0) / 1.18, rough * 0.25 * (1.0 - metallic));
    float sh = wallShadow(p, L) * cloudShadow(p, L);
    vec3 direct = (kD * albedo / 3.14159265 * diffWrap + specBRDF * NdotL) * uBHLight * 2.65 * sh;

    // Physical Hemisphere Diffuse IBL
    float hemi = dot(n, up) * 0.5 + 0.5;
    vec3 skyIrr = mix(uAmbGround, uAmbSky, hemi) + uHorizon * 0.09 * (1.0 - abs(dot(n, up)));
    vec3 kD_ibl = (vec3(1.0) - F0) * (1.0 - metallic);
    vec3 diffIBL = kD_ibl * albedo * skyIrr * ao * 1.35;

    // Physical Sky + Horizon Specular Reflection IBL
    vec3 Rvec = reflect(-V, n);
    vec3 sharpEnv = mix(skyIrr * 0.9, atmoSky(Rvec), uAtmo * 0.85 + 0.15);
    vec3 blurEnv = mix(sharpEnv, skyIrr * 1.15, rough * rough);
    // Karis analytical environment BRDF approximation
    vec4 c0 = vec4(-1.0, -0.0275, -0.572, 0.022);
    vec4 c1 = vec4(1.0, 0.0425, 1.04, -0.04);
    vec4 r4 = rough * c0 + c1;
    float a004 = min(r4.x * r4.x, exp2(-9.28 * NdotV)) * r4.x + r4.y;
    vec2 AB = vec2(-1.04, 1.04) * a004 + r4.zw;
    float specAO = clamp(pow(NdotV + ao, exp2(-16.0 * rough - 1.0)) - 1.0 + ao, 0.0, 1.0);
    vec3 specIBL = blurEnv * (F0 * AB.x + AB.y) * specAO * (0.65 + 0.55 * sh);

    return direct + diffIBL + specIBL;
  }

  /** Legacy compatibility wrapper mapped cleanly into PBR. */
  vec3 shade(vec3 albedo, vec3 n, vec3 p, float specAmt, float shininess) {
    float rough = clamp(1.0 - sqrt(clamp(shininess / 140.0, 0.0, 1.0)) * 0.72, 0.14, 0.94);
    float met = clamp((specAmt - 0.35) * 1.1, 0.0, 0.85);
    return shadePBR(albedo, n, p, rough, met, 1.0);
  }

  /**
   * Multi-layer altitude-dependent Rayleigh + Mie atmospheric perspective.
   * Integrates optical depth between camera altitude and surface altitude so high-altitude views
   * look through kilometers of blue-gold atmosphere while close-ups remain razor-sharp.
   */
  vec3 applyHaze(vec3 col, vec3 p) {
    vec3 disp = p - uCam;
    float d = length(disp);
    vec3 v = disp / max(d, 1e-3);

    float hCam = clamp(rH(uCam), -200.0, 16000.0);
    float hPt = clamp(rH(p), -200.0, 16000.0);
    // Exponential barometric density integration along segment
    float rhoCam = exp(-max(hCam, 0.0) / uAtmoScaleH);
    float rhoPt = exp(-max(hPt, 0.0) / uAtmoScaleH);
    float avgRho = 0.5 * (rhoCam + rhoPt);
    // Extra lower-valley moisture layer below 900m
    float lowMist = 0.35 * exp(-max(min(hCam, hPt), 0.0) / 650.0) * step(hPt, 1400.0);
    float opticalDepth = d * uFogDensity * (avgRho * 1.35 + lowMist);
    float f = min(1.0 - exp(-opticalDepth), uFogMax);

    vec3 Ls = normalize(uBHPos - uCam);
    float cs = max(dot(v, Ls), 0.0);
    // Deep-space / orbital limb scatter vs in-atmosphere sky scatter
    vec3 orbitalHaze = vec3(0.046, 0.088, 0.158) + uBHLight * (0.024 + 0.09 * pow(cs, 5.0));
    vec3 inAirHaze = atmoSky(v) * vec3(0.92, 0.96, 1.06) + vec3(0.014, 0.026, 0.048);
    vec3 hc = mix(orbitalHaze, inAirHaze, uAtmo);
    return mix(col, hc, f);
  }
`;

/** Shared uniform objects (same references in every material → one update per frame). */
export function createShared(bhPos: THREE.Vector3, maxAnisotropy = 8) {
  const a = RW.atmosphere;
  const bh = RW.blackHole;
  const pbr = createPBRDetailMaps(maxAnisotropy);
  return {
    uBHPos: { value: bhPos.clone() },
    uBHLight: { value: new THREE.Vector3(...bh.light).multiplyScalar(bh.lightIntensity) },
    uCam: { value: new THREE.Vector3() },
    uZenith: { value: new THREE.Vector3(...a.zenith) },
    uHorizon: { value: new THREE.Vector3(...a.horizon) },
    uAtmo: { value: 1 },
    uAtmoTop: { value: a.top },
    uAtmoScaleH: { value: a.scaleHeight },
    uAmbSky: { value: new THREE.Vector3(...a.ambientSky) },
    uAmbGround: { value: new THREE.Vector3(...a.ambientGround) },
    uFogDensity: { value: a.density },
    uFogMax: { value: a.max },
    uTime: { value: 0 },
    uR: { value: R },
    uW: { value: W },
    uWallH: { value: RW.ring.wallHeight },
    uRockTex: { value: pbr.rock },
    uMetalTex: { value: pbr.metal },
    uGroundTex: { value: pbr.ground },
  };
}
export type Shared = ReturnType<typeof createShared>;
