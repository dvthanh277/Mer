import { esc, num, toast, busy, confirmDialog, download, toInputDate } from "../utils.js";
import { db, ref, get, update } from "../firebase.js";
import { buildMigration } from "../migrate-core.js";
import { SAMPLE_LEGACY } from "./sample-data.js";

export const title = "Dữ liệu & sao lưu";

const NODES = ["settings", "categories", "products", "toppings", "productImages", "promotions", "publicPromotions", "promoCodes",
  "customers", "orders", "orderStatus", "shifts", "shiftCurrent", "users", "meta", "stats", "counters"];
const LEGACY = ["product", "topping", "invoice", "sales"];
const count = (v) => (v ? (Array.isArray(v) ? v.filter(Boolean).length : Object.keys(v).length) : 0);

export async function render(view, ctx) {
  view.innerHTML = `<div class="skeleton" style="height:200px"></div>`;
  const legacy = {};
  await Promise.all(LEGACY.map(async (k) => { legacy[k] = (await get(ref(db, k)).catch(() => null))?.val() ?? null; }));
  const hasLegacy = count(legacy.product) || count(legacy.invoice);
  const c = ctx.catalog;

  view.innerHTML = `
    <div class="grid-halves">
      <div class="col gap-3">
        <div class="card"><div class="section-title"><i class='fa-solid fa-cloud-arrow-down'></i> Sao lưu</div>
          <p class="small muted mb-3">Tải toàn bộ dữ liệu (menu, đơn hàng, khách, ca, cài đặt) về máy dạng JSON. Nên sao lưu định kỳ mỗi tuần. Có thể khôi phục bằng Firebase Console → Realtime Database → Import JSON.</p>
          <button class="btn btn-primary" id="backup"><i class='fa-solid fa-download'></i> Tải bản sao lưu</button>
        </div>
        <div class="card"><div class="section-title"><i class='fa-solid fa-chart-simple'></i> Hiện trạng</div>
          <div class="sum-row"><span>Danh mục</span><b>${c.categories.length}</b></div>
          <div class="sum-row"><span>Món</span><b>${c.products.length}</b></div>
          <div class="sum-row"><span>Topping</span><b>${c.toppings.length}</b></div>
          <div class="sum-row"><span>Khuyến mãi</span><b>${(c.promotions || []).length}</b></div>
        </div>
      </div>
      <div class="col gap-3">
        <div class="card"><div class="section-title"><i class='fa-solid fa-rotate'></i> Chuyển dữ liệu từ phiên bản cũ</div>
          ${hasLegacy ? `
            <p class="small mb-3">Tìm thấy dữ liệu của web cũ: <b>${count(legacy.product)}</b> món, <b>${count(legacy.topping)}</b> topping, <b>${count(legacy.invoice)}</b> hoá đơn. Dữ liệu cũ được <b>giữ nguyên</b>, chỉ sao chép sang cấu trúc mới. Chạy lại nhiều lần không bị trùng đơn.</p>
            <div class="step-list">
              <div><div><b>Tải bản sao lưu dữ liệu cũ</b><p class="small muted">Để phòng khi cần khôi phục.</p><button class="btn btn-outline btn-sm mt-1" id="bkLegacy"><i class='fa-solid fa-download'></i> Tải dữ liệu cũ</button></div></div>
              <div><div><b>Chuyển menu</b> (danh mục, món, topping, số đã bán)<p class="small muted">${c.products.length ? "<i class='fa-solid fa-triangle-exclamation'></i> Đã có món trong menu mới — các món cùng mã sẽ bị ghi đè." : "Menu mới đang trống."}</p><button class="btn btn-primary btn-sm mt-1" id="migCatalog">Chuyển menu</button></div></div>
              <div><div><b>Chuyển hoá đơn</b> (${count(legacy.invoice)} hoá đơn → lịch sử đơn hàng & báo cáo)<p class="small muted">Hoá đơn cũ được ghi nhận là tiền mặt, tại quầy.</p><button class="btn btn-primary btn-sm mt-1" id="migOrders">Chuyển hoá đơn</button></div></div>
              <div><div><b>Xoá dữ liệu cũ</b> <span class="muted small">(tuỳ chọn, sau khi đã kiểm tra)</span><p class="small muted">Xoá vĩnh viễn các nhánh product, topping, invoice, sales.</p><button class="btn btn-ghost btn-sm text-danger mt-1" id="delLegacy">Xoá dữ liệu cũ</button></div></div>
            </div>`
          : `<p class="small muted mb-3">Không có dữ liệu cũ cần chuyển.</p>
             ${c.products.length ? "" : `<p class="small mb-3">Menu đang trống. Tạo nhanh menu mẫu của quán (trà sữa, trà trái cây, cà phê, bánh, topping) để bắt đầu, sau đó chỉnh lại giá và món.</p>
             <button class="btn btn-primary" id="sample"><i class='fa-solid fa-wand-magic-sparkles'></i> Tạo menu mẫu</button>`}`}
        </div>
      </div>
    </div>`;
  const $ = (s) => view.querySelector(s);

  $("#backup").onclick = (e) => busy(e.currentTarget, async () => {
    const out = { exportedAt: new Date().toISOString() };
    for (const k of [...NODES, ...LEGACY]) {
      try { const v = (await get(ref(db, k))).val(); if (v !== null) out[k] = v; } catch {}
    }
    download(`mer-backup_${toInputDate(Date.now())}.json`, JSON.stringify(out, null, 1), "application/json");
    toast("Đã tải bản sao lưu", "success");
  });
  $("#bkLegacy")?.addEventListener("click", () => download(`mer-du-lieu-cu_${toInputDate(Date.now())}.json`, JSON.stringify(legacy, null, 1), "application/json"));

  const runMigration = async (opts, btn, label) => busy(btn, async () => {
    try { await doMigration(opts, label); }
    catch (err) { console.error(err); toast("Lỗi khi chuyển dữ liệu: " + err.message, "error", 6000); }
  });
  const doMigration = async (opts, label) => {
    setTimeout(() => location.hash === "#data" && render(view, ctx), 1500);
    const { updates, report } = buildMigration(legacy, opts);
    // Không ghi đè số đã bán đã có
    const sold = (await get(ref(db, "stats/sold"))).val() || {};
    for (const k of Object.keys(updates)) if (k.startsWith("stats/sold/") && sold[k.split("/")[2]] !== undefined) delete updates[k];
    // Không ghi đè bộ đếm số đơn của ngày đã có đơn mới
    const counters = (await get(ref(db, "counters"))).val() || {};
    for (const k of Object.keys(updates)) if (k.startsWith("counters/") && counters[k.split("/")[1]] > updates[k]) delete updates[k];
    if (opts.includeCatalog) {
      const s = (await get(ref(db, "settings"))).val();
      if (!s) updates.settings = { ...c.settings };
    }
    const keys = Object.keys(updates);
    // Ghi theo lô để tránh request quá lớn
    for (let i = 0; i < keys.length; i += 400) {
      const part = {};
      keys.slice(i, i + 400).forEach((k) => (part[k] = updates[k]));
      await update(ref(db), part);
    }
    toast(`${label}: ${opts.includeCatalog ? `${report.categories} danh mục, ${report.products} món, ${report.toppings} topping` : `${num(report.orders)} đơn`}${report.skipped ? ` (bỏ qua ${report.skipped} hoá đơn lỗi)` : ""}`, "success", 5000);
  };
  $("#migCatalog")?.addEventListener("click", async (e) => {
    if (c.products.length && !(await confirmDialog({ title: "Chuyển menu?", message: "Các món cũ sẽ ghi đè lên món mới có cùng mã. Tiếp tục?", okText: "Chuyển" }))) return;
    runMigration({ includeCatalog: true, includeOrders: false }, e.currentTarget, "Đã chuyển menu");
  });
  $("#migOrders")?.addEventListener("click", (e) => runMigration({ includeCatalog: false, includeOrders: true }, e.currentTarget, "Đã chuyển hoá đơn"));
  $("#delLegacy")?.addEventListener("click", async (e) => {
    const ok = await confirmDialog({ title: "Xoá vĩnh viễn dữ liệu cũ?", message: `Xoá <b>${count(legacy.product)}</b> món, <b>${count(legacy.invoice)}</b> hoá đơn của web cũ. <b>Không thể hoàn tác.</b> Hãy chắc chắn đã tải bản sao lưu và đã chuyển dữ liệu.`, danger: true, okText: "Xoá vĩnh viễn" });
    if (!ok) return;
    await update(ref(db), { product: null, topping: null, invoice: null, sales: null });
    toast("Đã xoá dữ liệu cũ", "success");
    render(view, ctx);
  });
  $("#sample")?.addEventListener("click", (e) => busy(e.currentTarget, async () => {
    const { updates } = buildMigration(SAMPLE_LEGACY, { includeOrders: false });
    for (const k of Object.keys(updates)) if (k.startsWith("stats/")) delete updates[k];
    await update(ref(db), updates);
    toast("Đã tạo menu mẫu", "success");
    location.hash = "#products";
  }));
}
