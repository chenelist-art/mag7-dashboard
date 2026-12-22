import { describe, expect, it } from "vitest";
import { analyseChain, chainTime, gammaLevels } from "../src/quant/chainAnalysis";
import { impliedVol, quotePrice, smileFor, smileIv, surfaceIv, volSurface } from "../src/quant/ivSolver";
import { bsm, yearsToExpiry } from "../src/quant/optionsMath";
import type { Side } from "../src/quant/optionsMath";
import { buildGrid, heightOf } from "../src/quant/surfaceGrid";
import type { Metric } from "../src/quant/surfaceGrid";
import { seeded, strikeStep, syntheticChain, syntheticIv } from "../src/quant/syntheticSurface";
import { rampColor } from "../src/views/options/colors";
import { chain, expiry, NOW, quote } from "./helpers";

const o = { S: 100, r: 0.04, q: 0.01 };
describe("implied volatility", () => {
  it.each([[80, 0.1, 0.6], [100, 0.5, 0.2], [125, 1, 0.35], [100, 0.01, 1.8]])("recovers the volatility for K=%d T=%d vol=%d", (K, T, sigma) => {
    for (const side of ["call", "put"] as Side[]) {
      const i = { ...o, K, T, side };
      expect(impliedVol(bsm({ ...i, sigma }).price, i)).toBeCloseTo(sigma, 4);
    }
  });
  it("returns null for impossible prices", () => {
    const i = { ...o, K: 90, T: 0.2, side: "call" as const };
    expect(impliedVol(5, i)).toBeNull(); // below intrinsic value
    expect(impliedVol(101, i)).toBeNull(); // above the share price
    for (const x of [0, -1, NaN]) expect(impliedVol(x, i)).toBeNull();
    expect(impliedVol(12, { ...i, T: 0 })).toBeNull();
  });
  it("picks the middle price first, then a recent trade, else nothing", () => {
    expect(quotePrice(quote(100, { bid: 1, ask: 1.2, last: 3, ageDays: 0 }))).toEqual({ price: 1.1, source: "mid" });
    expect(quotePrice(quote(100, { bid: 1, ask: 4, last: 2, ageDays: 1 }))).toEqual({ price: 2, source: "last" });
    expect(quotePrice(quote(100, { ask: 1.2, last: 2, ageDays: 9 }))).toBeNull();
    expect(quotePrice(quote(100, { last: 2 }))).toBeNull();
    expect(quotePrice(quote(100, { bid: 2, ask: 1, last: 0.01, ageDays: 0 }))).toBeNull();
  });
});

describe("volatility surface", () => {
  const strikes = Array.from({ length: 25 }, (_, i) => 76 + 2 * i);
  const flat = (date: string, sigma: number, bad?: number) => {
    const q = (side: Side) => strikes.map((K) => { const p = bsm({ S: 100, K, T: yearsToExpiry(date, NOW), r: 0.04, q: 0, sigma: K === bad ? sigma * 2.5 : sigma, side }).price; return quote(K, { bid: p, ask: p, oi: 10 }); });
    return expiry(date, q("call"), q("put"));
  };
  const c = chain({ expiries: [flat("2027-01-15", 0.3), flat("2027-03-19", 0.4)] }), v = volSurface(c, 0.04, NOW);
  it("returns a flat smile for flat input and stays flat past the last strike", () => {
    for (const K of [60, 84, 100, 116, 160]) expect(surfaceIv(v, K, yearsToExpiry("2027-01-15", NOW))).toBeCloseTo(0.3, 3);
  });
  it("joins expiries in total variance, never outside the two ends", () => {
    const a = yearsToExpiry("2027-01-15", NOW), b = yearsToExpiry("2027-03-19", NOW), mid = (a + b) / 2, iv = surfaceIv(v, 100, mid)!;
    expect(iv).toBeCloseTo(Math.sqrt((0.09 * a + 0.16 * b) / 2 / mid), 3);
    expect(surfaceIv(v, 100, 0.0001)).toBeCloseTo(0.3, 3);
    expect(surfaceIv(v, 100, 5)).toBeCloseTo(0.4, 3);
  });
  it("removes a single wild quote", () => {
    const e = flat("2027-01-15", 0.3, 110), s = smileFor(e, chain({ expiries: [e] }), 0.04, NOW);
    expect(s.points.length).toBe(strikes.length - 1);
    expect(smileIv(s, Math.log(110 / s.forward))).toBeCloseTo(0.3, 3);
  });
  it("gives null, not NaN, with no usable quotes", () => {
    const none = volSurface(chain({ expiries: [expiry("2027-01-15", [quote(100, { oi: 5 })], [])] }), 0.04, NOW);
    expect(none.smiles).toEqual([]);
    expect(surfaceIv(none, 100, 0.1)).toBeNull();
    expect(smileIv({ expiry: "", T: 0.1, forward: 100, points: [] }, 0)).toBeNull();
  });
});

