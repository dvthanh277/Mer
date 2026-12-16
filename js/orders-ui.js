// Thành phần giao diện đơn hàng dùng chung (POS & quản lý)
import { esc, money, num, fmtDateTime, orderCode, openModal, promptDialog, toast, busy } from "./utils.js";
import { lineOptions, unitPrice, verifyOrderPrices } from "./cart.js";
import { cancelOrder } from "./db.js";
import { printBill, printLabels } from "./print.js";

export const STATUS = {
  pending: { label: "Chờ xác nhận", cls: "badge-danger" },
  confirmed: { label: "Đang pha chế", cls: "badge-warn" },
  ready: { label: "Chờ lấy / giao", cls: "badge-info" },
  completed: { label: "Hoàn tất", cls: "badge-ok" },
  cancelled: { label: "Đã huỷ", cls: "badge-muted" },
};
export const PAY_LABEL = { cash: "Tiền mặt", transfer: "Chuyển khoản" };
export const TYPE_LABEL = { pos: "Tại quầy", pickup: "Tự đến lấy", delivery: "Giao hàng" };
export const CANCEL_REASONS = ["Khách đổi ý", "Nhập sai món", "Hết nguyên liệu", "Khách không đến lấy", "Đơn trùng / thử", "Khác"];

export const statusBadge = (s) => `<span class="badge ${STATUS[s]?.cls || ""}">${STATUS[s]?.label || s}</span>`;
export const sourceBadge = (o) => o.source === "online"
  ? `<span class="badge badge-info">Online · ${TYPE_LABEL[o.type] || ""}</span>`
  : `<span class="badge badge-muted">Tại quầy</span>`;

export function itemsHTML(items, { compact = false } = {}) {
  return (items || []).map((l) => {
    const opt = lineOptions(l);
    return `<div class="oi-row">
      <div class="grow"><b>${l.qty} × ${esc(l.name)}</b>
        ${opt ? `<div class="muted xs">${esc(opt)}</div>` : ""}
        ${(l.toppings || []).length ? `<div class="xs text-brand">+ ${l.toppings.map((t) => esc(t.name) + (t.qty > 1 ? " x" + t.qty : "")).join(", ")}</div>` : ""}
        ${l.note ? `<div class="xs"><i class='fa-solid fa-note-sticky'></i> ${esc(l.note)}</div>` : ""}</div>
      ${compact ? "" : `<div class="r nowrap">${money(unitPrice(l) * l.qty)}</div>`}
    </div>`;
  }).join("");
}

export function totalsHTML(o) {
  const d = o.discounts || {};
  const rows = [["Tạm tính", money(o.subtotal)]];
  if (d.promo?.amount) rows.push([`Khuyến mãi: ${esc(d.promo.name)}`, "−" + money(d.promo.amount)]);
  if (d.manual?.amount) rows.push([`Giảm giá${d.manual.type === "percent" ? ` ${d.manual.value}%` : ""}`, "−" + money(d.manual.amount)]);
  if (d.points?.amount) rows.push([`Dùng ${num(d.points.points)} điểm`, "−" + money(d.points.amount)]);
  if (o.shippingFee) rows.push(["Phí giao hàng", money(o.shippingFee)]);
  return `<div class="ot">${rows.map(([k, v]) => `<div class="sum-row"><span>${k}</span><span>${v}</span></div>`).join("")}
    <div class="sum-row total"><span>Tổng cộng</span><span>${money(o.total)}</span></div></div>`;
}

/**
 * Mở chi tiết đơn. ctx: { catalog, user, onChanged }
 */
