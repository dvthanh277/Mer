// Logic giỏ hàng, tính tiền và khuyến mãi — dùng chung cho POS và trang khách
import { toNumber, hm } from "./utils.js";

/** Tạo một dòng món trong giỏ */
export function makeLine(product, sizeName, { toppings = [], sugar = "", ice = "", note = "", qty = 1 } = {}) {
  const size = (product.sizes || []).find((s) => s.name === sizeName) || (product.sizes || [])[0] || { name: "", price: 0 };
  const line = {
    productId: product.id,
    name: product.name,
    categoryId: product.categoryId || "",
    size: size.name || "",
    showSize: (product.sizes || []).length > 1 || !!product.showSize,
    price: toNumber(size.price),
    cost: toNumber(size.cost),
    qty: Math.max(1, qty | 0),
    toppings: toppings
      .filter((t) => t.qty > 0)
      .map((t) => ({ id: t.id, name: t.name, price: toNumber(t.price), cost: toNumber(t.cost), qty: t.qty | 0 })),
    sugar: sugar || "",
    ice: ice || "",
    note: (note || "").trim(),
  };
  line.key = lineKey(line);
  line.lineTotal = lineTotal(line);
  return line;
}

export const lineKey = (l) =>
  [l.productId, l.size, (l.toppings || []).map((t) => t.id + "x" + t.qty).sort().join("."), l.sugar, l.ice, l.note].join("|");

/** Đơn giá 1 ly (gồm topping) */
export const unitPrice = (l) =>
  toNumber(l.price) + (l.toppings || []).reduce((s, t) => s + toNumber(t.price) * (t.qty || 0), 0);
export const unitCost = (l) =>
  toNumber(l.cost) + (l.toppings || []).reduce((s, t) => s + toNumber(t.cost) * (t.qty || 0), 0);
export const lineTotal = (l) => unitPrice(l) * (l.qty || 0);

/** Thêm dòng vào giỏ (gộp nếu trùng món + tuỳ chọn) */
export function addLine(lines, line) {
  const i = lines.findIndex((l) => l.key === line.key);
  if (i >= 0) {
    lines[i].qty += line.qty;
    lines[i].lineTotal = lineTotal(lines[i]);
  } else lines.push(line);
  return lines;
}

/** Mô tả tuỳ chọn của một dòng: "Size L · 70% đường · Ít đá" */
export function lineOptions(l, { withSize = true } = {}) {
  const parts = [];
  if (withSize && l.size && l.showSize !== false) parts.push("Size " + l.size);
  if (l.sugar) parts.push(l.sugar + (/%$/.test(l.sugar) ? " đường" : ""));
  if (l.ice) parts.push(l.ice);
  return parts.join(" · ");
}

// ---------------- Khuyến mãi ----------------
/**
 * promo: { name, type:'percent'|'amount', value, maxDiscount, minSubtotal, code, auto,
 *          days:[0..6], timeFrom:'HH:MM', timeTo:'HH:MM', dateFrom, dateTo (ms), active,
 *          channels:{pos:bool, online:bool} }
 * Trả về { ok, reason }
 */
export function checkPromo(promo, { subtotal = 0, now = Date.now(), channel = "pos" } = {}) {
  if (!promo || promo.active === false) return { ok: false, reason: "Khuyến mãi không còn hiệu lực" };
  const ch = promo.channels || { pos: true, online: true };
  if (!ch[channel]) return { ok: false, reason: channel === "online" ? "Chỉ áp dụng tại quán" : "Chỉ áp dụng khi đặt online" };
  if (promo.dateFrom && now < promo.dateFrom) return { ok: false, reason: "Chưa tới thời gian khuyến mãi" };
  if (promo.dateTo && now > promo.dateTo) return { ok: false, reason: "Khuyến mãi đã hết hạn" };
  const d = new Date(now);
  if (Array.isArray(promo.days) && promo.days.length && !promo.days.includes(d.getDay()))
    return { ok: false, reason: "Không áp dụng hôm nay" };
  if (promo.timeFrom && promo.timeTo) {
    const m = d.getHours() * 60 + d.getMinutes();
    const a = hm(promo.timeFrom), b = hm(promo.timeTo);
    const inRange = a <= b ? m >= a && m <= b : m >= a || m <= b;
    if (!inRange) return { ok: false, reason: `Chỉ áp dụng ${promo.timeFrom}–${promo.timeTo}` };
  }
  if (toNumber(promo.minSubtotal) > subtotal)
    return { ok: false, reason: `Đơn tối thiểu ${new Intl.NumberFormat("vi-VN").format(promo.minSubtotal)}đ` };
  return { ok: true };
}

