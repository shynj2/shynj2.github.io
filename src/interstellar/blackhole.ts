import * as THREE from 'three';
import { CONFIG, type Tier } from './config';
import { NOISE_GLSL } from './space';

/**
 * Gargantua — a procedurally ray-marched Schwarzschild black hole.
 *
 *  • Each pixel's camera ray is integrated through a simplified null-geodesic equation
 *    (a = -1.5 · h² · r / |r|⁵, units of Rs = 1) inside an "influence sphere".
 *  • Crossings of the disk plane accumulate emission front-to-back → the far side of the
 *    disk appears bent over AND under the shadow (the Interstellar look) for free.
 *  • The final bent direction is re-projected onto the already-rendered star background,
 *    so the real starfield and Milky Way are lensed around the shadow.
 *  • Rendered at reduced resolution into its own target, then composited (premultiplied).
 */

const MAX_STEPS = 240;

export function createBlackHole(tier: Tier) {
  const bhRot = new THREE.Matrix3();
  const tiltM4 = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(CONFIG.blackHole.tilt, 0, CONFIG.blackHole.roll, 'XYZ'));
  const tmpM4 = new THREE.Matrix4();

  const uniforms = {
    uBg: { value: null as THREE.Texture | null },
    uInvProj: { value: new THREE.Matrix4() },
    uCamWorld: { value: new THREE.Matrix4() },
    uViewProj: { value: new THREE.Matrix4() },
    uCamPos: { value: new THREE.Vector3() },
    uBHPos: { value: new THREE.Vector3() },
    uBHScale: { value: CONFIG.blackHole.worldScale },
    uBHRot: { value: bhRot },
    uTime: { value: 0 },
    uSteps: { value: CONFIG.lensing.steps[tier] },
    uLens: { value: CONFIG.lensing.strength },
    uR: { value: CONFIG.lensing.influenceRadius },
    uDiskIn: { value: CONFIG.disk.innerRadius },
    uDiskOut: { value: CONFIG.disk.outerRadius },
    uDiskBright: { value: CONFIG.disk.brightness },
    uDiskSpeed: { value: CONFIG.disk.rotationSpeed },
    uDoppler: { value: CONFIG.disk.doppler },
    uRing: { value: CONFIG.disk.photonRing },
    uGlow: { value: CONFIG.disk.glow },
    uExposure: { value: CONFIG.disk.exposure },
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    depthTest: false,
    depthWrite: false,
    glslVersion: THREE.GLSL3,
    vertexShader: /* glsl */ `
      out vec2 vUv;
      void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      layout(location = 0) out highp vec4 gColor;
      layout(location = 1) out highp vec4 gLens; // xy = where to sample the background, z = on-screen weight
      ${NOISE_GLSL}
      uniform sampler2D uBg;
      uniform mat4 uInvProj, uCamWorld, uViewProj;
      uniform vec3 uCamPos, uBHPos;
      uniform mat3 uBHRot;
      uniform float uBHScale, uTime, uLens, uR, uDiskIn, uDiskOut, uDiskBright, uDiskSpeed, uDoppler, uRing, uGlow, uExposure;
      uniform int uSteps;
      in vec2 vUv;

      vec3 diskRamp(float heat) {
        // dust-brown → ember → amber → white-hot
        vec3 c = mix(vec3(0.32, 0.09, 0.02), vec3(1.0, 0.38, 0.08), smoothstep(0.0, 0.35, heat));
        c = mix(c, vec3(1.0, 0.7, 0.36), smoothstep(0.3, 0.7, heat));
        c = mix(c, vec3(1.0, 0.93, 0.82), smoothstep(0.7, 1.0, heat));
        return c;
      }

      vec4 diskSample(vec3 hit, vec3 vel) {
        float r = length(hit.xz);
        float x = (r - uDiskIn) / (uDiskOut - uDiskIn);
        float ang = atan(hit.z, hit.x);
        float omega = uDiskSpeed * pow(r, -1.5) * 3.0;
        float a2 = ang + uTime * omega;
        vec3 q = vec3(r * 2.4, cos(a2) * 1.7, sin(a2) * 1.7);
        float n = fbm(q);
        float streak = fbm3(vec3(r * 9.0, cos(a2) * 0.6, sin(a2) * 0.6));
        float dens = (0.5 + 0.9 * n) * (0.65 + 0.6 * streak);
        float edge = smoothstep(0.0, 0.05, x) * (1.0 - smoothstep(0.55, 1.0, x));
        float heat = pow(clamp(uDiskIn / r, 0.0, 1.0), 1.15);
        float I = pow(1.0 - clamp(x, 0.0, 1.0), 1.4) * edge * dens;

        // relativistic beaming + gravitational redshift (toned down, Interstellar-style)
        vec3 vd = normalize(vec3(-hit.z, 0.0, hit.x)) * sqrt(0.5 / r);
        vec3 nph = -normalize(vel);
        float b2 = dot(vd, vd);
        float gam = inversesqrt(1.0 - b2);
        float D = 1.0 / (gam * (1.0 - dot(vd, nph)));
        float g = mix(1.0, D, uDoppler) * sqrt(max(1.0 - 1.0 / r, 0.05));
        float boost = pow(g, 3.0);
        vec3 c = diskRamp(clamp(heat * g, 0.0, 1.0));
        float a = clamp(I * 1.8, 0.0, 0.96);
        return vec4(c * I * boost * uDiskBright * 2.2, a);
      }

      vec3 procStars(vec3 d) {
        vec3 cell = floor(d * 260.0);
        float h = hash13(cell);
        return vec3(0.85, 0.9, 1.0) * step(0.992, h) * (h - 0.992) * 90.0;
      }

      void main() {
        vec2 ndc = vUv * 2.0 - 1.0;
        vec4 v = uInvProj * vec4(ndc, 1.0, 1.0);
        v /= v.w;
        vec3 dirW = normalize((uCamWorld * vec4(v.xyz, 0.0)).xyz);

        vec3 ro = uBHRot * ((uCamPos - uBHPos) / uBHScale);
        vec3 rd = normalize(uBHRot * dirW);

        float tca = -dot(ro, rd);
        float oo = dot(ro, ro);
        float b2 = oo - tca * tca;
        float R = uR;
        bool inside = oo < R * R;
        if (!inside && (tca < 0.0 || b2 > R * R)) { gColor = vec4(0.0); gLens = vec4(vUv, 1.0, 1.0); return; }

        vec3 pos = inside ? ro : ro + rd * (tca - sqrt(max(R * R - b2, 0.0)));
        vec3 vel = rd;
        vec3 hv = cross(pos, vel);
        float h2 = dot(hv, hv);

        vec3 col = vec3(0.0);
        float alpha = 0.0;
        float glow = 0.0;
        float minR = 1e9;
        bool absorbed = false;

        vec3 acc = -1.5 * h2 * pos / pow(length(pos), 5.0) * uLens;
        for (int i = 0; i < ${MAX_STEPS}; i++) {
          if (i >= uSteps) break;
          float r = length(pos);
          minR = min(minR, r);
          // adaptive step: fine near the photon sphere, long strides far away
          float dt = clamp(0.045 * r, 0.02, 1.6);
          vec3 prev = pos;
          // velocity Verlet (much less banding than Euler)
          pos += vel * dt + 0.5 * acc * dt * dt;
          vec3 acc2 = -1.5 * h2 * pos / pow(length(pos), 5.0) * uLens;
          vel += 0.5 * (acc + acc2) * dt;
          acc = acc2;

          // thin disk crossing
          if (prev.y * pos.y < 0.0) {
            float f = prev.y / (prev.y - pos.y);
            vec3 hit = mix(prev, pos, f);
            float hr = length(hit.xz);
            if (hr > uDiskIn * 0.92 && hr < uDiskOut) {
              vec4 ds = diskSample(hit, vel);
              col += ds.rgb * (1.0 - alpha);
              alpha += ds.a * (1.0 - alpha);
            }
          }
          // soft volumetric haze hugging the disk
          float rr = length(pos.xz);
          float hz = exp(-pos.y * pos.y * 1.6) * smoothstep(uDiskOut * 1.4, uDiskIn, rr) * smoothstep(uDiskIn * 0.7, uDiskIn * 1.3, rr);
          glow += hz * dt * 0.02 * (1.0 - alpha);

          float rn = length(pos);
          if (rn < 1.0) { absorbed = true; break; }
          if (rn > R * 1.02 && dot(pos, vel) > 0.0) break;
          if (alpha > 0.985) break;
        }

        col += vec3(1.0, 0.55, 0.22) * glow * uGlow * uDiskBright;
        if (!absorbed) {
          float ring = exp(-pow((minR - 1.52) * 13.0, 2.0));
          col += vec3(1.0, 0.86, 0.68) * ring * uRing * uDiskBright * (1.0 - alpha);
        }
        // tone-map the emission
        col = vec3(1.0) - exp(-col * uExposure);

        // background: where should the (full-resolution) star background be sampled?
        vec4 lens = vec4(vUv, 1.0, 1.0);
        if (!absorbed) {
          // fade the (weak) far-field deflection out toward the edge of the integration sphere → no seam
          float bImp = sqrt(max(b2, 0.0));
          vec3 vLocal = normalize(mix(normalize(vel), rd, smoothstep(R * 0.4, R * 0.95, bImp)));
          vec3 dW = normalize(vLocal * uBHRot); // local → world (transpose)
          vec4 clip = uViewProj * vec4(dW, 0.0);
          float inScreen = 0.0;
          vec2 uv = vec2(0.5);
          if (clip.w > 0.0) {
            uv = clip.xy / clip.w * 0.5 + 0.5;
            vec2 e = clamp(min(uv, 1.0 - uv) * 14.0, 0.0, 1.0);
            inScreen = e.x * e.y;
          }
          lens = vec4(clamp(uv, 0.0, 1.0), inScreen, 1.0);
          col += procStars(dW) * (1.0 - inScreen) * (1.0 - alpha);
        } else {
          lens = vec4(vUv, 0.0, 1.0);
        }
        gColor = vec4(col, absorbed ? 1.0 : alpha);
        gLens = lens;
      }
    `,
  });

  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(quad);

  return {
    scene,
    material,
    uniforms,
    /** Position Gargantua; `basis` maps disk-local axes (x right, y disk normal, z toward the viewer) to world. */
    place(pos: THREE.Vector3, basis: THREE.Matrix4) {
      uniforms.uBHPos.value.copy(pos);
      // world → local is the inverse (transpose) of the disk orientation
      bhRot.setFromMatrix4(tmpM4.multiplyMatrices(basis, tiltM4)).transpose();
    },
    update(camera: THREE.PerspectiveCamera, time: number, bg: THREE.Texture) {
      uniforms.uBg.value = bg;
      uniforms.uInvProj.value.copy(camera.projectionMatrixInverse);
      uniforms.uCamWorld.value.copy(camera.matrixWorld);
      uniforms.uViewProj.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      uniforms.uCamPos.value.copy(camera.position);
      uniforms.uTime.value = time;
    },
  };
}

/** Final composite: background + black hole pass (premultiplied) + subtle film grade. */
export function createComposite() {
  const uniforms = {
    uBg: { value: null as THREE.Texture | null },
    uBH: { value: null as THREE.Texture | null },
    uLens: { value: null as THREE.Texture | null },
    uWarm: { value: 0.0 },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    depthTest: false,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uBg, uBH, uLens;
      uniform float uWarm;
      varying vec2 vUv;
      void main() {
        vec4 bh = texture2D(uBH, vUv);      // disk emission (tone-mapped) + opacity
        vec4 L = texture2D(uLens, vUv);     // lensed background lookup
        vec3 bg = texture2D(uBg, L.xy).rgb * L.z;
        vec3 c = bg * (1.0 - bh.a) + bh.rgb;
        // gentle grade: lift blacks a hair toward blue, warm the highlights near Gargantua
        c = c * (1.0 + vec3(0.05, 0.0, -0.04) * uWarm) + vec3(0.002, 0.003, 0.006);
        gl_FragColor = vec4(c, 1.0);
      }
    `,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(quad);
  return { scene, uniforms };
}
