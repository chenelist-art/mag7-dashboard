/** Shapes of the JSON files in public/data, after normalize.ts has checked them. */
export type N = number | null;
export type Period = "1d" | "1w" | "1m" | "3m" | "ytd" | "1y";
export type ByPeriod = Record<Period, number>;
export type ByPeriodN = Record<Period, N>;

/* ---- data.json (build.py) ---- */
export interface Trade {
  symbol: string; entry_date: string; entry_price: number; drop: N; exit_date: string | null; exit_price: N;
  days_held: number; return: N; spy_return: N; open: boolean;
}
export interface Backtest {
  trades: number; win_rate: N; avg_return: N; median_return: N; best: N; worst: N; avg_spy_return: N; avg_excess: N;
}
export interface NewsItem { title: string; url: string | null; source: string | null; date: string | null }
/** [date, close, 50-day average, 200-day average] */
export type HistoryRow = [string, N, N, N];
export interface MagStock {
  symbol: string; name: string; benchmark: boolean; date: string; price: N;
  chg_1d: N; chg_5d: N; chg_ytd: N; chg_1y: N; from_52w_high: N; sma50: N; sma200: N; rsi14: N;
  trend: string; signal: string; signal_note: string; trades: Trade[]; backtest: Backtest | null;
  history: HistoryRow[]; news: NewsItem[]; ai_summary: string | null;
}
export interface MagPayload {
  generated_at: string; sample: boolean;
  settings: { dip_threshold: number; watch_threshold: number; lookback_days: number; hold_days: number; backtest_start: string; benchmark: string; ai_model: string | null };
  order: string[]; stocks: Record<string, MagStock>; all_trades: Trade[]; overall: Backtest;
}

/* ---- market.json (market.py) ---- */
export interface MarketStock {
  symbol: string; name: string; sector: string; price: N;
  chg_1d: N; chg_1w: N; chg_1m: N; chg_3m: N; chg_ytd: N; chg_1y: N;
  vs_sma200: N; from_52w_high: N; rsi14: N; macd_hist: N; macd_state: string | null; bb_pctb: N; setups: string[];
}
export interface Benchmark {
  symbol: string; name: string; group: string; price: N;
  chg_1d: N; chg_1w: N; chg_1m: N; chg_3m: N; chg_ytd: N; chg_1y: N; from_52w_high: N;
}
export interface Sector {
  group: string; etf: string; stocks: number; rising: ByPeriod; falling: ByPeriod; median: ByPeriodN; etf_chg: ByPeriodN;
  pct_above_50: N; pct_above_200: N; new_highs: number; new_lows: number;
}
export interface BreadthGroup { adv: number[]; dec: number[]; a50: N[]; a200: N[] }
export interface SetupStats { signals: number; pct_up: number; median: N; avg: N }
export interface Setup { id: string; name: string; bias: string; rule: string; explain: string; stats: SetupStats | null; matches: string[] }
export interface Ideas { horizon_days: number; stats_from: string; stats_to: string; baseline: SetupStats; setups: Setup[] }
export interface MarketPayload {
  as_of: string; generated_at: string; stocks: MarketStock[]; benchmarks: Benchmark[]; sectors: Sector[];
  breadth: { dates: string[]; groups: Record<string, BreadthGroup> };
  history: { dates: string[]; closes: Record<string, N[]> };
  ideas: Ideas | null;
}

/* ---- options.json (options.py) ---- */
export interface Quote { strike: number; bid: number; ask: number; last: number; volume: number; oi: number; ageDays: N }
export interface Expiry { date: string; calls: Quote[]; puts: Quote[] }
export interface Chain {
  symbol: string; name: string; spot: number; spotTime: string | null; divYield: number; fetchedAt: string;
  expiries: Expiry[]; simulated: boolean;
}
export interface OptionsPayload { generated_at: string; riskFree: number; strikeWindow: number; chains: Record<string, Chain>; simulated: boolean }

/* ---- premarket.json (premarket.py) ---- */
export interface PremarketTicker {
  symbol: string; name: string; sectorEtf: string | null; peers: string[]; beta: N;
  prevClose: number; price: N; priceTime: string | null; bars: number; high: N; low: N; gap: N;
  atr14: N; gapMean: N; gapSd: N; gapN: number; pmVolume: N; pmAvgVolume: N; lastRvol: N; bid: N; ask: N;
  earnings: string[]; news: NewsItem[];
}
export interface MarketContext { gaps: Record<string, number>; spyZ: N; vixChg: N; tnxChgBp: N }
export interface PremarketPayload {
  generated_at: string; session: string; inProgress: boolean; context: MarketContext;
  tickers: Record<string, PremarketTicker>; simulated: boolean;
}

/* ---- cta.json (cta.py) ---- */
export interface PriceSeries { symbol: string; name: string; dates: string[]; closes: number[] }
export interface CotRow { date: string; long: number; short: number; oi: number }
export interface CtaPayload { generated_at: string; assets: Record<string, PriceSeries>; cot: Record<string, CotRow[]>; simulated: boolean }
