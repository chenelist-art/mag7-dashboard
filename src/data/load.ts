/** Fetches each JSON file, checks it, and decides whether it is live, stale, simulated or an error. */
import type { Source } from "../state/store";
import { createResource } from "../state/store";
import { fallbackCta, fallbackOptions, fallbackPremarket } from "./fallback";
import { normalizeCta, normalizeMag7, normalizeMarket, normalizeOptions, normalizePremarket } from "./normalize";

export interface LoadOptions<T> {
  file: string; normalize: (raw: unknown) => T | null;
  /** Without a fallback, a failure is reported as an error. */
  fallback?: (now: Date) => T;
  /** When the data itself was produced, to spot old files. */
  stamp: (d: T) => string;
  mock?: boolean; now?: () => Date; fetchJson?: (file: string) => Promise<unknown>; retries?: number;
}
/** A long weekend plus a late run is still normal; older than this means the daily job has stopped. */
export const STALE_DAYS = 5;

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
async function getJson(file: string): Promise<unknown> {
  const r = await fetch(`${import.meta.env.BASE_URL}data/${file}?t=${Date.now()}`, { signal: AbortSignal.timeout(20_000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  try { return await r.json(); } catch { throw new Error("the file is damaged"); }
}

export async function loadSource<T>(o: LoadOptions<T>): Promise<Source<T>> {
  const now = o.now ?? (() => new Date()), get = o.fetchJson ?? getJson, tries = (o.retries ?? 1) + 1;
  let why = "simulated data was requested in the address (?mock=1)";
  if (!(o.mock && o.fallback)) {
    for (let i = 0; i < tries; i++) {
      try {
        const data = o.normalize(await get(o.file));
        if (!data) { why = `${o.file} has no usable data`; break; }
        const age = (now().getTime() - Date.parse(o.stamp(data))) / 86_400_000;
        if (!(age <= STALE_DAYS)) return { status: "stale", data, message: Number.isNaN(age) ? `${o.file} doesn't say when it was made.` : `This data is ${Math.floor(age)} days old. The daily update may have stopped.` };
        return { status: "live", data, message: "" };
      } catch (e) {
        why = `${o.file} could not be loaded (${e instanceof Error ? e.message : String(e)})`;
        if (i < tries - 1) await wait(o.retries === undefined ? 600 : 0);
      }
    }
  }
  if (o.fallback) return { status: "simulated", data: o.fallback(now()), message: `Not real market data: ${why}.` };
  return { status: "error", data: null, message: why };
}

const mock = (): boolean => typeof location !== "undefined" && new URLSearchParams(location.search).get("mock") === "1";
const made = (d: { generated_at: string }): string => d.generated_at;
export const resources = {
  mag7: createResource(() => loadSource({ file: "data.json", normalize: normalizeMag7, stamp: made })),
  market: createResource(() => loadSource({ file: "market.json", normalize: normalizeMarket, stamp: made })),
  options: createResource(() => loadSource({ file: "options.json", normalize: normalizeOptions, fallback: fallbackOptions, stamp: made, mock: mock() })),
  premarket: createResource(() => loadSource({ file: "premarket.json", normalize: normalizePremarket, fallback: fallbackPremarket, stamp: made, mock: mock() })),
  cta: createResource(() => loadSource({ file: "cta.json", normalize: normalizeCta, fallback: fallbackCta, stamp: made, mock: mock() })),
};
