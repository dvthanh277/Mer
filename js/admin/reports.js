import { esc, money, num, startOfDay, endOfDay, addDays, fmtDate, toInputDate, fromInputDate, WEEKDAYS, downloadCSV } from "../utils.js";
import { queryOrders } from "../db.js";
import { barChart, hbars, donut } from "../charts.js";
import { summarize, byDay, byHour, topProducts, byCategory, byPayment, toppingStats, deltaHTML, hourLabel } from "./stats.js";
import { exportOrders } from "./orders.js";

export const title = "Báo cáo";

const PRESETS = {
  today: () => [startOfDay(), endOfDay()],
  yesterday: () => [startOfDay(addDays(Date.now(), -1)), endOfDay(addDays(Date.now(), -1))],
  d7: () => [startOfDay(addDays(Date.now(), -6)), endOfDay()],
  d30: () => [startOfDay(addDays(Date.now(), -29)), endOfDay()],
  month: () => { const d = new Date(); return [new Date(d.getFullYear(), d.getMonth(), 1).getTime(), endOfDay()]; },
  lastMonth: () => { const d = new Date(); return [new Date(d.getFullYear(), d.getMonth() - 1, 1).getTime(), new Date(d.getFullYear(), d.getMonth(), 0, 23, 59, 59, 999).getTime()]; },
  year: () => [new Date(new Date().getFullYear(), 0, 1).getTime(), endOfDay()],
};

