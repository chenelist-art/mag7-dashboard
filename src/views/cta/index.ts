/** CTA flows tab: modelled trend-fund positions and trigger levels for SPY and QQQ. */
import type { ChartConfiguration } from "chart.js";
import { resources } from "../../data/load";
import type { CotRow, CtaPayload, PriceSeries } from "../../data/types";
import { draw } from "../../lib/charts";
import { $, esc, localTime, money, pct } from "../../lib/dom";
import { panelOptions, sign, sourceNote, statusBadge, T, tile, verticalLines } from "../../lib/panels";
import { CTA_DEFAULTS, describePosition, MIN_HISTORY, runCta } from "../../quant/cta";
import type { CtaModel } from "../../quant/cta";
import type { Source } from "../../state/store";

let assumedBn = 50;
const pos = (x: number): string => `${x > 0.005 ? "+" : ""}${(x * 100).toFixed(0)}%`;
const flow = (change: number): string => { const v = change * assumedBn; return Math.abs(v) < 0.05 ? "$0B" : `${v > 0 ? "+" : "-"}$${Math.abs(v).toFixed(1)}B`; };
const month = (d: string): string => new Date(d + "T12:00:00Z").toLocaleDateString("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" });
const act = (x: number): string => Math.abs(x) < 0.01 ? "Little change" : x > 0 ? "Buying" : "Selling";

export function mount(): void {
  $("ctaView").innerHTML = `
    <div class="p-head"><h2 class="big-h"><svg class="ico" aria-hidden="true"><use href="#i-plane"/></svg>CTA flows</h2><span id="cStatus"></span><span class="badge warn">Model estimate</span><span class="dim small" id="cAsof"></span></div>
    <div id="cNote"></div>
    <p style="margin-bottom:14px">CTAs are funds that follow trends: they buy as prices rise and sell as they fall. Their real orders are private, so these levels come from a generic trend model, not from any fund.</p>
    <div id="cBody" hidden>
      <div class="p-ctl"><label class="p-field">Assumed CTA money per index at a full position, $ billion<input type="number" id="cSize" min="1" max="1000" step="5" value="${assumedBn}"></label>
        <span class="dim small" style="max-width:56ch">This number is a guess you can change, not data. It only scales the dollar columns.</span></div>
      <div class="p-row" id="cAssets"></div>
      <div class="card"><h3>How the model works</h3><ul class="dim">
        <li>It averages six trend signals over about 1 month, 3 months and 1 year, then cuts the position when volatility is above ${pct(CTA_DEFAULTS.targetVol, 0, false)} a year. +100% is as long as it can get, -100% as short.</li>
        <li>A trigger is the next closing price at which one signal changes sign. Funds trade gradually, so expect activity around a level rather than exactly on it.</li>
        <li>Levels move a little every day as old prices drop out of the averages.</li>
        <li>The CFTC figures cover all leveraged funds, including hedged trades, and arrive days late. They can point the other way from the model.</li>
      </ul></div>
    </div>`;
  $<HTMLInputElement>("cSize").oninput = (e) => {
    const v = Number((e.target as HTMLInputElement).value), d = resources.cta.get().data;
    if (v > 0 && d) { assumedBn = v; for (const a of Object.values(d.assets)) tables(a); }
  };
  resources.cta.subscribe(update);
  void resources.cta.load();
}

function update(s: Source<CtaPayload>): void {
  $("cStatus").innerHTML = statusBadge(s.status);
  $("cNote").innerHTML = sourceNote(s);
  const d = s.data;
  if (!d) return;
  $("cBody").hidden = false;
  const assets = Object.values(d.assets), last = assets[0]?.dates.at(-1);
  $("cAsof").textContent = d.simulated ? "Invented prices for demonstration" : `US close of ${last}. Updated ${localTime(d.generated_at)}`;
  $("cAssets").innerHTML = assets.map(({ symbol: k, name }) => `<div class="card"><h3 style="font-size:22px">${esc(k)} <span class="dim">${esc(name)}</span></h3>
    <div id="cMain-${esc(k)}"></div>
    <div id="cCharts-${esc(k)}"><h3 style="margin-top:18px">Price and trigger levels, past 6 months</h3><p class="dim small">Dashed green lines are buy triggers, dashed coral lines are sell triggers.</p><div class="p-chart" style="height:230px"><canvas id="cPrice-${esc(k)}" role="img" aria-label="Price with trigger levels"></canvas></div>
    <h3 style="margin-top:18px">Modelled position over the past year</h3><div class="p-chart" style="height:200px"><canvas id="cHist-${esc(k)}" role="img" aria-label="Modelled position over time"></canvas></div>
    <h3 style="margin-top:18px">Position at each index price</h3><p class="dim small">Steeper parts are where buying or selling would be heaviest.</p><div class="p-chart" style="height:210px"><canvas id="cCurve-${esc(k)}" role="img" aria-label="Modelled position by price"></canvas></div></div>
    <div id="cCot-${esc(k)}"></div></div>`).join("");
  for (const a of assets) { const m = tables(a); if (m) charts(a.symbol, m); $("cCot-" + a.symbol).innerHTML = cot(d.cot[a.symbol] ?? []); }
}

