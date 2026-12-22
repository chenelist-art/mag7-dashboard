/** Small DOM and formatting helpers shared by every view. */

/** Element by id. Throws a clear error instead of returning null. */
export function $<T extends HTMLElement = HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element #${id}`);
  return el as T;
}
export const canvas = (id: string): HTMLCanvasElement => $<HTMLCanvasElement>(id);
export const all = (root: ParentNode, sel: string): HTMLElement[] => [...root.querySelectorAll<HTMLElement>(sel)];
export const css = (name: string): string => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

export type Maybe<T> = T | null | undefined;

export const pct = (x: Maybe<number>, d = 1, sign = true): string => x == null ? "—" : (sign && x > 0 ? "+" : "") + (x * 100).toFixed(d) + "%";
export const money = (x: Maybe<number>): string => x == null ? "—" : "$" + x.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const num = (x: Maybe<number>): string => x == null ? "—" : x.toLocaleString("en-US");
export const p0 = (x: Maybe<number>): string => x == null ? "—" : Math.round(x * 100) + "%";
export const fmtChg = (x: Maybe<number>): string => x == null ? "—" : pct(x, Math.abs(x) < 0.1 ? 2 : 1);
export const cls = (x: Maybe<number>): string => x == null ? "" : x >= 0 ? "chg-up" : "chg-down";
const ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const esc = (s: unknown): string => String(s ?? "").replace(/[&<>"']/g, (c) => ENTITIES[c] ?? c);
/** Only http(s) links from outside data are allowed into an href. */
export const safeUrl = (u: Maybe<string>): string => u && /^https?:\/\//i.test(u) ? esc(u) : "#";
/** 1234567 -> 1.2M */
export function compact(x: Maybe<number>, digits = 1): string {
  if (x == null || !Number.isFinite(x)) return "—";
  const a = Math.abs(x);
  for (const [n, s] of [[1e12, "T"], [1e9, "B"], [1e6, "M"], [1e3, "K"]] as const) if (a >= n) return (x / n).toFixed(digits) + s;
  return x.toFixed(a < 10 && a > 0 ? digits : 0);
}
export const localTime = (iso: Maybe<string>): string => {
  const d = new Date(iso ?? "");
  return Number.isNaN(d.getTime()) ? "unknown time" : d.toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
};

const LABELS: Record<string, string> = { BUY: "Buy signal", HOLDING: "Holding", WATCH: "Watch", NONE: "No signal", BENCHMARK: "Benchmark" };
export const badge = (s: string): string => `<span class="badge ${esc(s)}"><span class="dot"></span>${esc(LABELS[s] ?? s)}</span>`;

/** Runs fn once resizing has stopped. */
export function onResize(fn: () => void): void {
  let t: ReturnType<typeof setTimeout> | undefined;
  addEventListener("resize", () => { clearTimeout(t); t = setTimeout(fn, 150); });
}