export async function render(view, ctx) {
  let [from, to] = PRESETS.d7();
  view.innerHTML = `
    <div class="toolbar">
      <div class="chips" id="presets">
        ${[["today", "Hôm nay"], ["yesterday", "Hôm qua"], ["d7", "7 ngày"], ["d30", "30 ngày"], ["month", "Tháng này"], ["lastMonth", "Tháng trước"], ["year", "Năm nay"]]
          .map(([k, v]) => `<button class="chip ${k === "d7" ? "active" : ""}" data-p="${k}">${v}</button>`).join("")}
      </div>
      <input class="input" type="date" id="from"><span class="muted">→</span><input class="input" type="date" id="to">
      <span class="grow"></span>
      <button class="btn btn-outline" id="exp"><i class='fa-solid fa-download'></i> Xuất Excel</button>
    </div>
    <div id="body"></div>`;
  const $ = (s) => view.querySelector(s);
  let orders = [];

  const load = async () => {
    $("#from").value = toInputDate(from); $("#to").value = toInputDate(to);
    $("#body").innerHTML = `<div class="skeleton" style="height:300px"></div>`;
    const len = to - from + 1;
    const [cur, prev] = await Promise.all([queryOrders(from, to), queryOrders(from - len, from - 1)]);
    orders = cur;
    const s = summarize(cur), p = summarize(prev);
    const multiDay = to - from > 86400000;
    $("#body").innerHTML = `
      <div class="kpi-grid">
        <div class="kpi"><div class="l">Doanh thu</div><div class="v">${money(s.revenue)}</div>${deltaHTML(s.revenue, p.revenue, "so với kỳ trước")}</div>
        <div class="kpi"><div class="l">Số đơn</div><div class="v">${num(s.orders)}</div>${deltaHTML(s.orders, p.orders, "so với kỳ trước")}</div>
        <div class="kpi"><div class="l">Số ly / món</div><div class="v">${num(s.items)}</div>${deltaHTML(s.items, p.items, "so với kỳ trước")}</div>
        <div class="kpi"><div class="l">Trung bình / đơn</div><div class="v">${money(s.avg)}</div>${deltaHTML(s.avg, p.avg, "so với kỳ trước")}</div>
        <div class="kpi"><div class="l">Giảm giá đã cho</div><div class="v">${money(s.discount)}</div><div class="d flat">${s.cancelled} đơn huỷ</div></div>
        <div class="kpi"><div class="l">Lợi nhuận gộp ước tính</div><div class="v">${s.hasCost ? money(s.profit) : "—"}</div><div class="d flat">${s.hasCost ? "Doanh thu − giá vốn" : "Nhập giá vốn ở trang Món để tính"}</div></div>
      </div>
      <div class="grid-main">
        <div class="col gap-3">
          <div class="card"><div class="card-head"><h3>${multiDay ? "Doanh thu theo ngày" : "Doanh thu theo giờ"}</h3></div><div id="cMain"></div></div>
          <div class="card"><div class="card-head"><h3>Khung giờ bán chạy</h3><span class="muted small">Tổng số đơn theo giờ</span></div><div id="cHour"></div></div>
          ${multiDay ? `<div class="card"><div class="card-head"><h3>Theo thứ trong tuần</h3><span class="muted small">Doanh thu trung bình</span></div><div id="cWeek"></div></div>` : ""}
          <div class="card"><div class="card-head"><h3>Xếp hạng món</h3><button class="btn btn-sm btn-outline" id="expTop"><i class='fa-solid fa-download'></i> Xuất</button></div>
            <div class="table-wrap"><table class="table"><thead><tr><th>#</th><th>Món</th><th class="r">Số lượng</th><th class="r">Doanh thu</th><th class="r">Tỷ trọng</th></tr></thead><tbody id="topRows"></tbody></table></div></div>
        </div>
        <div class="col gap-3">
          <div class="card"><div class="card-head"><h3>Theo danh mục</h3></div><div id="cCat"></div></div>
          <div class="card"><div class="card-head"><h3>Hình thức thanh toán</h3></div><div id="cPay"></div></div>
          <div class="card"><div class="card-head"><h3>Nguồn đơn</h3></div><div id="cSrc"></div></div>
          <div class="card"><div class="card-head"><h3>Topping được chọn nhiều</h3></div><div id="cTp"></div></div>
        </div>
      </div>`;
    if (multiDay) {
      const days = byDay(cur, from, to);
      barChart($("#cMain"), days.map((d) => ({ label: fmtDate(d.t, false), value: d.revenue, tip: `${WEEKDAYS[new Date(d.t).getDay()]} ${fmtDate(d.t)}: <b>${num(d.revenue)}đ</b> · ${d.orders} đơn` })), { money: true });
      const wk = Array.from({ length: 7 }, (_, i) => ({ sum: 0, n: 0, i }));
      days.forEach((d) => { const w = wk[new Date(d.t).getDay()]; w.sum += d.revenue; w.n++; });
      const order = [1, 2, 3, 4, 5, 6, 0];
      barChart($("#cWeek"), order.map((i) => ({ label: WEEKDAYS[i], value: wk[i].n ? wk[i].sum / wk[i].n : 0 })), { money: true, height: 180 });
    } else {
      const hrs = byHour(cur).filter((h) => (h.hour >= 6 && h.hour <= 22) || h.orders);
      barChart($("#cMain"), hrs.map((h) => ({ label: hourLabel(h.hour), value: h.revenue, tip: `${hourLabel(h.hour)}: <b>${num(h.revenue)}đ</b> · ${h.orders} đơn` })), { money: true, labelEvery: 2 });
    }
    const hrs = byHour(cur).filter((h) => (h.hour >= 6 && h.hour <= 22) || h.orders);
    barChart($("#cHour"), hrs.map((h) => ({ label: hourLabel(h.hour), value: h.orders, alt: true, tip: `${hourLabel(h.hour)}: <b>${h.orders} đơn</b>` })), { height: 170, labelEvery: 2 });
    const tops = topProducts(cur, ctx.catalog);
    const totalRev = tops.reduce((a, b) => a + b.revenue, 0);
    $("#topRows").innerHTML = tops.length ? tops.map((t, i) => `<tr><td class="muted">${i + 1}</td><td class="b">${esc(t.name)}</td><td class="r">${num(t.qty)}</td><td class="r">${money(t.revenue)}</td><td class="r muted">${totalRev ? Math.round((t.revenue / totalRev) * 100) : 0}%</td></tr>`).join("")
      : `<tr><td colspan="5"><div class="empty">Chưa có dữ liệu</div></td></tr>`;
    $("#expTop").onclick = () => downloadCSV(`xep-hang-mon_${toInputDate(from)}_${toInputDate(to)}.csv`, [["Hạng", "Món", "Số lượng", "Doanh thu"], ...tops.map((t, i) => [i + 1, t.name, t.qty, t.revenue])]);
    donut($("#cCat"), byCategory(cur, ctx.catalog), { money: true });
    donut($("#cPay"), byPayment(cur), { money: true });
    donut($("#cSrc"), [{ label: "Tại quầy", value: s.orders - s.online }, { label: "Online", value: s.online }]);
    hbars($("#cTp"), toppingStats(cur).slice(0, 8));
  };

  $("#presets").onclick = (e) => {
    const b = e.target.closest("[data-p]");
    if (!b) return;
    view.querySelectorAll("#presets .chip").forEach((c) => c.classList.toggle("active", c === b));
    [from, to] = PRESETS[b.dataset.p]();
    load();
  };
  const onDate = () => {
    from = startOfDay(fromInputDate($("#from").value)); to = endOfDay(fromInputDate($("#to").value));
    if (from > to) [from, to] = [startOfDay(to), endOfDay(from)];
    view.querySelectorAll("#presets .chip").forEach((c) => c.classList.remove("active"));
    load();
  };
  $("#from").onchange = onDate; $("#to").onchange = onDate;
  $("#exp").onclick = () => exportOrders(orders, from, to, ctx);
  await load();
}
