/**
 * Turns unknown JSON into the typed shapes in types.ts. Never throws: bad records are dropped, bad numbers
 * become null, and a payload with nothing usable returns null so the caller can fall back.
 */
import type {
  Backtest, Benchmark, BreadthGroup, ByPeriod, ByPeriodN, Chain, CotRow, CtaPayload, Expiry, HistoryRow, Ideas, MagPayload, MagStock, MarketPayload, MarketStock,
  N, NewsItem, OptionsPayload, PremarketPayload, PremarketTicker, PriceSeries, Quote, Sector, SetupStats, Trade,
} from "./types";

type Rec = Record<string, unknown>;
const rec = (x: unknown): Rec => x && typeof x === "object" && !Array.isArray(x) ? x as Rec : {};
const arr = (x: unknown): unknown[] => Array.isArray(x) ? x : [];
const n = (x: unknown): N => typeof x === "number" && Number.isFinite(x) ? x : null;
const n0 = (x: unknown, d = 0): number => n(x) ?? d;
const count = (x: unknown): number => Math.max(0, n0(x));
const s = (x: unknown, d = ""): string => typeof x === "string" ? x : d;
const sn = (x: unknown): string | null => typeof x === "string" && x ? x : null;
const strings = (x: unknown): string[] => arr(x).filter((v) => typeof v === "string");
const isDate = (x: unknown): x is string => typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x) && !Number.isNaN(Date.parse(x));
const stamp = (x: unknown): string => typeof x === "string" && !Number.isNaN(Date.parse(x)) ? x : "";
function mapRec<T>(x: unknown, f: (v: unknown, key: string) => T | null): Record<string, T> {
  const out: Record<string, T> = {};
  for (const [k, v] of Object.entries(rec(x))) { const y = f(v, k); if (y != null) out[k] = y; }
  return out;
}
const present = <T>(xs: (T | null)[]): T[] => xs.filter((x): x is T => x != null);

const news = (x: unknown): NewsItem[] => present(arr(x).map((i) => {
  const r = rec(i);
  return sn(r.title) ? { title: s(r.title), url: sn(r.url), source: sn(r.source), date: sn(r.date) } : null;
}));

/* ---------------------------------------------------------------- data.json */
function trade(x: unknown, symbol: string): Trade | null {
  const r = rec(x), price = n(r.entry_price);
  if (!isDate(r.entry_date) || price == null) return null;
  return {
    symbol: s(r.symbol, symbol), entry_date: r.entry_date, entry_price: price, drop: n(r.drop), exit_date: sn(r.exit_date), exit_price: n(r.exit_price),
    days_held: n0(r.days_held), return: n(r.return), spy_return: n(r.spy_return), open: r.open === true,
  };
}
function backtest(x: unknown): Backtest | null {
  if (!x || typeof x !== "object") return null;
  const r = rec(x);
  return {
    trades: count(r.trades), win_rate: n(r.win_rate), avg_return: n(r.avg_return), median_return: n(r.median_return), best: n(r.best), worst: n(r.worst),
    avg_spy_return: n(r.avg_spy_return), avg_excess: n(r.avg_excess),
  };
}
function magStock(x: unknown, symbol: string): MagStock | null {
  const r = rec(x);
  const history = present(arr(r.history).map((h): HistoryRow | null => Array.isArray(h) && isDate(h[0]) ? [h[0], n(h[1]), n(h[2]), n(h[3])] : null));
  if (!history.length || n(r.price) == null) return null;
  return {
    symbol, name: s(r.name, symbol), benchmark: r.benchmark === true, date: s(r.date, history[history.length - 1]![0]), price: n(r.price),
    chg_1d: n(r.chg_1d), chg_5d: n(r.chg_5d), chg_ytd: n(r.chg_ytd), chg_1y: n(r.chg_1y), from_52w_high: n(r.from_52w_high),
    sma50: n(r.sma50), sma200: n(r.sma200), rsi14: n(r.rsi14), trend: s(r.trend, "—"), signal: s(r.signal, "NONE"), signal_note: s(r.signal_note),
    trades: present(arr(r.trades).map((t) => trade(t, symbol))), backtest: backtest(r.backtest), history, news: news(r.news), ai_summary: sn(r.ai_summary),
  };
}
export function normalizeMag7(raw: unknown): MagPayload | null {
  const r = rec(raw), st = rec(r.settings), stocks = mapRec(r.stocks, magStock);
  const listed = strings(r.order).filter((k) => stocks[k]);
  const order = listed.length ? listed : Object.keys(stocks);
  if (!order.length) return null;
  return {
    generated_at: stamp(r.generated_at), sample: r.sample === true,
    settings: {
      dip_threshold: n0(st.dip_threshold, 0.15), watch_threshold: n0(st.watch_threshold, 0.1), lookback_days: n0(st.lookback_days, 5), hold_days: n0(st.hold_days, 63),
      backtest_start: s(st.backtest_start, "2015-01-01"), benchmark: s(st.benchmark, "SPY"), ai_model: sn(st.ai_model),
    },
    order, stocks, all_trades: present(arr(r.all_trades).map((t) => trade(t, "?"))),
    overall: backtest(r.overall) ?? backtest({})!,
  };
}

