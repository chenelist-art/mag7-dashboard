/** Everything the views need about one chain, worked out once and cached. */
import type { Chain, Expiry } from "../data/types";
import type { GammaLevels } from "./attribution";
import { positions, volSurface } from "./ivSolver";
import type { VolSurface } from "./ivSolver";
import { byStrike, daysToExpiry, gammaFlip, gexByStrike, maxPain, openExpiries, putCallRatio, totalGex } from "./optionsMath";
import type { GexStrike, MaxPain, Position, PutCall, StrikeOi } from "./optionsMath";

export interface ChainView { strikes: StrikeOi[]; pain: MaxPain | null; pcr: PutCall; gex: GexStrike[]; netGex: number; flip: number | null }
export interface ChainAnalysis { chain: Chain; now: Date; vol: VolSurface; pos: Position[]; expiries: Expiry[]; view(expiry?: string): ChainView }

/** The time the quotes describe: when the share price was struck, not when the page is opened. */
export const chainTime = (c: Chain): Date => {
  const t = Date.parse(c.spotTime ?? c.fetchedAt);
  return new Date(Number.isNaN(t) ? Date.now() : t);
};

const cache = new WeakMap<Chain, ChainAnalysis>();
export function analyseChain(chain: Chain, r: number): ChainAnalysis {
  const hit = cache.get(chain);
  if (hit) return hit;
  const now = chainTime(chain), vol = volSurface(chain, r, now), pos = positions(chain, vol, now), expiries = openExpiries(chain, now);
  const views = new Map<string, ChainView>();
  const a: ChainAnalysis = {
    chain, now, vol, pos, expiries,
    view(expiry = "") {
      let v = views.get(expiry);
      if (!v) {
        const strikes = byStrike(expiry ? expiries.filter((e) => e.date === expiry) : expiries), ps = expiry ? pos.filter((p) => p.expiry === expiry) : pos;
        v = { strikes, pain: maxPain(strikes, chain.spot), pcr: putCallRatio(strikes), gex: gexByStrike(ps, chain.spot, vol), netGex: totalGex(ps, chain.spot, vol), flip: gammaFlip(ps, chain.spot, vol) };
        views.set(expiry, v);
      }
      return v;
    },
  };
  cache.set(chain, a);
  return a;
}

/** Whole-chain gamma, plus max pain for the nearest expiry (the one that can act as a pin). */
export function gammaLevels(a: ChainAnalysis): GammaLevels {
  const near = a.expiries[0], all = a.view();
  return {
    netGex: all.netGex, flip: all.flip, maxPain: near ? a.view(near.date).pain?.strike ?? null : null, maxPainExpiry: near?.date ?? null,
    daysToExpiry: near ? daysToExpiry(near.date, a.now) : null, simulated: a.chain.simulated,
  };
}
