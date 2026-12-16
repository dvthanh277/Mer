// ================= POS — Bán hàng tại quầy =================
import {
  $, $$, esc, money, num, toast, openModal, confirmDialog, promptDialog, busy, debounce, normalize,
  productImage, toNumber, startOfDay, addDays, fmtTime, fmtDateTime, orderCode, timeAgo, beep, normPhone, validPhone, html,
} from "./utils.js";
import { requireStaff, logout, changeMyPassword, authError } from "./auth.js";
import {
  watchCatalog, cachedCatalog, onConnection, onPendingChange, pendingWrites, placePosOrder, watchOrders,
  watchCurrentShift, openShift, closeShift, ordersOfShift, summarizeShift, findCustomer, setOrderStatus, completeOrder,
} from "./db.js";
import { addLine, computeTotals, lineOptions, lineTotal, unitPrice, checkPromo, bestAutoPromo, promoAmount, makeLine } from "./cart.js";
import { openProductSheet, isDrink } from "./product-sheet.js";
import { printBill, printLabels, vietQR, transferNote } from "./print.js";
import { STATUS, PAY_LABEL, TYPE_LABEL, statusBadge, sourceBadge, itemsHTML, totalsHTML, openOrderDetail, askCancel } from "./orders-ui.js";
import { verifyOrderPrices } from "./cart.js";

// ---------------- Trạng thái ----------------
let user;
let catalog = cachedCatalog() || null;
let shift = null;
let orders = [];
let activeCat = "all";
let searchText = "";
const DEVICE_KEY = "mer_pos_device";
const CARTS_KEY = "mer_pos_carts";
const device = { autoPrintBill: true, autoPrintLabel: true, sound: true, ...(JSON.parse(localStorage.getItem(DEVICE_KEY) || "{}")) };
const saveDevice = () => localStorage.setItem(DEVICE_KEY, JSON.stringify(device));

const newCart = (n) => ({ id: Date.now() + "" + Math.random().toString(36).slice(2, 6), name: "Đơn " + n, lines: [], customer: null, promoMode: "auto", manual: null, points: 0, note: "" });
let carts = JSON.parse(localStorage.getItem(CARTS_KEY) || "null") || [newCart(1)];
let cartIdx = 0;
const cart = () => carts[cartIdx];
const saveCarts = () => localStorage.setItem(CARTS_KEY, JSON.stringify(carts));

// ---------------- Khởi động ----------------
(async function init() {
  user = await requireStaff();
  $("#userName").textContent = user.name;
  $("#userAvatar").textContent = (user.name || "?").trim().charAt(0).toUpperCase();
  if (catalog) renderAll();

  watchCatalog((c) => { catalog = c; renderAll(); }, { promotions: "staff" });
  onConnection((on) => setConn(on));
  onPendingChange(() => setConn());
  watchCurrentShift((s) => { shift = s; renderShift(); });
  watchOrders(startOfDay(addDays(Date.now(), -1)), (list) => { onOrders(list); });

  bindUI();
})();

let online = true;
function setConn(on) {
  if (on !== undefined) online = on;
  const el = $("#conn");
  const p = pendingWrites();
  el.className = "conn" + (!online ? " off" : p ? " sync" : "");
  el.textContent = !online ? "Mất mạng" + (p ? ` · ${p} chờ đồng bộ` : "") : p ? "Đang đồng bộ…" : "Trực tuyến";
}

function renderAll() {
  if (!catalog) return;
  $("#shopName").textContent = catalog.settings.shopName;
  document.title = "Bán hàng · " + catalog.settings.shopName;
  renderCats();
  renderProducts();
  renderCart();
}

// ---------------- Menu ----------------
const visibleProducts = () => catalog.products.filter((p) => p.active !== false);
function renderCats() {
  const cats = catalog.categories.filter((c) => c.active !== false);
  const all = visibleProducts();
  $("#cats").innerHTML = [`<button class="chip ${activeCat === "all" ? "active" : ""}" data-cat="all">Tất cả <span class="n">${all.length}</span></button>`,
    `<button class="chip ${activeCat === "best" ? "active" : ""}" data-cat="best"><i class='fa-solid fa-fire'></i> Bán chạy</button>`,
    ...cats.map((c) => `<button class="chip ${activeCat === c.id ? "active" : ""}" data-cat="${esc(c.id)}">${esc(c.name)} <span class="n">${all.filter((p) => p.categoryId === c.id).length}</span></button>`),
  ].join("");
}
function renderProducts() {
  let list = visibleProducts();
  const activeCats = new Set(catalog.categories.filter((c) => c.active !== false).map((c) => c.id));
  list = list.filter((p) => !p.categoryId || activeCats.has(p.categoryId) || !catalog.categories.length);
  if (searchText) {
    const q = normalize(searchText);
    list = list.filter((p) => normalize(p.name).includes(q) || normalize(p.code || "").includes(q));
  } else if (activeCat === "best") {
    list = [...list].sort((a, b) => (catalog.stats[b.id] || 0) - (catalog.stats[a.id] || 0)).slice(0, 12);
  } else if (activeCat !== "all") list = list.filter((p) => p.categoryId === activeCat);

  const inCart = {};
  cart().lines.forEach((l) => (inCart[l.productId] = (inCart[l.productId] || 0) + l.qty));
  $("#products").innerHTML = list.length ? list.map((p) => {
    const sizes = p.sizes || [];
    const multi = sizes.length > 1;
    return `<article class="pcard ${p.soldOut ? "out" : ""}" data-id="${esc(p.id)}">
      ${inCart[p.id] ? `<span class="pc-in-cart">${inCart[p.id]}</span>` : ""}
      <button class="pc-main" data-open="${esc(p.id)}" ${p.soldOut ? "disabled" : ""} title="Chọn tuỳ chọn">
        <img loading="lazy" src="${productImage(p, catalog.images)}" alt="">
        <div class="pc-info"><div class="pc-name">${esc(p.name)}</div></div>
      </button>
      <div class="pc-sizes">${sizes.map((z) => `<button class="pc-size" data-add="${esc(p.id)}" data-size="${esc(z.name)}" ${p.soldOut ? "disabled" : ""}>${multi ? esc(z.name) : "Thêm"}<b>${num(z.price)}</b></button>`).join("")}</div>
    </article>`;
  }).join("") : `<div class="empty" style="grid-column:1/-1"><div class="em-ic"><i class='fa-solid fa-magnifying-glass'></i></div>Không tìm thấy món phù hợp</div>`;
}

