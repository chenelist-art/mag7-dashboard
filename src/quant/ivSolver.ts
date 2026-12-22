/**
 * Implied volatility from raw quotes.
 *
 * Yahoo's own IV column is unusable outside market hours, so each quote is inverted here. The middle of
 * the bid and ask is used when both exist and are close enough, otherwise the last traded price if it is
 * recent. Only out-of-the-money options feed the smile: in-the-money ones carry little volatility information.
 */
import type { Chain, Expiry, Quote } from "../data/types";
import { bsm, openExpiries, yearsToExpiry } from "./optionsMath";
import type { Position, Side } from "./optionsMath";

export const IV_MIN = 0.03, IV_MAX = 5;

/** Bisection on a price that always rises with volatility. Null when no volatility can explain the price. */
export function impliedVol(price: number, i: { S: number; K: number; T: number; r: number; q: number; side: Side }): number | null {
  if (!(price > 0) || !(i.T > 0) || !(i.S > 0) || !(i.K > 0)) return null;
  const f = (sigma: number): number => bsm({ ...i, sigma }).price - price;
  let lo = 1e-4, hi = IV_MAX;
  if (f(lo) > 0 || f(hi) < 0) return null;
  for (let n = 0; n < 60 && hi - lo > 1e-7; n++) {
    const mid = (lo + hi) / 2;
    if (f(mid) > 0) hi = mid; else lo = mid;
  }
  return (lo + hi) / 2;
}

export type PriceSource = "mid" | "last";
/** The price to trust for a quote, or null if there isn't one. */
export function quotePrice(q: Quote, maxAgeDays = 4): { price: number; source: PriceSource } | null {
  if (q.bid > 0 && q.ask >= q.bid) {
    const mid = (q.bid + q.ask) / 2;
    if ((q.ask - q.bid) / mid <= 0.6 || q.ask - q.bid <= 0.1) return { price: mid, source: "mid" };
  }
  if (q.last >= 0.03 && q.ageDays != null && q.ageDays <= maxAgeDays) return { price: q.last, source: "last" };
  return null;
}

export interface SmilePoint { k: number; iv: number; w: number; source: PriceSource } // k = ln(strike / forward)
export interface Smile { expiry: string; T: number; forward: number; points: SmilePoint[] }

/** Out-of-the-money implied vols for one expiry, with obvious outliers removed. */
export function smileFor(e: Expiry, chain: Chain, r: number, now: Date): Smile {
  const T = yearsToExpiry(e.date, now), S = chain.spot, q = chain.divYield, forward = S * Math.exp((r - q) * T);
  const raw: SmilePoint[] = [];
  const add = (quotes: Quote[], side: Side): void => {
    for (const c of quotes) {
      if (side === "call" ? c.strike < forward : c.strike >= forward) continue;
      const p = quotePrice(c);
      const iv = p && impliedVol(p.price, { S, K: c.strike, T, r, q, side });
      if (!p || !iv || iv < IV_MIN || iv > 4) continue;
      const vega = bsm({ S, K: c.strike, T, r, q, sigma: iv, side }).vega;
      raw.push({ k: Math.log(c.strike / forward), iv, w: Math.max(vega / S, 1e-7) * (p.source === "mid" ? 1 : 0.5), source: p.source });
    }
  };
  add(e.calls, "call"); add(e.puts, "put");
  raw.sort((a, b) => a.k - b.k);
  // Drop points far from the median of their neighbours: usually an old trade at a different share price.
  const points = raw.filter((p, i) => {
    const near = raw.slice(Math.max(0, i - 3), i + 4).map((x) => x.iv).sort((a, b) => a - b);
    return near.length < 5 || Math.abs(p.iv / near[near.length >> 1]! - 1) < 0.35;
  });
  return { expiry: e.date, T, forward, points };
}

/** Smooth IV at log-moneyness k: a vega-weighted average of nearby points, flat beyond the last quote. */
export function smileIv(s: Smile, k: number): number | null {
  const pts = s.points;
  if (!pts.length) return null;
  const x = Math.min(Math.max(k, pts[0]!.k), pts[pts.length - 1]!.k);
  const span = pts[pts.length - 1]!.k - pts[0]!.k;
  const h = Math.max(span / 14, 0.006);
  let a = 0, b = 0;
  for (const p of pts) {
    const w = Math.sqrt(p.w) * Math.exp(-0.5 * ((p.k - x) / h) ** 2);
    a += w * p.iv; b += w;
  }
  return b > 1e-14 ? a / b : pts.reduce((m, p) => Math.abs(p.k - x) < Math.abs(m.k - x) ? p : m).iv;
}

export interface VolSurface { smiles: Smile[]; r: number; q: number; spot: number; midShare: number; quotes: number }

/** Smiles for every open expiry. Expiries with fewer than 4 usable quotes are left out. */
export function volSurface(chain: Chain, r: number, now: Date): VolSurface {
  const smiles = openExpiries(chain, now).map((e) => smileFor(e, chain, r, now)).filter((s) => s.points.length >= 4);
  const pts = smiles.flatMap((s) => s.points);
  return { smiles, r, q: chain.divYield, spot: chain.spot, quotes: pts.length, midShare: pts.length ? pts.filter((p) => p.source === "mid").length / pts.length : 0 };
}

/** IV at a strike and time. Between expiries, total variance (iv^2 * T) is interpolated in a straight line. */
export function surfaceIv(v: VolSurface, strike: number, T: number): number | null {
  const { smiles } = v;
  if (!smiles.length || !(strike > 0)) return null;
  const at = (s: Smile): number | null => smileIv(s, Math.log(strike / s.forward));
  const first = smiles[0]!, last = smiles[smiles.length - 1]!;
  if (T <= first.T) return at(first);
  if (T >= last.T) return at(last);
  const i = smiles.findIndex((s) => s.T >= T), hi = smiles[i]!, lo = smiles[i - 1]!;
  const a = at(lo), b = at(hi);
  if (a == null || b == null) return a ?? b;
  const u = (T - lo.T) / (hi.T - lo.T);
  return Math.sqrt((a * a * lo.T * (1 - u) + b * b * hi.T * u) / T);
}

/** Every option with open interest, with the volatility the surface gives it. Input for GEX and the gamma flip. */
export function positions(chain: Chain, v: VolSurface, now: Date, expiry?: string): Position[] {
  const out: Position[] = [];
  for (const e of openExpiries(chain, now)) {
    if (expiry && e.date !== expiry) continue;
    const T = yearsToExpiry(e.date, now);
    for (const [side, list] of [["call", e.calls], ["put", e.puts]] as const) {
      for (const c of list) {
        const sigma = c.oi > 0 ? surfaceIv(v, c.strike, T) : null;
        if (sigma) out.push({ side, strike: c.strike, expiry: e.date, T, sigma, oi: c.oi });
      }
    }
  }
  return out;
}
