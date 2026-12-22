/** RSI, MACD and Bollinger Bands. Same maths as market.py. */
import type { MagStock } from "../data/types";

type Series = (number | null)[];
export interface Indicators { rsi: Series; macd: Series; sig: Series; hist: Series; up: Series; mid: Series; lo: Series }

export function emaSeries(arr: Series, span: number, alpha?: number): Series {
  const a = alpha ?? 2 / (span + 1); let prev: number | null = null;
  return arr.map((v) => { if (v == null) return prev; prev = prev == null ? v : a * v + (1 - a) * prev; return prev; });
}
export function calcIndicators(closes: Series): Indicators {
  const n = closes.length;
  const d = closes.map((c, i) => { const p = closes[i - 1]; return i === 0 || c == null || p == null ? null : c - p; });
  const g = emaSeries(d.map((x) => x == null ? null : Math.max(x, 0)), 0, 1 / 14);
  const l = emaSeries(d.map((x) => x == null ? null : Math.max(-x, 0)), 0, 1 / 14);
  const rsi = g.map((v, i) => { const x = l[i]; return v == null || x == null ? null : x === 0 ? 100 : 100 - 100 / (1 + v / x); });
  const e12 = emaSeries(closes, 12), e26 = emaSeries(closes, 26);
  const minus = (a: Series, b: Series): Series => a.map((v, i) => { const w = b[i]; return v == null || w == null ? null : v - w; });
  const macd = minus(e12, e26);
  const sig = emaSeries(macd, 9);
  const hist = minus(macd, sig);
  const blank = (): Series => new Array<number | null>(n).fill(null);
  const up = blank(), mid = blank(), lo = blank();
  for (let i = 19; i < n; i++) {
    const w = closes.slice(i - 19, i + 1).filter((x) => x != null); if (w.length < 20) continue;
    const m = w.reduce((a, b) => a + b, 0) / 20, sd = Math.sqrt(w.reduce((a, b) => a + (b - m) ** 2, 0) / 20);
    mid[i] = m; up[i] = m + 2 * sd; lo[i] = m - 2 * sd;
  }
  return { rsi, macd, sig, hist, up, mid, lo };
}
export interface Readout { text: string; pb: number | null; r: number | null; m: number | null; sg: number | null }
export function indicatorReadout(s: Pick<MagStock, "history">, ind: Indicators): Readout {
  const i = ind.rsi.length - 1, r = ind.rsi[i] ?? null, m = ind.macd[i] ?? null, sg = ind.sig[i] ?? null, c = s.history[i]?.[1] ?? null;
  const hi = ind.up[i] ?? null, lo = ind.lo[i] ?? null;
  const pb = hi == null || lo == null || c == null || hi === lo ? null : (c - lo) / (hi - lo);
  const rTxt = r == null ? "" : r >= 70 ? `RSI ${Math.round(r)}: overbought zone (above 70), the stock has risen fast.` : r <= 30 ? `RSI ${Math.round(r)}: oversold zone (below 30), the stock has fallen fast.` : `RSI ${Math.round(r)}: neutral (between 30 and 70).`;
  const mTxt = m == null || sg == null ? "" : m > sg ? "MACD above its signal line: short-term momentum is up." : "MACD below its signal line: short-term momentum is down.";
  const bTxt = pb == null ? "" : pb > 1 ? "Price is above the upper Bollinger Band: unusually high vs the last 20 days." : pb < 0 ? "Price is below the lower Bollinger Band: unusually low vs the last 20 days." : `Price is in the ${pb >= 0.5 ? "upper" : "lower"} half of its Bollinger Bands (%B ${pb.toFixed(2)}).`;
  return { text: [rTxt, mTxt, bTxt].filter(Boolean).join(" "), pb, r, m, sg };
}