/* -------------------------------------------------------------- market.json */
const chgs = (r: Rec) => ({ chg_1d: n(r.chg_1d), chg_1w: n(r.chg_1w), chg_1m: n(r.chg_1m), chg_3m: n(r.chg_3m), chg_ytd: n(r.chg_ytd), chg_1y: n(r.chg_1y) });
const byPeriodN = (x: unknown): ByPeriodN => { const r = rec(x); return { "1d": n(r["1d"]), "1w": n(r["1w"]), "1m": n(r["1m"]), "3m": n(r["3m"]), ytd: n(r.ytd), "1y": n(r["1y"]) }; };
const byPeriod = (x: unknown): ByPeriod => { const r = rec(x); return { "1d": count(r["1d"]), "1w": count(r["1w"]), "1m": count(r["1m"]), "3m": count(r["3m"]), ytd: count(r.ytd), "1y": count(r["1y"]) }; };
const setupStats = (x: unknown): SetupStats | null => { const r = rec(x), up = n(r.pct_up); return up == null ? null : { signals: count(r.signals), pct_up: up, median: n(r.median), avg: n(r.avg) }; };

function ideas(x: unknown): Ideas | null {
  const r = rec(x), baseline = setupStats(r.baseline);
  const setups = present(arr(r.setups).map((i) => {
    const q = rec(i);
    return sn(q.id) ? { id: s(q.id), name: s(q.name, s(q.id)), bias: s(q.bias, "watch"), rule: s(q.rule), explain: s(q.explain), stats: setupStats(q.stats), matches: strings(q.matches) } : null;
  }));
  return baseline && setups.length ? { horizon_days: n0(r.horizon_days, 21), stats_from: s(r.stats_from), stats_to: s(r.stats_to), baseline, setups } : null;
}
export function normalizeMarket(raw: unknown): MarketPayload | null {
  const r = rec(raw), b = rec(r.breadth), h = rec(r.history);
  const stocks = present(arr(r.stocks).map((x): MarketStock | null => {
    const q = rec(x);
    return sn(q.symbol) ? {
      symbol: s(q.symbol), name: s(q.name, s(q.symbol)), sector: s(q.sector, "Unknown"), price: n(q.price), ...chgs(q), vs_sma200: n(q.vs_sma200), from_52w_high: n(q.from_52w_high),
      rsi14: n(q.rsi14), macd_hist: n(q.macd_hist), macd_state: sn(q.macd_state), bb_pctb: n(q.bb_pctb), setups: strings(q.setups),
    } : null;
  }));
  const benchmarks = present(arr(r.benchmarks).map((x): Benchmark | null => {
    const q = rec(x);
    return sn(q.symbol) ? { symbol: s(q.symbol), name: s(q.name, s(q.symbol)), group: s(q.group), price: n(q.price), ...chgs(q), from_52w_high: n(q.from_52w_high) } : null;
  }));
  const sectors = present(arr(r.sectors).map((x): Sector | null => {
    const q = rec(x);
    return sn(q.group) ? {
      group: s(q.group), etf: s(q.etf), stocks: count(q.stocks), rising: byPeriod(q.rising), falling: byPeriod(q.falling), median: byPeriodN(q.median), etf_chg: byPeriodN(q.etf_chg),
      pct_above_50: n(q.pct_above_50), pct_above_200: n(q.pct_above_200), new_highs: count(q.new_highs), new_lows: count(q.new_lows),
    } : null;
  }));
  if (!stocks.length || !sectors.length) return null;
  const groups = mapRec(b.groups, (x): BreadthGroup => { const q = rec(x); return { adv: arr(q.adv).map(count), dec: arr(q.dec).map(count), a50: arr(q.a50).map(n), a200: arr(q.a200).map(n) }; });
  return {
    as_of: s(r.as_of), generated_at: stamp(r.generated_at), stocks, benchmarks, sectors, breadth: { dates: strings(b.dates), groups },
    history: { dates: strings(h.dates), closes: mapRec(h.closes, (x) => arr(x).map(n)) }, ideas: ideas(r.ideas),
  };
}

