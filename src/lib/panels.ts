/** Pieces shared by the Options, Pre-market and CTA tabs. */
import type { ChartOptions, Plugin } from "chart.js";
import type { Source, Status } from "../state/store";
import { tooltipStyle } from "./charts";
import { esc } from "./dom";

/** Picture-book palette for charts and the 3D view. Text shades are darker versions, so they stay readable on paper. */
export const T = {
  paper: "#FFFFFF", line: "#E8DECB", text: "#3E3A39", dim: "#615A57", up: "#8EC07A", down: "#F2A497",
  spot: "#6FB4D1", spotText: "#2B7393", pain: "#E8B740", painText: "#9A6B00",
} as const;
export const FONT = '"Huninn", "Arial Rounded MT Bold", "Segoe UI", system-ui, sans-serif';

const STATUS: Record<Status, string> = { idle: "Waiting", loading: "Loading", live: "Real data", stale: "Old data", simulated: "Simulated / Fallback Data", error: "No data" };
export const statusBadge = (st: Status): string => `<span class="badge ${st}"><span class="dot"></span>${STATUS[st]}</span>`;
export const sourceNote = (s: Source<unknown>): string => s.message ? `<div class="${s.status === "stale" ? "banner" : "notice"}">${esc(s.message)}</div>` : "";
export const tile = (k: string, v: string, s = "", c = ""): string => `<div class="card tile"><div class="k">${k}</div><div class="v ${c}">${v}</div><div class="s">${s}</div></div>`;
export const seg = <K extends string>(name: string, items: readonly (readonly [K, string])[], on: K): string =>
  `<div class="p-seg" role="group">${items.map(([k, l]) => `<button class="btn" type="button" data-${name}="${esc(k)}" aria-pressed="${k === on}">${esc(l)}</button>`).join("")}</div>`;
export const sign = (x: number): string => x > 0 ? "up" : x < 0 ? "dn" : "";

const font = { family: FONT, size: 13 };
/** Chart.js options for these tabs. x and y format the axis labels. */
export function panelOptions(o: { x?: (label: string) => string; y?: (v: number) => string; tip?: (v: number, label: string) => string; title?: (label: string) => string; stacked?: boolean; legend?: boolean; indexTicks?: number }): ChartOptions {
  return {
    responsive: true, maintainAspectRatio: false, animation: false, interaction: { mode: "index", intersect: false },
    plugins: {
      legend: { display: o.legend ?? false, labels: { color: T.dim, font, boxWidth: 12, boxHeight: 10 } },
      tooltip: {
        ...tooltipStyle(), titleFont: { ...font, size: 14 }, bodyFont: font,
        filter: (i) => i.raw != null,
        callbacks: { title: (i) => o.title ? o.title(i[0]?.label ?? "") : i[0]?.label ?? "", label: (c) => ` ${c.dataset.label}: ${o.tip ? o.tip(c.parsed.y ?? 0, c.dataset.label ?? "") : c.formattedValue}` },
      },
    },
    scales: {
      x: { stacked: o.stacked ?? false, grid: { display: false }, border: { color: T.line }, ticks: { color: T.dim, font, maxTicksLimit: o.indexTicks ?? 8, maxRotation: 0, callback(v) { const l = this.getLabelForValue(Number(v)); return o.x ? o.x(l) : l; } } },
      y: { stacked: o.stacked ?? false, grid: { color: (c) => c.tick.value === 0 ? T.text : "#EFE7D8" }, border: { display: false }, ticks: { color: T.dim, font, callback: (v) => o.y ? o.y(Number(v)) : v } },
    },
  };
}

export interface Line { at: number; label: string; color: string; text: string }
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
      ctx.save(); ctx.strokeStyle = l.color; ctx.fillStyle = l.text; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(px, a.top); ctx.lineTo(px, a.bottom); ctx.stroke();
      ctx.font = "13px " + FONT;
      const right = px + ctx.measureText(l.label).width + 8 > a.right;
      ctx.textAlign = right ? "right" : "left"; ctx.fillText(l.label, px + (right ? -5 : 5), a.top + 12 + n * 16); ctx.restore();
    });
  },
});
