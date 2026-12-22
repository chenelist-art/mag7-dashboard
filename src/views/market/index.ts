/** S&P 500 market breadth tab. */
import type { ChartType, TooltipCallbacks } from "chart.js";
import type { Benchmark, BreadthGroup, MarketPayload, MarketStock, Period, Sector } from "../../data/types";
import { chartDefaults, crosshair, dateLabel, draw, tooltipStyle } from "../../lib/charts";
import { $, all, cls, css, esc, fmtChg, money, num, onResize, p0, pct } from "../../lib/dom";
import { renderIdeas } from "../ideas";
import { ALLG, inGroup, mk, MP, PERIODS } from "./state";

const mSort: Record<string, { k: string; dir: number } | undefined> = {};   // table id -> column and direction
const chg = <P extends Period>(p: P) => `chg_${p}` as const;
const currentSector = (): Sector => mk.data.sectors.find((s) => s.group === mk.group) ?? mk.data.sectors[0]!;
const group = (): BreadthGroup => mk.data.breadth.groups[mk.group] ?? { adv: [], dec: [], a50: [], a200: [] };

/** Fills the Market and Trade ideas tabs. Called once, when market.json has loaded. */
export function initMarket(d: MarketPayload): void {
  mk.payload = d;
  const gen = new Date(mk.data.generated_at);
  $("mAsof").textContent = `${mk.data.stocks.length} stocks in ${mk.data.sectors.length - 1} sectors · prices as of US close ${mk.data.as_of} · updated ${gen.toLocaleString()}`;
  $("mPeriods").innerHTML = PERIODS.map((k) => `<button class="btn" type="button" data-p="${k}">${k.toUpperCase()}</button>`).join("");
  all($("mPeriods"), "button").forEach((b) => b.onclick = () => { mk.period = b.dataset.p as Period; mRender(); });
  const options = mk.data.sectors.map((s) => `<option value="${esc(s.group)}">${s.group === ALLG ? "All S&amp;P 500" : esc(s.group)}</option>`).join("");
  for (const id of ["mGroup", "mGroup2"]) {
    const sel = $<HTMLSelectElement>(id);
    sel.innerHTML = options;
    sel.onchange = () => { mk.group = sel.value; mRender(); };
  }
  $("mSearch").oninput = () => mRenderAll();
  mRender();
}
function mFocus(g: string): void { mk.group = mk.group === g ? ALLG : g; mRender(); }

