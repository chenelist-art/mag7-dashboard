import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { fallbackCta, fallbackOptions, fallbackPremarket, TRACKED } from "../src/data/fallback";
import { loadSource } from "../src/data/load";
import { normalizeCta, normalizeMag7, normalizeMarket, normalizeOptions, normalizePremarket } from "../src/data/normalize";
import { rankAnomalies } from "../src/quant/anomaly";
import { runCta } from "../src/quant/cta";
import { createResource, createStore } from "../src/state/store";
import type { Source } from "../src/state/store";
import { NOW } from "./helpers";

const file = (f: string): unknown => JSON.parse(readFileSync(new URL(`./fixtures/${f}`, import.meta.url), "utf8"));
const ALL = { mag7: normalizeMag7, market: normalizeMarket, options: normalizeOptions, premarket: normalizePremarket, cta: normalizeCta };

describe("normalisers on saved real data", () => {
  // Fields the page never reads are dropped, so check that everything kept equals the original.
  it("changes no value it keeps from data.json", () => {
    const raw = file("data.json") as Record<string, unknown>, d = normalizeMag7(raw)!;
    // Trades listed under a stock have no symbol of their own in the file; the normaliser fills it in.
    const stocks = Object.fromEntries(Object.entries(d.stocks).map(([k, v]) => {
      expect(v.trades.every((t) => t.symbol === k)).toBe(true);
      return [k, { ...v, trades: v.trades.map(({ symbol: _, ...t }) => t) }];
    }));
    expect(raw).toMatchObject({ order: d.order, stocks, overall: d.overall, all_trades: d.all_trades, settings: d.settings });
    expect(d.order).toEqual(raw.order); expect(d.all_trades).toHaveLength((raw.all_trades as unknown[]).length);
  });
  it("changes no value it keeps from market.json", () => {
    const raw = file("market.json") as Record<string, unknown>, d = normalizeMarket(raw)! as unknown as Record<string, unknown>;
    expect(raw).toMatchObject(d);
    for (const k of ["stocks", "benchmarks", "sectors"]) expect((d[k] as unknown[]).length, k).toBe((raw[k] as unknown[]).length);
  });
  it("reads options.json, premarket.json and cta.json", () => {
    const o = normalizeOptions(file("options.json"))!, p = normalizePremarket(file("premarket.json"))!, c = normalizeCta(file("cta.json"))!;
    expect(Object.keys(o.chains).length).toBeGreaterThan(0);
    expect(Object.keys(p.tickers).length).toBeGreaterThan(0);
    for (const t of Object.values(p.tickers)) if (t.gap != null) expect(p.context.gaps[t.symbol]).toBe(t.gap);
    expect(Object.keys(c.assets).sort()).toEqual(["QQQ", "SPY"]);
    for (const a of Object.values(c.assets)) expect(runCta(a)).not.toBeNull();
  });
});

describe("normalisers on bad input", () => {
  const junk: unknown[] = [null, undefined, 0, "", "<html>404</html>", [], {}, { stocks: null }, { stocks: [1, null], sectors: "x" }, { chains: { A: null, B: { spot: "x" }, C: { spot: 5, expiries: [{}] } } },
    { session_date: "soon", tickers: {} }, { session_date: "2026-12-21", tickers: { A: { prev_close: 0 } } }, { assets: { SPY: { dates: ["x"], closes: [1] } } }, { order: ["A"], stocks: { A: { history: "no" } } }];
  it.each(Object.entries(ALL))("%s returns null instead of throwing", (_, f) => { for (const x of junk) expect(f(x)).toBeNull(); });
  it("drops bad rows and keeps good ones", () => {
    const o = normalizeOptions({ generated_at: "bad", chains: { A: { spot: 10, expiries: [{ date: "2027-01-15", calls: [[11, 1, null, "x", -5, NaN, 0], ["k"], null, [9]], puts: [] }, { date: "nope", calls: [[1]] }] }, B: 7 } })!;
    expect(Object.keys(o.chains)).toEqual(["A"]);
    expect(o.chains.A!.expiries).toHaveLength(1);
    expect(o.chains.A!.expiries[0]!.calls).toEqual([
      { strike: 9, bid: 0, ask: 0, last: 0, volume: 0, oi: 0, ageDays: null }, { strike: 11, bid: 1, ask: 0, last: 0, volume: 0, oi: 0, ageDays: 0 }]);
    const c = normalizeCta({ assets: { SPY: { dates: ["2026-01-02", "2026-01-05", "2026-01-06"], closes: [5, null, 6] } }, cot: { SPY: [{ date: "2026-01-02", oi: 0, long: 1, short: 1 }] } })!;
    expect(c.assets.SPY).toMatchObject({ dates: ["2026-01-02", "2026-01-06"], closes: [5, 6] });
    expect(c.cot.SPY).toEqual([]);
  });
});

