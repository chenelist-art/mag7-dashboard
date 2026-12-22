import { describe, expect, it } from "vitest";
import { bsm, byStrike, daysToExpiry, gammaFlip, gex, gexByStrike, maxPain, normCdf, openExpiries, putCallRatio, totalGex, yearsToExpiry } from "../src/quant/optionsMath";
import type { BsmInput, Position, Side } from "../src/quant/optionsMath";
import { chain, expiry, NOW, quote } from "./helpers";

const base = { S: 100, K: 105, T: 0.4, r: 0.04, q: 0.015, sigma: 0.32 };
const CASES: BsmInput[] = (["call", "put"] as Side[]).flatMap((side) => [
  { ...base, side }, { ...base, K: 80, side }, { ...base, K: 130, T: 0.05, side }, { ...base, S: 731.5, K: 725, T: 1.5, sigma: 0.14, side }, { ...base, r: 0, q: 0.06, sigma: 0.9, side },
]);

describe("normal distribution", () => {
  it("matches published values", () => {
    expect(normCdf(0)).toBeCloseTo(0.5, 15);
    expect(normCdf(1.96)).toBeCloseTo(0.9750021048517795, 12);
    expect(normCdf(-3)).toBeCloseTo(0.0013498980316300933, 14);
    expect(normCdf(-8) / 6.220960574271785e-16).toBeCloseTo(1, 6);
  });
  it("handles the extremes", () => { expect(normCdf(50)).toBe(1); expect(normCdf(-50)).toBe(0); expect(normCdf(NaN)).toBeNaN(); });
});

describe("Black-Scholes-Merton", () => {
  it("matches the textbook example (Hull: S=42, K=40, r=10%, vol=20%, 6 months)", () => {
    const o = { S: 42, K: 40, T: 0.5, r: 0.1, q: 0, sigma: 0.2 };
    expect(bsm({ ...o, side: "call" }).price).toBeCloseTo(4.76, 2);
    expect(bsm({ ...o, side: "put" }).price).toBeCloseTo(0.81, 2);
  });
  it.each(CASES.filter((c) => c.side === "call"))("satisfies put-call parity at K=$K T=$T", (c) => {
    const parity = c.S * Math.exp(-c.q * c.T) - c.K * Math.exp(-c.r * c.T);
    expect(bsm(c).price - bsm({ ...c, side: "put" }).price).toBeCloseTo(parity, 9);
  });
  it.each(CASES)("keeps delta in bounds and gamma, vega positive: $side K=$K T=$T", (c) => {
    const g = bsm(c), max = Math.exp(-c.q * c.T);
    expect(c.side === "call" ? g.delta : -g.delta).toBeGreaterThanOrEqual(0);
    expect(Math.abs(g.delta)).toBeLessThanOrEqual(max);
    expect(g.gamma).toBeGreaterThan(0); expect(g.vega).toBeGreaterThan(0);
  });
  it.each(CASES)("has Greeks that match finite differences: $side K=$K T=$T", (c) => {
    const f = (o: Partial<BsmInput>) => bsm({ ...c, ...o }), g = f({}), h = c.S * 1e-4, dv = 1e-4, dt = c.T * 1e-4;
    const near = (a: number, b: number): void => expect(Math.abs(a - b)).toBeLessThan(1e-6 + 1e-4 * Math.abs(b));
    near(g.delta, (f({ S: c.S + h }).price - f({ S: c.S - h }).price) / (2 * h));
    near(g.gamma, (f({ S: c.S + h }).delta - f({ S: c.S - h }).delta) / (2 * h));
    near(g.vega, (f({ sigma: c.sigma + dv }).price - f({ sigma: c.sigma - dv }).price) / (2 * dv) / 100);
    near(g.vanna, (f({ sigma: c.sigma + dv }).delta - f({ sigma: c.sigma - dv }).delta) / (2 * dv) / 100);
    // Time passing means T falls, so the sign is reversed.
    near(g.theta, -(f({ T: c.T + dt }).price - f({ T: c.T - dt }).price) / (2 * dt) / 365);
    near(g.charm, -(f({ T: c.T + dt }).delta - f({ T: c.T - dt }).delta) / (2 * dt) / 365);
  });
  it("returns intrinsic value at expiry", () => {
    expect(bsm({ ...base, K: 90, T: 0, side: "call" })).toMatchObject({ price: 10, delta: 1, gamma: 0, theta: 0, vega: 0 });
    expect(bsm({ ...base, K: 90, T: 0, side: "put" })).toMatchObject({ price: 0, delta: 0 });
    expect(bsm({ ...base, K: 100, T: 0, side: "put" })).toMatchObject({ price: 0, delta: -0.5 });
    expect(bsm({ ...base, T: -1, K: 110, side: "put" }).price).toBe(10);
  });
  it("returns the discounted forward value at zero volatility", () => {
    expect(bsm({ ...base, K: 90, sigma: 0, side: "call" }).price).toBeCloseTo(100 * Math.exp(-0.015 * 0.4) - 90 * Math.exp(-0.04 * 0.4), 12);
  });
  it("never returns NaN for bad prices", () => {
    for (const o of [{ S: 0 }, { K: 0 }, { S: NaN }]) expect(Object.values(bsm({ ...base, side: "call", ...o })).every((x) => x === 0)).toBe(true);
  });
});

