/** Options Workbench tab. */
import type { ChartConfiguration } from "chart.js";
import { resources } from "../../data/load";
import type { OptionsPayload } from "../../data/types";
import { draw } from "../../lib/charts";
import { $, all, compact, esc, localTime, money, pct } from "../../lib/dom";
import { panelOptions, seg, sign, sourceNote, statusBadge, T, tile, verticalLines } from "../../lib/panels";
import type { Line } from "../../lib/panels";
import { analyseChain } from "../../quant/chainAnalysis";
import type { ChainAnalysis } from "../../quant/chainAnalysis";
import { surfaceIv } from "../../quant/ivSolver";
import { bsm, daysToExpiry, yearsToExpiry } from "../../quant/optionsMath";
import { buildGrid, METRICS } from "../../quant/surfaceGrid";
import type { Metric } from "../../quant/surfaceGrid";
import type { Source } from "../../state/store";
import { ramp } from "./colors";
import { FlatMap } from "./heatmap";
import type { Hover, SceneInput } from "./surface3d";

interface Renderer { show(i: SceneInput): void; resetView(): void; dispose(): void }
const ui = { symbol: "NVDA", expiry: "", metric: "iv" as Metric, flat: false, axis: "strike" as "strike" | "moneyness" };
let renderer: Renderer | null = null, kind = "", ticket = 0, webglMissing = false;

const dollars = (x: number): string => (x < 0 ? "-$" : "$") + compact(Math.abs(x));
const FORMAT: Record<Metric, (v: number) => string> = { iv: (v) => pct(v, 1, false), gex: dollars, delta: (v) => v.toFixed(2), oi: (v) => compact(v) };
const day = (d: string): string => new Date(d + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "2-digit", timeZone: "UTC" });

export function mount(): void {
  $("optionsView").innerHTML = `
    <div class="p-head"><h2 class="big-h"><svg class="ico" aria-hidden="true"><use href="#i-fuji"/></svg>Options workbench</h2><span id="oStatus"></span><span class="dim small" id="oAsof"></span></div>
    <div id="oNote"></div>
    <div id="oBody" hidden>
      <div class="p-ctl" id="oCtl"></div>
      <div class="tiles" id="oTiles" style="margin-bottom:14px"></div>
      <div class="p-stage" id="oStage"><div class="p-hud" id="oHud" hidden></div><div class="p-legend" id="oLegend"></div></div>
      <p class="dim small" id="oStageNote" style="margin-top:8px"></p>
      <div class="p-row">
        <div class="card"><h3>Open interest and volume by strike</h3><p class="dim small" id="oOiNote"></p><div class="p-chart"><canvas id="oOiChart" role="img" aria-label="Open interest by strike"></canvas></div></div>
        <div class="card"><h3>Gamma exposure by strike</h3><p class="dim small">Dollars of stock dealers would trade per 1% move. Green calms moves, coral feeds them.</p><div class="p-chart"><canvas id="oGexChart" role="img" aria-label="Gamma exposure by strike"></canvas></div></div>
      </div>
      <div class="card"><h3>Prices and Greeks near the share price</h3><p class="dim small" id="oGreekNote"></p><div class="tbl-wrap"><table id="oGreeks"></table></div></div>
      <div class="card"><h3>How to read this</h3><ul class="dim">
        <li>Implied volatility is worked out here from option prices, using the middle of the bid and ask when both exist and the last trade otherwise. After hours it is mostly last trades, so treat single points with care.</li>
        <li>Gamma exposure assumes dealers own the calls and are short the puts. That is the usual convention, but nobody can see their real positions.</li>
        <li>Max pain is the strike where option buyers as a group would be paid least at expiry. It is a reference level, not a forecast.</li>
        <li id="oWindow"></li>
      </ul></div>
    </div>`;
  resources.options.subscribe((s) => update(s));
  void resources.options.load();
}

function update(s: Source<OptionsPayload>): void {
  $("oStatus").innerHTML = statusBadge(s.status);
  $("oNote").innerHTML = sourceNote(s);
  if (!s.data) return;
  $("oBody").hidden = false;
  if (!s.data.chains[ui.symbol]) { ui.symbol = Object.keys(s.data.chains)[0]!; ui.expiry = ""; }
  render(s.data);
}