function quickAdd(pid, size) {
  const p = catalog.products.find((x) => x.id === pid);
  if (!p || p.soldOut) return;
  addLine(cart().lines, makeLine(p, size));
  afterCartChange();
  const card = $(`.pcard[data-id="${CSS.escape(pid)}"]`);
  card?.classList.remove("flash"); void card?.offsetWidth; card?.classList.add("flash");
}
function openOptions(pid, editIndex) {
  const p = catalog.products.find((x) => x.id === pid);
  if (!p) return;
  const initial = editIndex !== undefined ? cart().lines[editIndex] : undefined;
  openProductSheet(p, catalog, {
    initial, submitText: initial ? "Cập nhật" : "Thêm vào đơn",
    onSubmit: (line) => {
      if (editIndex !== undefined) cart().lines.splice(editIndex, 1, line);
      else addLine(cart().lines, line);
      afterCartChange();
    },
  });
}

// ---------------- Giỏ hàng ----------------
function afterCartChange() {
  saveCarts();
  renderCart();
  renderProducts();
}

function currentPromo(c, subtotal) {
  const promos = catalog?.promotions || [];
  const ctx = { subtotal, channel: "pos" };
  if (c.promoMode === "none") return null;
  if (c.promoMode === "auto") return bestAutoPromo(promos, ctx);
  const p = promos.find((x) => x.id === c.promoMode);
  return p && checkPromo(p, ctx).ok ? p : null;
}
function cartTotals(c = cart()) {
  const sub = computeTotals(c.lines).subtotal;
  const promo = currentPromo(c, sub);
  const t = computeTotals(c.lines, { promo, manual: c.manual, points: c.points, pointValue: catalog.settings.loyalty.pointValue });
  return { ...t, promo };
}

function renderCart() {
  if (!catalog) return;
  const c = cart();
  // Tabs
  $("#cartTabs").innerHTML = carts.map((k, i) => {
    const n = k.lines.reduce((s, l) => s + l.qty, 0);
    return `<button class="cart-tab ${i === cartIdx ? "active" : ""}" data-tab="${i}">${esc(k.name)}${n ? ` <span class="n">${n}</span>` : ""}${carts.length > 1 ? `<span class="x" data-close="${i}" title="Đóng"><i class='fa-solid fa-xmark'></i></span>` : ""}</button>`;
  }).join("") + `<button class="cart-tab" id="addCart" title="Thêm đơn chờ"><i class='fa-solid fa-plus'></i></button><button class="icon-btn cart-mobile-close" id="closeCart" aria-label="Đóng"><i class='fa-solid fa-xmark'></i></button>`;

  // Khách hàng
  const cu = c.customer;
  $("#cartCustomer").innerHTML = `
    <div class="cust-row">
      <input class="input input-sm" id="custPhone" inputmode="tel" placeholder="SĐT tích điểm" aria-label="Số điện thoại khách để tích điểm" value="${esc(cu?.phone || "")}">
      <input class="input input-sm" id="custName" placeholder="Tên khách" value="${esc(cu?.name || "")}">
    </div>
    ${cu?.phone && validPhone(cu.phone) ? `<div class="cust-info">${cu.found
      ? `<span class="badge badge-ok">Khách quen</span> <span>${num(cu.points || 0)} điểm · ${cu.orderCount || 0} đơn</span>`
      : `<span class="badge badge-info">Khách mới</span>`}
      ${catalog.settings.loyalty.enabled && cu.found && cu.points > 0 ? `<button class="btn btn-soft btn-sm" id="usePoints">${c.points ? `Dùng ${num(c.points)} điểm <i class='fa-solid fa-pen'></i>` : "Dùng điểm"}</button>` : ""}</div>` : ""}`;

  // Dòng món
  if (!c.lines.length) {
    $("#cartLines").innerHTML = `<div class="cart-empty"><img src="assets/img/logo.webp" alt=""><b>Chưa có món nào</b><span class="small">Chọn món bên trái để thêm vào đơn</span></div>`;
  } else {
    $("#cartLines").innerHTML = c.lines.map((l, i) => {
      const opt = lineOptions(l);
      return `<div class="cline">
        <div><div class="cl-name" data-edit="${i}" title="Sửa tuỳ chọn">${esc(l.name)}</div>
          ${opt ? `<div class="cl-opt">${esc(opt)}</div>` : ""}
          ${l.toppings.length ? `<div class="cl-tp">+ ${l.toppings.map((t) => esc(t.name) + (t.qty > 1 ? " x" + t.qty : "")).join(", ")}</div>` : ""}
          ${l.note ? `<div class="cl-opt"><i class='fa-solid fa-note-sticky'></i> ${esc(l.note)}</div>` : ""}</div>
        <div class="cl-price">${money(lineTotal(l))}<div class="cl-unit">${num(unitPrice(l))} / ly</div></div>
        <div class="cl-ctrl">
          <div class="stepper"><button data-dec="${i}" aria-label="Bớt"><i class='fa-solid fa-minus'></i></button><span>${l.qty}</span><button data-inc="${i}" aria-label="Thêm"><i class='fa-solid fa-plus'></i></button></div>
          <div><button class="icon-btn" data-edit="${i}" title="Sửa"><i class='fa-solid fa-pen'></i></button><button class="icon-btn" data-del="${i}" title="Xoá"><i class='fa-solid fa-trash-can'></i></button></div>
        </div></div>`;
    }).join("");
  }

  // Tổng tiền
  const t = cartTotals(c);
  const promos = (catalog.promotions || []).filter((p) => p.active !== false);
  const promoOptions = [`<option value="auto" ${c.promoMode === "auto" ? "selected" : ""}>KM tự động${c.promoMode === "auto" && t.promo ? ": " + esc(t.promo.name) : ""}</option>`,
    `<option value="none" ${c.promoMode === "none" ? "selected" : ""}>Không áp dụng KM</option>`,
    ...promos.map((p) => {
      const chk = checkPromo(p, { subtotal: t.subtotal, channel: "pos" });
      return `<option value="${esc(p.id)}" ${c.promoMode === p.id ? "selected" : ""} ${chk.ok ? "" : "disabled"}>${esc(p.name)}${p.code ? ` (${esc(p.code)})` : ""}${chk.ok ? "" : " — " + chk.reason}</option>`;
    })].join("");
  $("#cartSummary").innerHTML = `
    <div class="sum-tools">
      ${promos.length ? `<select class="input" id="promoSel" title="Khuyến mãi">${promoOptions}</select>` : ""}
      <button class="btn btn-soft" id="manualBtn">${c.manual?.value ? `Giảm ${c.manual.type === "percent" ? c.manual.value + "%" : money(c.manual.value)} <i class='fa-solid fa-pen'></i>` : "<i class='fa-solid fa-percent'></i> Giảm giá"}</button>
      <button class="btn btn-soft" id="noteBtn" title="${esc(c.note || "")}">${c.note ? "<i class='fa-solid fa-note-sticky'></i> Ghi chú <i class='fa-solid fa-pen'></i>" : "<i class='fa-solid fa-note-sticky'></i> Ghi chú"}</button>
    </div>
    <div class="sum-row"><span class="muted">Tạm tính (${t.itemCount} món)</span><span>${money(t.subtotal)}</span></div>
    ${t.promoDiscount ? `<div class="sum-row text-ok"><span>KM: ${esc(t.promo.name)}</span><span>−${money(t.promoDiscount)}</span></div>` : ""}
    ${t.manualDiscount ? `<div class="sum-row text-ok"><span>Giảm giá</span><span>−${money(t.manualDiscount)}</span></div>` : ""}
    ${t.pointsDiscount ? `<div class="sum-row text-ok"><span>Dùng ${num(c.points)} điểm</span><span>−${money(t.pointsDiscount)}</span></div>` : ""}
    <div class="sum-row total"><span>Tổng</span><span class="tnum">${money(t.total)}</span></div>`;

  $("#payBtn").disabled = !c.lines.length;
  $("#fabCount").textContent = t.itemCount;
  $("#fabTotal").textContent = money(t.total);
  $("#cartFab").hidden = !t.itemCount;
}

