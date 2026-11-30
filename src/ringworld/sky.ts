import * as THREE from 'three';
import { RW, type Tier } from './config';
import { COMMON, NOISE, SKY, type Shared } from './glsl';
import { R } from './ringmath';

/** Deep sky dome (follows the camera, drawn first). */
export function createSky(shared: Shared) {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    uniforms: { ...shared },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = p.xyww;
      }
    `,
    fragmentShader: /* glsl */ `
      ${NOISE}
      ${SKY}
      ${COMMON}
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        // stars fade as the camera sinks into the air; the dusk sky takes over
        vec3 c = skyCol(d) * mix(1.0, ${RW.atmosphere.starsInside.toFixed(3)}, uAtmo) + atmoSky(d) * uAtmo;
        gl_FragColor = vec4(c, 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1000, 48, 32), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return mesh;
}

/**
 * Gargantua as an object in the world: a sphere bounding the region where light bends.
 * Each fragment integrates its camera ray through a Schwarzschild-like geodesic, accumulates
 * the thin accretion disk, and — if the ray escapes — looks up the SAME procedural sky in
 * the bent direction, so the stars are lensed seamlessly around the shadow.
 */
export function createBlackHole(tier: Tier, bhPos: THREE.Vector3, viewFrom: THREE.Vector3, shared: Shared) {
  const C = RW.blackHole;
  const scale = C.scale;
  const radius = C.influence * scale;

  // disk orientation: nearly edge-on as seen from the main vantage points
  const v = viewFrom.clone().sub(bhPos).normalize(); // toward the viewer
  const up0 = new THREE.Vector3(0, 0, 0).sub(bhPos).normalize(); // toward the ring axis region
  const n = up0.clone().sub(v.clone().multiplyScalar(up0.dot(v))).normalize();
  const right = new THREE.Vector3().crossVectors(n, v).normalize();
  n.applyAxisAngle(right, C.tilt).applyAxisAngle(v, C.roll);
  const zAx = new THREE.Vector3().crossVectors(right, n).normalize();
  const xAx = new THREE.Vector3().crossVectors(n, zAx).normalize();
  const basis = new THREE.Matrix3().set(xAx.x, n.x, zAx.x, xAx.y, n.y, zAx.y, xAx.z, n.z, zAx.z);
  const toLocal = basis.clone().transpose();

  const uniforms = {
    ...shared,
    uBH: { value: bhPos.clone() },
    uRot: { value: toLocal },
    uScale: { value: scale },
    uRad: { value: C.influence },
    uSteps: { value: C.steps[tier] },
    uTime: { value: 0 },
    uDiskIn: { value: C.diskIn },
    uDiskOut: { value: C.diskOut },
    uBright: { value: C.brightness },
    uDoppler: { value: C.doppler },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec3 vW;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vW = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      ${NOISE}
      ${SKY}
      ${COMMON}
      uniform vec3 uBH;
      uniform mat3 uRot;
      uniform float uScale, uRad, uDiskIn, uDiskOut, uBright, uDoppler;
      uniform int uSteps;
      varying vec3 vW;

      vec3 diskRamp(float heat) {
        vec3 c = mix(vec3(0.32, 0.09, 0.02), vec3(1.0, 0.38, 0.08), smoothstep(0.0, 0.35, heat));
        c = mix(c, vec3(1.0, 0.7, 0.36), smoothstep(0.3, 0.7, heat));
        return mix(c, vec3(1.0, 0.93, 0.82), smoothstep(0.7, 1.0, heat));
      }
      vec4 diskSample(vec3 hit, vec3 vel) {
        float r = length(hit.xz);
        float x = (r - uDiskIn) / (uDiskOut - uDiskIn);
        float ang = atan(hit.z, hit.x);
        float a2 = ang + uTime * 0.45 * pow(r, -1.5) * 3.0;
        float n = fbm(vec3(r * 2.4, cos(a2) * 1.7, sin(a2) * 1.7));
        float streak = fbm3(vec3(r * 9.0, cos(a2) * 0.6, sin(a2) * 0.6));
        float dens = (0.5 + 0.9 * n) * (0.65 + 0.6 * streak);
        float edge = smoothstep(0.0, 0.05, x) * (1.0 - smoothstep(0.55, 1.0, x));
        float heat = pow(clamp(uDiskIn / r, 0.0, 1.0), 1.15);
        float I = pow(1.0 - clamp(x, 0.0, 1.0), 1.4) * edge * dens;
        vec3 vd = normalize(vec3(-hit.z, 0.0, hit.x)) * sqrt(0.5 / r);
        vec3 nph = -normalize(vel);
        float gam = inversesqrt(1.0 - dot(vd, vd));
        float D = 1.0 / (gam * (1.0 - dot(vd, nph)));
        float g = mix(1.0, D, uDoppler) * sqrt(max(1.0 - 1.0 / r, 0.05));
        vec3 c = diskRamp(clamp(heat * g, 0.0, 1.0));
        return vec4(c * I * pow(g, 3.0) * uBright * 2.2, clamp(I * 1.8, 0.0, 0.96));
      }

      void main() {
        vec3 rdW = normalize(vW - cameraPosition);
        vec3 ro = uRot * ((cameraPosition - uBH) / uScale);
        vec3 rd = normalize(uRot * rdW);
        float tca = -dot(ro, rd);
        float b2 = dot(ro, ro) - tca * tca;
        float Rr = uRad;
        vec3 pos = ro + rd * max(tca - sqrt(max(Rr * Rr - b2, 0.0)), 0.0);
        vec3 vel = rd;
        vec3 hv = cross(pos, vel);
        float h2 = dot(hv, hv);
        vec3 col = vec3(0.0);
        float alpha = 0.0, glow = 0.0, minR = 1e9;
        bool absorbed = false;
        float l0 = max(length(pos), 0.5);
        vec3 acc = -1.5 * h2 * pos / (l0 * l0 * l0 * l0 * l0);
        for (int i = 0; i < 240; i++) {
          if (i >= uSteps) break;
          float r = length(pos);
          minR = min(minR, r);
          float dt = clamp(0.05 * r, 0.02, 1.8);
          vec3 prev = pos;
          pos += vel * dt + 0.5 * acc * dt * dt;
          float l1 = max(length(pos), 0.5);
          vec3 acc2 = -1.5 * h2 * pos / (l1 * l1 * l1 * l1 * l1);
          vel += 0.5 * (acc + acc2) * dt;
          acc = acc2;
          if (prev.y * pos.y < 0.0) {
            vec3 hit = mix(prev, pos, prev.y / (prev.y - pos.y));
            float hr = length(hit.xz);
            if (hr > uDiskIn * 0.92 && hr < uDiskOut) {
              vec4 ds = diskSample(hit, vel);
              col += ds.rgb * (1.0 - alpha);
              alpha += ds.a * (1.0 - alpha);
            }
          }
          float rr = length(pos.xz);
          float hz = exp(-pos.y * pos.y * 1.6) * smoothstep(uDiskOut * 1.4, uDiskIn, rr) * smoothstep(uDiskIn * 0.7, uDiskIn * 1.3, rr);
          glow += hz * dt * 0.02 * (1.0 - alpha);
          float rn = length(pos);
          if (rn < 1.0) { absorbed = true; break; }
          if (rn > Rr * 1.02 && dot(pos, vel) > 0.0) break;
          if (alpha > 0.985) break;
        }
        col += vec3(1.0, 0.55, 0.22) * glow * 0.85 * uBright;
        // soft HDR shoulder on the emission only, so the disk blooms but keeps its structure
        col = col / (1.0 + col * 0.35) * 1.5;
        // seen through the air the disk is a little softened
        col *= mix(1.0, 0.82, uAtmo);
        float starK = mix(1.0, ${RW.atmosphere.starsInside.toFixed(3)}, uAtmo);
        if (!absorbed) {
          float dr = (minR - 1.52) * 13.0;
          col += vec3(1.0, 0.86, 0.68) * exp(-dr * dr) * 0.6 * uBright * (1.0 - alpha);
          float bImp = sqrt(max(b2, 0.0));
          vec3 vL = normalize(mix(normalize(vel), rd, smoothstep(Rr * 0.45, Rr * 0.97, bImp)));
          vec3 dW = normalize(transpose(uRot) * vL);
          col += skyCol(dW) * starK * (1.0 - alpha);
        }
        // in-scattered sky in front of it (the shadow stays a darker disc in the dusk sky)
        col += atmoSky(rdW) * uAtmo * (absorbed ? 0.5 : mix(1.0, 0.6, alpha));
        // never let a NaN/Inf reach the bloom pass (it would black out the whole frame)
        if (any(isnan(col)) || any(isinf(col))) col = vec3(0.0);
        gl_FragColor = vec4(min(col, vec3(40.0)), 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 64, 48), mat);
  mesh.position.copy(bhPos);
  mesh.renderOrder = -5;
  mesh.frustumCulled = false;
  return { mesh, uniforms, radius, distanceTo: (p: THREE.Vector3) => p.distanceTo(bhPos) };
}

export { R };
