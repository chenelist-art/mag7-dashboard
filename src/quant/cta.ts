/**
 * An estimate of how trend-following funds (CTAs) are positioned in an index, and the prices at which they
 * would turn. Real CTA models are private, so this is a generic textbook replica, not anyone's actual book.
 *
 * Six signals, two per speed (short ~1 month, medium ~3 months, long ~1 year):
 *   average:   price vs its n-day average
 *   momentum:  price vs the close n days earlier
 * Each is scaled by how far the index normally moves over that time and capped at -1..+1. The mean of the
 * three speeds is then scaled down when volatility is above target:
 *   position = 100% * mean(signals) * min(1, target volatility / current volatility)
 */
export type Speed = "short" | "medium" | "long";
interface SignalDef { id: string; speed: Speed; kind: "average" | "momentum"; n: number; label: string }
export const SIGNALS: readonly SignalDef[] = [
  { id: "ma20", speed: "short", kind: "average", n: 20, label: "20-day average" },
  { id: "mom21", speed: "short", kind: "momentum", n: 21, label: "1-month momentum" },
  { id: "ma50", speed: "medium", kind: "average", n: 50, label: "50-day average" },
  { id: "mom63", speed: "medium", kind: "momentum", n: 63, label: "3-month momentum" },
  { id: "ma200", speed: "long", kind: "average", n: 200, label: "200-day average" },
  { id: "mom252", speed: "long", kind: "momentum", n: 252, label: "1-year momentum" },
];
export const SPEEDS: readonly Speed[] = ["short", "medium", "long"];
export const MIN_HISTORY = 254;
export interface CtaConfig { targetVol: number; volSpan: number }
export const CTA_DEFAULTS: CtaConfig = { targetVol: 0.12, volSpan: 60 };

/** Annualised volatility, with recent days weighted more. */
export function ewmaVol(closes: readonly number[], span: number): number {
  const a = 2 / (span + 1);
  let v: number | null = null;
  for (let i = 1; i < closes.length; i++) {
    const r = Math.log(closes[i]! / closes[i - 1]!);
    v = v == null ? r * r : a * r * r + (1 - a) * v;
  }
  return Math.max(Math.sqrt((v ?? 0) * 252), 0.01);
}

/** The next close at which a signal is exactly zero, given the closes so far. */
export function flipLevel(s: Pick<SignalDef, "kind" | "n">, past: readonly number[]): number {
  if (s.kind === "momentum") return past[past.length - s.n]!;
  // price > average of the last n closes including itself  <=>  price > average of the previous n - 1
  return past.slice(-(s.n - 1)).reduce((a, b) => a + b, 0) / (s.n - 1);
}

const clamp = (x: number): number => Math.max(-1, Math.min(1, x));
export interface CtaState { position: number; signals: Record<string, number>; speeds: Record<Speed, number>; vol: number }

/** Modelled position (-1..+1) if the next close is `price`, given earlier closes and a volatility. */
export function stateAt(past: readonly number[], price: number, vol: number, cfg: CtaConfig = CTA_DEFAULTS): CtaState {
  const daily = vol / Math.sqrt(252), signals: Record<string, number> = {}, speeds: Record<Speed, number> = { short: 0, medium: 0, long: 0 };
  for (const s of SIGNALS) {
    const typical = daily * Math.sqrt(s.kind === "average" ? s.n / 3 : s.n);
    const x = clamp((price / flipLevel(s, past) - 1) / typical);
    signals[s.id] = x; speeds[s.speed] += x / 2;
  }
  const trend = (speeds.short + speeds.medium + speeds.long) / 3;
  return { position: trend * Math.min(1, cfg.targetVol / vol), signals, speeds, vol };
}
/** State at the last close in the series. */
export const currentState = (closes: readonly number[], cfg: CtaConfig = CTA_DEFAULTS): CtaState =>
  stateAt(closes.slice(0, -1), closes[closes.length - 1]!, ewmaVol(closes, cfg.volSpan), cfg);

