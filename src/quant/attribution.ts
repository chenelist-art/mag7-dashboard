/**
 * Rule-based guess at what is behind a pre-market move. Each driver gets a 0-1 score from its own evidence;
 * the highest one wins if it is strong enough. The rules find what fits the timing. They can't prove a cause.
 */
import type { MarketContext, NewsItem } from "../data/types";
import type { Anomaly } from "./anomaly";

export type Driver = "earnings" | "macro" | "hedging" | "sympathy" | "unexplained";
export const DRIVERS: Record<Driver, string> = {
  earnings: "Earnings / Guidance", macro: "Macro / Rates / VIX Shock", hedging: "Options Dealer Hedging (Gamma Pin / Squeeze)",
  sympathy: "Sector Sympathy / Peer Spillover", unexplained: "Unexplained / Idiosyncratic Flow",
};
export const MIN_SCORE = 0.35;

export interface GammaLevels { netGex: number; flip: number | null; maxPain: number | null; maxPainExpiry: string | null; daysToExpiry: number | null; simulated: boolean }
export interface Evidence { score: number; notes: string[] }
export interface Attribution {
  driver: Driver; confidence: "High" | "Medium" | "Low"; scores: Record<Exclude<Driver, "unexplained">, Evidence>;
  magnet: { label: string; level: number; distance: number } | null; summary: string;
}

const EARNINGS_WORDS = /\b(earnings|guidance|quarterly results|q[1-4] results|raises? (its )?(outlook|forecast)|cuts? (its )?(outlook|forecast)|profit warning|eps|revenue (beat|miss)\w*|beats? estimates|misses? estimates)\b/i;
const clamp01 = (x: number): number => Math.max(0, Math.min(1, x));
const p = (x: number, d = 1): string => `${x > 0 ? "+" : ""}${(x * 100).toFixed(d)}%`;
const sameWay = (a: number, b: number): boolean => a * b > 0;
const median = (xs: number[]): number => { const s = [...xs].sort((a, b) => a - b), i = s.length >> 1; return s.length % 2 ? s[i]! : (s[i - 1]! + s[i]!) / 2; };

/** 9:30am New York on the session date, close enough for "was this before the open?" checks. */
const openTime = (session: string): number => Date.parse(session + "T14:30:00Z");

/** Reports released between the previous afternoon and this open. A Monday looks back over the weekend. */
export function recentReport(earnings: readonly string[], session: string): string | null {
  const open = openTime(session), back = new Date(open).getUTCDay() === 1 ? 72 : 24;
  return earnings.find((e) => { const h = (open - Date.parse(e)) / 3_600_000; return h >= -0.1 && h <= back; }) ?? null;
}
const freshNews = (news: readonly NewsItem[], session: string): NewsItem[] =>
  news.filter((n) => { const h = (openTime(session) - Date.parse(n.date ?? "")) / 3_600_000; return h >= 0 && h <= 72; });

function earningsScore(a: Anomaly, session: string): Evidence {
  const notes: string[] = [], report = recentReport(a.ticker.earnings, session);
  let score = 0;
  if (report) { score += 0.85; notes.push(`Earnings were due just before this session (${report.slice(0, 10)}).`); }
  const hit = freshNews(a.ticker.news, session).find((n) => EARNINGS_WORDS.test(n.title));
  if (hit) { score += report ? 0.15 : 0.4; notes.push(`Headline mentions results or guidance: "${hit.title}"`); }
  return { score: clamp01(score), notes };
}

function macroScore(a: Anomaly, c: MarketContext): Evidence {
  const gap = a.m.gap!, spy = c.gaps.SPY, notes: string[] = [];
  const shock = Math.max(Math.abs(c.spyZ ?? 0) / 2, Math.abs(c.vixChg ?? 0) / 0.12, Math.abs(c.tnxChgBp ?? 0) / 10);
  if (spy == null || !sameWay(spy, gap) || shock < 0.5) return { score: 0, notes };
  const expected = (a.ticker.beta ?? 1) * spy;
  if (!sameWay(expected, gap)) return { score: 0, notes };
  const share = clamp01(expected / gap);
  notes.push(`SPY gapped ${p(spy, 2)}. With a beta of ${(a.ticker.beta ?? 1).toFixed(1)}, that would explain about ${Math.round(share * 100)}% of this move.`);
  if (c.vixChg != null && Math.abs(c.vixChg) >= 0.06) notes.push(`VIX opened ${p(c.vixChg)}.`);
  if (c.tnxChgBp != null && Math.abs(c.tnxChgBp) >= 5) notes.push(`The 10-year yield moved ${c.tnxChgBp > 0 ? "+" : ""}${c.tnxChgBp.toFixed(0)} basis points.`);
  return { score: clamp01(clamp01(shock) * share), notes };
}