const lookupCustomer = debounce(async (phone) => {
  const c = cart();
  const p = normPhone(phone);
  if (!validPhone(p)) return;
  const found = await findCustomer(p).catch(() => null);
  if (normPhone(c.customer?.phone) !== p) return;
  c.customer = { ...c.customer, phone: p, found: !!found, points: found?.points || 0, orderCount: found?.orderCount || 0, name: c.customer?.name || found?.name || "" };
  c.points = Math.min(c.points || 0, c.customer.points);
  saveCarts();
  renderCart();
  $("#custPhone")?.focus();
  const el = $("#custPhone"); if (el) el.setSelectionRange(el.value.length, el.value.length);
}, 350);

// ---------------- Thanh toán ----------------
function buildOrder(c, payment) {
  const t = cartTotals(c);
  const pv = catalog.settings.loyalty.pointValue;
  return {
    type: "pos",
    items: c.lines.map(({ key, ...l }) => ({ ...l, lineTotal: lineTotal(l) })),
    itemCount: t.itemCount,
    subtotal: t.subtotal,
    discount: t.discount,
    discounts: {
      promo: t.promoDiscount ? { id: t.promo.id, name: t.promo.name, amount: t.promoDiscount } : null,
      manual: t.manualDiscount ? { ...c.manual, amount: t.manualDiscount } : null,
      points: t.pointsDiscount ? { points: Math.ceil(t.pointsDiscount / pv), amount: t.pointsDiscount } : null,
    },
    shippingFee: 0,
    total: t.total,
    payment,
    customer: c.customer?.phone || c.customer?.name ? { phone: normPhone(c.customer.phone), name: c.customer.name || "" } : null,
    note: c.note || "",
    createdBy: { uid: user.uid, name: user.name },
    shiftId: shift?.id || null,
  };
}

async function ensureShift() {
  if (shift) return true;
  return openShiftDialog();
}