export interface Trigger {
  id: string; label: string; speed: Speed; level: number; distance: number; action: "BUY" | "SELL"; positionThere: number;
  /** Compared with an unchanged close. */
  change: number;
}
export interface Scenario { label: string; move: number; endPrice: number; position: number; change: number }
export interface CtaModel {
  spot: number; asOf: string; state: CtaState;
  /** Position if the next close is unchanged. Old days drop out of the averages, so it can differ from today. */
  baseline: number;
  triggers: Trigger[]; scenarios: Scenario[];
  curve: { price: number; position: number }[]; history: { date: string; price: number; position: number }[];
}

/**
 * Next-close trigger levels. Above spot: a signal that is negative now would turn positive (buying).
 * Below spot: a positive one would turn negative (selling). Volatility is held at today's value.
 */
export function triggers(closes: readonly number[], cfg: CtaConfig = CTA_DEFAULTS): Trigger[] {
  const spot = closes[closes.length - 1]!, vol = ewmaVol(closes, cfg.volSpan), now = stateAt(closes, spot, vol, cfg).position;
  return SIGNALS.map((s) => {
    const level = flipLevel(s, closes), positionThere = stateAt(closes, level, vol, cfg).position;
    return { id: s.id, label: s.label, speed: s.speed, level, distance: level / spot - 1, action: level > spot ? "BUY" as const : "SELL" as const, positionThere, change: positionThere - now };
  }).sort((a, b) => b.level - a.level);
}

/** Position after `days` equal daily steps that add up to `move`. Volatility updates along the way. */
export function afterPath(closes: readonly number[], move: number, days = 5, cfg: CtaConfig = CTA_DEFAULTS): { price: number; position: number } {
  const path = [...closes], step = (1 + move) ** (1 / days);
  for (let i = 0; i < days; i++) path.push(path[path.length - 1]! * step);
  return { price: path[path.length - 1]!, position: currentState(path, cfg).position };
}

export function runCta(series: { dates: readonly string[]; closes: readonly number[] }, cfg: CtaConfig = CTA_DEFAULTS): CtaModel | null {
  const { closes, dates } = series, n = closes.length;
  if (n < MIN_HISTORY || dates.length !== n || closes.some((c) => !(c > 0))) return null;
  const spot = closes[n - 1]!, state = currentState(closes, cfg), week = state.vol * Math.sqrt(5 / 252);
  const scenarios = ([["Big rally (+2 SD)", 2], ["Rally (+1 SD)", 1], ["Flat", 0], ["Drop (-1 SD)", -1], ["Big drop (-2 SD)", -2]] as const).map(([label, k]) => {
    const e = afterPath(closes, k * week, 5, cfg);
    return { label, move: k * week, endPrice: e.price, position: e.position, change: e.position - state.position };
  });
  const curve = Array.from({ length: 61 }, (_, i) => {
    const price = spot * (0.85 + 0.3 * i / 60);
    return { price, position: stateAt(closes, price, state.vol, cfg).position };
  });
  const history = [];
  for (let i = Math.max(MIN_HISTORY, n - 252); i <= n; i++) {
    history.push({ date: dates[i - 1]!, price: closes[i - 1]!, position: currentState(closes.slice(0, i), cfg).position });
  }
  return { spot, asOf: dates[n - 1]!, state, baseline: stateAt(closes, spot, state.vol, cfg).position, triggers: triggers(closes, cfg), scenarios, curve, history };
}

/** "Lightly long", "Heavily short" and so on. */
export function describePosition(p: number): string {
  const a = Math.abs(p);
  if (a < 0.05) return "About flat";
  return `${a < 0.25 ? "Lightly" : a < 0.6 ? "Moderately" : "Heavily"} ${p > 0 ? "long" : "short"}`;
}

/** Made-up index prices for when cta.json is missing. Always labelled as simulated. */
export function syntheticIndex(rnd: () => number, start: number, days: number, end: Date): { dates: string[]; closes: number[] } {
  const dates: string[] = [], d = new Date(end);
  while (dates.length < days) {
    if (d.getUTCDay() % 6 !== 0) dates.unshift(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() - 1);
  }
  let p = start;
  return { dates, closes: dates.map((_, i) => p *= Math.exp(0.0004 + 0.0012 * Math.sin(i / 45) + 0.011 * (rnd() + rnd() + rnd() - 1.5))) };
}