describe("time to expiry", () => {
  it("counts to the 4pm New York close and never goes negative in years", () => {
    expect(daysToExpiry("2026-12-21", NOW)).toBeCloseTo(0.25, 10);
    expect(yearsToExpiry("2026-12-01", NOW)).toBe(0);
  });
  it("drops expiries that have passed", () => {
    const c = chain({ expiries: [expiry("2026-12-18", [quote(100)], []), expiry("2026-12-21", [quote(100)], [])] });
    expect(openExpiries(c, NOW).map((e) => e.date)).toEqual(["2026-12-21"]);
  });
});

describe("open interest", () => {
  const rows = byStrike([
    expiry("2026-12-24", [quote(90, { oi: 10, volume: 1 }), quote(110, { oi: 50, volume: 9 })], [quote(90, { oi: 40, volume: 5 })]),
    expiry("2026-12-31", [quote(110, { oi: 5, volume: 0 })], [quote(100, { oi: 20, volume: 5 })]),
  ]);
  it("adds up strikes over expiries in order", () => {
    expect(rows.map((r) => r.strike)).toEqual([90, 100, 110]);
    expect(rows[2]).toMatchObject({ callOi: 55, callVol: 9, putOi: 0 });
  });
  it("gives put/call ratios", () => {
    expect(putCallRatio(rows)).toMatchObject({ callOi: 65, putOi: 60, oi: 60 / 65, volume: 1 });
    expect(putCallRatio([])).toMatchObject({ oi: null, volume: null });
  });
  it("finds max pain by hand-checked payout", () => {
    // Settle at 90: puts at 100 pay 10 x 20. At 100: calls at 90 pay 10 x 10. At 110: calls at 90 pay 20 x 10.
    const m = maxPain(rows, 100)!;
    expect(m.curve.map((c) => c.payout)).toEqual([20000, 10000, 20000]);
    expect(m).toMatchObject({ strike: 100, payout: 10000 });
  });
  it("breaks ties towards the share price", () => {
    const tie = [80, 90, 100, 110].map((strike) => ({ strike, callOi: strike === 110 ? 5 : 0, putOi: strike === 80 ? 5 : 0, callVol: 0, putVol: 0 }));
    expect(maxPain(tie, 98)!.strike).toBe(100);
    expect(maxPain(tie, 82)!.strike).toBe(80);
  });
  it("returns null with no open interest", () => {
    expect(maxPain([], 100)).toBeNull();
    expect(maxPain(byStrike([expiry("2026-12-24", [quote(100)], [quote(100)])]), 100)).toBeNull();
  });
});

describe("gamma exposure", () => {
  const m = { r: 0.04, q: 0 }, p = (side: Side, strike: number, oi: number): Position => ({ side, strike, oi, expiry: "2027-01-15", T: 0.07, sigma: 0.3 });
  it("uses gamma x OI x 100 x S^2 x 1%, calls positive and puts negative", () => {
    expect(gex("call", 0.02, 1000, 50)).toBeCloseTo(0.02 * 1000 * 100 * 2500 * 0.01, 9);
    expect(gex("put", 0.02, 1000, 50)).toBe(-gex("call", 0.02, 1000, 50));
  });
  it("adds up the same by strike and in total", () => {
    const ps = [p("call", 100, 10), p("put", 100, 30), p("put", 90, 5)], rows = gexByStrike(ps, 100, m);
    expect(rows.map((r) => r.strike)).toEqual([90, 100]);
    expect(rows[1]!.net).toBeCloseTo(rows[1]!.call + rows[1]!.put, 9);
    expect(rows.reduce((a, r) => a + r.net, 0)).toBeCloseTo(totalGex(ps, 100, m), 6);
  });
  it("finds the flip between put strikes below and call strikes above", () => {
    const ps = [p("put", 90, 1000), p("call", 110, 1000)], flip = gammaFlip(ps, 100, m)!;
    expect(flip).toBeGreaterThan(95); expect(flip).toBeLessThan(105);
    expect(totalGex(ps, flip - 1, m)).toBeLessThan(0);
    expect(totalGex(ps, flip + 1, m)).toBeGreaterThan(0);
  });
  it("returns null when gamma never changes sign or there is nothing to price", () => {
    expect(gammaFlip([p("call", 100, 10)], 100, m)).toBeNull();
    expect(gammaFlip([], 100, m)).toBeNull();
  });
});