async function checkout() {
  const c = cart();
  if (!c.lines.length) return;
  if (!(await ensureShift())) return;
  const t = cartTotals(c);
  const s = catalog.settings;
  let method = "cash";
  let received = t.total;
  const draftForQR = { number: 0, total: t.total };
  const qr = vietQR(s.bank, t.total, transferNote(draftForQR, s));
  const suggestions = [...new Set([t.total, Math.ceil(t.total / 10000) * 10000, Math.ceil(t.total / 50000) * 50000, Math.ceil(t.total / 100000) * 100000, 200000, 500000].filter((v) => v >= t.total))].slice(0, 4);

  const m = openModal(`
    <div class="pay-total"><div class="lbl">Khách cần trả</div><div class="amt tnum">${money(t.total)}</div><div class="muted small">${t.itemCount} món${c.customer?.phone ? " · " + esc(c.customer.phone) : ""}</div></div>
    <div class="seg" id="paySeg"><button class="active" data-m="cash"><i class='fa-solid fa-money-bill-wave'></i> Tiền mặt</button><button data-m="transfer"><i class='fa-solid fa-building-columns'></i> Chuyển khoản</button></div>
    <div id="payCash" class="mt-3">
      <label class="field"><span>Khách đưa</span><input class="input amount-input" id="received" inputmode="numeric" value="${num(t.total)}"></label>
      <div class="quick-cash">${suggestions.map((v) => `<button data-v="${v}">${num(v)}</button>`).join("")}</div>
      <div class="change-box" id="changeBox"><span>Tiền thối</span><span id="change">0đ</span></div>
    </div>
    <div id="payTransfer" class="mt-3" hidden>
      ${qr ? `<div class="qr-box"><img src="${qr}" alt="Mã QR chuyển khoản"><p class="small mt-2">${esc(s.bank.accountName || "")} · ${esc(s.bank.accountNo)}</p></div>`
        : `<div class="warn-box">Chưa cài tài khoản ngân hàng. Chủ quán vào <b>Quản lý → Cài đặt</b> để hiện mã QR.</div>`}
      <p class="muted small c mt-2">Kiểm tra app ngân hàng đã nhận tiền rồi bấm xác nhận.</p>
    </div>
    <div class="row wrap gap-3 mt-3">
      <label class="check"><input type="checkbox" id="pBill" ${device.autoPrintBill ? "checked" : ""}> In bill</label>
      <label class="check"><input type="checkbox" id="pLabel" ${device.autoPrintLabel ? "checked" : ""}> In tem ly</label>
    </div>`, {
    title: "Thanh toán", size: "sm",
    footer: `<button class="btn btn-ghost" data-act="cancel">Quay lại</button><button class="btn btn-primary btn-lg grow" id="confirmPay">Xác nhận thanh toán <span class="kbd">Enter</span></button>`,
  });
  const el = m.el;
  const recvInput = el.querySelector("#received");
  const updChange = () => {
    received = toNumber(recvInput.value);
    const ch = received - t.total;
    el.querySelector("#change").textContent = (ch < 0 ? "Thiếu " : "") + money(Math.abs(ch));
    el.querySelector("#changeBox").classList.toggle("neg", ch < 0);
  };
  recvInput.addEventListener("input", () => {
    const pos = recvInput.value.length - recvInput.selectionStart;
    const v = toNumber(recvInput.value);
    recvInput.value = v ? num(v) : "";
    recvInput.setSelectionRange(recvInput.value.length - pos, recvInput.value.length - pos);
    updChange();
  });
  recvInput.addEventListener("focus", () => recvInput.select());
  el.querySelectorAll(".quick-cash button").forEach((b) => (b.onclick = () => { recvInput.value = num(b.dataset.v); updChange(); }));
  el.querySelectorAll("#paySeg button").forEach((b) => (b.onclick = () => {
    method = b.dataset.m;
    el.querySelectorAll("#paySeg button").forEach((x) => x.classList.toggle("active", x === b));
    el.querySelector("#payCash").hidden = method !== "cash";
    el.querySelector("#payTransfer").hidden = method !== "transfer";
  }));
  el.querySelector('[data-act="cancel"]').onclick = () => m.close();
  el.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.target.matches("button")) { e.preventDefault(); el.querySelector("#confirmPay").click(); } });
  setTimeout(() => recvInput.focus(), 80);
  updChange();

  el.querySelector("#confirmPay").onclick = (e) => busy(e.currentTarget, async () => {
    if (method === "cash" && received < t.total) { toast("Tiền khách đưa chưa đủ", "warn"); recvInput.focus(); return; }
    const payment = method === "cash"
      ? { method, paid: true, received, change: received - t.total }
      : { method, paid: true };
    const pBill = el.querySelector("#pBill").checked, pLabel = el.querySelector("#pLabel").checked;
    device.autoPrintBill = pBill; device.autoPrintLabel = pLabel; saveDevice();
    try {
      const { order, synced } = await placePosOrder(buildOrder(c, payment), catalog.settings);
      m.close();
      if (pLabel) await printLabels(order, catalog.settings, catalog.categories);
      if (pBill) await printBill(order, catalog.settings);
      // Xoá giỏ hiện tại
      if (carts.length > 1) { carts.splice(cartIdx, 1); cartIdx = Math.max(0, cartIdx - 1); }
      else carts[0] = newCart(1);
      afterCartChange();
      closeMobileCart();
      toast(synced ? `Đã lưu đơn ${orderCode(order)}${method === "cash" && payment.change ? " · thối " + money(payment.change) : ""}` : `Đã lưu đơn ${orderCode(order)} trên máy — sẽ tự đồng bộ khi có mạng (đừng tải lại trang)`, synced ? "success" : "warn", synced ? 3500 : 6000);
      $("#search").focus();
    } catch (err) {
      console.error(err);
      toast("Không lưu được đơn: " + (err.message || err), "error", 6000);
    }
  });
}

function draftOrder() {
  const c = cart();
  return { ...buildOrder(c, null), createdAt: Date.now(), number: 0 };
}

// ---------------- Ca làm việc ----------------
function renderShift() {
  const b = $("#shiftBtn");
  b.classList.toggle("closed", !shift);
  $("#shiftLabel").textContent = shift ? `Ca ${fmtTime(shift.openedAt)}` : "Chưa mở ca";
}
function openShiftDialog() {
  return new Promise((resolve) => {
    let ok = false;
    const m = openModal(`
      <p class="small mb-3">Mở ca để bắt đầu bán hàng. Nhập số tiền mặt đang có trong két (tiền lẻ đầu ca).</p>
      <label class="field"><span>Tiền đầu ca</span><input class="input amount-input" id="openCash" inputmode="numeric" value="0" autofocus></label>`, {
      title: "Mở ca bán hàng", size: "sm",
      footer: `<button class="btn btn-ghost" data-act="x">Để sau</button><button class="btn btn-primary" id="doOpen">Mở ca</button>`,
      onClose: () => resolve(ok),
    });
    const input = m.el.querySelector("#openCash");
    input.addEventListener("input", () => { const v = toNumber(input.value); input.value = v ? num(v) : ""; });
    input.addEventListener("focus", () => input.select());
    input.addEventListener("keydown", (e) => e.key === "Enter" && m.el.querySelector("#doOpen").click());
    m.el.querySelector('[data-act="x"]').onclick = () => m.close();
    m.el.querySelector("#doOpen").onclick = (e) => busy(e.currentTarget, async () => {
      try {
        shift = await openShift(toNumber(input.value), user);
        renderShift();
        toast("Đã mở ca", "success");
        ok = true; m.close();
      } catch (err) { toast("Không mở được ca: " + err.message, "error"); }
    });
  });
}
async function shiftDialog() {
  if (!shift) return openShiftDialog();
  const list = await ordersOfShift(shift.id).catch(() => orders.filter((o) => o.shiftId === shift.id));
  const sum = summarizeShift(shift, list);
  const m = openModal(`
    <div class="small muted mb-3">Mở lúc ${fmtDateTime(shift.openedAt)} bởi ${esc(shift.openedBy?.name || "")}</div>
    <div class="kpis mb-3">
      <div class="kpi-s"><div class="v">${sum.orders}</div><div class="l">Đơn hoàn tất</div></div>
      <div class="kpi-s"><div class="v">${num(sum.items)}</div><div class="l">Số món</div></div>
      <div class="kpi-s"><div class="v">${money(sum.revenue)}</div><div class="l">Doanh thu</div></div>
    </div>
    <div class="sum-row"><span>Tiền đầu ca</span><b>${money(shift.openingCash)}</b></div>
    <div class="sum-row"><span>Thu tiền mặt</span><b>${money(sum.cashSales)}</b></div>
    <div class="sum-row"><span>Chuyển khoản</span><b>${money(sum.transferSales)}</b></div>
    <div class="sum-row"><span>Đơn huỷ</span><b>${sum.cancelled}</b></div>
    <div class="sum-row total"><span>Tiền mặt phải có</span><span>${money(sum.expectedCash)}</span></div>
    <hr class="divider">
    <label class="field"><span>Tiền mặt đếm thực tế</span><input class="input amount-input" id="counted" inputmode="numeric" value="${num(sum.expectedCash)}"></label>
    <div class="change-box" id="diffBox"><span>Chênh lệch</span><span id="diff">0đ</span></div>
    <label class="field mt-3"><span>Ghi chú</span><input class="input" id="shiftNote" placeholder="VD: đã rút 500k nộp chủ"></label>`, {
    title: "Đóng ca / chốt két", size: "sm",
    footer: `<button class="btn btn-ghost" data-act="x">Đóng</button><button class="btn btn-dark" id="doClose">Chốt & đóng ca</button>`,
  });
  const input = m.el.querySelector("#counted");
  const upd = () => {
    const v = toNumber(input.value);
    input.value = v ? num(v) : "";
    const d = v - sum.expectedCash;
    m.el.querySelector("#diff").textContent = (d > 0 ? "+" : d < 0 ? "−" : "") + money(Math.abs(d));
    m.el.querySelector("#diffBox").classList.toggle("neg", d !== 0);
  };
  input.addEventListener("input", upd);
  input.addEventListener("focus", () => input.select());
  upd();
  m.el.querySelector('[data-act="x"]').onclick = () => m.close();
  m.el.querySelector("#doClose").onclick = (e) => busy(e.currentTarget, async () => {
    if (!(await confirmDialog({ title: "Đóng ca?", message: "Sau khi đóng ca, cần mở ca mới để bán tiếp.", okText: "Đóng ca" }))) return;
    try {
      await closeShift(shift, { countedCash: toNumber(input.value), note: m.el.querySelector("#shiftNote").value, summary: sum }, user);
      toast("Đã đóng ca", "success");
      m.close();
    } catch (err) { toast("Lỗi: " + err.message, "error"); }
  });
}

