/** Chart.js setup shared by the picture-book views. */
import Chart from "chart.js/auto";
import type { ChartConfiguration, Plugin } from "chart.js";
import { canvas, css } from "./dom";

export { Chart };
const live = new Map<string, Chart>();
/** Draws a chart on a canvas, replacing whatever was there. */
export function draw(id: string, cfg: ChartConfiguration): void {
  live.get(id)?.destroy();
  live.set(id, new Chart(canvas(id), cfg));
}
/** Axis label for an ISO date. */
export const dateLabel = (d: string, short = false): string =>
  new Date(d + "T00:00").toLocaleDateString(undefined, short ? { month: "short", day: "numeric" } : { month: "short", year: "2-digit" });

export const crosshair: Plugin = {
  id: "crosshair",
  afterDraw(chart: Chart) {
    const a = chart.tooltip?.getActiveElements?.();
    if (!a || !a.length) return;
    const { ctx, chartArea: { top, bottom } } = chart, x = a[0]!.element.x;
    ctx.save(); ctx.strokeStyle = css("--text-3"); ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, bottom); ctx.stroke(); ctx.restore();
  },
};

export function chartDefaults(): void {
  Chart.defaults.color = css("--text-2");
  Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;
  Chart.defaults.font.size = 13;
  Chart.defaults.elements.line.borderCapStyle = "round";
  Chart.defaults.elements.line.borderJoinStyle = "round";
}
export function tooltipStyle() {
  return {
    backgroundColor: "#FFFCF6", titleColor: "#3E3A39", bodyColor: "#615A57",
    borderColor: css("--s1"), borderWidth: 2, cornerRadius: 12, padding: 10, boxPadding: 4, usePointStyle: true,
  };
}
