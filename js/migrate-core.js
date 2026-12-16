// Chuyển dữ liệu từ cấu trúc cũ (product / topping / invoice / sales) sang cấu trúc mới.
// Hàm thuần (không gọi Firebase) — dùng được cả trên trình duyệt lẫn Node để kiểm thử.

export const LEGACY_CATEGORIES = {
  TRASUA: { name: "Trà sữa", order: 1, kind: "drink" },
  TRA: { name: "Trà trái cây", order: 2, kind: "drink" },
  MILKFOAM: { name: "Milk foam", order: 3, kind: "drink" },
  SUATUOI: { name: "Sữa tươi", order: 4, kind: "drink" },
  COFFEE: { name: "Cà phê", order: 5, kind: "drink" },
  BANH: { name: "Bánh & ăn vặt", order: 6, kind: "food", printLabel: false },
  KHAC: { name: "Khác", order: 9, kind: "drink" },
};

const list = (v) => (Array.isArray(v) ? v : Object.values(v || {})).filter((x) => x && typeof x === "object");
const n = (v) => { const x = Number(String(v ?? "").replace(/[^\d.-]/g, "")); return isFinite(x) ? x : 0; };
const pad = (x, l = 2) => String(x).padStart(l, "0");
const dayKey = (t) => { const d = new Date(t); return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`; };
const img = (f) => (!f || /^default\./.test(f) ? "" : String(f).replace(/\.(jpe?g|png)$/i, ".webp"));

/** Trả về object { path: value } để ghi bằng update() ở gốc database */
export function buildMigration(legacy, { includeOrders = true, includeCatalog = true } = {}) {
  const out = {};
  const report = { categories: 0, products: 0, toppings: 0, orders: 0, skipped: 0 };
  const products = list(legacy.product);
  const pid = (id) => "p" + id;

  if (includeCatalog) {
    const usedTypes = new Set(products.map((p) => (p.type || (p.group === "BANH" ? "BANH" : "KHAC")).toUpperCase()));
    for (const t of usedTypes) {
      const c = LEGACY_CATEGORIES[t] || { name: t, order: 8, kind: "drink" };
      out[`categories/${t.toLowerCase()}`] = { name: c.name, order: c.order, kind: c.kind, active: true, printLabel: c.printLabel !== false };
      report.categories++;
    }
    products.forEach((p, i) => {
      const type = (p.type || (p.group === "BANH" ? "BANH" : "KHAC")).toUpperCase();
      const isFood = (LEGACY_CATEGORIES[type]?.kind || "drink") === "food";
      out[`products/${pid(p.id ?? i)}`] = {
        name: String(p.name || "").trim(),
        categoryId: type.toLowerCase(),
        image: img(p.image),
        sizes: list(p.sizes).map((s) => ({ name: isFood && list(p.sizes).length === 1 ? "" : s.name || "", price: n(s.price), cost: n(p.cost) })),
        active: true,
        soldOut: false,
        order: i,
        description: "",
      };
      if (n(p.sold)) out[`stats/sold/${pid(p.id ?? i)}`] = n(p.sold);
      report.products++;
    });
    list(legacy.topping).forEach((t, i) => {
      const isUpsize = /up ?size/i.test(t.name || "");
      out[`toppings/${t.id || "tp" + i}`] = {
        name: t.name, price: n(t.price), cost: 0, active: true, soldOut: false, order: i,
        ...(isUpsize ? { onlySizes: ["M"] } : {}),
      };
      report.toppings++;
    });
  }

  if (includeOrders) {
    const invoices = list(legacy.invoice).sort((a, b) => n(a.date) - n(b.date));
    const seq = {};
    for (const inv of invoices) {
      const t = n(inv.date);
      if (!t || (!inv.details && !n(inv.total))) { report.skipped++; continue; }
      const dk = dayKey(t);
      seq[dk] = (seq[dk] || 0) + 1;
      const items = list(inv.details).map((d) => {
        const tps = list(d.topping).map((tp) => ({ id: tp.id || "", name: tp.name || "", price: n(tp.price), cost: 0, qty: n(tp.quantity) || 1 }));
        const qty = n(d.quantity) || 1;
        const isFood = (d.group === "BANH");
        return {
          productId: d.idProduct !== undefined ? pid(d.idProduct) : "",
          name: d.name || "",
          categoryId: String(d.type || (isFood ? "BANH" : "KHAC")).toLowerCase(),
          size: isFood ? "" : d.size || "",
          showSize: !isFood,
          price: n(d.price), cost: 0, qty,
          toppings: tps, sugar: "", ice: "", note: "",
          lineTotal: n(d.total) || n(d.price) * qty,
        };
      });
      if (!items.length) {
        // Hoá đơn cũ mất chi tiết món nhưng vẫn có tiền — giữ lại để doanh thu khớp
        const q = n(inv.sold) || 1;
        items.push({ productId: "", name: "(Không rõ món)", categoryId: "", size: "", showSize: false, price: n(inv.total) / q, cost: 0, qty: q, toppings: [], sugar: "", ice: "", note: "", lineTotal: n(inv.total) });
      }
      const total = n(inv.total) || items.reduce((s, l) => s + l.lineTotal, 0);
      const real = inv.realTotal !== undefined ? n(inv.realTotal) : total;
      const discount = Math.max(0, total - real);
      const key = "legacy_" + String(inv.id || t).replace(/[.#$\[\]\/]/g, "_");
      const order = {
        id: key, legacyId: inv.id || "", number: seq[dk], dayKey: dk,
        source: "pos", type: "pos", status: "completed",
        items, itemCount: items.reduce((s, l) => s + l.qty, 0),
        subtotal: total, discount,
        discounts: discount ? { manual: { type: "percent", value: n(inv.sale), amount: discount } } : {},
        shippingFee: 0, total: real,
        payment: { method: "cash", paid: true },
        createdAt: t, updatedAt: t, completedAt: t,
      };
      out[`orders/${key}`] = order;
      out[`orderStatus/${key}`] = { status: "completed", number: order.number, total: real, paymentMethod: "cash", paid: true, type: "pos", createdAt: t, updatedAt: t };
      report.orders++;
    }
    for (const [dk, c] of Object.entries(seq)) out[`counters/${dk}`] = c;
  }
  return { updates: out, report };
}