// ---------------- Đơn online & đơn hôm nay ----------------
let knownPending = null;
let beepTimer = null;
function onOrders(list) {
  orders = list;
  const active = list.filter((o) => o.source === "online" && ["pending", "confirmed", "ready"].includes(o.status));
  const pending = active.filter((o) => o.status === "pending");
  const badge = $("#onlineCount");
  badge.hidden = !active.length;
  badge.textContent = active.length;
  badge.style.background = pending.length ? "var(--danger)" : "var(--warn)";
  // Báo có đơn mới
  const ids = new Set(pending.map((o) => o.id));
  if (knownPending) {
    const fresh = pending.filter((o) => !knownPending.has(o.id));
    if (fresh.length) {
      toast(`Có ${fresh.length} đơn online mới!`, "warn", 6000);
      if (device.sound) beep(4);
      if (document.hidden && "Notification" in window && Notification.permission === "granted")
        new Notification("Đơn online mới", { body: fresh.map((o) => `${orderCode(o)} · ${money(o.total)}`).join(", "), icon: "assets/img/icons/icon-192.png" });
    }
  }
  knownPending = ids;
  clearInterval(beepTimer);
  if (pending.length && device.sound) beepTimer = setInterval(() => beep(2), 30000);
  document.title = (pending.length ? `(${pending.length}) ` : "") + "Bán hàng · " + (catalog?.settings.shopName || "MER");
  if (drawer?.kind === "online") renderOnlineDrawer();
  if (drawer?.kind === "today") renderTodayDrawer();
}

let drawer = null;
function openDrawer(kind, title) {
  closeDrawer();
  const back = html(`<div class="drawer-backdrop"></div>`);
  const el = html(`<aside class="drawer" role="dialog" aria-label="${esc(title)}"><div class="drawer-head"><h3>${title}</h3><button class="icon-btn" aria-label="Đóng"><i class='fa-solid fa-xmark'></i></button></div><div class="drawer-body"></div></aside>`);
  document.body.append(back, el);
  requestAnimationFrame(() => { back.classList.add("show"); el.classList.add("show"); });
  back.onclick = closeDrawer;
  el.querySelector(".drawer-head .icon-btn").onclick = closeDrawer;
  drawer = { kind, el, back, body: el.querySelector(".drawer-body"), filter: "all" };
}
function closeDrawer() {
  if (!drawer) return;
  const { el, back } = drawer;
  el.classList.remove("show"); back.classList.remove("show");
  setTimeout(() => { el.remove(); back.remove(); }, 250);
  drawer = null;
}

