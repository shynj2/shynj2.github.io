import * as THREE from 'three';
import { CSS3DObject, CSS3DRenderer } from 'three/addons/renderers/CSS3DRenderer.js';
import { CONFIG } from './config';
import { BH_POS, type Layout, type PanelState } from './path';

const ss = THREE.MathUtils.smoothstep;
const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _q2 = new THREE.Quaternion();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _bhNdc = new THREE.Vector3();
const _pNdc = new THREE.Vector3();

export interface PanelRenderer {
  readonly kind: 'css' | 'hic';
  /** called after a (re)layout */
  attach(layout: Layout): void;
  /** apply pose + per-panel effects; `holder` objects carry world transforms */
  sync(layout: Layout, camera: THREE.PerspectiveCamera): void;
  render(camera: THREE.PerspectiveCamera): void;
  setSize(w: number, h: number): void;
  holders: Map<HTMLElement, THREE.Object3D>;
  dispose(): void;
}

/* ───────────────────────── shared motion rig ───────────────────────── */

export class PanelRig {
  hovering = 0;
  constructor(private reduced: boolean) {}

  bindPointer(panels: PanelState[]) {
    panels.forEach((p) => {
      const el = p.el;
      if (el.dataset.rigBound) return;
      el.dataset.rigBound = '1';
      const state = () => (el as unknown as { __state?: PanelState }).__state;
      el.addEventListener('pointermove', (e) => {
        const r = el.getBoundingClientRect();
        if (r.width < 2 || r.height < 2) return;
        state()?.hoverTarget.set(THREE.MathUtils.clamp(((e.clientX - r.left) / r.width - 0.5) * 2, -1, 1), THREE.MathUtils.clamp(((e.clientY - r.top) / r.height - 0.5) * 2, -1, 1));
      });
      el.addEventListener('pointerleave', () => state()?.hoverTarget.set(0, 0));
      el.addEventListener('focusin', () => state()?.hoverTarget.set(0, -0.35));
      el.addEventListener('focusout', () => state()?.hoverTarget.set(0, 0));
    });
  }

  update(layout: Layout, _k: number, dt: number, _time: number, camera: THREE.PerspectiveCamera, holders: Map<HTMLElement, THREE.Object3D>) {
    camera.getWorldDirection(_fwd);
    _bhNdc.copy(BH_POS).project(camera);
    const bhBehind = _w.copy(BH_POS).sub(camera.position).dot(_fwd) < 0;
    const bhDist = camera.position.distanceTo(BH_POS);
    const heatBase = THREE.MathUtils.clamp(1 - (bhDist - 420) / 1200, 0, 1);
    const [fadeFar, fadeNear] = CONFIG.panels.fadeIn;

    layout.panels.forEach((p) => {
      (p.el as unknown as { __state?: PanelState }).__state = p;
      const obj = holders.get(p.el);
      if (!obj) return;

      const pos = _v.copy(p.pos);
      const q = _q.copy(p.quat);

      // hover: project tiles lift off the strip and tilt toward the cursor
      p.hover.lerp(p.hoverTarget, 1 - Math.exp(-dt * 6));
      if (p.kind === 'card') {
        const amt = Math.min(1, p.hover.length() * 1.6);
        pos.addScaledVector(p.normal, amt * CONFIG.panels.hoverLift);
        if (!this.reduced) {
          const ht = CONFIG.panels.hoverTilt;
          // local x = across the strip, local y = along it
          _e.set(p.hover.y * ht, p.hover.x * ht, 0);
          q.multiply(_q2.setFromEuler(_e));
        }
      }

      // visibility along the strip: fade in from far ahead; park once the whole panel is behind us
      const halfDepth = (p.pxH * p.scale) / 2;
      const toC = _w.copy(pos).sub(camera.position);
      const dist = toC.length();
      const farEdge = _a.copy(pos).addScaledVector(p.fwd, halfDepth).sub(camera.position).dot(_fwd);
      const nearEdge = _b.copy(pos).addScaledVector(p.fwd, -halfDepth).sub(camera.position).dot(_fwd);
      let op = 1 - ss(dist, fadeNear, fadeFar);
      op *= ss(farEdge, 0.5, 6);
      // as it slides under the camera it dims out (and CSS never has to draw it crossing the camera plane)
      op *= ss(nearEdge, -halfDepth * 0.9, 1.0);
      // viewed from below / edge-on (shouldn't happen, but never show mirrored text)
      if (_c.copy(camera.position).sub(pos).dot(p.normal) < 0.05) op = 0;
      p.opacity = op;
      // CSS perspective can't clip geometry that crosses the camera plane: hide those too
      p.hidden = op < 0.004 || farEdge < 0.5;

      obj.position.copy(pos);
      obj.quaternion.copy(q);
      obj.scale.setScalar(p.scale);

      // accretion-disk light raking across the strip
      _pNdc.copy(pos).project(camera);
      const sweep = bhBehind ? 0.5 : THREE.MathUtils.clamp(0.5 + (_bhNdc.x - _pNdc.x) * 0.85, -0.35, 1.35);
      const heat = (bhBehind ? 0.25 : 1) * (0.1 + heatBase * 1.0);
      (p as PanelState & { sweep?: number; heat?: number }).sweep = sweep;
      (p as PanelState & { sweep?: number; heat?: number }).heat = heat;
    });
  }
}

