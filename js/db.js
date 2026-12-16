// Tầng dữ liệu: đọc menu, cài đặt, tạo / cập nhật đơn hàng, ca làm việc
import {
  db, ref, get, set, update, push, onValue, query, orderByChild, startAt, endAt, equalTo,
  runTransaction, increment, serverTimestamp,
} from "./firebase.js";
import { toList, byOrder, clean, dayKey, withTimeout, toNumber, normPhone } from "./utils.js";
import { pointsEarned } from "./cart.js";

export const DEFAULT_SETTINGS = {
  shopName: "Tiệm Trà MER",
  slogan: "Trà sữa & trà trái cây pha mới mỗi ngày",
  address: "E39 tổ 3, ấp Phước Thiện, xã Phước Tỉnh",
  addressNote: "Hẻm nhà hàng Minh Phương vào 100m",
  phone: "05634.03465",
  hours: { open: "07:00", close: "22:00" },
  mapUrl: "",
  facebook: "",
  zalo: "",
  billTitle: "PHIẾU THANH TOÁN",
  billFooter: "♥ Cám ơn quý khách và hẹn gặp lại ♥",
  labelShopName: "Tiệm trà Mer",
  print: { billWidth: 80, labelLayout: "2col", qrOnBill: true },
  bank: { bin: "", accountNo: "", accountName: "" },
  online: { enabled: true, pickup: true, delivery: false, deliveryFee: 0, minOrder: 0, cash: true, transfer: true, notice: "" },
  loyalty: { enabled: true, earnPer: 10000, pointValue: 1000 },
  sugarLevels: ["100%", "70%", "50%", "30%", "0%"],
  iceLevels: ["Bình thường", "Ít đá", "Không đá", "Đá riêng"],
};

const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
export function mergeSettings(s) {
  const out = structuredClone(DEFAULT_SETTINGS);
  for (const [k, v] of Object.entries(s || {})) {
    if (isObj(v) && isObj(out[k])) out[k] = { ...out[k], ...v };
    else if (v !== undefined && v !== null) out[k] = v;
  }
  return out;
}

// ---------------- Theo dõi ghi dữ liệu chưa đồng bộ ----------------
let pending = 0;
const pendingListeners = new Set();
export const onPendingChange = (fn) => (pendingListeners.add(fn), () => pendingListeners.delete(fn));
export const pendingWrites = () => pending;
export function track(promise) {
  pending++;
  pendingListeners.forEach((f) => f(pending));
  promise.finally(() => { pending--; pendingListeners.forEach((f) => f(pending)); }).catch(() => {});
  return promise;
}

export function onConnection(cb) {
  return onValue(ref(db, ".info/connected"), (s) => cb(!!s.val()));
}

// ---------------- Menu (catalog) ----------------
const CACHE_KEY = "mer_catalog_v2";
export function cachedCatalog() {
  try { return JSON.parse(localStorage.getItem(CACHE_KEY)) || null; } catch { return null; }
}

/**
 * Lắng nghe menu theo thời gian thực. Gọi cb(catalog) mỗi khi có thay đổi.
 * catalog = { settings, categories, products, toppings, promotions, stats, images }
 * opts.promotions: 'staff' (đọc toàn bộ khuyến mãi) | 'public' (chỉ KM công khai)
 */
export function watchCatalog(cb, opts = {}) {
  const state = { settings: null, categories: [], products: [], toppings: [], promotions: [], stats: {}, images: {} };
  const loaded = new Set();
  const need = ["settings", "categories", "products", "toppings"];
  let timer;
  const emit = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!need.every((n) => loaded.has(n))) return;
      const cat = {
        ...state,
        settings: mergeSettings(state.settings),
        categories: state.categories.filter(Boolean).sort(byOrder),
        products: state.products.sort(byOrder),
        toppings: state.toppings.sort(byOrder),
      };
      try {
        const { images, ...light } = cat;
        localStorage.setItem(CACHE_KEY, JSON.stringify(light));
      } catch {}
      cb(cat);
    }, 30);
  };
  const subs = [];
  const sub = (path, key, transform = (v) => v) =>
    subs.push(onValue(ref(db, path), (snap) => { state[key] = transform(snap.val()); loaded.add(key); emit(); },
      (err) => { console.warn("Không đọc được", path, err.message); loaded.add(key); emit(); }));
  sub("settings", "settings");
  sub("categories", "categories", toList);
  sub("products", "products", toList);
  sub("toppings", "toppings", toList);
  sub("stats/sold", "stats", (v) => v || {});
  if (opts.images !== false) sub("productImages", "images", (v) => v || {});
  if (opts.promotions === "staff") sub("promotions", "promotions", toList);
  else if (opts.promotions === "public") sub("publicPromotions", "promotions", toList);
  return () => subs.forEach((u) => u());
}