describe("simulated chains", () => {
  const c = syntheticChain("NVDA", "NVIDIA", 140, NOW), a = analyseChain(c, 0.04);
  it("is the same every time, differs by ticker, and is labelled", () => {
    expect(syntheticChain("NVDA", "NVIDIA", 140, NOW)).toEqual(c);
    expect(syntheticChain("AAPL", "Apple", 140, NOW).expiries[0]!.calls.map((q) => q.oi)).not.toEqual(c.expiries[0]!.calls.map((q) => q.oi));
    expect(c.simulated).toBe(true);
    const r = seeded("x"); for (let i = 0; i < 200; i++) { const x = r(); expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThan(1); }
  });
  it("is priced off a skewed curve that the solver recovers", () => {
    expect(syntheticIv(0.4, -0.1, 0.2)).toBeGreaterThan(syntheticIv(0.4, 0.1, 0.2));
    const T = yearsToExpiry(c.expiries[3]!.date, NOW);
    expect(Math.abs(surfaceIv(a.vol, 140, T)! / syntheticIv(0.45, 0, T) - 1)).toBeLessThan(0.05);
  });
  it("uses round strike steps", () => { expect(strikeStep(140)).toBe(5); expect(strikeStep(1030)).toBe(50); expect(strikeStep(15)).toBeCloseTo(0.5, 10); });

  it.each(["iv", "gex", "delta", "oi"] as Metric[])("builds a complete %s grid", (metric) => {
    const g = buildGrid(metric, c, a.vol, a.pos, NOW)!;
    expect(g.strikes.length).toBe(49);
    expect(g.rows.length).toBe(8 + 7 * 3);
    expect(g.values.length).toBe(g.rows.length);
    expect(g.values.every((r) => r.length === 49 && r.every(Number.isFinite))).toBe(true);
    expect(g.rows.every((r, i) => i === 0 || r.dte > g.rows[i - 1]!.dte)).toBe(true);
    for (const v of [g.min, g.max]) { const h = heightOf(g, v); expect(h).toBeGreaterThanOrEqual(0); expect(h).toBeLessThanOrEqual(1); }
    if (metric === "delta") { expect(g.min).toBeGreaterThanOrEqual(0); expect(g.max).toBeLessThanOrEqual(1); }
  });
  it("keeps open interest totals and puts zero gamma in the middle", () => {
    const g = buildGrid("oi", c, a.vol, a.pos, NOW, { window: 0.5 })!, e = c.expiries[0]!;
    expect(g.values[0]!.reduce((x, y) => x + y, 0)).toBe([...e.calls, ...e.puts].reduce((x, q) => x + q.oi, 0));
    expect(heightOf({ metric: "gex", min: -10, max: 4, top: 4 }, 0)).toBe(0.5);
    expect(heightOf({ metric: "gex", min: 0, max: 0, top: 0 }, 0)).toBe(0.5);
    expect(heightOf({ metric: "iv", min: 1, max: 1, top: 1 }, 1)).toBe(0.5);
  });
  it("caps the IV height for a few extreme values but keeps the values themselves", () => {
    const vol = { ...a.vol, smiles: a.vol.smiles.map((s, i) => i ? s : { ...s, points: s.points.map((p, j) => j < 3 ? { ...p, iv: 4 } : p) }) };
    const g = buildGrid("iv", c, vol, a.pos, NOW)!;
    expect(g.max).toBeGreaterThan(1.5); expect(g.top).toBeLessThan(g.max);
    expect(heightOf(g, g.max)).toBe(1); expect(g.values.flat()).toContain(g.max);
    const oi = buildGrid("oi", c, a.vol, a.pos, NOW)!; expect(oi.top).toBe(oi.max);
  });
  it("returns null when there is too little to draw", () => {
    expect(buildGrid("iv", chain(), a.vol, [], NOW)).toBeNull();
    const bare = chain({ expiries: [expiry("2027-01-15", [quote(100, { oi: 5 })], []), expiry("2027-02-19", [quote(100, { oi: 5 })], [])] });
    expect(buildGrid("iv", bare, volSurface(bare, 0.04, NOW), [], NOW)).toBeNull();
    expect(buildGrid("oi", bare, volSurface(bare, 0.04, NOW), [], NOW)).not.toBeNull();
  });
  it("sums up one expiry or all of them", () => {
    const all = a.view(), one = a.view(c.expiries[0]!.date);
    expect(all).toBe(a.view()); // cached
    expect(analyseChain(c, 0.04)).toBe(a);
    expect(all.pcr.callOi).toBeGreaterThan(one.pcr.callOi);
    expect(all.gex.reduce((x, r) => x + r.net, 0) / all.netGex).toBeCloseTo(1, 9);
    expect(gammaLevels(a)).toMatchObject({ simulated: true, maxPain: one.pain!.strike, maxPainExpiry: c.expiries[0]!.date });
  });
  it("copes with a chain that has no open expiry", () => {
    const g = gammaLevels(analyseChain(chain(), 0.04));
    expect(g).toMatchObject({ netGex: 0, flip: null, maxPain: null, daysToExpiry: null });
    expect(chainTime(chain({ spotTime: null }))).toEqual(NOW);
  });
});

describe("colours", () => {
  it("returns valid colours and clamps out-of-range heights", () => {
    expect(rampColor("iv", -3)).toBe(rampColor("iv", 0));
    expect(rampColor("gex", 9)).toBe("#6fae5c");
    expect(rampColor("gex", 0.5)).toBe("#f8f1e4");
    for (let h = 0; h <= 1; h += 0.05) expect(rampColor("oi", h)).toMatch(/^#[0-9a-f]{6}$/);
  });
});
