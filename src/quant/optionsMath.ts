/**
 * Options maths. Pure functions: no DOM, no network, no clock.
 *
 * Conventions
 *  - T is in years, rates and volatility are fractions (0.25 = 25%).
 *  - theta and charm are per calendar day; vega and vanna are per 1 volatility point (0.01).
 *  - At T = 0 or sigma = 0 there is no time value: price is the discounted intrinsic value,
 *    delta is a step function and every other Greek is 0.
 */
import type { Chain, Expiry, Quote } from "../data/types";

export type Side = "call" | "put";
export interface BsmInput { S: number; K: number; T: number; r: number; q: number; sigma: number; side: Side }
export interface Greeks { price: number; delta: number; gamma: number; theta: number; vega: number; vanna: number; charm: number }

const DAYS = 365;
export const CONTRACT = 100; // shares per US equity option

export const normPdf = (x: number): number => Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI);

/** Standard normal CDF (Hart's rational approximation as given by West, ~1e-15 accuracy). */
export function normCdf(x: number): number {
  const z = Math.abs(x);
  if (Number.isNaN(x)) return NaN;
  let tail = 0;
  if (z <= 37) {
    const e = Math.exp(-z * z / 2);
    if (z < 7.07106781186547) {
      const a = ((((((3.52624965998911e-2 * z + 0.700383064443688) * z + 6.37396220353165) * z + 33.912866078383) * z + 112.079291497871) * z + 221.213596169931) * z + 220.206867912376);
      const b = (((((((8.83883476483184e-2 * z + 1.75566716318264) * z + 16.064177579207) * z + 86.7807322029461) * z + 296.564248779674) * z + 637.333633378831) * z + 793.826512519948) * z + 440.413735824752);
      tail = e * a / b;
    } else {
      tail = e / (z + 1 / (z + 2 / (z + 3 / (z + 4 / (z + 0.65))))) / 2.506628274631;
    }
  }
  return x > 0 ? 1 - tail : tail;
}

/** Black-Scholes-Merton price and analytical Greeks. */
export function bsm({ S, K, T, r, q, sigma, side }: BsmInput): Greeks {
  const w = side === "call" ? 1 : -1;
  const t = Math.max(T, 0), v = Math.max(sigma, 0);
  const dq = Math.exp(-q * t), dr = Math.exp(-r * t);
  const root = Math.sqrt(t);
  if (!(S > 0) || !(K > 0)) return { price: 0, delta: 0, gamma: 0, theta: 0, vega: 0, vanna: 0, charm: 0 };
  if (v * root < 1e-10) {
    const itm = w * (S * dq - K * dr);
    return { price: Math.max(itm, 0), delta: itm > 0 ? w * dq : itm === 0 ? 0.5 * w * dq : 0, gamma: 0, theta: 0, vega: 0, vanna: 0, charm: 0 };
  }
  const d1 = (Math.log(S / K) + (r - q + v * v / 2) * t) / (v * root), d2 = d1 - v * root;
  const pdf = normPdf(d1), n1 = normCdf(w * d1), n2 = normCdf(w * d2);
  return {
    price: w * (S * dq * n1 - K * dr * n2),
    delta: w * dq * n1,
    gamma: dq * pdf / (S * v * root),
    theta: (-S * dq * pdf * v / (2 * root) - w * r * K * dr * n2 + w * q * S * dq * n1) / DAYS,
    vega: S * dq * pdf * root / 100,
    vanna: -dq * pdf * d2 / v / 100,
    charm: (w * q * dq * n1 - dq * pdf * (2 * (r - q) * t - d2 * v * root) / (2 * t * v * root)) / DAYS,
  };
}

/* ------------------------------------------------------------------ time */
/** US options stop trading at 4pm New York. 21:00 UTC is exact in winter and one hour late in summer. */
const CLOSE_UTC = "T21:00:00Z";
export const daysToExpiry = (expiry: string, now: Date): number => (Date.parse(expiry + CLOSE_UTC) - now.getTime()) / 86_400_000;
export const yearsToExpiry = (expiry: string, now: Date): number => Math.max(0, daysToExpiry(expiry, now)) / DAYS;
/** Expiries that have not passed yet. */
export const openExpiries = (chain: Chain, now: Date): Expiry[] => chain.expiries.filter((e) => daysToExpiry(e.date, now) > 0);

/* ------------------------------------------------------- open interest */
export interface StrikeOi { strike: number; callOi: number; putOi: number; callVol: number; putVol: number }

/** Open interest and volume per strike, added up over the given expiries. */
export function byStrike(expiries: readonly Expiry[]): StrikeOi[] {
  const m = new Map<number, StrikeOi>();
  const at = (k: number): StrikeOi => {
    let r = m.get(k);
    if (!r) m.set(k, r = { strike: k, callOi: 0, putOi: 0, callVol: 0, putVol: 0 });
    return r;
  };
  for (const e of expiries) {
    for (const c of e.calls) { const r = at(c.strike); r.callOi += c.oi; r.callVol += c.volume; }
    for (const p of e.puts) { const r = at(p.strike); r.putOi += p.oi; r.putVol += p.volume; }
  }
  return [...m.values()].sort((a, b) => a.strike - b.strike);
}

