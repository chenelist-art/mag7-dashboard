/** Scores how unusual each pre-market move is. Pure functions. */
import type { PremarketTicker } from "../data/types";

export interface AnomalyConfig {
  /** Values at which each measure counts as abnormal. */
  gapZ: number; gapAtr: number; rvol: number; spread: number;
  /** Gaps smaller than this are never flagged, however calm the stock usually is. */
  minGap: number;
  weights: { gapZ: number; gapAtr: number; rvol: number; spread: number };
}
export const ANOMALY_DEFAULTS: AnomalyConfig = {
  gapZ: 2, gapAtr: 0.6, rvol: 2, spread: 0.01, minGap: 0.01,
  weights: { gapZ: 0.4, gapAtr: 0.35, rvol: 0.15, spread: 0.1 },
};
/** Fewer 5-minute bars with a trade than this means the pre-market price is thin and easily moved. */
export const THIN_BARS = 6;

export interface Measures { gap: number | null; gapZ: number | null; gapAtr: number | null; rvol: number | null; spread: number | null }
export function measure(t: PremarketTicker): Measures {
  const gap = t.price != null && t.prevClose > 0 ? t.price / t.prevClose - 1 : null;
  return {
    gap,
    gapZ: gap != null && t.gapSd != null && t.gapSd > 0 && t.gapN >= 20 ? (gap - (t.gapMean ?? 0)) / t.gapSd : null,
    gapAtr: gap != null && t.atr14 != null && t.atr14 > 0 ? (t.price! - t.prevClose) / t.atr14 : null,
    rvol: t.pmVolume != null && t.pmAvgVolume != null && t.pmAvgVolume > 0 ? t.pmVolume / t.pmAvgVolume : null,
    spread: t.bid != null && t.ask != null && t.bid > 0 && t.ask >= t.bid ? (t.ask - t.bid) / ((t.ask + t.bid) / 2) : null,
  };
}

export interface Anomaly { ticker: PremarketTicker; m: Measures; score: number; flagged: boolean; thin: boolean; missing: string[] }

/**
 * Score 0-100. Each measure is divided by its threshold and capped at 2x, so 50 means "at the threshold".
 * Measures with no data are left out and the remaining weights are scaled back up to 100%.
 */
export function scoreTicker(t: PremarketTicker, cfg: AnomalyConfig = ANOMALY_DEFAULTS): Anomaly {
  const m = measure(t), missing: string[] = [];
  let sum = 0, weight = 0;
  for (const [key, label] of [["gapZ", "gap Z-score"], ["gapAtr", "gap vs ATR"], ["rvol", "pre-market volume"], ["spread", "bid-ask spread"]] as const) {
    const v = m[key];
    if (v == null) { missing.push(label); continue; }
    const w = cfg.weights[key];
    sum += w * Math.min(Math.abs(v) / Math.max(cfg[key], 1e-9), 2) / 2;
    weight += w;
  }
  const hasGap = m.gap != null;
  const over = (v: number | null, limit: number): boolean => v != null && Math.abs(v) >= limit;
  return {
    ticker: t, m, missing, thin: hasGap && t.bars < THIN_BARS,
    score: hasGap && weight > 0 ? 100 * sum / weight : 0,
    flagged: hasGap && Math.abs(m.gap!) >= cfg.minGap && (over(m.gapZ, cfg.gapZ) || over(m.gapAtr, cfg.gapAtr) || over(m.rvol, cfg.rvol)),
  };
}

/** Flagged tickers first, then by score, then by size of gap. */
export const rankAnomalies = (ts: readonly PremarketTicker[], cfg: AnomalyConfig = ANOMALY_DEFAULTS): Anomaly[] =>
  ts.map((t) => scoreTicker(t, cfg)).sort((a, b) =>
    Number(b.flagged) - Number(a.flagged) || b.score - a.score || Math.abs(b.m.gap ?? 0) - Math.abs(a.m.gap ?? 0));
