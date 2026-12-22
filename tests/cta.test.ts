import { describe, expect, it } from "vitest";
import { afterPath, CTA_DEFAULTS, currentState, describePosition, ewmaVol, flipLevel, MIN_HISTORY, runCta, SIGNALS, stateAt, syntheticIndex, triggers } from "../src/quant/cta";
import { seeded } from "../src/quant/syntheticSurface";
import { days, walk } from "./helpers";

const trend = (drift: number, noise: number, n = 400) => walk(100, Array.from({ length: n }, (_, i) => drift + (i % 2 ? noise : -noise)));
const rnd = seeded("cta-test"), noisy = walk(500, Array.from({ length: 500 }, () => 0.0003 + 0.02 * (rnd() - 0.5)));

describe("CTA position", () => {
  it("is fully long in a calm uptrend and fully short in a calm downtrend", () => {
    expect(currentState(trend(0.003, 0.001)).position).toBeCloseTo(1, 6);
    expect(currentState(trend(-0.003, 0.001)).position).toBeCloseTo(-1, 6);
  });
  it("shrinks when volatility rises, for the same signals", () => {
    const calm = stateAt(noisy, noisy.at(-1)! * 1.5, 0.12), wild = stateAt(noisy, noisy.at(-1)! * 1.5, 0.36);
    expect(calm.position).toBeCloseTo(1, 6);
    expect(wild.position).toBeLessThan(calm.position);
    expect(wild.position).toBeGreaterThan(0);
  });
  it("stays within -100% and +100% and rises with price", () => {
    let last = -2;
    for (let f = 0.5; f <= 1.6; f += 0.02) {
      const p = stateAt(noisy, noisy.at(-1)! * f, 0.2).position;
      expect(Math.abs(p)).toBeLessThanOrEqual(1);
      expect(p).toBeGreaterThanOrEqual(last - 1e-12);
      last = p;
    }
  });
  it("measures volatility correctly for steady 1% swings", () => {
    const v = ewmaVol(walk(100, Array.from({ length: 300 }, (_, i) => i % 2 ? 0.01 : -0.01)), 60);
    expect(v).toBeCloseTo(0.01 * Math.sqrt(252), 3);
    expect(ewmaVol([100, 100, 100], 60)).toBe(0.01); // never zero
  });
});

describe("CTA triggers", () => {
  const vol = ewmaVol(noisy, CTA_DEFAULTS.volSpan), list = triggers(noisy), spot = noisy.at(-1)!;
  it("lists every signal once, highest price first", () => {
    expect(list.map((t) => t.id).sort()).toEqual(SIGNALS.map((s) => s.id).sort());
    expect(list.every((t, i) => i === 0 || t.level <= list[i - 1]!.level)).toBe(true);
  });
  it.each(SIGNALS.map((s) => s.id))("%s really changes sign at its level", (id) => {
    const t = list.find((x) => x.id === id)!;
    expect(stateAt(noisy, t.level * 1.0001, vol).signals[id]).toBeGreaterThan(0);
    expect(stateAt(noisy, t.level * 0.9999, vol).signals[id]).toBeLessThan(0);
  });
  it("means buying above the price and selling below it", () => {
    for (const t of list) {
      expect(t.action).toBe(t.level > spot ? "BUY" : "SELL");
      if (t.action === "BUY") expect(t.change).toBeGreaterThanOrEqual(0); else expect(t.change).toBeLessThanOrEqual(0);
      expect(t.distance).toBeCloseTo(t.level / spot - 1, 12);
    }
  });
  it("solves the average so the new close equals the new average", () => {
    const level = flipLevel({ kind: "average", n: 20 }, noisy), window = [...noisy.slice(-19), level];
    expect(window.reduce((a, b) => a + b, 0) / 20).toBeCloseTo(level, 9);
    expect(flipLevel({ kind: "momentum", n: 21 }, noisy)).toBe(noisy.at(-21));
  });
});

describe("CTA model", () => {
  const m = runCta({ dates: days(noisy.length), closes: noisy })!;
  it("orders the scenarios from rally to drop", () => {
    expect(m.scenarios.map((s) => Math.sign(s.move))).toEqual([1, 1, 0, -1, -1]);
    expect(m.scenarios.every((s, i) => i === 0 || s.position <= m.scenarios[i - 1]!.position + 1e-9)).toBe(true);
    for (const s of m.scenarios) { expect(s.endPrice).toBeCloseTo(m.spot * (1 + s.move), 6); expect(s.change).toBeCloseTo(s.position - m.state.position, 12); }
  });
  it("ends its history at today's position and measures triggers from an unchanged close", () => {
    expect(m.history.at(-1)).toMatchObject({ date: m.asOf, position: m.state.position });
    expect(m.history.length).toBeLessThanOrEqual(253);
    for (const t of m.triggers) expect(t.change).toBeCloseTo(t.positionThere - m.baseline, 9);
  });
  it("leaves the input alone", () => { const copy = [...noisy]; afterPath(noisy, 0.05); expect(noisy).toEqual(copy); });
  it("returns null for short, uneven or broken history", () => {
    expect(runCta({ dates: [], closes: [] })).toBeNull();
    expect(runCta({ dates: days(MIN_HISTORY - 1), closes: noisy.slice(0, MIN_HISTORY - 1) })).toBeNull();
    expect(runCta({ dates: days(MIN_HISTORY), closes: noisy.slice(0, MIN_HISTORY) })).not.toBeNull();
    expect(runCta({ dates: days(300), closes: noisy.slice(0, 299) })).toBeNull();
    expect(runCta({ dates: days(300), closes: noisy.slice(0, 300).fill(0, 5, 6) })).toBeNull();
  });
  it("describes positions in words", () => {
    expect([0.01, 0.1, -0.4, 0.9, -1].map(describePosition)).toEqual(["About flat", "Lightly long", "Moderately short", "Heavily long", "Heavily short"]);
  });
  it("makes repeatable weekday-only simulated prices", () => {
    const end = new Date("2026-12-21T00:00:00Z"), a = syntheticIndex(seeded("SPY"), 500, 400, end);
    expect(a).toEqual(syntheticIndex(seeded("SPY"), 500, 400, end));
    expect(a.dates.at(-1)).toBe("2026-12-21");
    expect(a.dates.every((d) => ![0, 6].includes(new Date(d).getUTCDay()))).toBe(true);
    expect(runCta(a)).not.toBeNull();
  });
});