function hedgingScore(a: Anomaly, g: GammaLevels | null): Evidence {
  const notes: string[] = [], price = a.ticker.price!, prev = a.ticker.prevClose;
  if (!g || g.simulated) return { score: 0, notes }; // never explain a real move with simulated options data
  let score = 0;
  const near = (x: number | null): boolean => x != null && Math.abs(price / x - 1) <= 0.01;
  if (g.flip != null && (prev - g.flip) * (price - g.flip) < 0) { score += 0.4; notes.push(`The move crossed the gamma flip near $${g.flip.toFixed(2)}, where dealer hedging can switch direction.`); }
  if (g.netGex < 0 && Math.abs(a.m.gapAtr ?? 0) >= 0.5) { score += 0.2; notes.push("Net gamma is negative, so hedging tends to push moves further (squeeze risk)."); }
  if (near(g.maxPain) && (g.daysToExpiry ?? 99) <= 3) { score += g.netGex > 0 ? 0.35 : 0.2; notes.push(`Price is within 1% of max pain ($${g.maxPain!.toFixed(2)}) with an expiry ${Math.max(0, Math.round(g.daysToExpiry!))} day(s) away (pin risk).`); }
  return { score: Math.min(score, 0.75), notes };
}

function sympathyScore(a: Anomaly, c: MarketContext): Evidence {
  const gap = a.m.gap!, notes: string[] = [], spy = c.gaps.SPY ?? 0;
  const peers = a.ticker.peers.flatMap((s) => c.gaps[s] != null ? [{ s, g: c.gaps[s]! }] : []);
  let score = 0;
  if (peers.length >= 2) {
    const mid = median(peers.map((x) => x.g)), agree = peers.filter((x) => sameWay(x.g, gap) && Math.abs(x.g) >= 0.001).length / peers.length;
    if (agree > 0.5 && sameWay(mid, gap) && Math.abs(mid - spy) >= 0.004) {
      score += 0.75 * clamp01(Math.abs(mid) / (0.6 * Math.abs(gap))) * agree;
      notes.push(`${agree === 1 ? "Its peers all" : "Most of its peers"} moved the same way: ${peers.map((x) => `${x.s} ${p(x.g)}`).join(", ")}.`);
    }
  }
  const etf = a.ticker.sectorEtf, eg = etf ? c.gaps[etf] : undefined;
  if (etf && eg != null && sameWay(eg - spy, gap) && Math.abs(eg - spy) >= 0.004) {
    score += 0.25 * clamp01(Math.abs(eg - spy) / (0.3 * Math.abs(gap))); notes.push(`Its sector fund ${etf} gapped ${p(eg)}, against ${p(spy)} for SPY.`);
  }
  return { score: clamp01(score), notes };
}

/** Closest options level to the pre-market price. */
export function nearestMagnet(price: number, g: GammaLevels | null): Attribution["magnet"] {
  if (!g) return null;
  const xs = [{ label: "Gamma flip", level: g.flip }, { label: "Max pain", level: g.maxPain }]
    .flatMap((x) => x.level != null ? [{ label: x.label, level: x.level, distance: x.level / price - 1 }] : []);
  return xs.length ? xs.reduce((a, b) => Math.abs(b.distance) < Math.abs(a.distance) ? b : a) : null;
}

/** Null when the ticker had no pre-market trade, because then there is no move to explain. */
export function attribute(a: Anomaly, c: MarketContext, g: GammaLevels | null, session: string): Attribution | null {
  const gap = a.m.gap;
  if (gap == null || a.ticker.price == null) return null;
  const none: Evidence = { score: 0, notes: [] };
  const scores = gap === 0 ? { earnings: none, macro: none, hedging: none, sympathy: none }
    : { earnings: earningsScore(a, session), macro: macroScore(a, c), hedging: hedgingScore(a, g), sympathy: sympathyScore(a, c) };
  const [top, ev] = (Object.entries(scores) as [Exclude<Driver, "unexplained">, Evidence][]).reduce((x, y) => y[1].score > x[1].score ? y : x);
  const driver: Driver = ev.score >= MIN_SCORE ? top : "unexplained";
  const confidence = driver === "unexplained" || a.thin ? "Low" : ev.score >= 0.75 ? "High" : ev.score >= 0.55 ? "Medium" : "Low";
  const magnet = nearestMagnet(a.ticker.price, g);

  const s = a.ticker.symbol, size = a.m.gapAtr == null ? "" : `, about ${Math.abs(a.m.gapAtr).toFixed(1)}x its normal daily range`;
  const lead = Math.abs(gap) < 0.0005 ? `${s} was unchanged before the open.` : `${s} was ${gap > 0 ? "up" : "down"} ${Math.abs(gap * 100).toFixed(1)}% before the open${size}.`;
  const why: Record<Driver, string> = {
    earnings: "The most likely driver is its own earnings or guidance.",
    macro: "The most likely driver is the whole market moving, not this company.",
    hedging: "Options positioning may be playing a part.",
    sympathy: "It is most likely moving with its peers or sector.",
    unexplained: a.flagged ? a.ticker.news.length ? "None of our rules explain it. The headlines listed for this stock may." : "None of our rules explain it, so look for company news." : "The move is within its normal range, so there may be nothing to explain.",
  };
  const tail = a.thin ? ` Only ${a.ticker.bars} five-minute bar${a.ticker.bars === 1 ? "" : "s"} had trades, so the price may not mean much.` : "";
  return { driver, confidence, scores, magnet, summary: `${lead} ${why[driver]} ${ev.score >= MIN_SCORE ? ev.notes[0] ?? "" : ""}`.trim() + tail };
}
