import { esc, money, num, startOfDay, endOfDay, addDays, fmtDate, fmtTime, orderCode, timeAgo, WEEKDAYS } from "../utils.js";
import { watchOrders, queryOrders, watchCurrentShift } from "../db.js";
import { barChart, hbars } from "../charts.js";
import { summarize, byDay, topProducts, deltaHTML, byHour, hourLabel } from "./stats.js";
import { statusBadge, openOrderDetail } from "../orders-ui.js";

export const title = "Tổng quan";

export async function render(view, ctx) {
  view.innerHTML = `
    <div class="kpi-grid" id="kpis"></div>
    <div class="grid-main">
      <div class="col gap-3">
        <div class="card"><div class="card-head"><h3>Doanh thu 30 ngày</h3><a href="#reports" class="small">Xem báo cáo <i class='fa-solid fa-arrow-right'></i></a></div><div id="c30"></div></div>
        <div class="card"><div class="card-head"><h3>Hôm nay theo giờ</h3></div><div id="cHour"></div></div>
      </div>
      <div class="col gap-3">
        <div class="card" id="shiftCard"></div>
        <div class="card"><div class="card-head"><h3>Bán chạy hôm nay</h3></div><div id="top"></div></div>
        <div class="card"><div class="card-head"><h3>Đơn gần đây</h3><a href="#orders" class="small">Tất cả <i class='fa-solid fa-arrow-right'></i></a></div><div id="recent"></div></div>
      </div>
    </div>`;

  const today0 = startOfDay();
  const y0 = addDays(today0, -1);
  // Hôm qua cùng thời điểm để so sánh công bằng
  const nowOffset = Date.now() - today0;
  const yesterday = await queryOrders(y0, y0 + nowOffset).catch(() => []);
  const d30 = await queryOrders(addDays(today0, -29), today0 - 1).catch(() => []);

  let todayOrders = [];
  const draw = () => {
    const t = summarize(todayOrders.filter((o) => o.createdAt >= today0));
    const y = summarize(yesterday);
    const pendingOnline = todayOrders.filter((o) => o.source === "online" && ["pending", "confirmed", "ready"].includes(o.status)).length;
    view.querySelector("#kpis").innerHTML = `
      <div class="kpi"><span class="ic"><i class='fa-solid fa-sack-dollar'></i></span><div class="l">Doanh thu hôm nay</div><div class="v">${money(t.revenue)}</div>${deltaHTML(t.revenue, y.revenue, "so với giờ này hôm qua")}</div>
      <div class="kpi"><span class="ic"><i class='fa-solid fa-receipt'></i></span><div class="l">Số đơn</div><div class="v">${num(t.orders)}</div>${deltaHTML(t.orders, y.orders, "so với giờ này hôm qua")}</div>
      <div class="kpi"><span class="ic"><i class='fa-solid fa-mug-hot'></i></span><div class="l">Số ly / món</div><div class="v">${num(t.items)}</div>${deltaHTML(t.items, y.items, "so với giờ này hôm qua")}</div>
      <div class="kpi"><span class="ic"><i class='fa-solid fa-motorcycle'></i></span><div class="l">Đơn online đang chờ</div><div class="v ${pendingOnline ? "text-danger" : ""}">${pendingOnline}</div><div class="d flat">${t.online} đơn online đã xong hôm nay</div></div>`;
    const days = byDay([...d30, ...todayOrders.filter((o) => o.createdAt >= today0)], addDays(today0, -29), endOfDay());
    barChart(view.querySelector("#c30"), days.map((d, i) => ({
      label: fmtDate(d.t, false), value: d.revenue, alt: i === days.length - 1,
      tip: `${WEEKDAYS[new Date(d.t).getDay()]} ${fmtDate(d.t, false)}: <b>${num(d.revenue)}đ</b> · ${d.orders} đơn`,
    })), { money: true, labelEvery: 3 });
    const hrs = byHour(todayOrders.filter((o) => o.createdAt >= today0)).filter((h) => (h.hour >= 6 && h.hour <= 22) || h.orders);
    barChart(view.querySelector("#cHour"), hrs.map((h) => ({ label: hourLabel(h.hour), value: h.revenue, tip: `${hourLabel(h.hour)}: <b>${num(h.revenue)}đ</b> · ${h.orders} đơn` })), { money: true, height: 180, labelEvery: 2 });
    hbars(view.querySelector("#top"), topProducts(todayOrders.filter((o) => o.createdAt >= today0), ctx.catalog).slice(0, 6).map((p) => ({ label: p.name, value: p.qty, sub: "ly" })));
    const recent = todayOrders.slice(0, 8);
    view.querySelector("#recent").innerHTML = recent.length ? recent.map((o) => `
      <div class="olist-row ${o.status}" data-id="${esc(o.id)}" style="box-shadow:none;padding:8px 0;border-bottom:1px solid var(--line);border-radius:0">
        <div class="b">${orderCode(o)}</div>
        <div class="grow small"><div class="ellipsis">${(o.items || []).map((l) => l.qty + " " + esc(l.name)).join(", ")}</div><div class="xs muted">${timeAgo(o.createdAt)}</div></div>
        <div class="r"><b class="amt">${money(o.total)}</b><div>${o.status === "completed" ? "" : statusBadge(o.status)}</div></div></div>`).join("")
      : `<div class="empty small">Chưa có đơn nào</div>`;
    view.querySelectorAll("#recent [data-id]").forEach((r) => (r.onclick = () => openOrderDetail(todayOrders.find((o) => o.id === r.dataset.id), { catalog: ctx.catalog, user: ctx.user })));
  };
  const unsubOrders = watchOrders(addDays(today0, -1), (list) => { todayOrders = list; draw(); });

  const unsubShift = watchCurrentShift((s) => {
    view.querySelector("#shiftCard").innerHTML = s
      ? `<div class="card-head"><h3>Ca đang mở</h3><span class="badge badge-ok">Đang bán</span></div>
         <div class="small">Mở lúc <b>${fmtTime(s.openedAt)} ${fmtDate(s.openedAt)}</b> bởi ${esc(s.openedBy?.name || "")}</div>
         <div class="small">Tiền đầu ca: <b>${money(s.openingCash)}</b></div>`
      : `<div class="card-head"><h3>Ca làm việc</h3><span class="badge badge-muted">Chưa mở</span></div><p class="small muted">Nhân viên mở ca ở màn hình bán hàng trước khi bán.</p>`;
  });
  return () => { unsubOrders(); unsubShift(); };
}