export interface MaxPain { strike: number; payout: number; curve: { strike: number; payout: number }[] }
/**
 * The settlement strike at which option holders as a group would be paid the least:
 *   payout(P) = 100 * sum( callOI * max(P - K, 0) + putOI * max(K - P, 0) )
 * If several strikes tie, the one closest to spot wins. Returns null when there is no open interest.
 */
export function maxPain(rows: readonly StrikeOi[], spot?: number): MaxPain | null {
  const live = rows.filter((r) => r.callOi > 0 || r.putOi > 0);
  if (!live.length) return null;
  const curve = rows.map(({ strike: P }) => ({
    strike: P,
    payout: CONTRACT * live.reduce((a, r) => a + r.callOi * Math.max(P - r.strike, 0) + r.putOi * Math.max(r.strike - P, 0), 0),
  }));
  const low = Math.min(...curve.map((c) => c.payout));
  const ties = curve.filter((c) => c.payout <= low * (1 + 1e-12));
  const best = ties.reduce((a, b) => spot != null && Math.abs(b.strike - spot) < Math.abs(a.strike - spot) ? b : a);
  return { strike: best.strike, payout: best.payout, curve };
}

export interface PutCall { callOi: number; putOi: number; callVol: number; putVol: number; oi: number | null; volume: number | null }
/** Put/call ratios. A ratio is null when there are no calls to divide by. */
export function putCallRatio(rows: readonly StrikeOi[]): PutCall {
  const s = rows.reduce((a, r) => ({ callOi: a.callOi + r.callOi, putOi: a.putOi + r.putOi, callVol: a.callVol + r.callVol, putVol: a.putVol + r.putVol }),
    { callOi: 0, putOi: 0, callVol: 0, putVol: 0 });
  return { ...s, oi: s.callOi > 0 ? s.putOi / s.callOi : null, volume: s.callVol > 0 ? s.putVol / s.callVol : null };
}

/* ------------------------------------------------------ gamma exposure */
/**
 * Dollar gamma exposure: how many dollars of stock dealers must trade per 1% move.
 *   GEX = gamma * OI * 100 * S^2 * 0.01, calls positive, puts negative.
 * The signs assume dealers are long calls and short puts. That is a convention, not something we can observe.
 */
export const gex = (side: Side, gamma: number, oi: number, S: number): number => (side === "call" ? 1 : -1) * gamma * oi * CONTRACT * S * S * 0.01;

export interface Position { side: Side; strike: number; expiry: string; T: number; sigma: number; oi: number }
export interface Market { r: number; q: number }

export const positionGex = (p: Position, S: number, m: Market): number =>
  gex(p.side, bsm({ S, K: p.strike, T: p.T, r: m.r, q: m.q, sigma: p.sigma, side: p.side }).gamma, p.oi, S);
export const totalGex = (ps: readonly Position[], S: number, m: Market): number => ps.reduce((a, p) => a + positionGex(p, S, m), 0);

export interface GexStrike { strike: number; call: number; put: number; net: number }
export function gexByStrike(ps: readonly Position[], S: number, m: Market): GexStrike[] {
  const out = new Map<number, GexStrike>();
  for (const p of ps) {
    const g = positionGex(p, S, m), r = out.get(p.strike) ?? { strike: p.strike, call: 0, put: 0, net: 0 };
    r[p.side] += g; r.net += g;
    out.set(p.strike, r);
  }
  return [...out.values()].sort((a, b) => a.strike - b.strike);
}

/**
 * Gamma flip: the share price nearest to spot where total GEX changes sign. Every option is
 * re-priced at each trial price (sticky strike). Returns null if there is no crossing within +/-range.
 */
export function gammaFlip(ps: readonly Position[], spot: number, m: Market, range = 0.25, steps = 100): number | null {
  if (!ps.length || !(spot > 0)) return null;
  const at = (i: number): number => spot * (1 - range + 2 * range * i / steps);
  let best: number | null = null, prev = totalGex(ps, at(0), m);
  for (let i = 1; i <= steps; i++) {
    const g = totalGex(ps, at(i), m);
    if ((prev < 0 && g > 0) || (prev > 0 && g < 0)) {
      const a = at(i - 1), x = a + (at(i) - a) * prev / (prev - g);
      if (best == null || Math.abs(x - spot) < Math.abs(best - spot)) best = x;
    }
    if (g !== 0) prev = g;
  }
  return best;
}

export const allQuotes = (e: Expiry): (Quote & { side: Side })[] =>
  [...e.calls.map((c) => ({ ...c, side: "call" as const })), ...e.puts.map((p) => ({ ...p, side: "put" as const }))];
