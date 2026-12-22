/** The Three.js options surface. Loaded only when the Options tab opens. */
import {
  AmbientLight, BufferAttribute, BufferGeometry, CanvasTexture, Color, DirectionalLight, DoubleSide, Group, Line, LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, PerspectiveCamera, PlaneGeometry, Raycaster, Scene, SphereGeometry, SRGBColorSpace, Sprite, SpriteMaterial, Vector2, Vector3, WebGLRenderer,
} from "three";
import type { Material, Object3D } from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { FONT, T } from "../../lib/panels";
import { heightOf } from "../../quant/surfaceGrid";
import type { Grid } from "../../quant/surfaceGrid";
import { rampColor } from "./colors";

export interface Marker { strike: number; label: string; color: string; text: string }
export interface Hover { row: number; col: number; x: number; y: number }
export interface SceneInput { grid: Grid; markers: Marker[]; strikeLabel: (k: number) => string; valueLabel: (v: number) => string }

const W = 10, D = 7, H = 3.6; // strike, days and value axes, in scene units

export class SurfaceScene {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(42, 1, 0.1, 100);
  private readonly controls: OrbitControls;
  private readonly content = new Group();
  private readonly cursor = new Mesh(new SphereGeometry(0.09, 16, 12), new MeshBasicMaterial({ color: T.text }));
  private readonly ray = new Raycaster();
  private readonly watcher: ResizeObserver;
  private mesh: Mesh | null = null;
  private input: SceneInput | null = null;
  private frame = 0;
  private dirty = true;

  /** Throws if the browser has no WebGL; the caller then shows the flat map. */
  constructor(private readonly host: HTMLElement, private readonly onHover: (h: Hover | null) => void, onLost: () => void) {
    this.renderer = new WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.scene.background = new Color(T.paper);
    const el = this.renderer.domElement;
    el.setAttribute("role", "img");
    el.setAttribute("aria-label", "3D options surface. Drag to rotate, scroll to zoom, right-drag to pan.");
    host.prepend(el);
    const key = new DirectionalLight(0xffffff, 1.3); key.position.set(-4, 9, 6);
    this.cursor.visible = false;
    this.scene.add(new AmbientLight(0xffffff, 2.1), key, this.content, this.cursor);
    this.controls = new OrbitControls(this.camera, el);
    Object.assign(this.controls, { enableDamping: true, dampingFactor: 0.09, minDistance: 6, maxDistance: 32, maxPolarAngle: Math.PI * 0.45 });
    el.style.touchAction = "pan-y"; // on phones, swiping up and down still scrolls the page
    this.controls.addEventListener("change", () => { this.dirty = true; });
    this.resetView();
    el.addEventListener("pointermove", this.move);
    el.addEventListener("pointerdown", this.move);
    el.addEventListener("pointerleave", this.leave);
    el.addEventListener("webglcontextlost", (e) => { e.preventDefault(); onLost(); });
    this.watcher = new ResizeObserver(() => this.resize());
    this.watcher.observe(host);
    this.resize();
    this.loop();
  }

  resetView(): void {
    const narrow = this.host.clientWidth < 600;
    this.camera.position.set(narrow ? -7.8 : -6.8, narrow ? 9 : 7.2, narrow ? 16 : 11.4);
    this.controls.target.set(0.3, 0.8, 0);
    this.controls.update();
    this.dirty = true;
  }