export function promoAmount(promo, subtotal) {
  if (!promo) return 0;
  let v = promo.type === "percent" ? (subtotal * toNumber(promo.value)) / 100 : toNumber(promo.value);
  if (promo.type === "percent" && toNumber(promo.maxDiscount) > 0) v = Math.min(v, toNumber(promo.maxDiscount));
  return Math.round(Math.min(v, subtotal));
}

/** Khuyến mãi tự động có lợi nhất cho khách */
export function bestAutoPromo(promos, ctx) {
  let best = null, bestAmt = 0;
  for (const p of promos || []) {
    if (!p.auto || p.code) continue;
    if (!checkPromo(p, ctx).ok) continue;
    const a = promoAmount(p, ctx.subtotal);
    if (a > bestAmt) { best = p; bestAmt = a; }
  }
  return best;
}

/**
 * Tính tổng đơn.
 * opts: { promo, manual:{type:'percent'|'amount', value}, points, pointValue, shippingFee }
 */
export function computeTotals(lines, opts = {}) {
  const subtotal = (lines || []).reduce((s, l) => s + lineTotal(l), 0);
  const itemCount = (lines || []).reduce((s, l) => s + (l.qty || 0), 0);
  const promoDiscount = promoAmount(opts.promo, subtotal);
  let manualDiscount = 0;
  if (opts.manual && toNumber(opts.manual.value) > 0) {
    const base = subtotal - promoDiscount;
    manualDiscount = opts.manual.type === "percent"
      ? Math.round((base * Math.min(100, toNumber(opts.manual.value))) / 100)
      : Math.min(base, toNumber(opts.manual.value));
  }
  const afterDiscount = subtotal - promoDiscount - manualDiscount;
  const pointsDiscount = Math.min(afterDiscount, toNumber(opts.points) * toNumber(opts.pointValue));
  const shippingFee = toNumber(opts.shippingFee);
  const discount = promoDiscount + manualDiscount + pointsDiscount;
  const total = Math.max(0, subtotal - discount) + shippingFee;
  return { subtotal, itemCount, promoDiscount, manualDiscount, pointsDiscount, discount, shippingFee, total };
}

/** Tính lại giá đơn theo menu hiện tại — để phát hiện đơn online bị sửa giá */
export function verifyOrderPrices(order, products, toppings) {
  const issues = [];
  for (const l of order.items || []) {
    const p = products.find((x) => x.id === l.productId);
    if (!p) { issues.push(`${l.name}: món không còn trong menu`); continue; }
    const s = (p.sizes || []).find((x) => x.name === l.size);
    if (!s || toNumber(s.price) !== toNumber(l.price)) issues.push(`${l.name}: giá size ${l.size} không khớp menu`);
    for (const t of l.toppings || []) {
      const tp = toppings.find((x) => x.id === t.id);
      if (!tp || toNumber(tp.price) !== toNumber(t.price)) issues.push(`${l.name}: topping ${t.name} sai giá`);
    }
  }
  const sum = (order.items || []).reduce((s, l) => s + lineTotal(l), 0);
  if (sum !== toNumber(order.subtotal)) issues.push("Tạm tính không khớp tổng các món");
  return issues;
}

/** Điểm tích luỹ được từ một đơn */
export const pointsEarned = (total, loyalty) =>
  loyalty?.enabled && toNumber(loyalty.earnPer) > 0 ? Math.floor(toNumber(total) / toNumber(loyalty.earnPer)) : 0;