function render(d: OptionsPayload): void {
  const chain = d.chains[ui.symbol]!, a = analyseChain(chain, d.riskFree);
  if (ui.expiry && !a.expiries.some((e) => e.date === ui.expiry)) ui.expiry = "";
  $("oAsof").textContent = d.simulated ? "Invented prices for demonstration" : `Share price from ${localTime(chain.spotTime)}, option quotes fetched ${localTime(chain.fetchedAt)}`;
  $("oWindow").textContent = `Only strikes within ${Math.round(d.strikeWindow * 100)}% of the share price and the listed expiries are counted, so totals can differ from sites that use every contract.`;
  controls(d, a); tiles(a); charts(a); greeks(a, d.riskFree); void stage(a);
}

function controls(d: OptionsPayload, a: ChainAnalysis): void {
  const opt = (v: string, l: string, on: boolean): string => `<option value="${esc(v)}"${on ? " selected" : ""}>${esc(l)}</option>`;
  $("oCtl").innerHTML = `
    <label class="p-field">Stock<select id="oSym">${Object.values(d.chains).map((c) => opt(c.symbol, `${c.symbol}  ${c.name}`, c.symbol === ui.symbol)).join("")}</select></label>
    <label class="p-field">Expiry for the panels<select id="oExp">${opt("", "All expiries", !ui.expiry)}${a.expiries.map((e) => opt(e.date, `${day(e.date)} (${Math.max(0, Math.round(daysToExpiry(e.date, a.now)))}d)`, e.date === ui.expiry)).join("")}</select></label>
    <div class="p-field">Surface height${seg("metric", (Object.keys(METRICS) as Metric[]).map((m) => [m, METRICS[m].label] as const), ui.metric)}</div>
    <div class="p-field">Strike axis${seg("axis", [["strike", "Price"], ["moneyness", "K/S"]] as const, ui.axis)}</div>
    <div class="p-field">View${seg("flat", [["3d", "3D"], ["flat", "Flat map"]] as const, ui.flat ? "flat" : "3d")}</div>
    <button class="btn" type="button" id="oReset">Reset view</button>`;
  const redraw = (): void => render(d);
  $<HTMLSelectElement>("oSym").onchange = (e) => { ui.symbol = (e.target as HTMLSelectElement).value; ui.expiry = ""; redraw(); $("oSym").focus(); };
  $<HTMLSelectElement>("oExp").onchange = (e) => { ui.expiry = (e.target as HTMLSelectElement).value; redraw(); $("oExp").focus(); };
  const press = (key: string, set: (v: string) => void): void => all($("oCtl"), `[data-${key}]`).forEach((b) => {
    b.onclick = () => { const v = b.dataset[key]!; set(v); redraw(); $("oCtl").querySelector<HTMLElement>(`[data-${key}="${v}"]`)?.focus(); };
  });
  press("metric", (v) => { ui.metric = v as Metric; });
  press("axis", (v) => { ui.axis = v as typeof ui.axis; });
  press("flat", (v) => { ui.flat = v === "flat"; if (!ui.flat) webglMissing = false; });
  $("oReset").onclick = () => renderer?.resetView();
}

function tiles(a: ChainAnalysis): void {
  const v = a.view(ui.expiry), S = a.chain.spot, near = a.expiries.find((e) => e.date === ui.expiry) ?? a.expiries.find((e) => daysToExpiry(e.date, a.now) >= 20) ?? a.expiries[0];
  const iv = near ? surfaceIv(a.vol, S, yearsToExpiry(near.date, a.now)) : null, away = (x: number): string => `${pct(x / S - 1)} from the share price`;
  $("oTiles").innerHTML = [
    tile("Share price", money(S), esc(a.chain.name)),
    tile("Max pain", v.pain ? money(v.pain.strike) : "—", v.pain ? `${away(v.pain.strike)}${ui.expiry ? "" : ", all expiries added up"}` : "No open interest", "am"),
    tile("Gamma flip", v.flip ? money(v.flip) : "None", v.flip ? away(v.flip) : "No sign change within 25%"),
    tile("Net gamma per 1% move", dollars(v.netGex), v.netGex >= 0 ? "Hedging tends to calm moves" : "Hedging tends to feed moves", sign(v.netGex)),
    tile("Put/call, open interest", v.pcr.oi?.toFixed(2) ?? "—", `${compact(v.pcr.putOi)} puts, ${compact(v.pcr.callOi)} calls`),
    tile("Put/call, volume", v.pcr.volume?.toFixed(2) ?? "—", `${compact(v.pcr.putVol)} puts, ${compact(v.pcr.callVol)} calls`),
    tile("At-the-money IV", iv ? pct(iv, 1, false) : "—", near ? `Expiry ${day(near.date)}` : ""),
  ].join("");
}

