/** Pre-market anomaly and catalyst tab. */
import { resources } from "../../data/load";
import type { CtaPayload, OptionsPayload, PremarketPayload } from "../../data/types";
import { $, all, esc, localTime, money, pct, safeUrl } from "../../lib/dom";
import { sign, sourceNote, statusBadge, tile } from "../../lib/panels";
import { ANOMALY_DEFAULTS, rankAnomalies } from "../../quant/anomaly";
import type { Anomaly, AnomalyConfig } from "../../quant/anomaly";
import { attribute, DRIVERS } from "../../quant/attribution";
import type { Attribution, Driver, GammaLevels } from "../../quant/attribution";
import { analyseChain, gammaLevels } from "../../quant/chainAnalysis";
import { runCta } from "../../quant/cta";
import type { Source } from "../../state/store";

const cfg: AnomalyConfig = { ...ANOMALY_DEFAULTS };
const open = new Set<string>();
let firstDraw = true;
const FIELDS = [
  { key: "gapZ", label: "Gap Z-score", step: 0.1, scale: 1 }, { key: "gapAtr", label: "Gap / ATR", step: 0.1, scale: 1 },
  { key: "minGap", label: "Smallest gap, %", step: 0.25, scale: 100 }, { key: "rvol", label: "Volume ratio", step: 0.5, scale: 1 }, { key: "spread", label: "Spread, %", step: 0.25, scale: 100 },
] as const;

export function mount(): void {
  $("premarketView").innerHTML = `
    <div class="p-head"><h2 class="big-h"><svg class="ico" aria-hidden="true"><use href="#i-loupe"/></svg>Pre-market moves</h2><span id="pStatus"></span><span class="dim small" id="pAsof"></span></div>
    <div id="pNote"></div>
    <div id="pBody" hidden>
      <div class="tiles" id="pContext"></div>
      <p class="dim small" style="margin:14px 0 6px">A move is flagged when it beats the smallest gap plus any one of the Z-score, ATR or volume limits. The spread only affects the score.</p>
      <div class="p-ctl" id="pCtl">${FIELDS.map((f) => `<label class="p-field">${f.label}<input type="number" min="0" step="${f.step}" data-f="${f.key}" value="${+(cfg[f.key] * f.scale).toFixed(4)}"></label>`).join("")}
        <button class="btn" type="button" id="pReset">Default thresholds</button></div>
      <p id="pCount"></p>
      <div id="pList"></div>
      <div class="card"><h3>How to read this</h3><ul class="dim">
        <li>The bar is a 0 to 100 score. 50 means the move is right at your thresholds, and amber marks the ones that pass.</li>
        <li>Yahoo's free feed has no pre-market volume. The volume ratio therefore shows "n/a" and is left out of the score.</li>
        <li>The likely driver comes from fixed rules about timing: earnings dates, market moves, peers and options levels. It can suggest a cause but can't prove one.</li>
      </ul></div>
    </div>`;
  all($("pCtl"), "input").forEach((el) => { el.oninput = () => {
    const f = FIELDS.find((x) => x.key === el.dataset.f)!, v = Number((el as HTMLInputElement).value) / f.scale;
    if (v > 0 || (v === 0 && f.key === "minGap")) { cfg[f.key] = v; list(); }
  }; });
  $("pReset").onclick = () => {
    for (const f of FIELDS) { cfg[f.key] = ANOMALY_DEFAULTS[f.key]; $("pCtl").querySelector<HTMLInputElement>(`[data-f="${f.key}"]`)!.value = String(+(cfg[f.key] * f.scale).toFixed(4)); }
    list();
  };
  resources.premarket.subscribe(update);
  resources.options.subscribe(() => list()); // options and CTA levels are extra context, so they may arrive later
  resources.cta.subscribe(() => list());
  void resources.premarket.load(); void resources.options.load(); void resources.cta.load();
}

function update(s: Source<PremarketPayload>): void {
  $("pStatus").innerHTML = statusBadge(s.status);
  $("pNote").innerHTML = sourceNote(s);
  const d = s.data;
  if (!d) return;
  $("pBody").hidden = false;
  const date = new Date(d.session + "T12:00:00Z").toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  $("pAsof").textContent = d.simulated ? "Invented moves for demonstration" : `Session of ${date}, ${d.inProgress ? "still open when captured" : "up to the 9:30am New York open"}. Updated ${localTime(d.generated_at)}`;
  const c = d.context, move = (k: string, x: number | null | undefined): string => tile(k, x == null ? "n/a" : pct(x, 2), "", x == null ? "" : sign(x));
  $("pContext").innerHTML = move("SPY gap", c.gaps.SPY) + move("QQQ gap", c.gaps.QQQ)
    + tile("VIX at the open", c.vixChg == null ? "n/a" : pct(c.vixChg), "vs previous close", c.vixChg == null ? "" : sign(-c.vixChg))
    + tile("10-year yield", c.tnxChgBp == null ? "n/a" : `${c.tnxChgBp > 0 ? "+" : ""}${c.tnxChgBp.toFixed(1)} bp`, "vs previous close");
  list();
}

