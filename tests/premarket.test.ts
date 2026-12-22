import { describe, expect, it } from "vitest";
import type { MarketContext } from "../src/data/types";
import { ANOMALY_DEFAULTS, measure, rankAnomalies, scoreTicker } from "../src/quant/anomaly";
import { attribute, nearestMagnet, recentReport } from "../src/quant/attribution";
import type { GammaLevels } from "../src/quant/attribution";
import { ticker } from "./helpers";

const SESSION = "2026-12-21"; // a Monday
const calm: MarketContext = { gaps: { SPY: 0.001, XLK: 0.001, P1: 0, P2: -0.001, P3: 0.0005 }, spyZ: 0.1, vixChg: 0, tnxChgBp: 0 };
const levels = (o: Partial<GammaLevels> = {}): GammaLevels => ({ netGex: 1e6, flip: null, maxPain: null, maxPainExpiry: null, daysToExpiry: 2, simulated: false, ...o });
const why = (t = ticker(), c = calm, g: GammaLevels | null = null) => attribute(scoreTicker(t), c, g, SESSION)!;

describe("measures", () => {
  it("works out each measure", () => {
    const m = measure(ticker({ pmVolume: 300, pmAvgVolume: 100, bid: 99, ask: 101 }));
    expect(m.gap).toBeCloseTo(0.05, 12); expect(m.gapZ).toBeCloseTo(5, 9); expect(m.gapAtr).toBeCloseTo(1.25, 12); expect(m.rvol).toBe(3); expect(m.spread).toBeCloseTo(0.02, 12);
  });
  it("gives null for missing or unusable inputs", () => {
    expect(measure(ticker({ price: null }))).toEqual({ gap: null, gapZ: null, gapAtr: null, rvol: null, spread: null });
    expect(measure(ticker({ gapN: 5, atr14: 0, bid: 0, ask: 101 }))).toMatchObject({ gapZ: null, gapAtr: null, spread: null });
    expect(measure(ticker({ bid: 102, ask: 101, pmVolume: 5, pmAvgVolume: 0 }))).toMatchObject({ spread: null, rvol: null });
  });
});

describe("anomaly score", () => {
  it("is 50 when every measure sits at its threshold", () => {
    const a = scoreTicker(ticker({ price: 102, atr14: 2 / 0.6, pmVolume: 200, pmAvgVolume: 100, bid: 99.5, ask: 100.5 }));
    expect(a.score).toBeCloseTo(50, 1); expect(a.missing).toEqual([]);
  });
  it("re-weights when volume is missing instead of scoring it as zero", () => {
    const a = scoreTicker(ticker({ price: 102, atr14: 2 / 0.6 }));
    expect(a.score).toBeCloseTo(50, 6);
    expect(a.missing).toEqual(["pre-market volume", "bid-ask spread"]);
  });
  it("caps at 100 and is 0 with no price", () => {
    expect(scoreTicker(ticker({ price: 180 })).score).toBeCloseTo(100, 9);
    expect(scoreTicker(ticker({ price: null, pmVolume: 900, pmAvgVolume: 1 }))).toMatchObject({ score: 0, flagged: false, thin: false });
  });
  it("treats drops like rises", () => { expect(scoreTicker(ticker({ price: 95 })).score).toBeCloseTo(scoreTicker(ticker({ price: 105 })).score, 9); });
  it("ignores tiny gaps and follows custom thresholds", () => {
    const small = ticker({ price: 100.5, gapSd: 0.001 });
    expect(scoreTicker(small).flagged).toBe(false);
    expect(scoreTicker(small, { ...ANOMALY_DEFAULTS, minGap: 0.002 }).flagged).toBe(true);
    expect(scoreTicker(ticker(), { ...ANOMALY_DEFAULTS, gapZ: 9, gapAtr: 9 }).flagged).toBe(false);
  });
  it("marks thin trading and ranks flagged stocks first", () => {
    expect(scoreTicker(ticker({ bars: 2 })).thin).toBe(true);
    const r = rankAnomalies([ticker({ symbol: "A", price: 100.1 }), ticker({ symbol: "B", price: null }), ticker({ symbol: "C" }), ticker({ symbol: "D", price: 90 })]);
    expect(r.map((x) => x.ticker.symbol)).toEqual(["D", "C", "A", "B"]);
  });
});

describe("report timing", () => {
  it("counts last night's and this morning's reports only", () => {
    expect(recentReport(["2026-12-15T21:00:00Z"], "2026-12-16")).not.toBeNull();
    expect(recentReport(["2026-12-16T12:00:00Z"], "2026-12-16")).not.toBeNull();
    expect(recentReport(["2026-12-16T21:00:00Z"], "2026-12-16")).toBeNull(); // tonight
    expect(recentReport(["2026-12-14T21:00:00Z"], "2026-12-16")).toBeNull();
  });
  it("looks back over the weekend on Mondays", () => { expect(recentReport(["2026-12-18T21:00:00Z"], SESSION)).not.toBeNull(); });
});