function charts(a: ChainAnalysis): void {
  const v = a.view(ui.expiry), S = a.chain.spot, close = <R extends { strike: number }>(xs: R[]): R[] => xs.filter((r) => Math.abs(r.strike / S - 1) <= 0.25);
  const oi = close(v.strikes), g = close(v.gex), lines: Line[] = [{ at: S, label: "Spot", color: T.spot, text: T.spotText }];
  if (v.pain) lines.push({ at: v.pain.strike, label: "Max pain", color: T.pain, text: T.painText });
  $("oOiNote").textContent = `${ui.expiry ? `Expiry ${day(ui.expiry)}` : "All listed expiries"}. Calls above zero, puts below. Faint bars are the latest day's volume.`;
  const bar = (label: string, data: number[], color: string, stack: string) => ({ label, data, backgroundColor: color, stack, barPercentage: 1, categoryPercentage: 0.85 });
  const title = (l: string): string => `Strike $${l}`;
  draw("oOiChart", {
    type: "bar", plugins: [verticalLines(lines)],
    data: { labels: oi.map((r) => r.strike), datasets: [bar("Call OI", oi.map((r) => r.callOi), T.up, "oi"), bar("Put OI", oi.map((r) => -r.putOi), T.down, "oi"), bar("Call volume", oi.map((r) => r.callVol), T.up + "66", "v"), bar("Put volume", oi.map((r) => -r.putVol), T.down + "66", "v")] },
    options: panelOptions({ y: (x) => compact(Math.abs(x), 0), tip: (x) => Math.abs(x).toLocaleString("en-US"), title, stacked: true, legend: true }),
  } as ChartConfiguration);
  draw("oGexChart", {
    type: "bar", plugins: [verticalLines(v.flip ? [lines[0]!, { at: v.flip, label: "Gamma flip", color: T.pain, text: T.painText }] : [lines[0]!])],
    data: { labels: g.map((r) => r.strike), datasets: [{ label: "Net gamma", data: g.map((r) => r.net), backgroundColor: g.map((r) => r.net >= 0 ? T.up : T.down), barPercentage: 1, categoryPercentage: 0.85 }] },
    options: panelOptions({ y: dollars, tip: dollars, title }),
  } as ChartConfiguration);
}

function greeks(a: ChainAnalysis, r: number): void {
  const S = a.chain.spot, e = a.expiries.find((x) => x.date === ui.expiry) ?? a.expiries.find((x) => daysToExpiry(x.date, a.now) >= 20) ?? a.expiries[0];
  const ks = e ? [...new Set([...e.calls, ...e.puts].map((q) => q.strike))].sort((x, y) => Math.abs(x - S) - Math.abs(y - S)).slice(0, 9).sort((x, y) => x - y) : [];
  if (!e || !ks.length) { $("oGreekNote").textContent = "No strikes to show."; $("oGreeks").innerHTML = ""; return; }
  const Ty = yearsToExpiry(e.date, a.now);
  $("oGreekNote").textContent = `Expiry ${day(e.date)}. Black-Scholes model values. Theta and charm are per day; vega and vanna are per volatility point.`;
  const rows = ks.map((K) => {
    const sigma = surfaceIv(a.vol, K, Ty);
    if (!sigma) return "";
    const c = bsm({ S, K, T: Ty, r, q: a.chain.divYield, sigma, side: "call" }), p = bsm({ S, K, T: Ty, r, q: a.chain.divYield, sigma, side: "put" });
    return `<tr><td>${money(K)}</td><td>${pct(sigma, 1, false)}</td><td>${money(c.price)}</td><td>${c.delta.toFixed(2)}</td><td>${money(p.price)}</td><td>${p.delta.toFixed(2)}</td><td>${c.gamma.toFixed(4)}</td><td>${c.theta.toFixed(3)}</td><td>${p.theta.toFixed(3)}</td><td>${c.vega.toFixed(3)}</td><td>${c.vanna.toFixed(4)}</td><td>${c.charm.toFixed(4)}</td></tr>`;
  }).join("");
  $("oGreeks").innerHTML = `<thead><tr>${["Strike", "IV", "Call price", "Call delta", "Put price", "Put delta", "Gamma", "Call theta", "Put theta", "Vega", "Vanna", "Call charm"].map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows}</tbody>`;
}