function renderOnlineDrawer() {
  const list = orders.filter((o) => o.source === "online" && ["pending", "confirmed", "ready"].includes(o.status))
    .sort((a, b) => a.createdAt - b.createdAt);
  const s = catalog.settings;
  drawer.body.innerHTML = list.length ? list.map((o) => {
    const issues = verifyOrderPrices(o, catalog.products, catalog.toppings);
    return `<div class="ocard ${o.status}" data-id="${esc(o.id)}">
      <div class="ocard-head"><span class="ocard-num">${orderCode(o)}</span>${statusBadge(o.status)}</div>
      <div class="small"><b>${esc(o.customer?.name || "Khách")}</b> · <a href="tel:${esc(o.customer?.phone)}">${esc(o.customer?.phone || "")}</a> · <span class="muted">${timeAgo(o.createdAt)}</span></div>
      <div class="small">${TYPE_LABEL[o.type] || ""}${o.customer?.address ? " · <i class='fa-solid fa-location-dot'></i> " + esc(o.customer.address) : ""}</div>
      <div class="ocard-items">${itemsHTML(o.items, { compact: true })}</div>
      ${o.note ? `<div class="warn-box"><i class='fa-solid fa-note-sticky'></i> ${esc(o.note)}</div>` : ""}
      ${issues.length ? `<div class="warn-box mt-1"><i class='fa-solid fa-triangle-exclamation'></i> Giá khác menu: ${issues.map(esc).join("; ")}</div>` : ""}
      <div class="sum-row mt-1"><span>${PAY_LABEL[o.payment?.method] || ""}${o.discounts?.promo ? " · KM " + esc(o.discounts.promo.name) : ""}${o.shippingFee ? " · ship " + money(o.shippingFee) : ""}</span><b>${money(o.total)}</b></div>
      <div class="ocard-actions">
        ${o.status === "pending" ? `<button class="btn btn-primary btn-sm" data-act="confirm"><i class='fa-solid fa-check'></i> Nhận đơn</button>` : ""}
        ${o.status === "confirmed" ? `<button class="btn btn-sm btn-dark" data-act="ready">Đã pha xong</button>` : ""}
        ${o.status !== "pending" ? `<button class="btn btn-ok btn-sm" data-act="complete">Hoàn tất & thu tiền</button>` : ""}
        <button class="btn btn-outline btn-sm" data-act="labels"><i class='fa-solid fa-tag'></i> Tem</button>
        <button class="btn btn-outline btn-sm" data-act="bill"><i class='fa-solid fa-print'></i> Bill</button>
        <button class="btn btn-ghost btn-sm text-danger" data-act="cancel">Huỷ</button>
      </div></div>`;
  }).join("") : `<div class="empty"><div class="em-ic"><i class='fa-solid fa-motorcycle'></i></div>Không có đơn online đang chờ.<br><span class="small">Đơn mới sẽ hiện ở đây kèm âm báo.</span></div>`;
  drawer.body.querySelectorAll(".ocard").forEach((card) => {
    const o = orders.find((x) => x.id === card.dataset.id);
    card.querySelectorAll("[data-act]").forEach((b) => (b.onclick = () => busy(b, async () => {
      const act = b.dataset.act;
      try {
        if (act === "confirm") { await setOrderStatus(o, "confirmed", { confirmedBy: { uid: user.uid, name: user.name } }); if (device.autoPrintLabel) printLabels(o, s, catalog.categories); }
        if (act === "ready") await setOrderStatus(o, "ready");
        if (act === "complete") {
          if (!(await ensureShift())) return;
          const ok = await confirmDialog({ title: `Hoàn tất đơn ${orderCode(o)}?`, message: `Xác nhận đã giao món và thu <b>${money(o.total)}</b> (${PAY_LABEL[o.payment?.method] || "tiền mặt"}).`, okText: "Hoàn tất" });
          if (!ok) return;
          await completeOrder(o, s, { shiftId: shift?.id, user });
          toast(`Đơn ${orderCode(o)} hoàn tất`, "success");
        }
        if (act === "labels") printLabels(o, s, catalog.categories);
        if (act === "bill") printBill(o, s);
        if (act === "cancel") await askCancel(o, { user, catalog });
      } catch (err) { toast("Lỗi: " + err.message, "error"); }
    })));
  });
}

function renderTodayDrawer() {
  const today = orders.filter((o) => o.createdAt >= startOfDay());
  const done = today.filter((o) => o.status === "completed");
  const f = drawer.filter;
  const list = today.filter((o) => f === "all" || (f === "cancelled" ? o.status === "cancelled" : f === "online" ? o.source === "online" : o.status === "completed"));
  drawer.body.innerHTML = `
    <div class="kpis">
      <div class="kpi-s"><div class="v">${done.length}</div><div class="l">Đơn hoàn tất</div></div>
      <div class="kpi-s"><div class="v">${num(done.reduce((s, o) => s + (o.itemCount || 0), 0))}</div><div class="l">Số món</div></div>
      <div class="kpi-s"><div class="v">${money(done.reduce((s, o) => s + (o.total || 0), 0))}</div><div class="l">Doanh thu</div></div>
    </div>
    <div class="chips">${[["all", "Tất cả"], ["completed", "Hoàn tất"], ["online", "Online"], ["cancelled", "Đã huỷ"]].map(([k, v]) => `<button class="chip ${f === k ? "active" : ""}" data-f="${k}">${v}</button>`).join("")}</div>
    ${list.length ? list.map((o) => `<div class="olist-row ${o.status}" data-id="${esc(o.id)}">
      <div><div class="b">${orderCode(o)}</div><div class="muted xs">${fmtTime(o.createdAt)}</div></div>
      <div class="grow small ellipsis">${(o.items || []).map((l) => `${l.qty} ${esc(l.name)}`).join(", ")}<div class="xs muted">${PAY_LABEL[o.payment?.method] || ""} ${o.customer?.name ? "· " + esc(o.customer.name) : ""}</div></div>
      <div class="r"><div class="b amt">${money(o.total)}</div>${o.status !== "completed" ? statusBadge(o.status) : o.source === "online" ? '<span class="badge badge-info">Online</span>' : ""}</div>
    </div>`).join("") : `<div class="empty"><div class="em-ic"><i class='fa-solid fa-receipt'></i></div>Chưa có đơn</div>`}`;
  drawer.body.querySelectorAll("[data-f]").forEach((b) => (b.onclick = () => { drawer.filter = b.dataset.f; renderTodayDrawer(); }));
  drawer.body.querySelectorAll(".olist-row").forEach((r) => (r.onclick = () => {
    const o = orders.find((x) => x.id === r.dataset.id);
    openOrderDetail(o, { catalog, user });
  }));
}

