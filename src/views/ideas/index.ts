/** Trade ideas tab: stocks matching common chart setups. */
import type { Setup, SetupStats } from "../../data/types";
import { $, all, cls, esc, fmtChg, money, num, p0, pct } from "../../lib/dom";
import { ALLG, inGroup, mk } from "../market/state";

const BIAS: Record<string, string> = { bullish: "Bullish signal", bearish: "Bearish signal", caution: "Caution", watch: "Watch: direction unclear" };
const ideaOpen: Record<string, boolean> = {};   // setup id -> showing all matches
function verdict(x: Setup, base: SetupStats, horizon: string): string {
  const st = x.stats;
  if (!st || !st.signals) return "Not enough past signals to judge.";
  const diff = st.pct_up - base.pct_up;
  const line = `Past record: ${num(st.signals)} signals, ${p0(st.pct_up)} were higher ${horizon} later (all stocks: ${p0(base.pct_up)}), median ${fmtChg(st.median)}.`;
  let v;
  if (x.bias === "watch" || Math.abs(diff) < 0.02) v = "No clear edge over a random stock.";
  else if ((x.bias === "bullish") === (diff > 0)) v = x.bias === "bullish" ? "Has beaten the average stock." : "Has been followed by weaker returns than average, as the signal suggests.";
  else v = x.bias === "bullish" ? "Has actually done worse than the average stock." : "Stocks with this signal actually did better than average.";
  return line + " " + v;
}
export function renderIdeas(): void {
  const I = mk.data.ideas; if (!I) { $("mIdeasNote").textContent = "No trade ideas in the latest market data."; return; }
  const horizon = I.horizon_days === 21 ? "1 month" : `${I.horizon_days} trading days`;
  const bySym = Object.fromEntries(mk.data.stocks.map((s) => [s.symbol, s]));
  const scope = mk.group === ALLG ? "all S&P 500 stocks" : mk.group;
  $("mIdeasNote").textContent = `Stocks matching common chart setups at the ${mk.data.as_of} close · ${scope} · past record measured ${I.stats_from} to ${I.stats_to}`;
  $("mIdeas").innerHTML = I.setups.map((x) => {
    const list = x.matches.map((k) => bySym[k]).filter((s) => s != null && inGroup(s)).filter((s) => s != null);
    const all = ideaOpen[x.id], shown = all ? list : list.slice(0, 6);
    const bl = BIAS[x.bias] ?? x.bias;
    const rows = shown.map((s) => `<tr title="${esc(s.name)} · ${esc(s.sector)}"><td><a href="https://finance.yahoo.com/quote/${encodeURIComponent(s.symbol)}" target="_blank" rel="noopener"><strong>${esc(s.symbol)}</strong></a></td>
      <td class="num">${money(s.price)}</td><td class="num">${s.rsi14 == null ? "—" : Math.round(s.rsi14)}</td>
      <td class="num hide-sm">${s.bb_pctb == null ? "—" : s.bb_pctb.toFixed(2)}</td>
      <td class="num ${s.macd_state === "bullish" ? "chg-up" : "chg-down"}">${s.macd_state === "bullish" ? "▲" : s.macd_state ? "▼" : "—"}</td>
      <td class="num ${cls(s.chg_1w)}">${pct(s.chg_1w)}</td></tr>`).join("");
    return `<div class="card idea" data-bias="${esc(x.bias)}">
      <div class="idea-h"><h2>${esc(x.name)}</h2><span class="pill">${bl}</span></div>
      <div class="muted">${esc(x.rule)}</div>
      <p class="idea-ex">${esc(x.explain)}</p>
      <p class="idea-rec">${verdict(x, I.baseline, horizon)}</p>
      ${list.length ? `<div class="tbl-wrap"><table class="idea-t"><thead><tr><th class="nosort">${list.length} match${list.length > 1 ? "es" : ""}</th><th class="nosort">Price</th><th class="nosort">RSI</th><th class="nosort hide-sm">%B</th><th class="nosort">MACD</th><th class="nosort">1W</th></tr></thead><tbody>${rows}</tbody></table></div>
        ${list.length > 6 ? `<button class="btn more" type="button" data-id="${x.id}">${all ? "Show fewer" : `Show all ${list.length}`}</button>` : ""}`
        : `<p class="muted" style="margin:8px 0 0">No ${mk.group === ALLG ? "" : esc(mk.group) + " "}stocks match today.</p>`}
    </div>`;
  }).join("");
  all($("mIdeas"), ".more").forEach((b) => b.onclick = () => { const id = b.dataset.id!; ideaOpen[id] = !ideaOpen[id]; renderIdeas(); });
}
