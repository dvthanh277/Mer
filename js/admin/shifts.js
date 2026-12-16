import { esc, money, num, fmtDateTime, fmtTime, openModal, downloadCSV, toInputDate } from "../utils.js";
import { db, ref, query, orderByChild, limitToLast, onValue } from "../firebase.js";
import { ordersOfShift, summarizeShift } from "../db.js";
import { toList } from "../utils.js";

export const title = "Ca làm việc";

export async function render(view, ctx) {
  view.innerHTML = `
    <div class="toolbar"><p class="muted small grow">Lịch sử mở / đóng ca và đối soát tiền mặt. Nhân viên mở và đóng ca ở màn hình bán hàng.</p>
      <button class="btn btn-outline" id="exp"><i class='fa-solid fa-download'></i> Xuất Excel</button></div>
    <div class="card"><div class="table-wrap"><table class="table">
      <thead><tr><th>Mở ca</th><th>Đóng ca</th><th>Nhân viên</th><th class="r">Đầu ca</th><th class="r">Doanh thu</th><th class="r">Tiền mặt phải có</th><th class="r">Thực đếm</th><th class="r">Chênh lệch</th></tr></thead>
      <tbody id="rows"><tr><td colspan="8"><div class="skeleton" style="height:60px"></div></td></tr></tbody></table></div></div>`;
  let shifts = [];
  const unsub = onValue(query(ref(db, "shifts"), orderByChild("openedAt"), limitToLast(120)), (snap) => {
    shifts = toList(snap.val()).sort((a, b) => b.openedAt - a.openedAt);
    view.querySelector("#rows").innerHTML = shifts.length ? shifts.map((s) => {
      const sum = s.summary;
      return `<tr class="clickable" data-id="${esc(s.id)}">
        <td class="nowrap">${fmtDateTime(s.openedAt)}</td>
        <td class="nowrap">${s.closedAt ? fmtDateTime(s.closedAt) : `<span class="badge badge-ok">Đang mở</span>`}</td>
        <td class="small">${esc(s.openedBy?.name || "")}${s.closedBy && s.closedBy.uid !== s.openedBy?.uid ? " → " + esc(s.closedBy.name) : ""}</td>
        <td class="r">${money(s.openingCash)}</td>
        <td class="r b">${sum ? money(sum.revenue) : "—"}</td>
        <td class="r">${sum ? money(sum.expectedCash) : "—"}</td>
        <td class="r">${s.countedCash !== undefined ? money(s.countedCash) : "—"}</td>
        <td class="r b ${s.diff < 0 ? "text-danger" : s.diff > 0 ? "text-warn" : "text-ok"}">${s.diff !== undefined ? (s.diff > 0 ? "+" : "") + money(s.diff) : "—"}</td></tr>`;
    }).join("") : `<tr><td colspan="8"><div class="empty"><div class="em-ic"><i class='fa-solid fa-clock'></i></div>Chưa có ca nào</div></td></tr>`;
  });
  view.querySelector("#rows").onclick = async (e) => {
    const tr = e.target.closest("[data-id]");
    if (!tr) return;
    const s = shifts.find((x) => x.id === tr.dataset.id);
    const orders = await ordersOfShift(s.id);
    const sum = s.summary || summarizeShift(s, orders);
    openModal(`
      <div class="kpis mb-3">
        <div class="kpi-s"><div class="v">${sum.orders}</div><div class="l">Đơn</div></div>
        <div class="kpi-s"><div class="v">${num(sum.items)}</div><div class="l">Món</div></div>
        <div class="kpi-s"><div class="v">${money(sum.revenue)}</div><div class="l">Doanh thu</div></div>
      </div>
      <div class="sum-row"><span>Mở ca</span><b>${fmtDateTime(s.openedAt)} · ${esc(s.openedBy?.name || "")}</b></div>
      <div class="sum-row"><span>Đóng ca</span><b>${s.closedAt ? fmtDateTime(s.closedAt) + " · " + esc(s.closedBy?.name || "") : "Đang mở"}</b></div>
      <hr class="divider">
      <div class="sum-row"><span>Tiền đầu ca</span><b>${money(s.openingCash)}</b></div>
      <div class="sum-row"><span>Thu tiền mặt</span><b>${money(sum.cashSales)}</b></div>
      <div class="sum-row"><span>Chuyển khoản</span><b>${money(sum.transferSales)}</b></div>
      <div class="sum-row"><span>Giảm giá</span><b>${money(sum.discount)}</b></div>
      <div class="sum-row"><span>Đơn huỷ</span><b>${sum.cancelled}</b></div>
      <div class="sum-row total"><span>Tiền mặt phải có</span><span>${money(sum.expectedCash)}</span></div>
      ${s.countedCash !== undefined ? `<div class="sum-row"><span>Thực đếm</span><b>${money(s.countedCash)}</b></div><div class="sum-row"><span>Chênh lệch</span><b class="${s.diff < 0 ? "text-danger" : ""}">${money(s.diff)}</b></div>` : ""}
      ${s.note ? `<div class="warn-box mt-2"><i class='fa-solid fa-note-sticky'></i> ${esc(s.note)}</div>` : ""}`, { title: `Ca ${fmtTime(s.openedAt)} ${fmtDateTime(s.openedAt).split(" ")[1]}`, size: "sm" });
  };
  view.querySelector("#exp").onclick = () => downloadCSV(`ca-lam-viec_${toInputDate(Date.now())}.csv`, [
    ["Mở ca", "Người mở", "Đóng ca", "Người đóng", "Đầu ca", "Số đơn", "Doanh thu", "Tiền mặt", "Chuyển khoản", "Tiền mặt phải có", "Thực đếm", "Chênh lệch", "Ghi chú"],
    ...shifts.map((s) => [fmtDateTime(s.openedAt), s.openedBy?.name || "", s.closedAt ? fmtDateTime(s.closedAt) : "", s.closedBy?.name || "", s.openingCash || 0,
      s.summary?.orders ?? "", s.summary?.revenue ?? "", s.summary?.cashSales ?? "", s.summary?.transferSales ?? "", s.summary?.expectedCash ?? "", s.countedCash ?? "", s.diff ?? "", s.note || ""]),
  ]);
  return unsub;
}