/* ───────────────────────── CSS3D fallback renderer ───────────────────────── */

export class CSSPanels implements PanelRenderer {
  readonly kind = 'css' as const;
  renderer = new CSS3DRenderer();
  scene = new THREE.Scene();
  holders = new Map<HTMLElement, THREE.Object3D>();
  private last = new Map<HTMLElement, { o: number; s: number; h: number; pe: string }>();

  constructor(main: HTMLElement, els: HTMLElement[]) {
    const dom = this.renderer.domElement;
    dom.classList.add('css3d-layer');
    main.prepend(dom);
    // Focusing an element inside an overflow:hidden layer can scroll it — pin it.
    dom.addEventListener('scroll', () => {
      dom.scrollTop = 0;
      dom.scrollLeft = 0;
    });
    els.forEach((el) => {
      const obj = new CSS3DObject(el);
      el.style.userSelect = ''; // CSS3DObject disables selection; we want real, selectable text
      el.style.webkitUserSelect = '';
      this.scene.add(obj);
      this.holders.set(el, obj);
    });
  }

  attach() {}

  sync(layout: Layout) {
    layout.panels.forEach((p) => {
      const el = p.el;
      const st = p as PanelState & { sweep?: number; heat?: number };
      const prev = this.last.get(el) ?? { o: -1, s: -9, h: -9, pe: '' };
      const o = Math.round(p.opacity * 100) / 100;
      if (o !== prev.o) el.style.opacity = String(o);
      const s = Math.round((st.sweep ?? 0.5) * 200) / 200;
      const h = Math.round((st.heat ?? 0) * 100) / 100;
      if (s !== prev.s) el.style.setProperty('--sweep', String(s));
      if (h !== prev.h) el.style.setProperty('--heat', String(h));
      const pe = p.hidden || p.opacity < 0.3 ? 'none' : 'auto';
      if (pe !== prev.pe) {
        el.style.pointerEvents = pe;
        el.classList.toggle('is-ghost', pe === 'none');
      }
      // Park panels that are behind the camera: CSS perspective would mirror them.
      const obj = this.holders.get(el)!;
      if (p.hidden) obj.scale.setScalar(1e-5);
      this.last.set(el, { o, s, h, pe });
    });
  }

  render(camera: THREE.PerspectiveCamera) {
    this.renderer.render(this.scene, camera);
  }

  setSize(w: number, h: number) {
    this.renderer.setSize(w, h);
  }

  dispose() {
    this.renderer.domElement.remove();
  }
}

/* ───────────────────────── HTML-in-canvas renderer ───────────────────────── */

type HicCanvas = HTMLCanvasElement & {
  requestPaint: () => void;
  onpaint: ((e: Event & { changedElements?: Element[] }) => void) | null;
  getElementImageDefaultSize?: (el: Element) => { width: number; height: number };
  updateElementGeometry?: (el: Element, o: { canvasTransform: DOMMatrix }) => void;
};
type HicGL = WebGL2RenderingContext & {
  texElementSubImage2D?: (t: number, l: number, x: number, y: number, el: Element) => void;
  texElementImage2D?: (...a: unknown[]) => void;
};

