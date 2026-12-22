/** Turns a chain into a regular grid of heights for the 3D surface and the flat heatmap. */
import type { Chain } from "../data/types";
import { surfaceIv } from "./ivSolver";
import type { VolSurface } from "./ivSolver";
import { bsm, daysToExpiry, openExpiries, positionGex } from "./optionsMath";
import type { Position } from "./optionsMath";

export type Metric = "iv" | "gex" | "delta" | "oi";
export const METRICS: Record<Metric, { label: string; signed: boolean }> = {
  iv: { label: "Implied volatility", signed: false }, gex: { label: "Gamma exposure", signed: true },
  delta: { label: "Call delta", signed: false }, oi: { label: "Open interest", signed: false },
};
export interface GridRow { dte: number; expiry: string | null } // expiry is null for rows drawn between two real expiries
export interface Grid { metric: Metric; strikes: number[]; rows: GridRow[]; values: number[][]; min: number; max: number; /** Top of the height scale. Below max when a few extreme values would flatten the rest. */ top: number }
export interface GridOptions { cols?: number; between?: number; window?: number }

/**
 * Columns are evenly spaced strikes around spot. IV and delta come from the volatility surface. GEX and open
 * interest are totals per strike column at each real expiry; rows in between are only there to draw a smooth mesh.
 */
export function buildGrid(metric: Metric, chain: Chain, vol: VolSurface, pos: readonly Position[], now: Date, o: GridOptions = {}): Grid | null {
  const { cols = 49, between = 3, window = 0.3 } = o, S = chain.spot;
  const exps = openExpiries(chain, now).map((e) => ({ e, dte: daysToExpiry(e.date, now) }));
  if (exps.length < 2 || !(S > 0)) return null;
  const width = 2 * window * S / (cols - 1);
  const strikes = Array.from({ length: cols }, (_, i) => S * (1 - window) + i * width);
  const col = (k: number): number => Math.round((k - strikes[0]!) / width);

  const smooth = metric === "iv" || metric === "delta";
  const levelAt = (k: number, dte: number): number => {
    const T = dte / 365, iv = surfaceIv(vol, k, T);
    if (iv == null) return NaN;
    return metric === "iv" ? iv : bsm({ S, K: k, T, r: vol.r, q: vol.q, sigma: iv, side: "call" }).delta;
  };
  const real = exps.map(({ e, dte }) => {
    if (smooth) return strikes.map((k) => levelAt(k, dte));
    const row = new Array<number>(cols).fill(0);
    const add = (k: number, x: number): void => { const c = col(k); if (c >= 0 && c < cols) row[c]! += x; };
    if (metric === "oi") for (const q of [...e.calls, ...e.puts]) add(q.strike, q.oi);
    else for (const p of pos) if (p.expiry === e.date) add(p.strike, positionGex(p, S, vol));
    return row;
  });

  const rows: GridRow[] = [], values: number[][] = [];
  exps.forEach(({ e, dte }, i) => {
    rows.push({ dte, expiry: e.date }); values.push(real[i]!);
    const next = exps[i + 1];
    if (!next) return;
    for (let j = 1; j <= between; j++) {
      const u = j / (between + 1), d = dte + (next.dte - dte) * u;
      rows.push({ dte: d, expiry: null });
      values.push(smooth ? strikes.map((k) => levelAt(k, d)) : real[i]!.map((x, c) => x * (1 - u) + real[i + 1]![c]! * u));
    }
  });
  const flat = values.flat();
  if (flat.some((x) => !Number.isFinite(x))) return null;
  const sorted = [...flat].sort((a, b) => a - b), min = sorted[0]!, max = sorted[sorted.length - 1]!;
  // Far-out options a day or two from expiry can show 200%+ volatility and squash everything else.
  const high = sorted[Math.floor(sorted.length * 0.97)]!;
  const top = metric === "iv" && max - min > 1.3 * (high - min) && high > min ? high : max;
  return { metric, strikes, rows, values, min, max, top };
}

/** 0..1 height for a value. Signed metrics keep zero in the middle. Values above the top of the scale stop at 1. */
export function heightOf(g: Pick<Grid, "metric" | "min" | "max" | "top">, v: number): number {
  if (METRICS[g.metric].signed) {
    const m = Math.max(Math.abs(g.min), Math.abs(g.max));
    return m > 0 ? 0.5 + 0.5 * v / m : 0.5;
  }
  return g.top > g.min ? Math.min((v - g.min) / (g.top - g.min), 1) : 0.5;
}