// ---------------- Menu người dùng ----------------
function userMenu(btn) {
  document.querySelector(".dropdown")?.remove();
  const r = btn.getBoundingClientRect();
  const dd = html(`<div class="dropdown" style="top:${r.bottom + 6}px;right:${Math.max(8, innerWidth - r.right)}px">
    <div class="dd-head"><b>${esc(user.name)}</b><div class="muted xs">${user.role === "owner" ? "Chủ quán" : "Nhân viên"}</div></div>
    ${user.role === "owner" ? `<a href="admin.html"><i class='fa-solid fa-gauge-high'></i> Trang quản lý</a>` : ""}
    <button data-a="device"><i class='fa-solid fa-print'></i> Cài đặt in & âm báo</button>
    <button data-a="notify"><i class='fa-solid fa-bell'></i> Bật thông báo trình duyệt</button>
    <button data-a="keys"><i class='fa-solid fa-keyboard'></i> Phím tắt</button>
    <button data-a="pw"><i class='fa-solid fa-key'></i> Đổi mật khẩu</button>
    <a href="index.html" target="_blank"><i class='fa-solid fa-globe'></i> Xem trang khách</a>
    <button data-a="logout" class="text-danger"><i class='fa-solid fa-right-from-bracket'></i> Đăng xuất</button>
  </div>`);
  document.body.appendChild(dd);
  const off = (e) => { if (!dd.contains(e.target)) { dd.remove(); document.removeEventListener("mousedown", off); } };
  setTimeout(() => document.addEventListener("mousedown", off));
  dd.onclick = async (e) => {
    const a = e.target.closest("[data-a]")?.dataset.a;
    if (!a) return;
    dd.remove();
    if (a === "logout") {
      if (pendingWrites() && !(await confirmDialog({ title: "Còn dữ liệu chưa đồng bộ", message: "Đăng xuất bây giờ có thể mất đơn chưa lưu lên máy chủ. Vẫn đăng xuất?", danger: true, okText: "Đăng xuất" }))) return;
      logout();
    }
    if (a === "device") deviceDialog();
    if (a === "keys") openModal(`<table class="table"><tbody>
      ${[["F1", "In tem ly cho đơn đang chọn"], ["F2", "In phiếu tạm tính"], ["F3", "Thanh toán"], ["F4", "Xoá đơn đang chọn"], ["/", "Tìm món"], ["Enter", "Xác nhận trong hộp thoại"], ["Esc", "Đóng hộp thoại"]]
        .map(([k, v]) => `<tr><td><span class="kbd" style="font-size:13px">${k}</span></td><td>${v}</td></tr>`).join("")}</tbody></table>`, { title: "Phím tắt", size: "sm" });
    if (a === "notify") {
      if (!("Notification" in window)) return toast("Trình duyệt không hỗ trợ thông báo", "warn");
      const p = await Notification.requestPermission();
      toast(p === "granted" ? "Đã bật thông báo đơn online" : "Thông báo bị chặn", p === "granted" ? "success" : "warn");
    }
    if (a === "pw") {
      const m = openModal(`<label class="field"><span>Mật khẩu hiện tại</span><input class="input" type="password" id="pw0" autocomplete="current-password"></label>
        <label class="field"><span>Mật khẩu mới (≥ 6 ký tự)</span><input class="input" type="password" id="pw1" autocomplete="new-password"></label>`,
        { title: "Đổi mật khẩu", size: "sm", footer: `<button class="btn btn-primary" id="pwOk">Đổi mật khẩu</button>` });
      m.el.querySelector("#pwOk").onclick = (e) => busy(e.currentTarget, async () => {
        try { await changeMyPassword(m.el.querySelector("#pw0").value, m.el.querySelector("#pw1").value); toast("Đã đổi mật khẩu", "success"); m.close(); }
        catch (err) { toast(authError(err), "error"); }
      });
    }
  };
}
function deviceDialog() {
  const m = openModal(`
    <p class="small muted mb-3">Cài đặt riêng cho máy này.</p>
    <div class="col gap-3">
      <label class="switch"><input type="checkbox" id="d1" ${device.autoPrintBill ? "checked" : ""}> Tự in bill sau khi thanh toán</label>
      <label class="switch"><input type="checkbox" id="d2" ${device.autoPrintLabel ? "checked" : ""}> Tự in tem ly sau khi thanh toán / nhận đơn online</label>
      <label class="switch"><input type="checkbox" id="d3" ${device.sound ? "checked" : ""}> Âm báo khi có đơn online</label>
    </div>
    <p class="small muted mt-3">Mẹo: Trên Chrome, chạy với tham số <code>--kiosk-printing</code> để in thẳng ra máy in mặc định, không hiện hộp thoại in.</p>`,
  { title: "Cài đặt in & âm báo", size: "sm", footer: `<button class="btn btn-outline" id="testBeep"><i class='fa-solid fa-bell'></i> Thử âm báo</button><button class="btn btn-primary" id="dOk">Lưu</button>` });
  m.el.querySelector("#testBeep").onclick = () => beep(3);
  m.el.querySelector("#dOk").onclick = () => {
    device.autoPrintBill = m.el.querySelector("#d1").checked;
    device.autoPrintLabel = m.el.querySelector("#d2").checked;
    device.sound = m.el.querySelector("#d3").checked;
    saveDevice(); m.close(); toast("Đã lưu", "success");
  };
}

// ---------------- Mobile ----------------
const openMobileCart = () => $("#cartPane").classList.add("open");
const closeMobileCart = () => $("#cartPane").classList.remove("open");

