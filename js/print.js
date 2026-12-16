// In hoá đơn (bill) và tem dán ly — in qua iframe ẩn, không mở cửa sổ mới
import { esc, num, fmtTime, fmtDate, orderCode, normalize } from "./utils.js";
import { lineOptions, unitPrice } from "./cart.js";

/** Link ảnh VietQR (chuyển khoản nhanh qua mọi app ngân hàng) */
export function vietQR(bank, amount, info, template = "compact2") {
  if (!bank?.bin || !bank?.accountNo) return "";
  const q = new URLSearchParams();
  if (amount) q.set("amount", Math.round(amount));
  if (info) q.set("addInfo", info);
  if (bank.accountName) q.set("accountName", bank.accountName);
  return `https://img.vietqr.io/image/${encodeURIComponent(bank.bin)}-${encodeURIComponent(bank.accountNo)}-${template}.png?${q}`;
}
export const transferNote = (order, settings) =>
  `${normalize(settings.shopName || "MER").replace(/[^a-z0-9]/g, "").slice(0, 12).toUpperCase() || "MER"} ${orderCode(order).replace("#", "DH")}`;

const PAY = { cash: "Tiền mặt", transfer: "Chuyển khoản" };

function printHTML(body, { widthPx = 300 } = {}) {
  return new Promise((resolve) => {
    const base = new URL(".", location.href).href;
    const iframe = document.createElement("iframe");
    iframe.setAttribute("aria-hidden", "true");
    iframe.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
    document.body.appendChild(iframe);
    const doc = iframe.contentDocument;
    doc.open();
    doc.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><base href="${base}">
      <title>In</title><link rel="stylesheet" href="css/print.css">
      <style>body{width:${widthPx}px}</style></head><body>${body}</body></html>`);
    doc.close();
    const go = () => {
      const imgs = [...doc.images];
      Promise.all(imgs.map((im) => im.complete ? 0 : new Promise((r) => { im.onload = im.onerror = r; setTimeout(r, 3000); })))
        .then(() => {
          setTimeout(() => {
            iframe.contentWindow.focus();
            iframe.contentWindow.print();
            setTimeout(() => iframe.remove(), 60000);
            resolve();
          }, 150);
        });
    };
    if (doc.readyState === "complete") go(); else iframe.onload = go;
  });
}

/**
 * In hoá đơn.
 * order: đơn (đã lưu hoặc tạm tính). opts: { draft: true } để in "TẠM TÍNH"
 */
export function printBill(order, settings, opts = {}) {
  const s = settings;
  const width = s.print?.billWidth === 58 ? 210 : 300;
  const t = order.createdAt || Date.now();
  const rows = (order.items || []).map((l) => {
    const opt = lineOptions(l);
    return `<tr>
      <td><b>${esc(l.name)}</b>${opt ? `<span class="opt">${esc(opt)}</span>` : ""}
        ${(l.toppings || []).map((tp) => `<span class="opt">+ ${esc(tp.name)}${tp.qty > 1 ? " x" + tp.qty : ""}</span>`).join("")}
        ${l.note ? `<span class="opt">* ${esc(l.note)}</span>` : ""}</td>
      <td class="r">${num(unitPrice(l))}<span class="q">x${l.qty}</span></td>
      <td class="r">${num(unitPrice(l) * l.qty)}</td></tr>`;
  }).join("");
  const d = order.discounts || {};
  const extra = [
    d.promo?.amount ? [`KM: ${d.promo.name}`, -d.promo.amount] : null,
    d.manual?.amount ? [`Giảm giá${d.manual.type === "percent" ? ` (${d.manual.value}%)` : ""}`, -d.manual.amount] : null,
    d.points?.amount ? [`Dùng ${d.points.points} điểm`, -d.points.amount] : null,
    order.shippingFee ? ["Phí giao hàng", order.shippingFee] : null,
  ].filter(Boolean);
  const pay = order.payment || {};
  const qr = s.print?.qrOnBill !== false && (opts.draft || pay.method === "transfer") && !pay.paid
    ? vietQR(s.bank, order.total, transferNote(order, s), "qr_only") : "";
  const body = `
  <div id="printBill">
    <div class="logo-bill"><img src="assets/img/logo-bill.png" alt=""></div>
    <p class="c b">${esc(s.address)}</p>
    ${s.addressNote ? `<p class="c">(${esc(s.addressNote)})</p>` : ""}
    <p class="c phone">ĐT: ${esc(s.phone)}</p>
    <p class="title">${opts.draft ? "PHIẾU TẠM TÍNH" : esc(s.billTitle || "PHIẾU THANH TOÁN")}</p>
    <p class="c meta">${order.number ? `<b>Đơn ${orderCode(order)}</b> · ` : ""}${fmtTime(t)} ${fmtDate(t)}
      ${order.createdBy?.name ? `<br>Thu ngân: ${esc(order.createdBy.name)}` : ""}</p>
    ${order.customer?.name || order.customer?.phone ? `<p class="c meta">KH: ${esc(order.customer.name || "")} ${esc(order.customer.phone || "")}</p>` : ""}
    ${order.customer?.address ? `<p class="c meta">Giao: ${esc(order.customer.address)}</p>` : ""}
    <table class="items"><tbody>${rows}</tbody></table>
    <table class="sum">
      ${extra.length ? `<tr><td>Tạm tính</td><td class="r">${num(order.subtotal)}</td></tr>` : ""}
      ${extra.map(([k, v]) => `<tr><td>${esc(k)}</td><td class="r">${v < 0 ? "-" : ""}${num(Math.abs(v))}</td></tr>`).join("")}
      <tr class="total"><td>TỔNG CỘNG</td><td class="r">${num(order.total)}đ</td></tr>
      ${!opts.draft && pay.method ? `<tr><td>${PAY[pay.method] || pay.method}</td><td class="r">${pay.received ? num(pay.received) : ""}</td></tr>` : ""}
      ${!opts.draft && pay.change ? `<tr><td>Tiền thối</td><td class="r">${num(pay.change)}</td></tr>` : ""}
    </table>
    ${qr ? `<div class="qr"><img src="${qr}" alt=""><p>Quét mã để chuyển khoản<br><b>${esc(s.bank.accountName || "")}</b></p></div>` : ""}
    ${order.note ? `<p class="c meta">Ghi chú: ${esc(order.note)}</p>` : ""}
    <p class="thank">${esc(s.billFooter || "")}</p>
  </div>`;
  return printHTML(body, { widthPx: width });
}

/**
 * In tem dán ly: mỗi ly một tem. categories: để bỏ qua danh mục không in tem (vd. bánh)
 */
export function printLabels(order, settings, categories = []) {
  const noLabel = new Set(categories.filter((c) => c.printLabel === false).map((c) => c.id));
  const items = (order.items || []).filter((l) => !noLabel.has(l.categoryId));
  const cups = [];
  items.forEach((l) => { for (let i = 0; i < l.qty; i++) cups.push(l); });
  if (!cups.length) return Promise.resolve(false);
  const t = order.createdAt || Date.now();
  const layout = settings.print?.labelLayout === "1col" ? "one" : "two";
  const body = `<div id="printContent" class="${layout}">` + cups.map((l, i) => `
    <div class="print-item">
      <p class="print-shop">${esc(settings.labelShopName || settings.shopName)}<span class="print-time">${order.number ? orderCode(order) + " · " : ""}${fmtTime(t)} ${fmtDate(t, false)}</span></p>
      <p class="print-title">${esc(l.name)}${l.size && l.showSize !== false ? ` (${esc(l.size)})` : ""}</p>
      <p class="print-opt">${esc([l.sugar && l.sugar + (/%$/.test(l.sugar) ? " đường" : ""), l.ice].filter(Boolean).join(" · "))}</p>
      <p class="print-topping">${(l.toppings || []).map((tp) => `<span>+${esc(tp.name)}${tp.qty > 1 ? " x" + tp.qty : ""}</span>`).join("")}${l.note ? `<span>* ${esc(l.note)}</span>` : ""}</p>
      <p class="print-price"><span class="cup">${i + 1}/${cups.length}</span>${num(unitPrice(l))}đ</p>
    </div>`).join("") + `</div>`;
  return printHTML(body, { widthPx: 272 }).then(() => true);
}
