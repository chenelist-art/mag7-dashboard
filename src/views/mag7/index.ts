/** Mag 7 dip strategy tab: signals, stock detail and backtest. */
import type { ChartConfiguration } from "chart.js";
import type { Backtest, MagPayload, MagStock, Trade } from "../../data/types";
import { chartDefaults, crosshair, dateLabel, draw, tooltipStyle } from "../../lib/charts";
import { $, all, badge, cls, css, esc, money, onResize, pct, safeUrl } from "../../lib/dom";
import { calcIndicators, indicatorReadout } from "../../quant/indicators";
import type { Indicators } from "../../quant/indicators";
import { mk } from "../market/state";

let DATA: MagPayload, ready = false, current = "", range = 252;
function stock(k: string): MagStock {
  const s = DATA.stocks[k];
  if (!s) throw new Error(`No data for ${k}`);
  return s;
}

/** Fills the tab. Called once, when data.json has loaded. */
export function initMag7(d: MagPayload): void {
  DATA = d; ready = true;
  const s = DATA.settings;
  const first = stock(DATA.order[0]!);
  const gen = new Date(DATA.generated_at);
  $("asof").textContent = `Prices as of US close ${first.date} · updated ${gen.toLocaleString()}`;
  if (DATA.sample) $("sampleBanner").classList.remove("hidden");
  const rule = `Rule: buy when a stock drops ${pct(s.dip_threshold, 0, false)}+ in ${s.lookback_days} trading days, hold ${s.hold_days} trading days (~3 months).`;
  $("ruleText").textContent = rule;
  $("btRule").textContent = rule + ` Tested since ${s.backtest_start.slice(0, 4)}, compared with ${s.benchmark}.`;
  current = DATA.order.find((k) => stock(k).signal === "BUY") || DATA.order[0]!;

  renderCards(); renderBars(); renderOverview(); renderTabs(); renderDetail(); renderBacktest();
}

/* ---------- 1. cards ---------- */
function renderCards(): void {
  $("cards").innerHTML = DATA.order.map((k) => {
    const s = stock(k);
    return `<button class="card sc" data-k="${k}" type="button">
      <div class="t">${k} <span class="muted">${esc(s.name)}</span></div>
      <div class="p num">${money(s.price)}</div>
      <div class="num" style="font-size:12px"><span class="${cls(s.chg_1d)}">${pct(s.chg_1d)}</span> 1D · <span class="${cls(s.chg_5d)}">${pct(s.chg_5d)}</span> 1W</div>
      <div style="margin-top:8px">${badge(s.signal)}</div>
    </button>`;
  }).join("");
  all($("cards"), ".sc").forEach((el) => el.onclick = () => select(el.dataset.k!, true));
}

