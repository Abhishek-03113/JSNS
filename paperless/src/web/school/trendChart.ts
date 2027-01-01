/* Percentage by day as a line. Days without a figure leave a gap. Hover, touch or arrow keys read a day's value. */
import { el } from "../lib/ui.ts";

export interface TrendPoint {
  label: string;
  percent: number | null;
}

const HEIGHT = 200;
const PAD = { top: 12, right: 12, bottom: 24, left: 40 };

export function trendChart(points: TrendPoint[], title: string, emptyText: string): HTMLElement {
  // The drawing scales to its box, so phones get a narrower one to keep the labels readable.
  const width = matchMedia("(max-width: 720px)").matches ? 360 : 720;
  const box = el("div", "trend");
  const known = points.flatMap((point) => (point.percent === null ? [] : [point.percent]));
  if (!known.length) {
    box.append(el("p", "muted", emptyText));
    return box;
  }
  // Attendance sits near the top, so the scale starts at the nearest ten below the lowest day.
  const low = Math.min(90, Math.floor(Math.min(...known) / 10) * 10);
  const x = (i: number) => PAD.left + (points.length === 1 ? 0.5 : i / (points.length - 1)) * (width - PAD.left - PAD.right);
  const y = (percent: number) => PAD.top + ((100 - percent) / (100 - low)) * (HEIGHT - PAD.top - PAD.bottom);

  const svg = svgElement("svg", { viewBox: `0 0 ${width} ${HEIGHT}`, role: "img", "aria-label": title, tabindex: "0" });
  for (const tick of [low, (low + 100) / 2, 100]) {
    svg.append(svgElement("line", { class: "trend-grid", x1: PAD.left, x2: width - PAD.right, y1: y(tick), y2: y(tick) }), svgText(`${tick}%`, PAD.left - 8, y(tick) + 4, "end"));
  }
  svg.append(svgText(points[0]!.label, PAD.left, HEIGHT - 6, "start"));
  if (points.length > 1) svg.append(svgText(points.at(-1)!.label, width - PAD.right, HEIGHT - 6, "end"));

  let path = "";
  points.forEach((point, i) => {
    if (point.percent === null) return;
    const isJoined = i > 0 && points[i - 1]!.percent !== null;
    path += `${isJoined ? "L" : "M"}${x(i)} ${y(point.percent)}`;
    if (!isJoined && points[i + 1]?.percent == null) svg.append(svgElement("circle", { class: "trend-dot", cx: x(i), cy: y(point.percent), r: 3 }));
  });
  const guide = svgElement("line", { class: "trend-guide", y1: PAD.top, y2: HEIGHT - PAD.bottom, visibility: "hidden" });
  const marker = svgElement("circle", { class: "trend-marker", r: 5, visibility: "hidden" });
  svg.append(svgElement("path", { class: "trend-line", d: path }), guide, marker);

  const readout = el("p", "trend-readout");
  readout.setAttribute("aria-live", "polite");
  let current = points.findLastIndex((point) => point.percent !== null);
  const show = (i: number) => {
    current = Math.max(0, Math.min(points.length - 1, i));
    const { label, percent } = points[current]!;
    readout.textContent = `${label}: ${percent === null ? emptyText : percent.toFixed(2) + "%"}`;
    for (const name of ["x1", "x2"]) guide.setAttribute(name, String(x(current)));
    guide.setAttribute("visibility", "visible");
    marker.setAttribute("visibility", percent === null ? "hidden" : "visible");
    marker.setAttribute("cx", String(x(current)));
    marker.setAttribute("cy", String(y(percent ?? low)));
  };
  svg.addEventListener("pointermove", (event) => {
    const bounds = svg.getBoundingClientRect();
    const at = ((event.clientX - bounds.left) / bounds.width) * width;
    show(Math.round(((at - PAD.left) / (width - PAD.left - PAD.right)) * (points.length - 1)));
  });
  svg.addEventListener("keydown", (event) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!step) return;
    event.preventDefault();
    show(current + step);
  });
  show(current);
  box.append(readout, svg);
  return box;
}

function svgElement<K extends keyof SVGElementTagNameMap>(name: K, attributes: Record<string, string | number>): SVGElementTagNameMap[K] {
  const element = document.createElementNS("http://www.w3.org/2000/svg", name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, String(value));
  return element;
}
function svgText(text: string, x: number, y: number, anchor: string): SVGTextElement {
  const element = svgElement("text", { x, y, "text-anchor": anchor, class: "trend-label" });
  element.textContent = text;
  return element;
}