export function openOrderDetail(order, ctx) {
  const o = order;
  const s = ctx.catalog.settings;
  const issues = o.source === "online" ? verifyOrderPrices(o, ctx.catalog.products, ctx.catalog.toppings) : [];
  const body = `
    <div class="row between wrap mb-2">${statusBadge(o.status)} ${sourceBadge(o)}</div>
    <div class="grid-2 small">
      <div><span class="muted">Thời gian:</span> ${fmtDateTime(o.createdAt)}</div>
      <div><span class="muted">Thanh toán:</span> ${PAY_LABEL[o.payment?.method] || "—"} ${o.payment?.paid ? "<i class='fa-solid fa-check'></i>" : "(chưa thu)"}</div>
      ${o.createdBy?.name ? `<div><span class="muted">Thu ngân:</span> ${esc(o.createdBy.name)}</div>` : ""}
      ${o.completedBy?.name ? `<div><span class="muted">Hoàn tất bởi:</span> ${esc(o.completedBy.name)}</div>` : ""}
      ${o.payment?.received ? `<div><span class="muted">Khách đưa:</span> ${money(o.payment.received)} · thối ${money(o.payment.change || 0)}</div>` : ""}
      ${o.legacyId ? `<div><span class="muted">Mã cũ:</span> ${esc(o.legacyId)}</div>` : ""}
    </div>
    ${o.customer?.phone || o.customer?.name ? `<div class="card-lite mt-2 small">
      <b>${esc(o.customer.name || "Khách")}</b> · <a href="tel:${esc(o.customer.phone)}">${esc(o.customer.phone || "")}</a>
      ${o.customer.address ? `<div><i class='fa-solid fa-location-dot'></i> ${esc(o.customer.address)}</div>` : ""}</div>` : ""}
    ${o.note ? `<div class="warn-box mt-2"><i class='fa-solid fa-note-sticky'></i> ${esc(o.note)}</div>` : ""}
    ${issues.length ? `<div class="warn-box mt-2"><i class='fa-solid fa-triangle-exclamation'></i> Giá trong đơn khác menu hiện tại:<br>${issues.map(esc).join("<br>")}</div>` : ""}
    <div class="oi-list mt-3">${itemsHTML(o.items)}</div>
    <hr class="divider">
    ${totalsHTML(o)}
    ${o.status === "cancelled" ? `<div class="warn-box mt-3">Đã huỷ lúc ${fmtDateTime(o.cancel?.at)}${o.cancel?.by?.name ? " bởi " + esc(o.cancel.by.name) : ""}<br>Lý do: <b>${esc(o.cancel?.reason || "—")}</b></div>` : ""}`;
  const m = openModal(body, {
    title: `Đơn ${orderCode(o)}`, size: "md",
    footer: `${o.status !== "cancelled" && ctx.user ? `<button class="btn btn-ghost text-danger" data-act="cancel">Huỷ đơn</button>` : ""}
      <span class="grow"></span>
      <button class="btn btn-outline" data-act="labels"><i class='fa-solid fa-tag'></i> In tem</button>
      <button class="btn btn-primary" data-act="bill"><i class='fa-solid fa-print'></i> In bill</button>`,
  });
  m.el.querySelector('[data-act="bill"]').onclick = () => printBill(o, s);
  m.el.querySelector('[data-act="labels"]').onclick = () => printLabels(o, s, ctx.catalog.categories).then((ok) => ok === false && toast("Đơn không có món cần in tem", "info"));
  m.el.querySelector('[data-act="cancel"]')?.addEventListener("click", async (e) => {
    const ok = await askCancel(o, ctx);
    if (ok) { m.close(); ctx.onChanged?.(); }
  });
  return m;
}

/** Hỏi lý do và huỷ đơn. Trả về true nếu đã huỷ */
export async function askCancel(o, ctx) {
  const reason = await promptDialog({
    title: `Huỷ đơn ${orderCode(o)}?`,
    label: o.status === "completed" ? "Đơn đã thanh toán — doanh thu, số đã bán và điểm sẽ được trừ lại. Lý do huỷ:" : "Lý do huỷ:",
    options: CANCEL_REASONS, value: CANCEL_REASONS[0], okText: "Huỷ đơn",
  });
  if (reason === null) return false;
  try {
    await cancelOrder(o, reason, ctx.user, ctx.catalog.settings);
    toast(`Đã huỷ đơn ${orderCode(o)}`, "success");
    return true;
  } catch (e) {
    toast("Không huỷ được: " + e.message, "error");
    return false;
  }
}
