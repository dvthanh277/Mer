// Biểu đồ SVG nhẹ (không cần thư viện ngoài)
import { esc, num } from "./utils.js";

const shortMoney = (v) => {
  if (Math.abs(v) >= 1e6) return (v / 1e6).toFixed(v >= 1e7 ? 0 : 1).replace(".0", "") + "tr";
  if (Math.abs(v) >= 1e3) return Math.round(v / 1e3) + "k";
  return String(Math.round(v));
};
const niceMax = (m) => {
  if (m <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(m)));
  const n = m / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
};

/**
 * Biểu đồ cột. data: [{ label, value, tip }]
 * opts: { height, money: bool, highlightLast, labelEvery }
 */
export function barChart(el, data, opts = {}) {
  el.classList.add("chart");
  const W = Math.max(300, Math.round(el.clientWidth || 720)), H = opts.height || 240, pl = 44, pr = 8, pt = 12, pb = 26;
  const max = niceMax(Math.max(0, ...data.map((d) => d.value)));
  const iw = W - pl - pr, ih = H - pt - pb;
  const bw = iw / Math.max(1, data.length);
  const fmt = opts.money ? shortMoney : (v) => num(v);
  const every = Math.max(opts.labelEvery || 1, Math.ceil(data.length / Math.max(4, Math.floor(iw / 46))));
  const ticks = [0, .25, .5, .75, 1].map((f) => max * f);
  const svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(opts.title || "Biểu đồ")}">
    ${ticks.map((t) => { const y = pt + ih - (t / max) * ih; return `<line class="grid-line" x1="${pl}" x2="${W - pr}" y1="${y}" y2="${y}"/><text class="axis" x="${pl - 6}" y="${y + 4}" text-anchor="end">${fmt(t)}</text>`; }).join("")}
    ${data.map((d, i) => {
      const h = (d.value / max) * ih;
      const x = pl + i * bw + bw * 0.18, w = bw * 0.64;
      return `<rect class="bar ${d.alt ? "alt" : ""}" data-i="${i}" x="${x}" y="${pt + ih - h}" width="${Math.max(1, w)}" height="${Math.max(0, h)}" rx="${Math.min(5, w / 3)}"/>
        ${i % every === 0 ? `<text class="axis" x="${x + w / 2}" y="${H - 8}" text-anchor="middle">${esc(d.label)}</text>` : ""}`;
    }).join("")}
  </svg>`;
  el.classList.add("chart");
  el.innerHTML = svg + `<div class="chart-tip"></div>`;
  const tip = el.querySelector(".chart-tip");
  el.querySelectorAll(".bar").forEach((b) => {
    b.addEventListener("mouseenter", () => {
      const d = data[+b.dataset.i];
      tip.innerHTML = d.tip || `${esc(d.label)}: <b>${opts.money ? num(d.value) + "đ" : num(d.value)}</b>`;
      const r = b.getBoundingClientRect(), pr2 = el.getBoundingClientRect();
      tip.style.left = r.left - pr2.left + r.width / 2 + "px";
      tip.style.top = r.top - pr2.top + "px";
      tip.classList.add("show");
    });
    b.addEventListener("mouseleave", () => tip.classList.remove("show"));
  });
}

/** Thanh ngang xếp hạng. data: [{ label, value, sub }] */
export function hbars(el, data, { money = false, max } = {}) {
  const m = max || Math.max(1, ...data.map((d) => d.value));
  el.innerHTML = data.length ? data.map((d) => `
    <div class="hbar"><span class="ellipsis">${esc(d.label)}</span><b class="tnum">${money ? num(d.value) + "đ" : num(d.value)}${d.sub ? ` <span class="muted xs">${esc(d.sub)}</span>` : ""}</b>
      <div class="track"><div class="fill" style="width:${(d.value / m) * 100}%"></div></div></div>`).join("")
    : `<div class="empty small">Chưa có dữ liệu</div>`;
}

const COLORS = ["#c4622d", "#f2b134", "#3a2418", "#2f8f5b", "#2f6fb5", "#d98a5f", "#a88a73"];
/** Biểu đồ tròn. data: [{ label, value }] */
export function donut(el, data, { money = false } = {}) {
  const total = data.reduce((s, d) => s + d.value, 0);
  let a = -Math.PI / 2;
  const R = 70, r = 44, cx = 80, cy = 80;
  const arcs = total ? data.map((d, i) => {
    const frac = d.value / total;
    const a2 = a + frac * Math.PI * 2;
    const large = frac > .5 ? 1 : 0;
    const p = (ang, rad) => `${cx + rad * Math.cos(ang)} ${cy + rad * Math.sin(ang)}`;
    const path = frac >= .9999
      ? `<circle cx="${cx}" cy="${cy}" r="${(R + r) / 2}" fill="none" stroke="${COLORS[i % COLORS.length]}" stroke-width="${R - r}"/>`
      : `<path d="M${p(a, R)} A${R} ${R} 0 ${large} 1 ${p(a2, R)} L${p(a2, r)} A${r} ${r} 0 ${large} 0 ${p(a, r)} Z" fill="${COLORS[i % COLORS.length]}"/>`;
    a = a2;
    return path;
  }).join("") : `<circle cx="${cx}" cy="${cy}" r="${(R + r) / 2}" fill="none" stroke="#f0e5da" stroke-width="${R - r}"/>`;
  el.innerHTML = `<div class="row gap-3 wrap"><svg viewBox="0 0 160 160" style="width:150px;flex:none">${arcs}</svg>
    <div class="donut-legend grow">${data.map((d, i) => `<div class="row between"><span><span class="dot" style="background:${COLORS[i % COLORS.length]}"></span>${esc(d.label)}</span>
      <b>${money ? num(d.value) + "đ" : num(d.value)} <span class="muted xs">${total ? Math.round((d.value / total) * 100) : 0}%</span></b></div>`).join("")}</div></div>`;
}
