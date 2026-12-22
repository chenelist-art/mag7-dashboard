import type { Chain, Expiry, PremarketTicker, Quote } from "../src/data/types";

export const NOW = new Date("2026-12-21T15:00:00Z");
export const quote = (strike: number, o: Partial<Quote> = {}): Quote => ({ strike, bid: 0, ask: 0, last: 0, volume: 0, oi: 0, ageDays: null, ...o });
export const expiry = (date: string, calls: Quote[], puts: Quote[]): Expiry => ({ date, calls, puts });
export const chain = (o: Partial<Chain> = {}): Chain => ({
  symbol: "TEST", name: "Test Co", spot: 100, spotTime: NOW.toISOString(), divYield: 0, fetchedAt: NOW.toISOString(), expiries: [], simulated: false, ...o,
});
export const ticker = (o: Partial<PremarketTicker> = {}): PremarketTicker => {
  const t: PremarketTicker = {
    symbol: "TEST", name: "Test Co", sectorEtf: "XLK", peers: ["P1", "P2", "P3"], beta: 1, prevClose: 100, price: 105, priceTime: null, bars: 60, high: 106, low: 99, gap: null,
    atr14: 4, gapMean: 0, gapSd: 0.01, gapN: 60, pmVolume: null, pmAvgVolume: null, lastRvol: 1, bid: null, ask: null, earnings: [], news: [], ...o,
  };
  return { ...t, gap: t.price == null ? null : t.price / t.prevClose - 1 };
};
/** A price path from daily returns. */
export const walk = (start: number, returns: number[]): number[] => returns.reduce<number[]>((a, r) => [...a, a[a.length - 1]! * (1 + r)], [start]);
export const days = (n: number): string[] => Array.from({ length: n }, (_, i) => new Date(Date.UTC(2024, 0, 1 + i)).toISOString().slice(0, 10));