/* ------------------------------------------------------------- options.json */
function quote(x: unknown): Quote | null {
  if (!Array.isArray(x)) return null;
  const strike = n(x[0]);
  if (strike == null || strike <= 0) return null;
  return { strike, bid: count(x[1]), ask: count(x[2]), last: count(x[3]), volume: count(x[4]), oi: count(x[5]), ageDays: n(x[6]) };
}
function chain(x: unknown, symbol: string): Chain | null {
  const r = rec(x), spot = n(r.spot);
  if (spot == null || spot <= 0) return null;
  const quotes = (v: unknown): Quote[] => present(arr(v).map(quote)).sort((a, b) => a.strike - b.strike);
  const expiries = present(arr(r.expiries).map((e): Expiry | null => {
    const q = rec(e), calls = quotes(q.calls), puts = quotes(q.puts);
    return isDate(q.date) && (calls.length || puts.length) ? { date: q.date, calls, puts } : null;
  })).sort((a, b) => a.date.localeCompare(b.date));
  if (!expiries.length) return null;
  return { symbol, name: s(r.name, symbol), spot, spotTime: stamp(r.spot_time) || null, divYield: count(r.div_yield), fetchedAt: stamp(r.fetched_at), expiries, simulated: false };
}
export function normalizeOptions(raw: unknown): OptionsPayload | null {
  const r = rec(raw), chains = mapRec(r.chains, chain);
  if (!Object.keys(chains).length) return null;
  return { generated_at: stamp(r.generated_at), riskFree: n0(r.risk_free, 0.04), strikeWindow: n0(r.strike_window, 0.4), chains, simulated: false };
}

/* ----------------------------------------------------------- premarket.json */
function preTicker(x: unknown, symbol: string): PremarketTicker | null {
  const r = rec(x), prevClose = n(r.prev_close);
  if (prevClose == null || prevClose <= 0) return null;
  const price = n(r.price);
  return {
    symbol, name: s(r.name, symbol), sectorEtf: sn(r.sector_etf), peers: strings(r.peers), beta: n(r.beta), prevClose, price: price && price > 0 ? price : null,
    priceTime: stamp(r.price_time) || null, bars: count(r.bars), high: n(r.high), low: n(r.low), gap: price && price > 0 ? price / prevClose - 1 : null,
    atr14: n(r.atr14), gapMean: n(r.gap_mean), gapSd: n(r.gap_sd), gapN: count(r.gap_n), pmVolume: n(r.pm_volume), pmAvgVolume: n(r.pm_avg_volume), lastRvol: n(r.last_rvol),
    bid: n(r.bid), ask: n(r.ask), earnings: strings(r.earnings).filter((e) => stamp(e)), news: news(r.news),
  };
}
export function normalizePremarket(raw: unknown): PremarketPayload | null {
  const r = rec(raw), c = rec(r.context), tickers = mapRec(r.tickers, preTicker);
  if (!isDate(r.session_date) || !Object.keys(tickers).length) return null;
  const gaps = mapRec(c.gaps, n);
  for (const t of Object.values(tickers)) if (t.gap != null) gaps[t.symbol] = t.gap; // tracked tickers can be each other's peers
  return {
    generated_at: stamp(r.generated_at), session: r.session_date, inProgress: r.in_progress === true, tickers, simulated: false,
    context: { gaps, spyZ: n(c.spy_z), vixChg: n(c.vix_chg), tnxChgBp: n(c.tnx_chg_bp) },
  };
}

/* ----------------------------------------------------------------- cta.json */
export function normalizeCta(raw: unknown): CtaPayload | null {
  const r = rec(raw);
  const assets = mapRec(r.assets, (x, symbol): PriceSeries | null => {
    const q = rec(x), d = arr(q.dates), c = arr(q.closes);
    const rows = present(d.map((day, i) => { const v = n(c[i]); return isDate(day) && v != null && v > 0 ? { day, v } : null; }));
    return rows.length ? { symbol, name: s(q.name, symbol), dates: rows.map((k) => k.day), closes: rows.map((k) => k.v) } : null;
  });
  if (!Object.keys(assets).length) return null;
  const cot = mapRec(r.cot, (x) => present(arr(x).map((i): CotRow | null => {
    const q = rec(i), oi = n(q.oi), long = n(q.long), short = n(q.short);
    return isDate(q.date) && oi != null && oi > 0 && long != null && short != null ? { date: q.date, long, short, oi } : null;
  })));
  return { generated_at: stamp(r.generated_at), assets, cot, simulated: false };
}