describe("fallback data", () => {
  it("covers every tracked ticker and works in every model", () => {
    const o = fallbackOptions(NOW), p = fallbackPremarket(NOW), c = fallbackCta(NOW);
    expect(Object.keys(o.chains)).toEqual(Object.keys(TRACKED)); expect(Object.keys(p.tickers)).toHaveLength(16);
    expect([o, p, c].every((x) => x.simulated)).toBe(true);
    const ranked = rankAnomalies(Object.values(p.tickers));
    expect(ranked[0]!.flagged).toBe(true); expect(ranked.at(-1)!.flagged).toBe(false);
    for (const a of Object.values(c.assets)) expect(runCta(a)).not.toBeNull();
  });
});

describe("loadSource", () => {
  type D = { at: string };
  const base = { file: "x.json", normalize: (r: unknown) => (r as D | null)?.at ? r as D : null, stamp: (d: D) => d.at, now: () => NOW, retries: 0 };
  const ok = async (): Promise<unknown> => ({ at: "2026-12-21T10:00:00Z" }), fail = async (): Promise<unknown> => { throw new Error("HTTP 404"); };
  const fallback = (): D => ({ at: "made up" });
  it("is live for fresh data and stale for old or undated data", async () => {
    expect(await loadSource({ ...base, fetchJson: ok })).toMatchObject({ status: "live", message: "" });
    expect(await loadSource({ ...base, fetchJson: async () => ({ at: "2026-12-01T10:00:00Z" }) })).toMatchObject({ status: "stale", message: expect.stringContaining("20 days old") });
    expect((await loadSource({ ...base, fetchJson: async () => ({ at: "?" }) })).status).toBe("stale");
  });
  it("falls back to simulated data and says why", async () => {
    expect(await loadSource({ ...base, fetchJson: fail, fallback })).toMatchObject({ status: "simulated", data: { at: "made up" }, message: expect.stringContaining("HTTP 404") });
    expect((await loadSource({ ...base, fetchJson: async () => ({}), fallback })).message).toContain("no usable data");
  });
  it("reports an error, never fake numbers, when there is no fallback", async () => {
    expect(await loadSource({ ...base, fetchJson: fail, mock: true })).toMatchObject({ status: "error", data: null });
  });
  it("retries once after a dropped connection", async () => {
    const f = vi.fn().mockRejectedValueOnce(new Error("offline")).mockImplementation(ok);
    expect((await loadSource({ ...base, retries: 1, fetchJson: f })).status).toBe("live");
    expect(f).toHaveBeenCalledTimes(2);
  });
  it("skips the network in mock mode", async () => {
    const f = vi.fn(ok);
    expect((await loadSource({ ...base, fetchJson: f, fallback, mock: true })).status).toBe("simulated");
    expect(f).not.toHaveBeenCalled();
  });
});

describe("store", () => {
  it("tells listeners the current value, then changes, until they leave", () => {
    const s = createStore(1), seen: number[] = [], stop = s.subscribe((v) => seen.push(v));
    s.set(2); stop(); s.set(3);
    expect(seen).toEqual([1, 2]); expect(s.get()).toBe(3);
  });
  it("keeps going when one listener breaks", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {}), s = createStore(0), seen: number[] = [];
    s.subscribe((v) => { if (v) throw new Error("broken view"); }); s.subscribe((v) => seen.push(v));
    s.set(5);
    expect(seen).toEqual([0, 5]); expect(log).toHaveBeenCalledOnce(); log.mockRestore();
  });
  it("loads once, reloads on demand and never rejects", async () => {
    const f = vi.fn<() => Promise<Source<number>>>().mockResolvedValueOnce({ status: "live", data: 1, message: "" }).mockRejectedValueOnce(new Error("bang"));
    const r = createResource(f), states: string[] = [];
    r.subscribe((s) => states.push(s.status));
    await Promise.all([r.load(), r.load()]); await r.load();
    expect(f).toHaveBeenCalledTimes(1);
    await r.load(true);
    expect(states).toEqual(["idle", "loading", "live", "loading", "error"]);
  });
});