  show(input: SceneInput): void {
    this.input = input;
    this.clear();
    const { grid } = input, rows = grid.rows.length, cols = grid.strikes.length;
    const pos = new Float32Array(rows * cols * 3), col = new Float32Array(rows * cols * 3), c = new Color();
    for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) {
      const i = (r * cols + k) * 3, h = heightOf(grid, grid.values[r]![k]!);
      this.point(r, k).toArray(pos, i);
      c.set(rampColor(grid.metric, h)).toArray(col, i);
    }
    const tri: number[] = [], wire: number[] = [];
    for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) {
      const a = r * cols + k;
      if (r < rows - 1 && k < cols - 1) tri.push(a, a + cols, a + 1, a + 1, a + cols, a + cols + 1);
      // Bright lines only at real expiries, plus every other strike, so the mesh stays readable.
      if (k < cols - 1 && grid.rows[r]!.expiry) wire.push(a, a + 1);
      if (r < rows - 1 && k % 2 === 0) wire.push(a, a + cols);
    }
    const geo = new BufferGeometry();
    geo.setAttribute("position", new BufferAttribute(pos, 3));
    geo.setAttribute("color", new BufferAttribute(col, 3));
    geo.setIndex(tri);
    geo.computeVertexNormals();
    this.mesh = new Mesh(geo, new MeshStandardMaterial({ vertexColors: true, side: DoubleSide, roughness: 0.75, metalness: 0, flatShading: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }));
    const lines = new BufferGeometry();
    lines.setAttribute("position", geo.getAttribute("position"));
    lines.setIndex(wire);
    this.content.add(this.mesh, new LineSegments(lines, new LineBasicMaterial({ color: T.text, transparent: true, opacity: 0.5 })));
    this.axes(input);
    for (const m of input.markers) this.marker(m, input);
    this.leave();
    this.dirty = true;
  }

  dispose(): void {
    cancelAnimationFrame(this.frame);
    this.watcher.disconnect();
    this.clear();
    this.controls.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  /** Time axis is a square root scale: near expiries would otherwise be squashed together. */
  private z(dte: number): number {
    const rows = this.input!.grid.rows, a = Math.sqrt(rows[0]!.dte), b = Math.sqrt(rows[rows.length - 1]!.dte);
    return D / 2 - D * (Math.sqrt(dte) - a) / (b - a || 1);
  }
  private x(strike: number): number {
    const s = this.input!.grid.strikes;
    return W * ((strike - s[0]!) / (s[s.length - 1]! - s[0]!) - 0.5);
  }
  private point(r: number, k: number): Vector3 {
    const g = this.input!.grid;
    return new Vector3(this.x(g.strikes[k]!), H * heightOf(g, g.values[r]![k]!), this.z(g.rows[r]!.dte));
  }

  private axes({ grid, strikeLabel, valueLabel }: SceneInput): void {
    const pts: number[] = [], s = grid.strikes, last = s.length - 1;
    const seg = (...p: number[]): void => { pts.push(...p); };
    for (let i = 0; i <= 6; i++) {
      const k = s[Math.round(i * last / 6)]!, x = this.x(k);
      seg(x, 0, -D / 2, x, 0, D / 2);
      this.text(strikeLabel(k), new Vector3(x, -0.05, D / 2 + 0.55), T.dim);
    }
    let prev = Infinity;
    for (const r of grid.rows) {
      if (!r.expiry) continue;
      const z = this.z(r.dte);
      seg(-W / 2, 0, z, W / 2, 0, z);
      if (Math.abs(prev - z) > 0.55) { this.text(`${Math.max(0, Math.round(r.dte))}d`, new Vector3(W / 2 + 0.8, -0.05, z), T.dim); prev = z; }
    }
    const bound = Math.max(Math.abs(grid.min), Math.abs(grid.max)), signed = grid.metric === "gex";
    for (let i = 0; i <= 4; i++) {
      const y = H * i / 4, v = signed ? bound * (i / 2 - 1) : grid.min + (grid.top - grid.min) * i / 4;
      seg(-W / 2, y, -D / 2, W / 2, y, -D / 2);
      this.text(valueLabel(v) + (i === 4 && grid.top < grid.max ? " or more" : ""), new Vector3(-W / 2 - 0.6, y, -D / 2), T.dim);
    }
    this.text("Strike", new Vector3(0, -0.1, D / 2 + 1.3), T.text, 1.15);
    this.text("Days to expiry", new Vector3(W / 2 + 3.2, -0.1, 0.8), T.text, 1.15);
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(pts), 3));
    this.content.add(new LineSegments(g, new LineBasicMaterial({ color: "#cbbfa9" })));
  }

  private marker(m: Marker, { grid }: SceneInput): void {
    const s = grid.strikes;
    if (m.strike < s[0]! || m.strike > s[s.length - 1]!) return;
    const x = this.x(m.strike), plane = new Mesh(new PlaneGeometry(D, H + 0.5), new MeshBasicMaterial({ color: m.color, transparent: true, opacity: 0.28, side: DoubleSide, depthWrite: false }));
    plane.rotation.y = Math.PI / 2; plane.position.set(x, (H + 0.5) / 2, 0);
    const top = H + 0.5, frame = new BufferGeometry().setFromPoints([[0, -1], [top, -1], [top, 1], [0, 1], [0, -1]].map(([y, z]) => new Vector3(x, y!, z! * D / 2)));
    this.content.add(plane, new Line(frame, new LineBasicMaterial({ color: m.color })));
    this.text(m.label, new Vector3(x, top + (m.color === T.pain ? 0.8 : 0.3), -D / 2), m.text, 1.15);
  }

  private text(str: string, at: Vector3, color: string, size = 1): void {
    const c = document.createElement("canvas"), g = c.getContext("2d")!, font = "40px " + FONT;
    g.font = font; c.width = Math.ceil(g.measureText(str).width) + 16; c.height = 56;
    g.font = font; g.fillStyle = color; g.textBaseline = "middle"; g.fillText(str, 8, 30);
    const map = new CanvasTexture(c); map.colorSpace = SRGBColorSpace;
    const sp = new Sprite(new SpriteMaterial({ map, transparent: true, depthTest: false }));
    sp.scale.set(0.42 * size * c.width / c.height, 0.42 * size, 1); sp.position.copy(at); sp.renderOrder = 5;
    this.content.add(sp);
  }

  private clear(): void {
    for (const o of [...this.content.children]) {
      this.content.remove(o);
      const { geometry, material } = o as Object3D & { geometry?: BufferGeometry; material?: Material & { map?: CanvasTexture | null } };
      if (!(o instanceof Sprite)) geometry?.dispose(); // sprites share one geometry
      material?.map?.dispose(); material?.dispose();
    }
    this.mesh = null;
  }

  private readonly move = (e: PointerEvent): void => {
    if (!this.mesh || !this.input) return;
    if (e.buttons && e.type === "pointermove") { this.leave(); return; } // rotating or panning
    const box = this.renderer.domElement.getBoundingClientRect(), x = e.clientX - box.left, y = e.clientY - box.top;
    this.ray.setFromCamera(new Vector2(2 * x / box.width - 1, 1 - 2 * y / box.height), this.camera);
    const hit = this.ray.intersectObject(this.mesh)[0];
    if (!hit?.face) { this.leave(); return; }
    const cols = this.input.grid.strikes.length;
    const best = [hit.face.a, hit.face.b, hit.face.c].map((i) => ({ i, d: this.point(Math.floor(i / cols), i % cols).distanceTo(hit.point) })).reduce((a, b) => b.d < a.d ? b : a);
    const row = Math.floor(best.i / cols), col = best.i % cols;
    this.cursor.position.copy(this.point(row, col)); this.cursor.visible = true; this.dirty = true;
    this.onHover({ row, col, x, y });
  };
  private readonly leave = (): void => {
    if (this.cursor.visible) { this.cursor.visible = false; this.dirty = true; }
    this.onHover(null);
  };

  private resize(): void {
    const w = this.host.clientWidth, h = this.host.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    this.dirty = true;
  }
  private readonly loop = (): void => {
    this.frame = requestAnimationFrame(this.loop);
    if (!this.host.offsetParent) return; // another tab is open
    this.controls.update();
    if (this.dirty) { this.dirty = false; this.renderer.render(this.scene, this.camera); }
  };
}