const PANEL_VS = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
const PANEL_FS = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uOpacity, uSweep, uHeat, uReady;
  varying vec2 vUv;
  void main() {
    vec4 t = texture2D(uMap, vec2(vUv.x, 1.0 - vUv.y));
    float band = exp(-pow((vUv.x - uSweep) * 3.4, 2.0));
    vec3 warm = vec3(1.0, 0.66, 0.36);
    vec3 c = t.rgb + warm * band * uHeat * 0.2 * t.a;
    // rim of disk light on the edge facing Gargantua
    float rim = uSweep > 0.5 ? smoothstep(0.992, 1.0, vUv.x) : smoothstep(0.008, 0.0, vUv.x);
    c += warm * rim * uHeat * 0.5;
    gl_FragColor = vec4(c, t.a * uOpacity * uReady);
  }
`;

export class HICPanels implements PanelRenderer {
  readonly kind = 'hic' as const;
  holders = new Map<HTMLElement, THREE.Object3D>();
  private tex = new Map<HTMLElement, { gl: WebGLTexture; three: THREE.Texture; w: number; h: number; mat: THREE.ShaderMaterial }>();
  private _m = new THREE.Matrix4();
  private _l = new THREE.Matrix4();
  private _v2c = new THREE.Matrix4();
  private cssW = 1;
  private cssH = 1;
  geometryApi: 'update' | 'transform' = 'transform';

  constructor(
    private canvas: HicCanvas,
    private renderer: THREE.WebGLRenderer,
    private scene: THREE.Scene,
    private els: HTMLElement[],
  ) {
    const gl = renderer.getContext() as HicGL;
    this.geometryApi = typeof canvas.updateElementGeometry === 'function' ? 'update' : 'transform';
    els.forEach((el) => {
      el.setAttribute('drawable', '');
      if (this.geometryApi === 'transform') el.style.transformOrigin = '0 0';
      canvas.appendChild(el);
      const glTex = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, glTex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
      const three = new THREE.ExternalTexture(glTex);
      const mat = new THREE.ShaderMaterial({
        uniforms: { uMap: { value: three }, uOpacity: { value: 0 }, uSweep: { value: 0.5 }, uHeat: { value: 0 }, uReady: { value: 0 } },
        vertexShader: PANEL_VS,
        fragmentShader: PANEL_FS,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -4,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
      mesh.renderOrder = 10;
      scene.add(mesh);
      this.holders.set(el, mesh);
      this.tex.set(el, { gl: glTex, three, w: 1, h: 1, mat });
    });
    renderer.resetState();
  }

  private stamp = new Map<Element, number>();

  /**
   * Read uploaded snapshots back and confirm they actually contain pixels.
   * Experimental builds can expose the API yet hand back transparent images — then we fall back.
   */
  verify(): { ok: boolean; blank: string[] } {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const fb = gl.createFramebuffer();
    const blank: string[] = [];
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    this.tex.forEach((rec, el) => {
      if (rec.w < 2 || rec.h < 2) {
        blank.push(el.dataset.panel || '?');
        return;
      }
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, rec.gl, 0);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) return; // can't tell — trust it
      const buf = new Uint8Array(rec.w * rec.h * 4);
      gl.readPixels(0, 0, rec.w, rec.h, gl.RGBA, gl.UNSIGNED_BYTE, buf);
      let lit = 0;
      for (let i = 3; i < buf.length; i += 64) if (buf[i] > 8) lit++;
      if (lit < 4) blank.push(el.dataset.panel || '?');
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(fb);
    this.renderer.resetState();
    return { ok: blank.length === 0, blank };
  }

  /** Re-upload visible panels whose snapshot is older than `maxAge` ms (covers elements a paint event didn't report). */
  refreshStale(now: number, maxAge = 700) {
    this.holders.forEach((mesh, el) => {
      if (!mesh.visible) return;
      if (now - (this.stamp.get(el) ?? -1e9) > maxAge) this.upload(el as HTMLElement);
    });
  }

  /** Upload the freshest snapshot of an element into its texture. Throws if unsupported. */
  upload(el: HTMLElement) {
    const rec = this.tex.get(el);
    if (!rec) return;
    this.stamp.set(el, performance.now());
    const gl = this.renderer.getContext() as HicGL;
    const size = this.canvas.getElementImageDefaultSize?.(el) ?? {
      width: Math.ceil(el.offsetWidth * this.renderer.getPixelRatio()),
      height: Math.ceil(el.offsetHeight * this.renderer.getPixelRatio()),
    };
    const w = Math.max(1, Math.round(size.width));
    const h = Math.max(1, Math.round(size.height));
    gl.bindTexture(gl.TEXTURE_2D, rec.gl);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    if (typeof gl.texElementSubImage2D === 'function') {
      if (w !== rec.w || h !== rec.h) {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        rec.w = w;
        rec.h = h;
      }
      gl.texElementSubImage2D(gl.TEXTURE_2D, 0, 0, 0, el);
    } else if (typeof gl.texElementImage2D === 'function') {
      try {
        gl.texElementImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, el);
      } catch {
        gl.texElementImage2D(gl.TEXTURE_2D, gl.RGBA8, el);
      }
      rec.w = w;
      rec.h = h;
    } else {
      throw new Error('No HTML-in-canvas WebGL upload method');
    }
    rec.mat.uniforms.uReady.value = 1;
    this.renderer.resetState();
  }

  attach(layout: Layout) {
    layout.panels.forEach((p) => {
      p.el.style.pointerEvents = 'auto';
    });
  }

  sync(layout: Layout, camera: THREE.PerspectiveCamera) {
    // V2C maps clip space → canvas CSS pixels (y down)
    this._v2c.set(this.cssW / 2, 0, 0, this.cssW / 2, 0, -this.cssH / 2, 0, this.cssH / 2, 0, 0, 1, 0, 0, 0, 0, 1);
    layout.panels.forEach((p) => {
      const mesh = this.holders.get(p.el) as THREE.Mesh;
      const rec = this.tex.get(p.el)!;
      const st = p as PanelState & { sweep?: number; heat?: number };
      // keep geometry matched to the live element box
      const w = p.el.offsetWidth || p.pxW;
      const h = p.el.offsetHeight || p.pxH;
      mesh.scale.set(w * p.scale, h * p.scale, 1);
      mesh.visible = !p.hidden;
      rec.mat.uniforms.uOpacity.value = p.opacity;
      rec.mat.uniforms.uSweep.value = st.sweep ?? 0.5;
      rec.mat.uniforms.uHeat.value = st.heat ?? 0;
      mesh.updateMatrixWorld();

      // Element CSS box → plane local (−.5..+.5) → world → clip → canvas CSS px
      this._l.set(1 / w, 0, 0, -0.5, 0, -1 / h, 0, 0.5, 0, 0, 1, 0, 0, 0, 0, 1);
      const m = this._m.copy(this._v2c).multiply(camera.projectionMatrix).multiply(camera.matrixWorldInverse).multiply(mesh.matrixWorld).multiply(this._l);
      const dm = p.hidden ? new DOMMatrix([0, 0, 0, 0, -9999, -9999]) : DOMMatrix.fromFloat64Array(new Float64Array(m.elements));
      try {
        if (this.geometryApi === 'update') this.canvas.updateElementGeometry!(p.el, { canvasTransform: dm });
        else p.el.style.transform = dm.toString();
      } catch {
        /* geometry sync is best-effort */
      }
      const pe = p.hidden || p.opacity < 0.3 ? 'none' : 'auto';
      if (p.el.style.pointerEvents !== pe) p.el.style.pointerEvents = pe;
    });
  }

  render() {
    /* panels are meshes inside the foreground scene */
  }

  setSize(w: number, h: number) {
    this.cssW = w;
    this.cssH = h;
  }

  /** Move panels back out (used when the experimental path fails). */
  dispose() {
    const gl = this.renderer.getContext();
    this.els.forEach((el) => {
      el.removeAttribute('drawable');
      el.style.transform = '';
      el.style.transformOrigin = '';
      const mesh = this.holders.get(el);
      if (mesh) this.scene.remove(mesh);
      const rec = this.tex.get(el);
      if (rec) gl.deleteTexture(rec.gl);
    });
    this.holders.clear();
    this.tex.clear();
  }
}