function levels(symbol: string, o: OptionsPayload | null): GammaLevels | null {
  const chain = o?.chains[symbol];
  return chain ? gammaLevels(analyseChain(chain, o.riskFree)) : null;
}
/** SPY or QQQ triggers within 1% of the last close. Context only: it never changes a driver score. */
function ctaNote(c: CtaPayload | null): string {
  if (!c || c.simulated) return "";
  const near = Object.values(c.assets).flatMap((a) => (runCta(a)?.triggers ?? []).filter((t) => Math.abs(t.distance) <= 0.01).map((t) => `${a.symbol} ${money(t.level)} (${t.action.toLowerCase()})`));
  return near.length ? ` Modelled CTA triggers close to the last index close: ${near.join(", ")}.` : "";
}

function list(): void {
  const d = resources.premarket.get().data;
  if (!d) return;
  const o = resources.options.get().data, ranked = rankAnomalies(Object.values(d.tickers), cfg), flagged = ranked.filter((a) => a.flagged).length;
  if (firstDraw && ranked[0]?.flagged) open.add(ranked[0].ticker.symbol);
  firstDraw = false;
  $("pCount").innerHTML = `<b>${flagged} of ${ranked.length}</b> tracked stocks made an unusual move.<span class="dim">${esc(ctaNote(resources.cta.get().data))}</span>`;
  $("pList").innerHTML = ranked.map((a) => { const g = levels(a.ticker.symbol, o); return card(a, attribute(a, d.context, d.simulated ? null : g, d.session), g); }).join("");
  all($("pList"), "details").forEach((el) => { el.ontoggle = () => { const k = el.dataset.k!; if ((el as HTMLDetailsElement).open) open.add(k); else open.delete(k); }; });
}

const fixed = (x: number | null, d: number, unit = ""): string => x == null ? "n/a" : x.toFixed(d) + unit;
function card(a: Anomaly, t: Attribution | null, g: GammaLevels | null): string {
  const s = a.ticker, m = a.m;
  const head = `<summary><span class="sym">${esc(s.symbol)}</span><span class="gap ${sign(m.gap ?? 0)}">${m.gap == null ? "—" : pct(m.gap, 1)}</span>
    <span class="p-meter" title="Score ${a.score.toFixed(0)} of 100"><i style="width:${a.score}%"></i></span>
    <span class="why">${t ? `<span class="badge ${a.flagged && t.driver === "unexplained" ? "warn" : ""}">${esc(DRIVERS[t.driver])}</span>` : '<span class="dim">No pre-market trades</span>'}</span></summary>`;
  if (!t) return `<details class="p-card" data-k="${esc(s.symbol)}"${open.has(s.symbol) ? " open" : ""}>${head}<div class="p-body"><p>${esc(s.symbol)} had no trades before the open, so there is no gap to measure.</p></div></details>`;
  const magnet = t.magnet, order = (Object.keys(DRIVERS) as Driver[]).filter((k): k is Exclude<Driver, "unexplained"> => k !== "unexplained");
  const notes = order.flatMap((k) => t.scores[k].notes);
  return `<details class="p-card ${a.flagged ? "flag" : ""}" data-k="${esc(s.symbol)}"${open.has(s.symbol) ? " open" : ""}>${head}<div class="p-body">
    <p>${esc(t.summary)} <span class="dim">Confidence: ${t.confidence.toLowerCase()}.</span></p>
    <div class="tiles">
      ${tile("Gap", m.gap == null ? "—" : pct(m.gap, 2), `${money(s.prevClose)} to ${money(s.price)}`, sign(m.gap ?? 0))}
      ${tile("Gap Z-score", fixed(m.gapZ, 1), `vs its last ${s.gapN} opening gaps`)}
      ${tile("Gap / ATR", fixed(m.gapAtr, 2, "x"), `ATR(14) ${money(s.atr14)}`)}
      ${tile("Pre-market volume ratio", fixed(m.rvol, 1, "x"), s.lastRvol == null ? "" : `Last regular session: ${s.lastRvol.toFixed(1)}x normal`)}
      ${tile("Bid-ask spread", m.spread == null ? "n/a" : pct(m.spread, 2, false), m.spread == null ? "No live pre-market quote" : "")}
      ${tile("Nearest options level", magnet ? money(magnet.level) : "n/a", magnet ? `${magnet.label}, ${pct(magnet.distance)} away${g?.simulated ? " (simulated)" : ""}` : "", "am")}
    </div>
    <div><h3>What fits the move</h3><div class="p-scores" style="margin-top:6px">${order.map((k) => `<span>${esc(DRIVERS[k])}</span><span class="p-meter"><i style="width:${Math.round(t.scores[k].score * 100)}%"></i></span><span>${Math.round(t.scores[k].score * 100)}%</span>`).join("")}</div>
      ${notes.length ? `<ul class="dim">${notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>` : ""}</div>
    ${s.news.length ? `<div><h3>Latest headlines</h3><ul>${s.news.slice(0, 4).map((n) => `<li><a href="${safeUrl(n.url)}" target="_blank" rel="noopener">${esc(n.title)}</a> <span class="dim small">${esc(n.source ?? "")}, ${esc(localTime(n.date))}</span></li>`).join("")}</ul></div>` : ""}
  </div></details>`;
}