function tables(a: PriceSeries): CtaModel | null {
  const m = runCta(a), host = $("cMain-" + a.symbol);
  if (!m) {
    host.innerHTML = `<p class="notice" style="margin-top:12px">Not enough price history: the model needs ${MIN_HISTORY} days and has ${a.closes.length}.</p>`;
    $("cCharts-" + a.symbol).hidden = true;
    return null;
  }
  const up = m.triggers.filter((t) => t.action === "BUY"), down = m.triggers.filter((t) => t.action === "SELL");
  const row = (t: (typeof up)[number]): string => `<tr><td><span class="pill ${t.action}">${t.action}</span></td><td><b>${money(t.level)}</b></td><td>${pct(t.distance)}</td><td>${esc(t.label)}</td><td>${pos(t.positionThere)}</td><td class="${sign(t.change)}">${flow(t.change)}</td></tr>`;
  host.innerHTML = `
    <div class="tiles two" style="margin:10px 0 14px">
      ${tile("Last close", money(m.spot))}
      ${tile("Modelled position", pos(m.state.position), describePosition(m.state.position), sign(m.state.position))}
      ${tile("Next buy trigger", up.length ? money(up.at(-1)!.level) : "None", up.length ? `${pct(up.at(-1)!.distance)} away` : "Every signal is already up", "up")}
      ${tile("Next sell trigger", down.length ? money(down[0]!.level) : "None", down.length ? `${pct(down[0]!.distance)} away` : "Every signal is already down", "dn")}
    </div>
    <h3>Buy and sell levels</h3>
    <div class="tbl-wrap"><table><thead><tr><th>Side</th><th>Close at</th><th>Distance</th><th>Signal that turns</th><th>Position there</th><th>Flow by then</th></tr></thead>
      <tbody>${up.map(row).join("")}<tr class="spot"><td>Now</td><td>${money(m.spot)}</td><td></td><td>If the next close is flat</td><td>${pos(m.baseline)}</td><td></td></tr>${down.map(row).join("")}</tbody></table></div>
    <h3 style="margin-top:18px">What the model would do over the next week</h3>
    <div class="tbl-wrap"><table><thead><tr><th>If the index</th><th>Move</th><th>Ends at</th><th>Position</th><th>Action</th><th>Size</th></tr></thead>
      <tbody>${m.scenarios.map((s) => `<tr><td>${esc(s.label)}</td><td>${pct(s.move)}</td><td>${money(s.endPrice)}</td><td>${pos(s.position)}</td><td class="${Math.abs(s.change) < 0.01 ? "" : sign(s.change)}">${act(s.change)}</td><td>${flow(s.change)}</td></tr>`).join("")}</tbody></table></div>
    <p class="dim small" style="margin-top:6px">Yearly volatility now: ${pct(m.state.vol, 0, false)}. SD is one standard deviation of a normal week.</p>`;
  return m;
}

function charts(k: string, m: CtaModel): void {
  const y = (v: number): string => v.toFixed(0) + "%", line = (label: string, data: number[], color: string) => ({ label, data, borderColor: color, backgroundColor: color, borderWidth: 2, pointRadius: 0, pointHoverRadius: 4 });
  const half = m.history.slice(-126), dollars = (v: number): string => "$" + v.toFixed(0);
  draw("cPrice-" + k, {
    type: "line", data: { labels: half.map((h) => h.date), datasets: [line(k, half.map((h) => h.price), T.text), ...m.triggers.map((t) => ({ ...line(`${t.action === "BUY" ? "Buy" : "Sell"}, ${t.label}`, half.map(() => t.level), t.action === "BUY" ? T.up : T.down), borderWidth: 1.5, borderDash: [6, 4], pointHoverRadius: 0 }))] },
    options: panelOptions({ x: month, y: dollars, tip: money, indexTicks: 6 }),
  } as ChartConfiguration);
  draw("cHist-" + k, {
    type: "bar", data: { labels: m.history.map((h) => h.date), datasets: [{ label: "Position", data: m.history.map((h) => h.position * 100), backgroundColor: m.history.map((h) => h.position >= 0 ? T.up : T.down), barPercentage: 1, categoryPercentage: 1 }] },
    options: panelOptions({ x: month, y, tip: y, indexTicks: 6 }),
  } as ChartConfiguration);
  draw("cCurve-" + k, {
    type: "line", plugins: [verticalLines([{ at: m.spot, label: "Last close", color: T.spot, text: T.spotText }])],
    data: { labels: m.curve.map((c) => c.price.toFixed(2)), datasets: [line("Position", m.curve.map((c) => c.position * 100), T.pain)] },
    options: panelOptions({ x: (l) => "$" + Number(l).toFixed(0), y, tip: y, title: (l) => `Next close $${l}`, indexTicks: 7 }),
  } as ChartConfiguration);
}

function cot(rows: CotRow[]): string {
  const r = rows.at(-1);
  if (!r) return '<p class="dim small" style="margin-top:14px">CFTC futures positions are not available right now.</p>';
  const net = r.long - r.short, before = rows.findLast((x) => Date.parse(r.date) - Date.parse(x.date) >= 28 * 86_400_000), old = before ? before.long - before.short : null;
  return `<h3 style="margin-top:18px">Reality check: CFTC futures positions</h3><p class="dim">Leveraged funds were net ${net >= 0 ? "long" : "short"} ${Math.abs(net).toLocaleString("en-US")} contracts on ${esc(r.date)} (${pct(net / r.oi)} of open interest)${old == null ? "" : `, against ${old >= 0 ? "long" : "short"} ${Math.abs(old).toLocaleString("en-US")} about four weeks earlier`}.</p>`;
}