function mRender(): void {
  all($("mPeriods"), "button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.p === mk.period)));
  $<HTMLSelectElement>("mGroup").value = $<HTMLSelectElement>("mGroup2").value = mk.group;
  document.querySelectorAll(".mGname").forEach((e) => e.textContent = mk.group);
  document.querySelectorAll(".mGname2").forEach((e) => e.textContent = mk.group === ALLG ? "All S&P 500 stocks" : mk.group);
  document.querySelectorAll(".mPname").forEach((e) => e.textContent = MP[mk.period].toLowerCase());
  mRenderTiles(); renderIdeas(); mRenderBars(); mRenderHeat(); mRenderScore(); mRenderMovers(); mRenderAll(); mRenderCharts();
}

/* ---- headline tiles + takeaway ---- */
function mRenderTiles(): void {
  const p = mk.period, row = currentSector();
  const etf = mk.data.benchmarks.find((b) => b.symbol === row.etf);
  const ichg = etf?.[chg(p)] ?? null, up = row.rising[p], dn = row.falling[p], med = row.median[p];
  const h = group(), ago = h.a50.length - 1 - 20;
  const tile = (v: string, k: string, s: string, c = "", extra = "") => `<div class="card tile"><div class="k">${k}</div><div class="v num ${c}">${v}</div><div class="s">${s}</div>${extra}</div>`;
  const label = mk.group === ALLG ? "S&P 500 index" : `${row.etf} sector fund`;
  const gap = (med ?? 0) - (ichg ?? 0);
  $("mTiles").innerHTML = [
    tile(fmtChg(ichg), `${label} · ${MP[p]}`, `${esc(etf?.name ?? "")} at ${(etf?.price ?? 0).toLocaleString("en-US", { maximumFractionDigits: 2 })}`, cls(ichg)),
    tile(`<span class="chg-up">${num(up)}<span style="font-size:15px"> ▲</span></span> <span style="color:var(--text-3)">·</span> <span class="chg-down">${num(dn)}<span style="font-size:15px"> ▼</span></span>`,
         `Stocks rising vs falling · ${MP[p]}`, `${p0(up / ((up + dn) || 1))} of ${row.stocks} stocks rose`, "",
         `<div class="split"><i style="width:${up / ((up + dn) || 1) * 100}%;background:var(--up)"></i><i style="width:${dn / ((up + dn) || 1) * 100}%;background:var(--down)"></i></div>`),
    tile(fmtChg(med), `Median stock · ${MP[p]}`, `${gap >= 0 ? "Beat" : "Lagged"} ${mk.group === ALLG ? "the index" : row.etf} by ${pct(Math.abs(gap), 1, false)}`, cls(med)),
    tile(p0(row.pct_above_50), "Above 50-day average · today", `4 weeks ago: ${p0(h.a50[ago])}`),
    tile(p0(row.pct_above_200), "Above 200-day average · today", `4 weeks ago: ${p0(h.a200[ago])}`),
    tile(`<span class="chg-up">${row.new_highs}<span style="font-size:15px"> ▲</span></span> <span style="color:var(--text-3)">·</span> <span class="chg-down">${row.new_lows}<span style="font-size:15px"> ▼</span></span>`,
         "New 52-week highs vs lows · today", "▲ closed at a new 1-year high · ▼ at a new 1-year low"),
  ].join("");

  const who = mk.group === ALLG ? "S&P 500" : mk.group, idx = mk.group === ALLG ? "the index" : row.etf;
  let t = `${MP[p]}: ${num(up)} of ${num(row.stocks)} ${who} stocks rose and ${num(dn)} fell, while ${idx} ${(ichg ?? 0) >= 0 ? "gained" : "lost"} ${pct(Math.abs(ichg ?? 0), 1, false)}.`;
  const a = row.pct_above_50 ?? 0;
  if (a < 0.4 && ((etf?.chg_1m ?? 0) > 0 || (etf?.from_52w_high ?? -1) > -0.03)) t += ` Breadth is narrow: ${idx} is near its high but only ${p0(a)} of stocks are above their 50-day average, so a few big names are doing the lifting.`;
  else if (a < 0.4) t += ` Breadth is weak: only ${p0(a)} of stocks are above their 50-day average.`;
  else if (a > 0.6) t += ` Breadth is healthy: ${p0(a)} of stocks are above their 50-day average.`;
  else t += ` Breadth is mixed: ${p0(a)} of stocks are above their 50-day average.`;
  $("mTake").textContent = t; $("mTake").classList.remove("hidden");
}

/* ---- diverging bars: rising vs falling per sector ---- */
function mRenderBars(): void {
  const p = mk.period;
  const tot = mk.data.sectors[0]!;
  const secs = mk.data.sectors.slice(1).sort((a, b) => b.rising[p] / ((b.rising[p] + b.falling[p]) || 1) - a.rising[p] / ((a.rising[p] + a.falling[p]) || 1));
  const rows = [tot, ...secs];
  const W = Math.max(320, $("mBars").clientWidth || 520), rowH = 26, top = 20, H = top + rows.length * rowH + 8;
  const left = W < 460 ? 118 : 168, right = 46, mid = left + (W - left - right) / 2, half = (W - left - right) / 2 - 26;
  const max = Math.max(1, ...secs.map((s) => Math.max(s.rising[p], s.falling[p])));
  let svg = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Rising vs falling stocks by sector">`;
  svg += `<text x="${mid - 6}" y="12" text-anchor="end" style="font-size:11px">◀ falling</text><text x="${mid + 6}" y="12" style="font-size:11px">rising ▶</text><text x="${W}" y="12" text-anchor="end" style="font-size:11px">% up</text>`;
  rows.forEach((r, i) => {
    const y = top + i * rowH, h = rowH - 10, isTot = i === 0;
    // total row uses its own scale (share of all stocks); sector rows share one scale
    const sc = isTot ? half / ((r.rising[p] + r.falling[p]) || 1) : half / max;
    const wd = Math.max(1, r.falling[p] * sc), wu = Math.max(1, r.rising[p] * sc);
    const sel = r.group === mk.group ? " sel" : "", dim = mk.group !== ALLG && !sel && !isTot ? ' opacity="0.45"' : "";
    const name = isTot ? "All S&P 500" : r.group;
    svg += `<g class="row${sel}" data-g="${esc(r.group)}"${dim}><rect class="hit" x="0" y="${y}" width="${W}" height="${rowH}" fill="transparent"/>`;
    svg += `<title>${esc(name)}: ${r.rising[p]} rising, ${r.falling[p]} falling · median stock ${fmtChg(r.median[p])} · ${r.etf} ${fmtChg(r.etf_chg[p])}</title>`;
    svg += `<text class="nm" x="0" y="${y + h / 2 + 9}" style="${isTot ? "font-weight:650;fill:var(--text)" : ""}">${esc(W < 460 && name.length > 17 ? name.slice(0, 16) + "…" : name)}</text>`;
    svg += `<rect x="${mid - wd}" y="${y + 5}" width="${wd}" height="${h}" rx="5" fill="${css("--down")}" stroke="${css("--s1")}" stroke-width="2"/>`;
    svg += `<rect x="${mid}" y="${y + 5}" width="${wu}" height="${h}" rx="5" fill="${css("--up")}" stroke="${css("--s1")}" stroke-width="2"/>`;
    svg += `<text x="${mid - wd - 4}" y="${y + h / 2 + 9}" text-anchor="end" class="num">${r.falling[p]}</text>`;
    svg += `<text x="${mid + wu + 4}" y="${y + h / 2 + 9}" class="num">${r.rising[p]}</text>`;
    svg += `<text x="${W}" y="${y + h / 2 + 9}" text-anchor="end" class="num" style="fill:var(--text)">${p0(r.rising[p] / ((r.rising[p] + r.falling[p]) || 1))}</text></g>`;
    if (isTot) svg += `<line x1="0" x2="${W}" y1="${y + rowH + 1}" y2="${y + rowH + 1}" stroke="${css("--border")}"/>`;
  });
  svg += `<line x1="${mid}" x2="${mid}" y1="${top}" y2="${H - 4}" stroke="${css("--text-3")}"/>`;
  $("mBars").innerHTML = svg + "</svg>";
  $("mBars").querySelectorAll<SVGGElement>(".row").forEach((g) => { g.onclick = () => mFocus(g.dataset.g!); });
  $("mBarsNote").textContent = `Stocks up and down over ${MP[p].toLowerCase()}, sorted by share rising. Sector bars share one scale; click one to focus the page on it.`;
}

/* ---- generic sortable table ---- */
interface Col<T> {
  k: string; label: string; left?: boolean; hide?: boolean; color?: boolean;
  fmt?: (v: any, r: T) => string;   // v is whatever column k holds
  style?: (v: number | null) => string;
}
interface TableOpts<T> {
  key?: keyof T; nosort?: boolean; pin?: (r: T) => boolean; rowClass?: (r: T) => string; onRow?: (key: string) => void; redraw?: () => void;
}
const cell = (r: object, k: string): string | number | null => (r as Record<string, string | number | null>)[k] ?? null;
function mTable<T extends object>(id: string, cols: Col<T>[], rows: T[], opts: TableOpts<T> = {}): void {
  const st = mSort[id];
  if (st) rows = [...rows].sort((a, b) => {
    const A = cell(a, st.k), B = cell(b, st.k);
    if (A == null && B == null) return 0; if (A == null) return 1; if (B == null) return -1;
    return (typeof A === "string" ? A.localeCompare(String(B)) : A - Number(B)) * st.dir;
  });
  const pin = opts.pin;
  if (pin) rows = [...rows.filter(pin), ...rows.filter((r) => !pin(r))];
  const head = "<thead><tr>" + cols.map((c) => `<th data-k="${c.k}" class="${c.hide ? "hide-sm" : ""}${opts.nosort ? " nosort" : ""}"${c.left ? ' style="text-align:left"' : ""}>${c.label}${st && st.k === c.k ? (st.dir > 0 ? " ▲" : " ▼") : ""}</th>`).join("") + "</tr></thead>";
  const body = rows.map((r) => `<tr class="${opts.rowClass ? opts.rowClass(r) : ""}" data-k="${esc(opts.key ? r[opts.key] : "")}">` + cols.map((c) => {
    const v = cell(r, c.k);
    const txt = c.fmt ? c.fmt(v, r) : esc(v ?? "—");
    return `<td class="num ${c.color ? cls(v as number | null) : ""} ${c.hide ? "hide-sm" : ""}"${c.left ? ' style="text-align:left"' : ""}${c.style ? ` style="${c.style(v as number | null)}"` : ""}>${txt}</td>`;
  }).join("") + "</tr>").join("");
  $(id).innerHTML = head + "<tbody>" + body + "</tbody>";
  if (!opts.nosort) all($(id), "th").forEach((th) => th.onclick = () => {
    const k = th.dataset.k!, cur = mSort[id];
    mSort[id] = { k, dir: cur && cur.k === k ? -cur.dir : (/symbol|name|sector|group/.test(k) ? 1 : -1) };
    opts.redraw?.();
  });
  const onRow = opts.onRow;
  if (onRow) all($(id), "tbody tr").forEach((tr) => tr.onclick = () => onRow(tr.dataset.k!));
}

/* ---- sector fund heat table ---- */
function mRenderHeat(): void {
  const order = ["^GSPC", "RSP", "QQQ", "IWM", "XLK", "XLC", "XLY", "XLP", "XLE", "XLF", "XLV", "XLI", "XLB", "XLRE", "XLU"];
  const rows = order.map((s) => mk.data.benchmarks.find((b) => b.symbol === s)).filter((b) => b != null);
  const cap: Record<Period, number> = { "1d": 0.02, "1w": 0.04, "1m": 0.08, "3m": 0.15, ytd: 0.3, "1y": 0.3 };
  const heat = (k: Period) => (v: number | null) => v == null ? "" : `background:color-mix(in srgb, var(${v >= 0 ? "--up" : "--down"}) ${Math.round(Math.min(Math.abs(v) / cap[k], 1) * 85)}%, transparent)${k === mk.period ? ";font-weight:700" : ""}`;
  mTable("mHeat", [
    { k: "name", label: "Fund", left: true, fmt: (v: string, r: Benchmark) => `<strong>${esc(r.symbol)}</strong> <span class="muted hide-sm">${esc(String(v).replace(/ (SPDR|ETF)$/, "").replace("Russell 2000 small caps", "Small caps"))}</span>` },
    ...PERIODS.map((k) => ({ k: chg(k) as string, label: k.toUpperCase(), fmt: fmtChg, style: heat(k) })),
  ], rows, { key: "group", redraw: mRenderHeat, rowClass: (r) => (r.group ? "click" : "") + (r.group && r.group === mk.group ? " sel" : ""),
             onRow: (g) => { if (g) mFocus(g); } });
}

/* ---- sector scoreboard ---- */
function mRenderScore(): void {
  const p = mk.period;
  const rows = mk.data.sectors.map((s) => ({ group: s.group, stocks: s.stocks, rising: s.rising[p], falling: s.falling[p],
    pct_rising: s.rising[p] / ((s.rising[p] + s.falling[p]) || 1), median: s.median[p], etf_chg: s.etf_chg[p], etf: s.etf,
    pct_above_50: s.pct_above_50, pct_above_200: s.pct_above_200, new_highs: s.new_highs, new_lows: s.new_lows }));
  mTable("mScore", [
    { k: "group", label: "Sector", left: true, fmt: (v) => v === ALLG ? "<strong>All S&amp;P 500</strong>" : esc(v) },
    { k: "stocks", label: "Stocks", fmt: num },
    { k: "rising", label: "Rising", fmt: (v) => `<span class="chg-up">${num(v)}</span>` },
    { k: "falling", label: "Falling", fmt: (v) => `<span class="chg-down">${num(v)}</span>` },
    { k: "pct_rising", label: "% rising", fmt: p0 },
    { k: "median", label: "Median stock", fmt: fmtChg, color: true },
    { k: "etf_chg", label: "Sector fund", fmt: (v, r) => `${fmtChg(v)} <span class="muted">${esc(r.etf || "")}</span>`, color: true },
    { k: "pct_above_50", label: "% &gt; 50-day", fmt: p0, hide: true },
    { k: "pct_above_200", label: "% &gt; 200-day", fmt: p0, hide: true },
    { k: "new_highs", label: "New highs", fmt: num, hide: true },
    { k: "new_lows", label: "New lows", fmt: num, hide: true },
  ], rows, { key: "group", redraw: mRenderScore, pin: (r) => r.group === ALLG,
             rowClass: (r) => "click" + (r.group === mk.group ? " sel" : ""), onRow: mFocus });
  $("mScoreNote").textContent = `Rising, falling, median and fund columns cover ${MP[p].toLowerCase()}; the last four are as of today. Click a column to sort, a row to focus on that sector.`;
}

const SHORT: Record<string, string> = { pullback: "Pullback", lower_band_bounce: "Band bounce", macd_bull: "MACD ▲", squeeze: "Squeeze", new_high: "52w high", overbought: "Overbought", macd_bear: "MACD ▼" };
function mRenderMovers(): void {
  const k = chg(mk.period);
  const list = mk.data.stocks.filter((s) => inGroup(s) && s[k] != null);
  const cols: Col<MarketStock>[] = [
    { k: "symbol", label: "Stock", left: true, fmt: (v, r) => `<strong>${esc(v)}</strong> <span class="muted">${esc(r.name)}</span>` },
    { k: "sector", label: "Sector", hide: true },
    { k, label: "Change", fmt: fmtChg, color: true },
  ];
  mTable("mUp", cols, [...list].sort((a, b) => b[k]! - a[k]!).slice(0, 10), { nosort: true });
  mTable("mDown", cols, [...list].sort((a, b) => a[k]! - b[k]!).slice(0, 10), { nosort: true });
}
function mRenderAll(): void {
  const q = $<HTMLInputElement>("mSearch").value.trim().toLowerCase(), k = chg(mk.period);
  const rows = mk.data.stocks.filter((s) => inGroup(s) && (!q || s.symbol.toLowerCase().includes(q) || s.name.toLowerCase().includes(q)));
  if (!mSort.mAll) rows.sort((a, b) => (b[k] ?? -9) - (a[k] ?? -9));
  const bold = (c: string) => (v: number | null) => c === k ? `<strong>${fmtChg(v)}</strong>` : fmtChg(v);
  mTable("mAll", [
    { k: "symbol", label: "Stock", left: true, fmt: (v, r) => `<strong>${esc(v)}</strong> <span class="muted">${esc(r.name)}</span>` },
    { k: "sector", label: "Sector", left: true, hide: true },
    { k: "price", label: "Price", fmt: money },
    ...PERIODS.map((p) => ({ k: "chg_" + p, label: p.toUpperCase(), fmt: bold("chg_" + p), color: true, hide: p === "3m" || p === "1y" })),
    { k: "vs_sma200", label: "vs 200-day", fmt: fmtChg, color: true, hide: true },
    { k: "from_52w_high", label: "From 52w high", fmt: (v) => pct(v), hide: true },
    { k: "rsi14", label: "RSI", fmt: (v) => v == null ? "—" : Math.round(v), hide: true },
    { k: "macd_hist", label: "MACD", fmt: (v) => v == null ? "—" : v >= 0 ? '<span class="chg-up">▲</span>' : '<span class="chg-down">▼</span>', hide: true },
    { k: "bb_pctb", label: "%B", fmt: (v) => v == null ? "—" : v.toFixed(2), hide: true },
    { k: "setups_label", label: "Setups", left: true, hide: true, fmt: (v) => esc(v || "") },
  ], rows.map((r) => ({ ...r, setups_label: r.setups.map((id) => SHORT[id] || id).join(", ") })), { key: "symbol", redraw: mRenderAll });
  $("mAllNote").textContent = `${rows.length} stock${rows.length === 1 ? "" : "s"}${mSort.mAll ? "" : `, sorted by ${MP[mk.period].toLowerCase()} change`} · click a column to sort`;
}

/* ---- charts (Chart.js) ---- */
function mRenderCharts(): void {
  chartDefaults();
  const row = currentSector(), sym = row.etf;
  const H = mk.data.history, B = mk.data.breadth, g = group();
  const xAxis = { grid: { display: false }, border: { color: css("--border") }, ticks: { maxTicksLimit: 6, maxRotation: 0, callback(this: { getLabelForValue(v: number): string }, v: string | number) { return dateLabel(this.getLabelForValue(Number(v))); } } };
  const pt = { pointRadius: 0, pointHoverRadius: 4, pointHoverBorderColor: css("--surface"), pointHoverBorderWidth: 2, tension: 0, borderWidth: 2 };
  const base = (callbacks: Partial<TooltipCallbacks<ChartType>>) => ({ responsive: true, maintainAspectRatio: false, animation: false as const, interaction: { mode: "index" as const, intersect: false },
    plugins: { legend: { display: false }, tooltip: { ...tooltipStyle(), callbacks } } });

  $("mPriceTitle").textContent = (mk.group === ALLG ? "S&P 500 index" : `${mk.group} fund (${sym})`) + " price";
  draw("mPriceChart", { type: "line",
    data: { labels: H.dates, datasets: [{ label: sym, data: H.closes[sym] ?? [], borderColor: css("--s1"), backgroundColor: css("--s1"), ...pt }] },
    options: { ...base({ label: (c) => ` ${sym}: ${(c.raw as number).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` }),
      scales: { x: xAxis, y: { grid: { color: css("--grid") }, border: { display: false } } } }, plugins: [crosshair] });

  draw("mAboveChart", { type: "line",
    data: { labels: B.dates, datasets: [
      { label: "Above 50-day", data: g.a50.map((v) => (v ?? 0) * 100), borderColor: css("--s1"), backgroundColor: css("--s1"), ...pt },
      { label: "Above 200-day", data: g.a200.map((v) => (v ?? 0) * 100), borderColor: css("--s2"), backgroundColor: css("--s2"), ...pt }] },
    options: { ...base({ label: (c) => ` ${c.dataset.label}: ${Math.round(c.raw as number)}%` }),
      scales: { x: xAxis, y: { min: 0, max: 100, grid: { color: (c) => c.tick.value === 50 ? css("--text-3") : css("--grid") }, border: { display: false }, ticks: { stepSize: 25, callback: (v) => v + "%" } } } },
    plugins: [crosshair] });

  const n = 126, dates = B.dates.slice(-n), adv = g.adv.slice(-n), dec = g.dec.slice(-n), net = adv.map((a, i) => a - dec[i]!);
  draw("mNetChart", { type: "bar",
    data: { labels: dates, datasets: [{ label: "Net", data: net, backgroundColor: net.map((v) => v >= 0 ? css("--up") : css("--down")), borderColor: css("--s1"), borderWidth: 1, borderRadius: 3, borderSkipped: false, categoryPercentage: 0.9, barPercentage: 0.9 }] },
    options: { ...base({
        title: (i) => new Date(i[0]!.label + "T00:00").toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }),
        label: (c) => [` ${adv[c.dataIndex]} rising`, ` ${dec[c.dataIndex]} falling`, ` Net ${(c.raw as number) > 0 ? "+" : ""}${c.raw}`] }),
      scales: { x: xAxis, y: { grid: { color: (c) => c.tick.value === 0 ? css("--text-3") : css("--grid") }, border: { display: false } } } } });
}
onResize(() => { if (mk.payload) mRenderBars(); });
/** Redraws the parts that measure their own width. Called when the tab opens. */
export function showMarket(): void { if (mk.payload) mRenderBars(); }
