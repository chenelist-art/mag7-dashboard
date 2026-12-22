/** Stand-in data for the three newer tabs, used when the real file is missing or ?mock=1 is in the URL. */
import { syntheticIndex } from "../quant/cta";
import { seeded, syntheticChain } from "../quant/syntheticSurface";
import type { CtaPayload, OptionsPayload, PremarketPayload, PremarketTicker } from "./types";

/** Round example prices. They only set the scale of the simulated data. */
export const TRACKED: Record<string, [name: string, price: number, etf: string]> = {
  NVDA: ["NVIDIA", 140, "XLK"], GOOGL: ["Alphabet", 290, "XLC"], MSFT: ["Microsoft", 460, "XLK"], META: ["Meta Platforms", 720, "XLC"], AAPL: ["Apple", 340, "XLK"],
  TSLA: ["Tesla", 390, "XLY"], AMZN: ["Amazon", 270, "XLY"], ORCL: ["Oracle", 120, "XLK"], SMCI: ["Super Micro Computer", 26, "XLK"], MSTR: ["Strategy (MicroStrategy)", 58, "XLK"],
  ASTS: ["AST SpaceMobile", 33, "XLC"], TMDX: ["TransMedics", 95, "XLV"], TTD: ["The Trade Desk", 15, "XLC"], INTC: ["Intel", 59, "XLK"], COST: ["Costco", 1030, "XLP"], UNH: ["UnitedHealth", 350, "XLV"],
};

export function fallbackOptions(now: Date): OptionsPayload {
  const chains = Object.fromEntries(Object.entries(TRACKED).map(([k, [name, price]]) => [k, syntheticChain(k, name, price, now)]));
  return { generated_at: now.toISOString(), riskFree: 0.04, strikeWindow: 0.35, chains, simulated: true };
}

export function fallbackPremarket(now: Date): PremarketPayload {
  const gaps: Record<string, number> = { SPY: 0.004, QQQ: 0.006, XLK: 0.008, XLC: 0.003, XLY: 0.002, XLV: -0.002, XLP: -0.001 };
  const tickers = Object.fromEntries(Object.entries(TRACKED).map(([symbol, [name, prevClose, sectorEtf]]): [string, PremarketTicker] => {
    const r = seeded(symbol + "-pre"), sd = 0.012 + 0.03 * r(), gap = (r() + r() + r() - 1.5) * 2.6 * sd, price = prevClose * (1 + gap);
    gaps[symbol] = gap;
    return [symbol, {
      symbol, name, sectorEtf, peers: Object.keys(TRACKED).filter((k) => k !== symbol && TRACKED[k]![2] === sectorEtf).slice(0, 3), beta: 0.8 + 1.4 * r(), prevClose, price,
      priceTime: null, bars: 60, high: price * 1.004, low: price * 0.996, gap, atr14: prevClose * sd * 1.6, gapMean: 0, gapSd: sd, gapN: 60,
      pmVolume: null, pmAvgVolume: null, lastRvol: 0.7 + r(), bid: null, ask: null, earnings: [], news: [],
    }];
  }));
  return { generated_at: now.toISOString(), session: now.toISOString().slice(0, 10), inProgress: false, simulated: true, tickers, context: { gaps, spyZ: 0.6, vixChg: -0.02, tnxChgBp: 1 } };
}

export function fallbackCta(now: Date): CtaPayload {
  const make = (symbol: string, name: string, start: number) => ({ symbol, name, ...syntheticIndex(seeded(symbol + "-index"), start, 620, now) });
  return { generated_at: now.toISOString(), assets: { SPY: make("SPY", "S&P 500", 500), QQQ: make("QQQ", "Nasdaq-100", 430) }, cot: {}, simulated: true };
}