export const getVal = async (path) => (await get(ref(db, path))).val();

// ---------------- Số thứ tự đơn trong ngày ----------------
export async function nextOrderNumber(ts = Date.now()) {
  const r = ref(db, `counters/${dayKey(ts)}`);
  const tx = runTransaction(r, (c) => (c || 0) + 1, { applyLocally: false })
    .then((res) => (res.committed ? res.snapshot.val() : 0))
    .catch(() => 0);
  return withTimeout(tx, 3500, 0);
}

// ---------------- Đơn hàng ----------------
/** Các thay đổi đi kèm khi đơn hoàn tất (sign = 1) hoặc bị huỷ sau khi hoàn tất (sign = -1) */
function completionEffects(order, settings, sign = 1) {
  const u = {};
  const phone = normPhone(order.customer?.phone);
  if (phone && order.source && settings) {
    const earned = pointsEarned(order.total, settings.loyalty);
    const used = toNumber(order.discounts?.points?.points);
    const base = `customers/${phone}`;
    u[`${base}/phone`] = phone;
    u[`${base}/points`] = increment(sign * (earned - used));
    u[`${base}/totalSpent`] = increment(sign * toNumber(order.total));
    u[`${base}/orderCount`] = increment(sign);
    if (sign > 0) {
      if (order.customer.name) u[`${base}/name`] = order.customer.name;
      u[`${base}/lastOrderAt`] = order.completedAt || Date.now();
    }
  }
  // Gộp increment cùng khoá (một món xuất hiện nhiều dòng)
  const merged = {};
  for (const it of order.items || []) {
    if (!it.productId) continue;
    merged[it.productId] = (merged[it.productId] || 0) + (it.qty || 0);
  }
  for (const [pid, q] of Object.entries(merged)) u[`stats/sold/${pid}`] = increment(sign * q);
  return u;
}

const publicStatus = (o) => clean({
  status: o.status,
  number: o.number || 0,
  total: o.total,
  paymentMethod: o.payment?.method || "cash",
  paid: !!o.payment?.paid,
  type: o.type,
  updatedAt: o.updatedAt || o.createdAt,
  cancelReason: o.cancel?.reason || null,
  createdAt: o.createdAt,
});

/** Tạo đơn tại quầy (đã thanh toán). Trả về { order, synced } */
export async function placePosOrder(order, settings) {
  const now = Date.now();
  const id = push(ref(db, "orders")).key;
  const number = await nextOrderNumber(now);
  const full = clean({
    ...order, id, number, dayKey: dayKey(now), source: "pos", status: "completed",
    createdAt: now, updatedAt: now, completedAt: now,
  });
  const updates = {
    [`orders/${id}`]: full,
    [`orderStatus/${id}`]: publicStatus(full),
    ...completionEffects(full, settings, 1),
  };
  const write = track(update(ref(db), updates));
  const synced = await withTimeout(write.then(() => true), 4000, false);
  return { order: full, synced, write };
}

/** Khách đặt món online (chưa đăng nhập). Trả về order */
export async function placeOnlineOrder(order) {
  const now = Date.now();
  const id = push(ref(db, "orders")).key;
  const number = await nextOrderNumber(now);
  const full = clean({
    ...order, id, number, dayKey: dayKey(now), source: "online", status: "pending",
    createdAt: now, updatedAt: now,
  });
  await update(ref(db), { [`orders/${id}`]: full, [`orderStatus/${id}`]: publicStatus(full) });
  return full;
}

/** Đổi trạng thái đơn online: confirmed | ready */
export function setOrderStatus(order, status, extra = {}) {
  const now = Date.now();
  const next = { ...order, ...extra, status, updatedAt: now };
  return track(update(ref(db), clean({
    [`orders/${order.id}/status`]: status,
    [`orders/${order.id}/updatedAt`]: now,
    ...Object.fromEntries(Object.entries(extra).map(([k, v]) => [`orders/${order.id}/${k}`, v])),
    [`orderStatus/${order.id}`]: publicStatus(next),
  })));
}