describe("attribution", () => {
  it("earnings: a report before the open plus a matching headline", () => {
    const a = why(ticker({ earnings: ["2026-12-21T12:00:00Z"], news: [{ title: "Test Co raises guidance", url: null, source: null, date: "2026-12-21T12:05:00Z" }] }));
    expect(a).toMatchObject({ driver: "earnings", confidence: "High" });
    expect(a.scores.earnings.score).toBe(1);
  });
  it("earnings: ignores old headlines and words inside other words", () => {
    const news = (title: string, date: string) => ({ title, url: null, source: null, date });
    expect(why(ticker({ news: [news("Earnings beat estimates", "2026-12-10T12:00:00Z"), news("Test Co takes steps on safety", "2026-12-21T12:00:00Z")] })).scores.earnings.score).toBe(0);
  });
  it("macro: a market shock that beta explains", () => {
    const a = why(ticker({ price: 97, beta: 1.5 }), { ...calm, gaps: { ...calm.gaps, SPY: -0.02 }, spyZ: -3, vixChg: 0.2, tnxChgBp: 9 });
    expect(a).toMatchObject({ driver: "macro", confidence: "High" });
    expect(a.scores.macro.notes).toHaveLength(3);
  });
  it("macro: not when the stock went the other way or the market was quiet", () => {
    expect(why(ticker({ price: 103 }), { ...calm, gaps: { SPY: -0.02 }, spyZ: -3 }).scores.macro.score).toBe(0);
    expect(why(ticker({ price: 103 }), { ...calm, gaps: { SPY: 0.02 }, spyZ: 0.2 }).scores.macro.score).toBe(0);
  });
  it("hedging: crossing the flip in negative gamma, and pinning at max pain", () => {
    const a = why(ticker(), calm, levels({ netGex: -1e6, flip: 102 }));
    expect(a.driver).toBe("hedging"); expect(a.scores.hedging.score).toBeCloseTo(0.6, 9);
    expect(why(ticker({ price: 100.5 }), calm, levels({ maxPain: 100 })).driver).toBe("hedging");
    expect(why(ticker({ price: 100.5 }), calm, levels({ maxPain: 100, daysToExpiry: 20 })).scores.hedging.score).toBe(0);
  });
  it("hedging: simulated options data never explains a real move", () => {
    expect(why(ticker(), calm, levels({ netGex: -1e6, flip: 102, simulated: true })).scores.hedging.score).toBe(0);
  });
  it("sympathy: peers and the sector moving together", () => {
    const a = why(ticker(), { ...calm, gaps: { SPY: 0.001, XLK: 0.02, P1: 0.05, P2: 0.04, P3: 0.06 } });
    expect(a).toMatchObject({ driver: "sympathy", confidence: "High" });
    expect(a.summary).toContain("Its peers all moved the same way");
  });
  it("sympathy: a flat peer doesn't count as agreeing", () => {
    expect(why(ticker(), { ...calm, gaps: { SPY: 0, P1: 0.05, P2: 0, P3: 0.0001 } }).scores.sympathy.score).toBe(0);
  });
  it("unexplained: says so for big and for normal moves", () => {
    expect(why()).toMatchObject({ driver: "unexplained", confidence: "Low" });
    expect(why().summary).toContain("look for company news");
    expect(why(ticker({ news: [{ title: "Big deal", url: null, source: null, date: null }] })).summary).toContain("headlines listed");
    expect(why(ticker({ price: 100.3 })).summary).toContain("within its normal range");
    expect(why(ticker({ price: 100 })).summary).toContain("unchanged");
  });
  it("handles no price, thin trading and empty context", () => {
    expect(attribute(scoreTicker(ticker({ price: null })), calm, null, SESSION)).toBeNull();
    expect(why(ticker({ bars: 1 })).summary).toContain("Only 1 five-minute bar had trades");
    expect(why(ticker({ peers: [], beta: null, sectorEtf: null }), { gaps: {}, spyZ: null, vixChg: null, tnxChgBp: null }).driver).toBe("unexplained");
  });
  it("finds the nearest options level", () => {
    expect(nearestMagnet(100, levels({ flip: 97, maxPain: 101 }))).toMatchObject({ label: "Max pain", level: 101 });
    expect(nearestMagnet(100, levels())).toBeNull();
    expect(nearestMagnet(100, null)).toBeNull();
  });
});
