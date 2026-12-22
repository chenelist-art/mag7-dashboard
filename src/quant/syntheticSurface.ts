/**
 * Made-up but realistic options chains, used only when real data is missing. The same ticker always gives
 * the same chain. Everything built from this must be labelled "Simulated / Fallback Data".
 */
import type { Chain, Expiry, Quote } from "../data/types";
import { bsm } from "./optionsMath";

/** Small seeded random generator (mulberry32) returning numbers in [0, 1). */
export function seeded(text: string): () => number {
  let a = 2166136261;
  for (let i = 0; i < text.length; i++) a = Math.imul(a ^ text.charCodeAt(i), 16777619);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Typical at-the-money volatility per ticker. Rough round numbers, not market data. */
const BASE_VOL: Record<string, number> = {
  NVDA: 0.45, GOOGL: 0.32, MSFT: 0.26, META: 0.36, AAPL: 0.27, TSLA: 0.58, AMZN: 0.33, ORCL: 0.42, SMCI: 0.8,
  MSTR: 0.85, ASTS: 0.95, TMDX: 0.65, TTD: 0.6, INTC: 0.5, COST: 0.22, UNH: 0.32,
};

/** Volatility with skew, smile and term structure. k = ln(K/S), T in years. */
export function syntheticIv(base: number, k: number, T: number): number {
  const root = Math.sqrt(Math.max(T, 1 / 365)), z = k / root;
  const term = 1 + 0.18 * Math.exp(-T * 12);
  return Math.max(0.05, base * (term - 0.055 * z / (1 + 0.15 * Math.abs(z)) + 0.02 * Math.min(z * z, 12)));
}

/** A "nice" strike spacing of about 2.5% of the share price. */
export function strikeStep(spot: number): number {
  const raw = spot * 0.025, mag = 10 ** Math.floor(Math.log10(raw));
  return ([1, 2, 2.5, 5, 10].find((m) => m * mag >= raw) ?? 10) * mag;
}

export function syntheticChain(symbol: string, name: string, spot: number, now: Date, r = 0.04): Chain {
  const rnd = seeded(symbol), base = BASE_VOL[symbol] ?? 0.4, step = strikeStep(spot);
  const lo = Math.ceil(spot * 0.65 / step), hi = Math.floor(spot * 1.35 / step);
  const friday = new Date(now);
  friday.setUTCDate(friday.getUTCDate() + ((5 - friday.getUTCDay() + 7) % 7 || 7));
  const expiries: Expiry[] = [0, 7, 14, 28, 56, 91, 140, 175].map((plus) => {
    const d = new Date(friday); d.setUTCDate(d.getUTCDate() + plus);
    const date = d.toISOString().slice(0, 10), T = Math.max((Date.parse(date + "T21:00:00Z") - now.getTime()) / 31_536_000_000, 1 / 3650);
    const size = 9000 * Math.exp(-plus / 120) * (0.7 + 0.6 * rnd());
    const side = (w: "call" | "put"): Quote[] => {
      const out: Quote[] = [];
      for (let i = lo; i <= hi; i++) {
        const strike = Number((i * step).toFixed(4)), k = Math.log(strike / spot);
        const price = bsm({ S: spot, K: strike, T, r, q: 0, sigma: syntheticIv(base, k, T), side: w }).price;
        const half = Math.max(0.01, price * 0.01), centre = w === "call" ? 0.06 : -0.07;
        const oi = Math.round(size * Math.exp(-0.5 * ((k - centre) / 0.11) ** 2) * (i % 4 === 0 ? 1.9 : 1) * (0.6 + 0.8 * rnd()));
        out.push({ strike, bid: Math.max(0, price - half), ask: price + half, last: price, volume: Math.round(oi * (0.05 + 0.4 * rnd())), oi, ageDays: 0 });
      }
      return out;
    };
    return { date, calls: side("call"), puts: side("put") };
  });
  return { symbol, name, spot, spotTime: null, divYield: 0, fetchedAt: now.toISOString(), expiries, simulated: true };
}
