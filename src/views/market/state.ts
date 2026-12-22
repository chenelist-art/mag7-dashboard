import type { MarketPayload, Period } from "../../data/types";

export const ALLG = "S&P 500";
export const MP: Record<Period, string> = { "1d": "1 day", "1w": "1 week", "1m": "1 month", "3m": "3 months", ytd: "Year to date", "1y": "1 year" };
export const PERIODS = Object.keys(MP) as Period[];

/** What the Market and Trade ideas tabs share: the data, the chosen period and the chosen sector. */
export const mk = {
  payload: null as MarketPayload | null,
  period: "1d" as Period,
  group: ALLG,
  get data(): MarketPayload {
    if (!this.payload) throw new Error("Market data has not loaded yet");
    return this.payload;
  },
};
export const inGroup = (s: { sector: string }): boolean => mk.group === ALLG || s.sector === mk.group;
