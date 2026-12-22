/** Pieces shared by the three dark tabs. */
import type { ChartOptions, Plugin } from "chart.js";
import type { Source, Status } from "../state/store";
import { esc } from "./dom";

export const T = { bg: "#050810", panel: "#0d1524", line: "#24344f", text: "#eaf2ff", dim: "#97abc9", cyan: "#35dcff", amber: "#ffb633", red: "#ff5470" } as const;

const STATUS: Record<Status, string> = { idle: "Waiting", loading: "Loading", live: "Real data", stale: "Old data", simulated: "Simulated / Fallback Data", error: "No data" };
export const statusBadge = (st: Status): string => `<span class="t-badge ${st}">${STATUS[st]}</span>`;
export const sourceNote = (s: Source<unknown>): string => s.message ? `<div class="t-note ${s.status === "stale" ? "" : "bad"}">${esc(s.message)}</div>` : "";
export const tile = (k: string, v: string, s = "", c = ""): string => `<div class="t-tile"><div class="k">${k}</div><div class="v ${c}">${v}</div><div class="s">${s}</div></div>`;
export const seg = <K extends string>(name: string, items: readonly (readonly [K, string])[], on: K): string =>
  `<div class="t-seg" role="group">${items.map(([k, l]) => `<button type="button" data-${name}="${esc(k)}" aria-pressed="${k === on}">${esc(l)}</button>`).join("")}</div>`;
export const sign = (x: number): string => x > 0 ? "up" : x < 0 ? "dn" : "";

const font = { family: "'Barlow Condensed', 'Arial Narrow', sans-serif", size: 14 };
/** Chart.js options for the dark tabs. x and y format the axis labels. */
export function darkOptions(o: { x?: (label: string) => string; y?: (v: number) => string; tip?: (v: number, label: string) => string; title?: (label: string) => string; stacked?: boolean; legend?: boolean; indexTicks?: number }): ChartOptions {
  return {
    responsive: true, maintainAspectRatio: false, animation: false, interaction: { mode: "index", intersect: false },
    plugins: {
      legend: { display: o.legend ?? false, labels: { color: T.dim, font, boxWidth: 12, boxHeight: 10 } },
      tooltip: {
        backgroundColor: "#050810", borderColor: T.cyan, borderWidth: 1, cornerRadius: 0, titleColor: T.text, bodyColor: T.dim, titleFont: { ...font, size: 16 }, bodyFont: { ...font, size: 15 },
        filter: (i) => i.raw != null,
        callbacks: { title: (i) => o.title ? o.title(i[0]?.label ?? "") : i[0]?.label ?? "", label: (c) => ` ${c.dataset.label}: ${o.tip ? o.tip(c.parsed.y ?? 0, c.dataset.label ?? "") : c.formattedValue}` },
      },
    },
    scales: {
      x: { stacked: o.stacked ?? false, grid: { display: false }, border: { color: T.line }, ticks: { color: T.dim, font, maxTicksLimit: o.indexTicks ?? 8, maxRotation: 0, callback(v) { const l = this.getLabelForValue(Number(v)); return o.x ? o.x(l) : l; } } },
      y: { stacked: o.stacked ?? false, grid: { color: (c) => c.tick.value === 0 ? T.dim : "#18243a" }, border: { display: false }, ticks: { color: T.dim, font, callback: (v) => o.y ? o.y(Number(v)) : v } },
    },
  };
}

export interface Line { at: number; label: string; color: string }
/** Labelled vertical lines on a chart whose labels are numbers in ascending order (strikes or prices). */
export const verticalLines = (lines: Line[]): Plugin => ({
  id: "verticalLines",
  afterDatasetsDraw(chart) {
    const labels = (chart.data.labels ?? []).map(Number), x = chart.scales.x, { ctx, chartArea: a } = chart;
    if (!x || labels.length < 2) return;
    lines.forEach((l, n) => {
      const i = labels.findIndex((v) => v >= l.at);
      if (i < 0 || l.at < labels[0]!) return;
      const f = i === 0 ? 0 : i - 1 + (l.at - labels[i - 1]!) / (labels[i]! - labels[i - 1]!);
      const p = x.getPixelForValue(Math.floor(f)), px = p + (x.getPixelForValue(Math.min(Math.floor(f) + 1, labels.length - 1)) - p) * (f % 1);
      ctx.save(); ctx.strokeStyle = ctx.fillStyle = l.color; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(px, a.top); ctx.lineTo(px, a.bottom); ctx.stroke();
      ctx.font = "700 14px 'Barlow Condensed', sans-serif";
      const right = px + ctx.measureText(l.label).width + 8 > a.right;
      ctx.textAlign = right ? "right" : "left"; ctx.fillText(l.label, px + (right ? -5 : 5), a.top + 12 + n * 16); ctx.restore();
    });
  },
});