// ---------------- Sự kiện ----------------
function bindUI() {
  $("#search").addEventListener("input", debounce((e) => { searchText = e.target.value.trim(); renderProducts(); }, 120));
  $("#search").addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      const first = $(".pcard:not(.out) .pc-size");
      if (first) { first.click(); e.target.select(); }
    }
    if (e.key === "Escape") { e.target.value = ""; searchText = ""; renderProducts(); }
  });
  $("#cats").addEventListener("click", (e) => {
    const b = e.target.closest("[data-cat]");
    if (!b) return;
    activeCat = b.dataset.cat;
    searchText = ""; $("#search").value = "";
    renderCats(); renderProducts();
  });
  $("#products").addEventListener("click", (e) => {
    const add = e.target.closest("[data-add]");
    if (add) return quickAdd(add.dataset.add, add.dataset.size);
    const open = e.target.closest("[data-open]");
    if (open) openOptions(open.dataset.open);
  });

  $("#cartTabs").addEventListener("click", (e) => {
    const x = e.target.closest("[data-close]");
    if (x) {
      e.stopPropagation();
      const i = +x.dataset.close;
      const doClose = () => { carts.splice(i, 1); cartIdx = Math.min(cartIdx, carts.length - 1); afterCartChange(); };
      if (carts[i].lines.length) confirmDialog({ title: `Đóng ${carts[i].name}?`, message: "Các món trong đơn này sẽ bị xoá.", danger: true, okText: "Đóng đơn" }).then((ok) => ok && doClose());
      else doClose();
      return;
    }
    if (e.target.closest("#addCart")) {
      const n = Math.max(0, ...carts.map((c) => +c.name.replace(/\D/g, "") || 0)) + 1;
      carts.push(newCart(n)); cartIdx = carts.length - 1; afterCartChange(); return;
    }
    if (e.target.closest("#closeCart")) return closeMobileCart();
    const t = e.target.closest("[data-tab]");
    if (t) { cartIdx = +t.dataset.tab; afterCartChange(); }
  });
  $("#cartTabs").addEventListener("dblclick", async (e) => {
    const t = e.target.closest("[data-tab]");
    if (!t) return;
    const name = await promptDialog({ title: "Đổi tên đơn", label: "Tên (VD: Bàn 3, Anh Nam…)", value: carts[+t.dataset.tab].name });
    if (name) { carts[+t.dataset.tab].name = name; afterCartChange(); }
  });

  $("#cartCustomer").addEventListener("input", (e) => {
    const c = cart();
    if (e.target.id === "custPhone") {
      const p = normPhone(e.target.value);
      c.customer = { phone: p, name: c.customer?.name || "" };
      c.points = 0;
      saveCarts();
      if (validPhone(p)) lookupCustomer(p);
      else if (!p) { c.customer = c.customer?.name ? { name: c.customer.name } : null; saveCarts(); }
    }
    if (e.target.id === "custName") { c.customer = { ...(c.customer || {}), name: e.target.value }; saveCarts(); }
  });
  $("#cartCustomer").addEventListener("click", async (e) => {
    if (!e.target.closest("#usePoints")) return;
    const c = cart();
    const pv = catalog.settings.loyalty.pointValue;
    const maxByTotal = Math.floor((cartTotals({ ...c, points: 0 }).total) / pv);
    const max = Math.min(c.customer.points, maxByTotal);
    const v = await promptDialog({ title: "Dùng điểm tích luỹ", label: `Khách có ${num(c.customer.points)} điểm (1 điểm = ${money(pv)}). Dùng tối đa ${num(max)} điểm:`, value: String(c.points || max), type: "number" });
    if (v === null) return;
    c.points = Math.max(0, Math.min(max, Math.floor(toNumber(v))));
    afterCartChange();
  });

  $("#cartLines").addEventListener("click", (e) => {
    const c = cart();
    const inc = e.target.closest("[data-inc]"), dec = e.target.closest("[data-dec]"), del = e.target.closest("[data-del]"), edit = e.target.closest("[data-edit]");
    if (inc) { c.lines[+inc.dataset.inc].qty++; }
    else if (dec) { const l = c.lines[+dec.dataset.dec]; if (l.qty > 1) l.qty--; else c.lines.splice(+dec.dataset.dec, 1); }
    else if (del) { c.lines.splice(+del.dataset.del, 1); }
    else if (edit) { const l = c.lines[+edit.dataset.edit]; return openOptions(l.productId, +edit.dataset.edit); }
    else return;
    c.lines.forEach((l) => (l.lineTotal = lineTotal(l)));
    afterCartChange();
  });

  $("#cartSummary").addEventListener("change", (e) => {
    if (e.target.id === "promoSel") { cart().promoMode = e.target.value; afterCartChange(); }
  });
  $("#cartSummary").addEventListener("click", async (e) => {
    const c = cart();
    if (e.target.closest("#manualBtn")) {
      const m = openModal(`
        <div class="seg mb-3" id="mType"><button data-t="percent" class="${c.manual?.type !== "amount" ? "active" : ""}">Theo %</button><button data-t="amount" class="${c.manual?.type === "amount" ? "active" : ""}">Theo số tiền</button></div>
        <label class="field"><span>Giá trị giảm</span><input class="input amount-input" id="mVal" inputmode="numeric" value="${c.manual?.value || ""}" autofocus></label>
        <div class="chips" id="mQuick">${[5, 10, 15, 20, 50].map((v) => `<button class="chip" data-v="${v}">${v}%</button>`).join("")}</div>`,
      { title: "Giảm giá cho đơn", size: "sm", footer: `<button class="btn btn-ghost" id="mClear">Bỏ giảm giá</button><button class="btn btn-primary" id="mOk">Áp dụng</button>` });
      let type = c.manual?.type || "percent";
      m.el.querySelectorAll("#mType button").forEach((b) => (b.onclick = () => { type = b.dataset.t; m.el.querySelectorAll("#mType button").forEach((x) => x.classList.toggle("active", x === b)); m.el.querySelector("#mQuick").hidden = type !== "percent"; }));
      m.el.querySelector("#mQuick").hidden = type !== "percent";
      m.el.querySelectorAll("#mQuick [data-v]").forEach((b) => (b.onclick = () => { m.el.querySelector("#mVal").value = b.dataset.v; }));
      const apply = () => { const v = toNumber(m.el.querySelector("#mVal").value); c.manual = v > 0 ? { type, value: v } : null; m.close(); afterCartChange(); };
      m.el.querySelector("#mOk").onclick = apply;
      m.el.querySelector("#mVal").addEventListener("keydown", (ev) => ev.key === "Enter" && apply());
      m.el.querySelector("#mClear").onclick = () => { c.manual = null; m.close(); afterCartChange(); };
    }
    if (e.target.closest("#noteBtn")) {
      const v = await promptDialog({ title: "Ghi chú đơn", label: "Ghi chú (in trên bill)", value: c.note || "", placeholder: "VD: Bàn 3, mang đi…" });
      if (v !== null) { c.note = v; afterCartChange(); }
    }
  });

  $("#payBtn").onclick = checkout;
  $("#clearBtn").onclick = clearCart;
  $("#draftBtn").onclick = () => cart().lines.length ? printBill(draftOrder(), catalog.settings, { draft: true }) : toast("Đơn trống", "info");
  $("#labelBtn").onclick = () => cart().lines.length ? printLabels(draftOrder(), catalog.settings, catalog.categories).then((ok) => ok === false && toast("Không có món cần in tem", "info")) : toast("Đơn trống", "info");
  $("#shiftBtn").onclick = shiftDialog;
  $("#onlineBtn").onclick = () => { openDrawer("online", "Đơn online"); renderOnlineDrawer(); };
  $("#todayBtn").onclick = () => { openDrawer("today", "Đơn hôm nay"); renderTodayDrawer(); };
  $("#userBtn").onclick = (e) => userMenu(e.currentTarget);
  $("#cartFab").onclick = openMobileCart;

  document.addEventListener("keydown", (e) => {
    const modalOpen = document.querySelector(".modal-backdrop");
    if (e.key === "/" && !modalOpen && !e.target.matches("input,textarea,select")) { e.preventDefault(); $("#search").focus(); return; }
    if (modalOpen) return;
    const map = { F1: "#labelBtn", F2: "#draftBtn", F3: "#payBtn", F4: "#clearBtn" };
    if (map[e.key]) { e.preventDefault(); $(map[e.key]).click(); }
  });
  window.addEventListener("beforeunload", (e) => {
    if (pendingWrites() > 0) { e.preventDefault(); e.returnValue = ""; }
  });
}

async function clearCart() {
  const c = cart();
  if (!c.lines.length && !c.customer) return;
  if (!(await confirmDialog({ title: "Xoá đơn đang chọn?", message: "Tất cả món trong đơn sẽ bị xoá.", danger: true, okText: "Xoá đơn" }))) return;
  carts[cartIdx] = { ...newCart(1), name: c.name };
  afterCartChange();
}

// Service worker (PWA)
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