/** Hoàn tất đơn (online): tính doanh thu, cộng số đã bán, cộng điểm */
export function completeOrder(order, settings, { shiftId, user, payment } = {}) {
  const now = Date.now();
  const next = clean({
    ...order, status: "completed", updatedAt: now, completedAt: now,
    shiftId: shiftId || order.shiftId || null,
    completedBy: user ? { uid: user.uid, name: user.name } : null,
    payment: { ...(order.payment || {}), ...(payment || {}), paid: true },
  });
  return track(update(ref(db), {
    [`orders/${order.id}`]: next,
    [`orderStatus/${order.id}`]: publicStatus(next),
    ...completionEffects(next, settings, 1),
  }));
}

/** Huỷ đơn: giữ lại lịch sử, trả lại số đã bán / điểm nếu đơn đã hoàn tất */
export function cancelOrder(order, reason, user, settings) {
  const now = Date.now();
  const wasCompleted = order.status === "completed";
  const next = clean({
    ...order, status: "cancelled", updatedAt: now,
    cancel: { reason: reason || "", at: now, by: user ? { uid: user.uid, name: user.name } : null, prevStatus: order.status },
  });
  return track(update(ref(db), {
    [`orders/${order.id}`]: next,
    [`orderStatus/${order.id}`]: publicStatus(next),
    ...(wasCompleted ? completionEffects(order, settings, -1) : {}),
  }));
}

export async function queryOrders(from, to) {
  const snap = await get(query(ref(db, "orders"), orderByChild("createdAt"), startAt(from), endAt(to)));
  return toList(snap.val()).sort((a, b) => b.createdAt - a.createdAt);
}
export function watchOrders(from, cb) {
  return onValue(query(ref(db, "orders"), orderByChild("createdAt"), startAt(from)), (snap) =>
    cb(toList(snap.val()).sort((a, b) => b.createdAt - a.createdAt)));
}
export async function ordersOfShift(shiftId) {
  const snap = await get(query(ref(db, "orders"), orderByChild("shiftId"), equalTo(shiftId)));
  return toList(snap.val());
}

// ---------------- Ca làm việc ----------------
export function watchCurrentShift(cb) {
  let unsubShift = null;
  const unsub = onValue(ref(db, "shiftCurrent"), (snap) => {
    unsubShift?.();
    const id = snap.val();
    if (!id) { unsubShift = null; cb(null); return; }
    unsubShift = onValue(ref(db, `shifts/${id}`), (s) => cb(s.val() ? { ...s.val(), id } : null));
  });
  return () => { unsub(); unsubShift?.(); };
}
export async function openShift(openingCash, user) {
  const id = push(ref(db, "shifts")).key;
  const shift = clean({ openedAt: Date.now(), openedBy: { uid: user.uid, name: user.name }, openingCash: toNumber(openingCash), status: "open" });
  await track(update(ref(db), { [`shifts/${id}`]: shift, shiftCurrent: id }));
  return { ...shift, id };
}
/** Tổng hợp tiền trong ca */
export function summarizeShift(shift, orders) {
  const done = orders.filter((o) => o.status === "completed");
  const sum = (arr) => arr.reduce((s, o) => s + toNumber(o.total), 0);
  const cash = done.filter((o) => (o.payment?.method || "cash") === "cash");
  const transfer = done.filter((o) => o.payment?.method === "transfer");
  return {
    orders: done.length,
    cancelled: orders.filter((o) => o.status === "cancelled").length,
    items: done.reduce((s, o) => s + (o.itemCount || 0), 0),
    revenue: sum(done),
    cashSales: sum(cash),
    transferSales: sum(transfer),
    discount: done.reduce((s, o) => s + toNumber(o.discount), 0),
    expectedCash: toNumber(shift.openingCash) + sum(cash),
  };
}
export async function closeShift(shift, { countedCash, note, summary }, user) {
  const now = Date.now();
  await track(update(ref(db), clean({
    [`shifts/${shift.id}/closedAt`]: now,
    [`shifts/${shift.id}/closedBy`]: { uid: user.uid, name: user.name },
    [`shifts/${shift.id}/countedCash`]: toNumber(countedCash),
    [`shifts/${shift.id}/note`]: note || "",
    [`shifts/${shift.id}/summary`]: summary,
    [`shifts/${shift.id}/diff`]: toNumber(countedCash) - summary.expectedCash,
    [`shifts/${shift.id}/status`]: "closed",
    shiftCurrent: null,
  })));
}

// ---------------- Khách hàng ----------------
export async function findCustomer(phone) {
  const p = normPhone(phone);
  if (!p) return null;
  const v = await getVal(`customers/${p}`);
  return v ? { ...v, phone: p } : null;
}

export { serverTimestamp, set, update, ref, get, push };
