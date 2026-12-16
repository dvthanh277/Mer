// Tính toán thống kê từ danh sách đơn
import { toNumber, dayKey, startOfDay, addDays, pad } from "../utils.js";
import { unitCost } from "../cart.js";

export function summarize(orders) {
  const done = orders.filter((o) => o.status === "completed");
  const revenue = done.reduce((s, o) => s + toNumber(o.total), 0);
  const items = done.reduce((s, o) => s + (o.itemCount || 0), 0);
  const discount = done.reduce((s, o) => s + toNumber(o.discount), 0);
  const cost = done.reduce((s, o) => s + (o.items || []).reduce((a, l) => a + unitCost(l) * (l.qty || 0), 0), 0);
  const hasCost = done.some((o) => (o.items || []).some((l) => toNumber(l.cost) > 0));
  return {
    orders: done.length, revenue, items, discount, cost, hasCost,
    profit: revenue - cost,
    avg: done.length ? revenue / done.length : 0,
    cancelled: orders.filter((o) => o.status === "cancelled").length,
    online: done.filter((o) => o.source === "online").length,
  };
}

export function byDay(orders, from, to) {
  const map = {};
  for (let t = startOfDay(from); t <= to; t = addDays(t, 1)) map[dayKey(t)] = { t, revenue: 0, orders: 0 };
  orders.filter((o) => o.status === "completed").forEach((o) => {
    const k = dayKey(o.createdAt);
    if (map[k]) { map[k].revenue += toNumber(o.total); map[k].orders++; }
  });
  return Object.values(map);
}

export function byHour(orders) {
  const h = Array.from({ length: 24 }, (_, i) => ({ hour: i, revenue: 0, orders: 0 }));
  orders.filter((o) => o.status === "completed").forEach((o) => {
    const x = h[new Date(o.createdAt).getHours()];
    x.revenue += toNumber(o.total); x.orders++;
  });
  return h;
}

export function topProducts(orders, catalog) {
  const m = {};
  orders.filter((o) => o.status === "completed").forEach((o) => (o.items || []).forEach((l) => {
    const k = l.productId || l.name;
    m[k] = m[k] || { id: k, name: catalog?.products.find((p) => p.id === l.productId)?.name || l.name, qty: 0, revenue: 0, categoryId: l.categoryId };
    m[k].qty += l.qty || 0;
    m[k].revenue += toNumber(l.lineTotal) || 0;
  }));
  return Object.values(m).sort((a, b) => b.qty - a.qty);
}

export function byCategory(orders, catalog) {
  const m = {};
  topProducts(orders, catalog).forEach((p) => {
    const name = catalog?.categories.find((c) => c.id === p.categoryId)?.name || "Khác";
    m[name] = (m[name] || 0) + p.revenue;
  });
  return Object.entries(m).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
}

export function byPayment(orders) {
  const done = orders.filter((o) => o.status === "completed");
  const cash = done.filter((o) => (o.payment?.method || "cash") === "cash").reduce((s, o) => s + toNumber(o.total), 0);
  const transfer = done.filter((o) => o.payment?.method === "transfer").reduce((s, o) => s + toNumber(o.total), 0);
  return [{ label: "Tiền mặt", value: cash }, { label: "Chuyển khoản", value: transfer }];
}

export function toppingStats(orders) {
  const m = {};
  orders.filter((o) => o.status === "completed").forEach((o) => (o.items || []).forEach((l) => (l.toppings || []).forEach((t) => {
    m[t.name] = m[t.name] || { label: t.name, value: 0 };
    m[t.name].value += (t.qty || 1) * (l.qty || 1);
  })));
  return Object.values(m).sort((a, b) => b.value - a.value);
}

export const pct = (a, b) => (b ? Math.round(((a - b) / b) * 100) : a ? 100 : 0);
export const deltaHTML = (a, b, label = "so với hôm qua") => {
  const p = pct(a, b);
  return `<div class="d ${p > 0 ? "up" : p < 0 ? "down" : "flat"}">${p > 0 ? "<i class='fa-solid fa-arrow-trend-up'></i>" : p < 0 ? "<i class='fa-solid fa-arrow-trend-down'></i>" : "<i class='fa-solid fa-minus'></i>"} ${Math.abs(p)}% ${label}</div>`;
};
export const hourLabel = (h) => pad(h) + "h";
