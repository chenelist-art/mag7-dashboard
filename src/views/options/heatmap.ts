/** Flat map of the same grid. Used when WebGL is missing, or when the user picks it. */
import { FONT, T } from "../../lib/panels";
import { heightOf } from "../../quant/surfaceGrid";
import { rampColor } from "./colors";
import type { Hover, SceneInput } from "./surface3d";

export class FlatMap {
  private readonly canvas = document.createElement("canvas");
  private readonly watcher: ResizeObserver;
  private input: SceneInput | null = null;
  constructor(private readonly host: HTMLElement, private readonly onHover: (h: Hover | null) => void) {
    this.canvas.setAttribute("role", "img");
    this.canvas.setAttribute("aria-label", "Flat map of the options surface: strikes across, expiries down.");
    host.prepend(this.canvas);
    this.canvas.addEventListener("pointermove", this.move);
    this.canvas.addEventListener("pointerdown", this.move);
    this.canvas.addEventListener("pointerleave", () => onHover(null));
    this.watcher = new ResizeObserver(() => this.paint());
    this.watcher.observe(host);
  }
  show(input: SceneInput): void { this.input = input; this.onHover(null); this.paint(); }
  resetView(): void { this.paint(); }
  dispose(): void { this.watcher.disconnect(); this.canvas.remove(); }

  private box() { return { l: 54, t: 46, w: this.host.clientWidth - 74, h: this.host.clientHeight - 116 }; }
  private paint(): void {
    const { input, canvas: c } = this, g = c.getContext("2d");
    if (!input || !g || !this.host.clientWidth) return;
    const dpr = Math.min(devicePixelRatio, 2), { l, t, w, h } = this.box(), { grid } = input, n = grid.strikes.length, m = grid.rows.length;
    c.width = this.host.clientWidth * dpr; c.height = this.host.clientHeight * dpr;
    g.scale(dpr, dpr); g.fillStyle = T.paper; g.fillRect(0, 0, c.width, c.height);
    grid.values.forEach((row, r) => row.forEach((v, k) => {
      g.fillStyle = rampColor(grid.metric, heightOf(grid, v));
      g.fillRect(l + k * w / n, t + r * h / m, w / n + 0.6, h / m + 0.6);
    }));
    g.strokeStyle = T.text; g.lineWidth = 2.5; g.strokeRect(l, t, w, h);
    g.font = "13px " + FONT; g.fillStyle = T.dim; g.textAlign = "right"; g.textBaseline = "middle";
    grid.rows.forEach((r, i) => { if (r.expiry) g.fillText(`${Math.max(0, Math.round(r.dte))}d`, l - 8, t + (i + 0.5) * h / m); });
    g.textAlign = "center";
    for (let i = 0; i <= 6; i++) { const k = Math.round(i * (n - 1) / 6); g.fillText(input.strikeLabel(grid.strikes[k]!), l + (k + 0.5) * w / n, t + h + 14); }
    input.markers.forEach((mk, i) => {
      const f = (mk.strike - grid.strikes[0]!) / (grid.strikes[n - 1]! - grid.strikes[0]!);
      if (f < 0 || f > 1) return;
      const x = l + (0.5 + f * (n - 1)) * w / n;
      g.strokeStyle = mk.color; g.fillStyle = mk.text; g.lineWidth = 3; g.beginPath(); g.moveTo(x, t - 4); g.lineTo(x, t + h); g.stroke(); g.fillText(mk.label, x, t - 14 - 16 * i);
    });
  }
  private readonly move = (e: PointerEvent): void => {
    if (!this.input) return;
    const b = this.canvas.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top, { l, t, w, h } = this.box(), { strikes, rows } = this.input.grid;
    const col = Math.floor((x - l) / w * strikes.length), row = Math.floor((y - t) / h * rows.length);
    this.onHover(col >= 0 && col < strikes.length && row >= 0 && row < rows.length ? { row, col, x, y } : null);
  };
}