/* ---------- 2. diverging bars: weekly change ---------- */
function renderBars(): void {
  const rows = DATA.order.map((k) => ({ k, v: stock(k).chg_5d ?? 0, bench: stock(k).benchmark }));
  const trig = -DATA.settings.dip_threshold, watch = -DATA.settings.watch_threshold;
  const W = Math.max(300, $("bars").clientWidth || 760), rowH = 30, top = 26, left = 52, right = 58, H = top + rows.length * rowH + 6;
  const lo = Math.min(trig * 1.4, ...rows.map((r) => r.v)), hi = Math.max(0.05, ...rows.map((r) => r.v));
  const x = (v: number) => left + (v - lo) / (hi - lo) * (W - left - right);
  let svg = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="5-day change by stock">`;
  // reference lines (solid hairlines; labelled so they aren't mistaken for grid)
  const marks: [number, string, string][] = [[0, "0%", css("--border")], [watch, "Watch " + pct(watch, 0), css("--warn")], [trig, "Trigger " + pct(trig, 0), css("--crit")]];
  for (const [v, name, col] of marks) {
    svg += `<line x1="${x(v)}" x2="${x(v)}" y1="${top - 6}" y2="${H}" stroke="${col}" stroke-width="${v === 0 ? 1 : 1.5}"/>`;
    if (v !== 0) svg += `<text x="${v === trig ? x(v) - 4 : x(v) + 4}" y="${top - 12}" text-anchor="${v === trig ? "end" : "start"}" style="font-size:11px">${name}</text>`;
  }
  rows.forEach((r, i) => {
    const y = top + i * rowH + 6, h = rowH - 12;
    const x0 = x(Math.min(0, r.v)), w = Math.max(2, Math.abs(x(r.v) - x(0)));
    const col = r.v >= 0 ? css("--up") : css("--down");
    svg += `<text x="${left - 8}" y="${y + h / 2 + 4}" text-anchor="end" class="${r.bench ? "" : "lbl"}">${r.k}</text>`;
    svg += `<rect class="bar" x="${x0}" y="${y}" width="${w}" height="${h}" rx="6" fill="${col}" stroke="${css("--s1")}" stroke-width="2" opacity="${r.bench ? 0.6 : 1}"><title>${r.k}: ${pct(r.v)} over 5 days</title></rect>`;
    const lx = r.v >= 0 ? x(r.v) + 6 : x(r.v) - 6;
    svg += `<text x="${lx}" y="${y + h / 2 + 4}" text-anchor="${r.v >= 0 ? "start" : "end"}" class="num">${pct(r.v)}</text>`;
  });
  $("bars").innerHTML = svg + "</svg>";
}
onResize(() => { if (ready) renderBars(); });
/** Redraws the parts that measure their own width. Called when the tab opens. */
export function showMag7(): void { if (ready) renderBars(); }

/* ---------- 3. overview table (sortable) ---------- */
const COLS: [keyof MagStock, string][] = [
  ["symbol", "Stock"], ["price", "Price"], ["chg_1d", "1D"], ["chg_5d", "1W"], ["chg_ytd", "YTD"], ["chg_1y", "1Y"],
  ["from_52w_high", "From 52w high"], ["rsi14", "RSI (14)"], ["trend", "Trend (vs 200d)"], ["signal", "Signal"],
];
let sortKey: keyof MagStock | null = null, sortDir = 1;
function renderOverview(): void {
  let keys = [...DATA.order];
  const by = sortKey;
  if (by) keys.sort((a, b) => {
    const A = stock(a)[by] ?? -Infinity, B = stock(b)[by] ?? -Infinity;
    return (A > B ? 1 : A < B ? -1 : 0) * sortDir;
  });
  const head = "<thead><tr>" + COLS.map(([k, l]) => `<th data-k="${k}">${l}${sortKey === k ? (sortDir > 0 ? " ▲" : " ▼") : ""}</th>`).join("") + "</tr></thead>";
  const body = keys.map((k) => {
    const s = stock(k);
    return `<tr data-k="${k}" class="${s.benchmark ? "bench" : ""}" style="cursor:pointer">
      <td><strong>${k}</strong> <span class="muted">${esc(s.name)}</span></td>
      <td class="num">${money(s.price)}</td>
      ${(["chg_1d", "chg_5d", "chg_ytd", "chg_1y", "from_52w_high"] as const).map((c) => `<td class="num ${cls(s[c])}">${pct(s[c])}</td>`).join("")}
      <td class="num">${s.rsi14 ?? "—"}</td><td>${s.trend}</td><td>${badge(s.signal)}</td></tr>`;
  }).join("");
  $("overview").innerHTML = head + "<tbody>" + body + "</tbody>";
  all($("overview"), "th").forEach((th) => th.onclick = () => {
    const k = th.dataset.k as keyof MagStock; sortDir = sortKey === k ? -sortDir : (k === "symbol" || k === "trend" || k === "signal" ? 1 : -1); sortKey = k; renderOverview();
  });
  all($("overview"), "tbody tr").forEach((tr) => tr.onclick = () => select(tr.dataset.k!, true));
}

/* ---------- 4. detail ---------- */
function renderTabs(): void {
  $("tabs").innerHTML = DATA.order.map((k) => `<button class="btn" type="button" data-k="${k}" aria-pressed="${k === current}">${k}</button>`).join("");
  all($("tabs"), "button").forEach((b) => b.onclick = () => select(b.dataset.k!));
  const R: [string, number][] = [["3M", 63], ["6M", 126], ["1Y", 252], ["2Y", 504]];
  $("ranges").innerHTML = R.map(([l, n]) => `<button class="btn" type="button" data-n="${n}" aria-pressed="${n === range}">${l}</button>`).join("");
  all($("ranges"), "button").forEach((b) => b.onclick = () => { range = Number(b.dataset.n); renderTabs(); renderDetail(); });
}
function select(k: string, scroll = false): void {
  current = k; renderTabs(); renderDetail();
  if (scroll) $("detail").scrollIntoView({ behavior: "smooth", block: "start" });
}

export function renderDetail(): void {
  if (!ready) return;
  const s = stock(current);
  $("dTitle").innerHTML = `${current} <span class="muted">${esc(s.name)}</span> &nbsp;${badge(s.signal)}`;
  $("dNote").textContent = s.signal_note;
  const ind = calcIndicators(s.history.map((r) => r[1]));
  const ro = indicatorReadout(s, ind);
  const M = mk.payload, ms = M?.stocks.find((x) => x.symbol === current);
  const setupNames = ms && M?.ideas ? M.ideas.setups.filter((x) => ms.setups.includes(x.id)).map((x) => x.name) : [];
  $("legTri").classList.toggle("hidden", s.benchmark);

  $("dStats").innerHTML = [
    ["Price", money(s.price)], ["Today", `<span class="${cls(s.chg_1d)}">${pct(s.chg_1d)}</span>`],
    ["This week (5 days)", `<span class="${cls(s.chg_5d)}">${pct(s.chg_5d)}</span>`],
    ["Year to date", `<span class="${cls(s.chg_ytd)}">${pct(s.chg_ytd)}</span>`],
    ["From 52-week high", pct(s.from_52w_high)], ["50-day average", money(s.sma50)],
    ["200-day average", money(s.sma200)], ["RSI (14)", s.rsi14 ?? "—"], ["Trend", s.trend],
    ["MACD", ro.m == null || ro.sg == null ? "—" : ro.m > ro.sg ? '<span class="chg-up">▲ above signal</span>' : '<span class="chg-down">▼ below signal</span>'],
    ["Bollinger %B", ro.pb == null ? "—" : ro.pb.toFixed(2)],
    ["Upper / lower band", ind.up.at(-1) == null ? "—" : `${money(ind.up.at(-1))} / ${money(ind.lo.at(-1))}`],
  ].map(([k, v]) => `<dt>${k}</dt><dd class="num">${v}</dd>`).join("") +
    `<dt style="grid-column:1/-1;margin-top:6px">Indicator readout</dt><dd style="grid-column:1/-1;text-align:left;font-weight:400;color:var(--text-2)">${esc(ro.text)}</dd>` +
    (ms ? `<dt style="grid-column:1/-1;margin-top:6px">Matching trade-idea setups today</dt><dd style="grid-column:1/-1;text-align:left;font-weight:400">${setupNames.length ? setupNames.map(esc).join(", ") : '<span class="muted">None</span>'}</dd>` : "");

  const bt = s.backtest;
  if (!bt) {
    $("dBtNote").textContent = "Benchmarks aren't traded — they're here for comparison.";
    $("dBt").innerHTML = ""; $("dTradesWrap").classList.add("hidden");
  } else if (!bt.trades) {
    $("dBtNote").textContent = "The rule never triggered for this stock in the test period.";
    $("dBt").innerHTML = ""; $("dTradesWrap").classList.add("hidden");
  } else {
    $("dBtNote").textContent = `${bt.trades} completed trade${bt.trades > 1 ? "s" : ""} since ${DATA.settings.backtest_start.slice(0, 4)}.`;
    $("dBt").innerHTML = [
      ["Win rate", pct(bt.win_rate, 0, false)], ["Average trade", pct(bt.avg_return)],
      ["SPY over same dates", pct(bt.avg_spy_return)], ["Beat SPY by (avg)", pct(bt.avg_excess)],
      ["Best trade", pct(bt.best)], ["Worst trade", pct(bt.worst)],
    ].map(([k, v]) => `<dt>${k}</dt><dd class="num">${v}</dd>`).join("");
    $("dTradesWrap").classList.remove("hidden");
    $("dTrades").innerHTML = tradeTable(s.trades.slice().reverse(), false);
  }

  $("dAi").innerHTML = s.ai_summary
    ? `<div class="note"><strong>AI news summary</strong> <span class="muted">(${esc(DATA.settings.ai_model || "LLM")}, may be inaccurate)</span><br>${esc(s.ai_summary)}</div>`
    : "";
  $("dNews").innerHTML = s.news && s.news.length
    ? s.news.map((n) => `<li><a href="${safeUrl(n.url)}" target="_blank" rel="noopener">${esc(n.title)}</a><div class="muted">${esc(n.source || "")}${n.date ? " · " + new Date(n.date).toLocaleDateString() : ""}</div></li>`).join("")
    : `<li class="muted">No headlines${DATA.sample ? " in sample mode" : ""}.</li>`;

  drawPrice(s, ind);
}

function drawPrice(s: MagStock, ind: Indicators): void {
  chartDefaults();
  const h = s.history.slice(-range);
  const labels = h.map((r) => r[0]);
  const idx = new Map(labels.map((d, i) => [d, i]));
  const buys: (number | null)[] = labels.map(() => null);
  s.trades.forEach((t) => { const i = idx.get(t.entry_date); if (i != null) buys[i] = t.entry_price; });
  const surface = css("--surface");
  const line = (label: string, i: 1 | 2 | 3, color: string, w: number) => ({
    label, data: h.map((r) => r[i]), borderColor: color, backgroundColor: color, borderWidth: w,
    pointRadius: 0, pointHoverRadius: 4, pointHoverBorderColor: surface, pointHoverBorderWidth: 2, tension: 0, spanGaps: true,
  });
  const cfg: ChartConfiguration = {
    type: "line",
    data: {
      labels,
      datasets: [
        line("Price", 1, css("--s1"), 2),
        line("50-day avg", 2, css("--s2"), 1.5),
        line("200-day avg", 3, css("--s3"), 1.5),
        { label: "Upper band", data: ind.up.slice(-range), borderColor: css("--text-3"), borderDash: [4, 3], borderWidth: 1, pointRadius: 0, pointHoverRadius: 0, tension: 0, spanGaps: true, fill: false },
        { label: "Lower band", data: ind.lo.slice(-range), borderColor: css("--text-3"), borderDash: [4, 3], borderWidth: 1, pointRadius: 0, pointHoverRadius: 0, tension: 0, spanGaps: true,
          fill: "-1", backgroundColor: "rgba(168, 211, 230, 0.35)" },
        { label: "Dip buy", data: buys, showLine: false, pointStyle: "triangle", pointRadius: 7, pointHoverRadius: 9,
          backgroundColor: css("--text"), borderColor: surface, borderWidth: 2 },
      ],
    },
    options: {
      responsive: true, maintainAspectRatio: false, animation: false,
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: { ...tooltipStyle(), filter: (i) => i.raw != null,
          callbacks: { label: (c) => ` ${c.dataset.label}: ${money(c.raw as number)}` } },
      },
      scales: {
        x: { grid: { display: false }, border: { color: css("--border") },
             ticks: { maxTicksLimit: 6, maxRotation: 0, callback(v) { return dateLabel(this.getLabelForValue(Number(v)), range <= 126); } } },
        y: { grid: { color: css("--grid") }, border: { display: false }, ticks: { callback: (v) => "$" + v } },
      },
    },
    plugins: [crosshair],
  };
  draw("priceChart", cfg);
  drawIndicators(s, ind, range);
}

function drawIndicators(s: MagStock, ind: Indicators, n: number): void {
  const h = s.history.slice(-n), labels = h.map((r) => r[0]), cut = (a: (number | null)[]) => a.slice(-n);
  const x = { grid: { display: false }, border: { color: css("--border") }, ticks: { maxTicksLimit: 6, maxRotation: 0, callback(this: { getLabelForValue(v: number): string }, v: string | number) { return dateLabel(this.getLabelForValue(Number(v)), n <= 126); } } };
  const base = { responsive: true, maintainAspectRatio: false, animation: false as const, interaction: { mode: "index" as const, intersect: false }, plugins: { legend: { display: false } } };
  const ln = (label: string, data: (number | null)[], color: string, w = 1.5) => ({ type: "line" as const, label, data, borderColor: color, backgroundColor: color, borderWidth: w, pointRadius: 0, pointHoverRadius: 3, tension: 0, spanGaps: true });
  draw("rsiChart", { type: "line", data: { labels, datasets: [ln("RSI", cut(ind.rsi), css("--s1"), 2)] },
    options: { ...base, plugins: { ...base.plugins, tooltip: { ...tooltipStyle(), callbacks: { label: (c) => ` RSI: ${(c.raw as number).toFixed(1)}` } } },
      scales: { x, y: { min: 0, max: 100, border: { display: false }, ticks: { stepSize: 30, callback: (v) => [30, 70].includes(Number(v)) ? v : "" },
        afterBuildTicks: (ax) => { ax.ticks = [0, 30, 70, 100].map((v) => ({ value: v })); },
        grid: { color: (c) => [30, 70].includes(c.tick.value) ? css("--warn") : "transparent" } } } }, plugins: [crosshair] });
  const hist = cut(ind.hist);
  draw("macdChart", { type: "bar",
    data: { labels, datasets: [
      ln("MACD", cut(ind.macd), css("--s1"), 2), ln("Signal", cut(ind.sig), css("--s2"), 1.5),
      { type: "bar", label: "Histogram", data: hist, backgroundColor: hist.map((v) => (v ?? 0) >= 0 ? css("--up") : css("--down")), borderColor: css("--s1"), borderWidth: 1, barPercentage: 1, categoryPercentage: 0.9 }] },
    options: { ...base, plugins: { ...base.plugins, tooltip: { ...tooltipStyle(), callbacks: { label: (c) => ` ${c.dataset.label}: ${c.raw == null ? "—" : (c.raw as number).toFixed(2)}` } } },
      scales: { x, y: { border: { display: false }, grid: { color: (c) => c.tick.value === 0 ? css("--text-3") : css("--grid") } } } }, plugins: [crosshair] });
}

function tradeTable(trades: Trade[], withSym: boolean): string {
  const head = `<thead><tr>${withSym ? '<th class="nosort">Stock</th>' : ""}<th class="nosort">Bought</th><th class="nosort">Week drop</th><th class="nosort">Buy price</th><th class="nosort">Sold</th><th class="nosort">Sell price</th><th class="nosort">Return</th><th class="nosort">SPY same dates</th></tr></thead>`;
  const rows = trades.map((t) => `<tr>${withSym ? `<td><strong>${t.symbol}</strong></td>` : ""}
    <td${withSym ? "" : ' style="text-align:left"'}>${t.entry_date}</td><td class="num">${pct(t.drop)}</td><td class="num">${money(t.entry_price)}</td>
    <td>${t.open ? "<em>still holding</em>" : t.exit_date}</td><td class="num">${t.open ? "—" : money(t.exit_price)}</td>
    <td class="num ${cls(t.return)}">${pct(t.return)}${t.open ? "*" : ""}</td><td class="num ${cls(t.spy_return)}">${pct(t.spy_return)}</td></tr>`).join("");
  return head + "<tbody>" + rows + "</tbody>";
}

/* ---------- 5. backtest ---------- */
function renderBacktest(): void {
  const o = DATA.overall;
  const tiles: [string | number, string][] = o.trades ? [
    [o.trades, "Completed trades"], [pct(o.win_rate, 0, false), "Win rate"], [pct(o.avg_return), "Average trade return"],
    [pct(o.avg_spy_return), "SPY over same dates"], [pct(o.avg_excess), "Average edge vs SPY"],
  ] : [["0", "No trades triggered"]];
  $("tiles").innerHTML = tiles.map(([v, k]) => `<div class="card tile"><div class="v num">${v}</div><div class="k">${k}</div></div>`).join("");
  renderBtChart();
  $("recentTrades").innerHTML = tradeTable(DATA.all_trades.slice(0, 12), true) +
    `<caption style="caption-side:bottom;text-align:left" class="muted">* open trade, return so far.</caption>`;
}
function renderBtChart(): void {
  chartDefaults();
  const keys = DATA.order.filter((k) => !stock(k).benchmark && stock(k).backtest?.trades);
  const bar = (label: string, f: (b: Backtest) => number | null, color: string) => ({
    label, data: keys.map((k) => (f(stock(k).backtest!) ?? 0) * 100), backgroundColor: color,
    borderColor: css("--s1"), borderWidth: 2, borderRadius: 6, borderSkipped: false, maxBarThickness: 26, categoryPercentage: 0.7, barPercentage: 0.85,
  });
  const cfg: ChartConfiguration = {
    type: "bar",
    data: { labels: keys, datasets: [bar("Dip trade (avg)", (b) => b.avg_return, css("--mizu")), bar("SPY same dates (avg)", (b) => b.avg_spy_return ?? 0, css("--s2"))] },
    options: {
      responsive: true, maintainAspectRatio: false, animation: false,
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: { ...tooltipStyle(), callbacks: {
          title: (i) => `${i[0]!.label} · ${stock(i[0]!.label).backtest!.trades} trades`,
          label: (c) => ` ${c.dataset.label}: ${(c.raw as number) > 0 ? "+" : ""}${(c.raw as number).toFixed(1)}%` } },
      },
      scales: {
        x: { grid: { display: false }, border: { color: css("--border") } },
        y: { grid: { color: (c) => c.tick.value === 0 ? css("--text-3") : css("--grid") }, border: { display: false }, ticks: { callback: (v) => v + "%" } },
      },
    },
  };
  draw("btChart", cfg);
}