/* ------------------------------------------------------------- surface */
async function stage(a: ChainAnalysis): Promise<void> {
  const mine = ++ticket, S = a.chain.spot, pain = a.view(ui.expiry).pain, grid = buildGrid(ui.metric, a.chain, a.vol, a.pos, a.now);
  const strikeLabel = (k: number): string => ui.axis === "strike" ? `$${k >= 100 ? k.toFixed(0) : k.toFixed(1)}` : (k / S).toFixed(2);
  if (!grid) {
    renderer?.dispose(); renderer = null; kind = "";
    $("oLegend").innerHTML = ""; $("oStageNote").textContent = `Not enough usable ${a.chain.symbol} quotes to draw this surface. Try another measure or stock.`;
    return;
  }
  const input: SceneInput = {
    grid, strikeLabel, valueLabel: FORMAT[ui.metric],
    markers: [{ strike: S, label: `Spot ${money(S)}`, color: T.spot, text: T.spotText }, ...(pain ? [{ strike: pain.strike, label: `Max pain ${money(pain.strike)}`, color: T.pain, text: T.painText }] : [])],
  };
  const hover = (h: Hover | null): void => hud(h, input, S);
  const useFlat = ui.flat || webglMissing;
  if (kind !== (useFlat ? "flat" : "3d")) {
    renderer?.dispose(); renderer = null; kind = "";
    if (useFlat) renderer = new FlatMap($("oStage"), (h) => currentHover(h));
    else {
      $("oStageNote").textContent = "Loading the 3D view…";
      try {
        // The axis labels are drawn into pictures, so the font has to be ready first (but never wait long for it).
        const font = document.fonts.load('44px "Huninn"').catch(() => []);
        const [{ SurfaceScene }] = await Promise.all([import("./surface3d"), Promise.race([font, new Promise((r) => setTimeout(r, 1500))])]);
        if (mine !== ticket) return; // the user changed something while it loaded
        renderer = new SurfaceScene($("oStage"), (h) => currentHover(h), () => { webglMissing = true; void stage(a); });
      } catch (e) {
        console.warn("3D view unavailable, showing the flat map", e);
        if (mine !== ticket) return;
        webglMissing = true;
        return stage(a);
      }
    }
    kind = useFlat ? "flat" : "3d";
  }
  currentHover = hover;
  renderer!.show(input);
  $("oLegend").innerHTML = `<span>${esc(METRICS[ui.metric].label)}: ${ui.metric === "gex" ? "negative" : "low"}<span class="p-ramp" style="background:linear-gradient(90deg,${ramp(ui.metric).join(",")})"></span>${ui.metric === "gex" ? "positive" : "high"}</span>`;
  $("oStageNote").textContent = [
    webglMissing && !ui.flat ? "This browser can't show 3D, so here is the flat map." : ui.flat ? "Point at a cell for exact values." : "Drag to rotate, scroll to zoom, right-drag to pan. Point at the surface for exact values.",
    grid.top < grid.max ? `The height stops at ${FORMAT.iv(grid.top)} so a few extreme values (up to ${FORMAT.iv(grid.max)}) don't flatten the rest.` : "",
    ui.metric === "iv" || ui.metric === "delta" ? `Built from ${a.vol.quotes} option prices, ${Math.round(a.vol.midShare * 100)}% of them live bid/ask and the rest last trades.` : "Heights are totals per strike column at each expiry. The slopes between expiries only join them up.",
  ].filter(Boolean).join(" ");
}
let currentHover: (h: Hover | null) => void = () => {};

function hud(h: Hover | null, { grid }: SceneInput, S: number): void {
  const el = $("oHud");
  el.hidden = !h;
  if (!h) return;
  const row = grid.rows[h.row]!, k = grid.strikes[h.col]!, v = grid.values[h.row]![h.col]!;
  el.innerHTML = `<b>${FORMAT[grid.metric](v)}</b> <span class="dim">${esc(METRICS[grid.metric].label)}</span><dl>
    <dt>Strike</dt><dd>${money(k)}</dd><dt>K/S</dt><dd>${(k / S).toFixed(3)}</dd><dt>Days left</dt><dd>${row.dte.toFixed(1)}</dd><dt>Expiry</dt><dd>${row.expiry ? day(row.expiry) : "between dates"}</dd></dl>`;
  const host = $("oStage"), x = h.x + 18 + el.offsetWidth > host.clientWidth ? h.x - el.offsetWidth - 14 : h.x + 18;
  el.style.transform = `translate(${Math.max(4, x)}px, ${Math.min(Math.max(4, h.y - 30), host.clientHeight - el.offsetHeight - 4)}px)`;
}
