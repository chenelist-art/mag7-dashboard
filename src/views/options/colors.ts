/** Colour ramps shared by the 3D surface, the flat map and the legend. */
import type { Metric } from "../../quant/surfaceGrid";

const SEQUENTIAL = ["#a8d3e6", "#b9daa5", "#f6d27a", "#f2a497"], DIVERGING = ["#e0705f", "#f2a497", "#f8f1e4", "#b9daa5", "#6fae5c"];
export const ramp = (m: Metric): string[] => m === "gex" ? DIVERGING : SEQUENTIAL;
const rgb = (h: string): number[] => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

/** Hex colour for a 0..1 height. */
export function rampColor(m: Metric, h: number): string {
  const r = ramp(m), t = Math.min(Math.max(h, 0), 1) * (r.length - 1), i = Math.min(Math.floor(t), r.length - 2), a = rgb(r[i]!), b = rgb(r[i + 1]!);
  return "#" + a.map((x, j) => Math.round(x + (b[j]! - x) * (t - i)).toString(16).padStart(2, "0")).join("");
}
