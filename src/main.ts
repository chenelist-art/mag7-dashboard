/** Entry point: tabs, and wiring the two picture-book data files to their views. */
import "./styles/picturebook.css";
import "./styles/terminal.css";
import { resources } from "./data/load";
import type { Resource, Source } from "./state/store";
import { $, all, esc, localTime } from "./lib/dom";
import { initMag7, renderDetail, showMag7 } from "./views/mag7";
import { initMarket, showMarket } from "./views/market";

const VIEWS = ["market", "ideas", "mag7", "options", "premarket", "cta"] as const;
type View = (typeof VIEWS)[number];
const isView = (x: string): x is View => (VIEWS as readonly string[]).includes(x);
const DARK: Partial<Record<View, () => Promise<{ mount(): void }>>> = {
  options: () => import("./views/options"), premarket: () => import("./views/premarket"), cta: () => import("./views/cta"),
};
const mounted = new Set<View>();

async function show(view: View): Promise<void> {
  document.documentElement.dataset.mode = DARK[view] ? "terminal" : "picturebook";
  all(document, ".view").forEach((el) => { el.hidden = el.dataset.view !== view; });
  all($("viewnav"), "a").forEach((a) => { if (a.dataset.view === view) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });
  if (view === "market") showMarket();
  if (view === "mag7") showMag7();
  const load = DARK[view];
  if (!load || mounted.has(view)) return;
  mounted.add(view);
  const host = $(`${view}View`);
  host.innerHTML = '<p class="dim">Loading…</p>';
  try {
    (await load()).mount();
  } catch (e) {
    console.error(e);
    mounted.delete(view);
    host.innerHTML = '<div class="t-note bad">This tab could not be loaded. Check your connection, then <button class="t-btn" type="button">try again</button></div>';
    host.querySelector("button")!.onclick = () => void show(view);
  }
}
function route(): void {
  const h = location.hash.slice(1);
  void show(isView(h) ? h : "market");
}
$("viewnav").addEventListener("click", (e) => {
  const v = (e.target as HTMLElement).closest<HTMLElement>("[data-view]")?.dataset.view;
  if (!v || !isView(v) || e.ctrlKey || e.metaKey || e.shiftKey) return;
  e.preventDefault(); // pushState changes the address without the browser jumping down the page
  history.pushState(null, "", "#" + v);
  void show(v);
});
addEventListener("popstate", route);
addEventListener("hashchange", route);

/** Shows a message with a retry button at the top of a tab when its data is missing or old. */
function notice<T>(view: View, r: Resource<T>, s: Source<T>): void {
  const host = document.querySelector<HTMLElement>(`.view[data-view="${view}"]`)!;
  host.querySelector(".notice")?.remove();
  host.classList.toggle("nodata", s.status === "error");
  if (s.status !== "error" && s.status !== "stale") return;
  const el = document.createElement("div");
  el.className = "notice";
  el.innerHTML = s.status === "stale" ? esc(s.message) : `This section has no data right now: ${esc(s.message)}. <button class="btn" type="button">Try again</button>`;
  el.querySelector("button")?.addEventListener("click", () => void r.load(true));
  host.prepend(el);
}

let marketDate = "", magDate = "";
function headline(): void {
  const bits = [magDate || marketDate ? `Prices as of US close ${magDate || marketDate}` : "", updated ? `updated ${localTime(updated)}` : ""].filter(Boolean);
  $("asof").textContent = bits.join(" · ") || "Prices could not be loaded";
}
let updated = "";

resources.market.subscribe((s) => {
  notice("market", resources.market, s); notice("ideas", resources.market, s);
  if (s.data) { marketDate = s.data.as_of; updated ||= s.data.generated_at; initMarket(s.data); renderDetail(); showMarket(); headline(); }
  else if (s.status === "error") { $("mAsof").textContent = "No market data"; headline(); }
});
resources.mag7.subscribe((s) => {
  notice("mag7", resources.mag7, s);
  if (s.data) { magDate = s.data.stocks[s.data.order[0]!]!.date; updated = s.data.generated_at; initMag7(s.data); headline(); }
  else if (s.status === "error") headline();
});

route();
void resources.market.load();
void resources.mag7.load();
