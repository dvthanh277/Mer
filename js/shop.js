// ================= Trang khách: menu, giỏ hàng, đặt món online, theo dõi đơn =================
import {
  $, $$, esc, money, num, toast, openModal, busy, debounce, normalize, productImage, hm, fmtTime, fmtDateTime,
  orderCode, normPhone, validPhone, html, toNumber,
} from "./utils.js";
import { watchCatalog, cachedCatalog, placeOnlineOrder, getVal } from "./db.js";
import { db, ref, onValue } from "./firebase.js";
import { addLine, computeTotals, lineOptions, lineTotal, unitPrice, checkPromo, bestAutoPromo, promoAmount } from "./cart.js";
import { openProductSheet } from "./product-sheet.js";
import { vietQR, transferNote } from "./print.js";
import { STATUS } from "./orders-ui.js";

let catalog = cachedCatalog();
let searchText = "";
const CART_KEY = "mer_shop_cart", ME_KEY = "mer_customer", MY_KEY = "mer_my_orders";
let cart = JSON.parse(localStorage.getItem(CART_KEY) || "[]");
const me = JSON.parse(localStorage.getItem(ME_KEY) || "{}");
let myOrders = JSON.parse(localStorage.getItem(MY_KEY) || "[]").filter((o) => Date.now() - o.createdAt < 3 * 86400000);
let code = { text: "", promo: null, msg: "" };
let checkout = { type: null, pay: null };
const saveCart = () => localStorage.setItem(CART_KEY, JSON.stringify(cart));
const saveMy = () => localStorage.setItem(MY_KEY, JSON.stringify(myOrders));

// ---------------- Giờ mở cửa ----------------
function openState(s) {
  const d = new Date(), m = d.getHours() * 60 + d.getMinutes();
  const a = hm(s.hours.open), b = hm(s.hours.close);
  const open = a <= b ? m >= a && m < b : m >= a || m < b;
  return { open, text: open ? `Đang mở cửa · đóng lúc ${s.hours.close}` : `Đã đóng cửa · mở lúc ${s.hours.open}` };
}
const canOrder = () => catalog.settings.online.enabled && openState(catalog.settings).open;

// ---------------- Render ----------------
function renderInfo() {
  const s = catalog.settings;
  document.title = `${s.shopName} — Menu & đặt món online`;
  ["#tName", "#hName", "#fName"].forEach((id) => ($(id).textContent = s.shopName));
  $("#hSlogan").textContent = s.slogan;
  $("#hAddr").textContent = s.address;
  $("#hHours").textContent = `${s.hours.open} – ${s.hours.close} hằng ngày`;
  const st = openState(s);
  $("#openBadge").textContent = st.text;
  $("#openBadge").classList.toggle("closed", !st.open);
  const tel = String(s.phone).replace(/[^\d+]/g, "");
  $("#callBtn").href = "tel:" + tel;
  $("#iAddr").textContent = s.address;
  $("#iNote").textContent = s.addressNote || "";
  $("#iHours").textContent = `${s.hours.open} – ${s.hours.close}`;
  const mapUrl = s.mapUrl || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(s.address)}`;
  $("#mapBtn").href = mapUrl;
  const zalo = s.zalo ? (/^https?:/.test(s.zalo) ? s.zalo : `https://zalo.me/${String(s.zalo).replace(/\D/g, "")}`) : "";
  $("#iContact").innerHTML = `<a class="btn btn-outline btn-sm" href="tel:${esc(tel)}"><i class='fa-solid fa-phone'></i> ${esc(s.phone)}</a>
    ${zalo ? `<a class="btn btn-outline btn-sm" href="${esc(zalo)}" target="_blank" rel="noopener"><i class='fa-solid fa-comment-dots'></i> Nhắn Zalo</a>` : ""}
    ${s.facebook ? `<a class="btn btn-outline btn-sm" href="${esc(s.facebook)}" target="_blank" rel="noopener"><i class='fa-brands fa-facebook'></i> Facebook</a>` : ""}`;
  $("#year").textContent = new Date().getFullYear();
  const notices = [];
  if (s.online.notice) notices.push(esc(s.online.notice));
  if (!s.online.enabled) notices.push("Quán đang tạm ngưng nhận đơn online. Bạn vẫn có thể xem menu và gọi điện đặt món.");
  else if (!st.open) notices.push(`Quán đang đóng cửa, nhận đơn online từ ${s.hours.open}.`);
  $("#notice").hidden = !notices.length;
  $("#notice").innerHTML = notices.join("<br>");
  const promos = (catalog.promotions || []).filter((p) => checkPromo({ ...p, minSubtotal: 0 }, { subtotal: 0, channel: "online" }).ok || (p.days?.length || p.timeFrom));
  $("#promos").hidden = !promos.length;
  $("#promos").innerHTML = promos.map((p) => `<div class="promo-card"><b><i class='fa-solid fa-gift'></i> ${esc(p.name)}</b><span>${p.type === "percent" ? `Giảm ${p.value}%` : `Giảm ${money(p.value)}`}${p.minSubtotal ? ` cho đơn từ ${money(p.minSubtotal)}` : ""}${p.timeFrom ? ` · ${p.timeFrom}–${p.timeTo}` : ""}</span></div>`).join("");
  const ld = { "@context": "https://schema.org", "@type": "CafeOrCoffeeShop", name: s.shopName, telephone: s.phone, servesCuisine: "Trà sữa",
    address: { "@type": "PostalAddress", streetAddress: s.address, addressCountry: "VN" },
    openingHours: `Mo-Su ${s.hours.open}-${s.hours.close}`, url: location.href.split("#")[0] };
  $("#ld").textContent = JSON.stringify(ld);
}

const visible = () => catalog.products.filter((p) => p.active !== false);
function renderMenu() {
  const cats = catalog.categories.filter((c) => c.active !== false);
  const sold = catalog.stats || {};
  const best = new Set(visible().filter((p) => (sold[p.id] || 0) > 0).sort((a, b) => (sold[b.id] || 0) - (sold[a.id] || 0)).slice(0, 5).map((p) => p.id));
  const inCart = {};
  cart.forEach((l) => (inCart[l.productId] = (inCart[l.productId] || 0) + l.qty));
  const card = (p) => {
    const min = Math.min(...(p.sizes || []).map((s) => toNumber(s.price)));
    return `<button class="scard ${p.soldOut ? "out" : ""}" data-id="${esc(p.id)}" ${p.soldOut ? "disabled" : ""} aria-label="${esc(p.name)}">
      ${p.soldOut ? `<span class="sc-tag">Tạm hết</span>` : best.has(p.id) ? `<span class="sc-tag"><i class='fa-solid fa-fire'></i> Bán chạy</span>` : p.featured ? `<span class="sc-tag"><i class='fa-solid fa-star'></i> Nổi bật</span>` : ""}
      ${inCart[p.id] ? `<span class="sc-qty">${inCart[p.id]}</span>` : ""}
      <img loading="lazy" src="${productImage(p, catalog.images)}" alt="${esc(p.name)}">
      <div class="sc-body"><div class="sc-name">${esc(p.name)}</div>${p.description ? `<div class="sc-desc">${esc(p.description)}</div>` : ""}
        <div class="sc-foot"><span class="sc-price">${(p.sizes || []).length > 1 ? "từ " : ""}${money(min)}</span><span class="sc-add"><i class='fa-solid fa-plus'></i></span></div></div></button>`;
  };
  let list = visible();
  if (searchText) {
    const q = normalize(searchText);
    list = list.filter((p) => normalize(p.name + " " + (p.description || "")).includes(q));
    $("#menuList").innerHTML = list.length ? `<div class="cat-block"><h2>Kết quả cho “${esc(searchText)}”</h2><div class="shop-grid">${list.map(card).join("")}</div></div>`
      : `<div class="empty"><div class="em-ic"><i class='fa-solid fa-magnifying-glass'></i></div>Không tìm thấy món phù hợp</div>`;
  } else {
    $("#menuList").innerHTML = cats.map((c) => {
      const items = list.filter((p) => p.categoryId === c.id);
      return items.length ? `<div class="cat-block" id="cat-${esc(c.id)}"><h2>${esc(c.name)}</h2><div class="shop-grid">${items.map(card).join("")}</div></div>` : "";
    }).join("") || `<div class="empty"><div class="em-ic"><i class='fa-solid fa-mug-hot'></i></div>Menu đang được cập nhật</div>`;
  }
  $("#cats").innerHTML = cats.filter((c) => list.some((p) => p.categoryId === c.id)).map((c) => `<a class="chip" href="#cat-${esc(c.id)}" data-cat="${esc(c.id)}">${esc(c.name)}</a>`).join("");
  $("#cats").hidden = !!searchText;
  spy();
}
function renderCartBadge() {
  const t = totals();
  $("#cartCount").textContent = t.itemCount;
  $("#fabCount").textContent = t.itemCount;
  $("#fabTotal").textContent = money(t.total);
  $("#cartFab").hidden = !t.itemCount;
}

// Đánh dấu danh mục đang xem
const spy = debounce(() => {
  const blocks = $$(".cat-block[id]");
  let cur = blocks[0]?.id;
  for (const b of blocks) if (b.getBoundingClientRect().top < 180) cur = b.id;
  $$("#cats .chip").forEach((c) => {
    const on = "cat-" + c.dataset.cat === cur;
    c.classList.toggle("active", on);
    if (on) c.scrollIntoView({ block: "nearest", inline: "center" });
  });
}, 60);

// ---------------- Giỏ hàng & thanh toán ----------------
function promoFor(subtotal) {
  const ctx = { subtotal, channel: "online" };
  if (code.promo && checkPromo(code.promo, ctx).ok) return code.promo;
  return bestAutoPromo(catalog.promotions, ctx);
}
function totals() {
  if (!catalog) return computeTotals([]);
  const sub = computeTotals(cart).subtotal;
  const promo = promoFor(sub);
  const s = catalog.settings.online;
  return { ...computeTotals(cart, { promo, shippingFee: checkout.type === "delivery" ? s.deliveryFee : 0 }), promo };
}

function addProduct(p) {
  openProductSheet(p, catalog, {
    showImage: true, submitText: "Thêm vào giỏ",
    onSubmit: (line) => { addLine(cart, line); saveCart(); renderMenu(); renderCartBadge(); toast(`Đã thêm ${line.qty} ${line.name}`, "success", 1800); },
  });
}

let cartModal = null;
function openCart() {
  const s = catalog.settings;
  const types = [s.online.pickup && ["pickup", "<i class='fa-solid fa-person-walking'></i> Tự đến lấy"], s.online.delivery && ["delivery", "<i class='fa-solid fa-motorcycle'></i> Giao tận nơi"]].filter(Boolean);
  const pays = [s.online.cash && ["cash", "<i class='fa-solid fa-money-bill-wave'></i> Tiền mặt khi nhận"], s.online.transfer && s.bank?.accountNo && ["transfer", "<i class='fa-solid fa-building-columns'></i> Chuyển khoản"]].filter(Boolean);
  if (!types.some(([k]) => k === checkout.type)) checkout.type = types[0]?.[0] || "pickup";
  if (!pays.some(([k]) => k === checkout.pay)) checkout.pay = pays[0]?.[0] || "cash";
  cartModal = openModal(`<div id="ckBody"></div>`, {
    title: "Giỏ hàng của bạn", size: "md", sheet: true,
    footer: `<div class="grow"><div class="muted xs">Tổng thanh toán</div><div class="b" id="ckTotal" style="font-size:20px"></div></div><button class="btn btn-primary btn-lg" id="placeBtn">Đặt món</button>`,
    onClose: () => (cartModal = null),
  });
  cartModal.el.querySelector(".modal").classList.add("cart-sheet");
  drawCart(types, pays);
  cartModal.el.querySelector("#placeBtn").onclick = (e) => busy(e.currentTarget, () => place(types));
}
function drawCart(types, pays) {
  if (!cartModal) return;
  const s = catalog.settings;
  const t = totals();
  const body = cartModal.el.querySelector("#ckBody");
  const st = openState(s);
  if (!cart.length) {
    body.innerHTML = `<div class="empty"><div class="em-ic"><i class='fa-solid fa-cart-shopping'></i></div>Giỏ hàng trống<br><button class="btn btn-primary mt-3" id="goMenu">Xem menu</button></div>`;
    body.querySelector("#goMenu").onclick = () => { cartModal.close(); location.hash = "#menu"; };
    cartModal.el.querySelector(".modal-foot").hidden = true;
    return;
  }
  cartModal.el.querySelector(".modal-foot").hidden = false;
  body.innerHTML = `
    ${!canOrder() ? `<div class="closed-box mb-3">${!s.online.enabled ? "Quán đang tạm ngưng nhận đơn online." : `Quán đang đóng cửa — nhận đơn từ ${s.hours.open} đến ${s.hours.close}.`} Vui lòng gọi <a href="tel:${esc(s.phone)}">${esc(s.phone)}</a>.</div>` : ""}
    <div>${cart.map((l, i) => {
      const opt = lineOptions(l);
      return `<div class="cline"><div><div class="cl-name">${esc(l.name)}</div>${opt ? `<div class="cl-opt">${esc(opt)}</div>` : ""}
        ${l.toppings.length ? `<div class="cl-tp">+ ${l.toppings.map((x) => esc(x.name) + (x.qty > 1 ? " x" + x.qty : "")).join(", ")}</div>` : ""}${l.note ? `<div class="cl-opt"><i class='fa-solid fa-note-sticky'></i> ${esc(l.note)}</div>` : ""}</div>
        <div class="cl-price">${money(lineTotal(l))}<div class="cl-unit">${num(unitPrice(l))}/ly</div></div>
        <div class="cl-ctrl"><div class="stepper"><button data-dec="${i}" aria-label="Bớt"><i class='fa-solid fa-minus'></i></button><span>${l.qty}</span><button data-inc="${i}" aria-label="Thêm"><i class='fa-solid fa-plus'></i></button></div><button class="icon-btn" data-del="${i}" aria-label="Xoá"><i class='fa-solid fa-trash-can'></i></button></div></div>`;
    }).join("")}</div>

    <div class="ck-section"><h4>Mã giảm giá</h4>
      <div class="promo-row"><input class="input" id="codeIn" placeholder="Nhập mã (nếu có)" value="${esc(code.text)}" style="text-transform:uppercase"><button class="btn btn-outline" id="codeBtn">Áp dụng</button></div>
      ${code.msg ? `<div class="promo-msg ${code.promo ? "text-ok" : "text-danger"}">${esc(code.msg)}</div>` : ""}</div>

    <div class="ck-section"><h4>Hình thức nhận</h4>
      <div class="seg" id="typeSeg">${types.map(([k, v]) => `<button data-t="${k}" class="${checkout.type === k ? "active" : ""}">${v}</button>`).join("")}</div>
      ${checkout.type === "delivery" ? `<p class="muted xs mt-1">Phí giao hàng ${money(s.online.deliveryFee)}. Quán sẽ gọi xác nhận trước khi giao.</p>` : `<p class="muted xs mt-1">Đến quán: ${esc(s.address)}</p>`}</div>

    <div class="ck-section"><h4>Thông tin của bạn</h4>
      <div class="grid-2">
        <label class="field"><span>Tên *</span><input class="input" id="cName" value="${esc(me.name || "")}" autocomplete="name" maxlength="50"></label>
        <label class="field"><span>Số điện thoại *</span><input class="input" id="cPhone" value="${esc(me.phone || "")}" inputmode="tel" autocomplete="tel" maxlength="15"></label>
      </div>
      ${checkout.type === "delivery" ? `<label class="field"><span>Địa chỉ giao hàng *</span><input class="input" id="cAddr" value="${esc(me.address || "")}" autocomplete="street-address" maxlength="200"></label>` : ""}
      <label class="field"><span>Ghi chú cho quán</span><input class="input" id="cNote" maxlength="200" placeholder="VD: lấy lúc 15h, gọi trước khi giao…"></label>
    </div>

    <div class="ck-section"><h4>Thanh toán</h4>
      <div class="seg" id="paySeg">${pays.map(([k, v]) => `<button data-p="${k}" class="${checkout.pay === k ? "active" : ""}">${v}</button>`).join("")}</div>
      ${checkout.pay === "transfer" ? `<p class="muted xs mt-1">Mã QR chuyển khoản sẽ hiện sau khi đặt món.</p>` : ""}</div>

    <div class="ck-section card-lite">
      <div class="sum-row"><span>Tạm tính (${t.itemCount} món)</span><span>${money(t.subtotal)}</span></div>
      ${t.promoDiscount ? `<div class="sum-row text-ok"><span><i class='fa-solid fa-gift'></i> ${esc(t.promo.name)}</span><span>−${money(t.promoDiscount)}</span></div>` : ""}
      ${t.shippingFee ? `<div class="sum-row"><span>Phí giao hàng</span><span>${money(t.shippingFee)}</span></div>` : ""}
      <div class="sum-row total"><span>Tổng cộng</span><span>${money(t.total)}</span></div>
      ${s.loyalty.enabled ? `<p class="muted xs mt-1"><i class='fa-solid fa-star'></i> Tích điểm theo số điện thoại: mỗi ${money(s.loyalty.earnPer)} được 1 điểm, dùng điểm khi mua tại quán.</p>` : ""}
    </div>`;
  cartModal.el.querySelector("#ckTotal").textContent = money(t.total);
  const place = cartModal.el.querySelector("#placeBtn");
  place.disabled = !canOrder();
  place.textContent = s.online.minOrder && t.subtotal < s.online.minOrder ? `Tối thiểu ${money(s.online.minOrder)}` : "Đặt món";

  // Lưu những gì khách đã gõ trước khi vẽ lại
  const keep = () => {
    me.name = body.querySelector("#cName")?.value ?? me.name;
    me.phone = body.querySelector("#cPhone")?.value ?? me.phone;
    if (body.querySelector("#cAddr")) me.address = body.querySelector("#cAddr").value;
  };
  body.onclick = async (e) => {
    const inc = e.target.closest("[data-inc]"), dec = e.target.closest("[data-dec]"), del = e.target.closest("[data-del]");
    const tb = e.target.closest("[data-t]"), pb = e.target.closest("[data-p]");
    if (inc || dec || del) {
      keep();
      if (inc) cart[+inc.dataset.inc].qty++;
      if (dec) { const l = cart[+dec.dataset.dec]; if (l.qty > 1) l.qty--; else cart.splice(+dec.dataset.dec, 1); }
      if (del) cart.splice(+del.dataset.del, 1);
      cart.forEach((l) => (l.lineTotal = lineTotal(l)));
      saveCart(); renderMenu(); renderCartBadge(); drawCart(types, pays);
    }
    if (tb) { keep(); checkout.type = tb.dataset.t; renderCartBadge(); drawCart(types, pays); }
    if (pb) { keep(); checkout.pay = pb.dataset.p; drawCart(types, pays); }
    if (e.target.closest("#codeBtn")) {
      keep();
      const c = body.querySelector("#codeIn").value.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
      code = { text: c, promo: null, msg: "" };
      if (c) {
        const p = await getVal(`promoCodes/${c}`).catch(() => null);
        if (!p) code.msg = "Mã không hợp lệ hoặc đã hết hạn";
        else {
          const chk = checkPromo(p, { subtotal: computeTotals(cart).subtotal, channel: "online" });
          code.promo = p;
          code.msg = chk.ok ? `Đã áp dụng: ${p.name} (−${money(promoAmount(p, computeTotals(cart).subtotal))})` : chk.reason;
          if (!chk.ok) code.promo = p; // vẫn giữ để tự áp dụng khi đủ điều kiện
        }
      }
      drawCart(types, pays);
    }
  };
}

async function place(types) {
  const s = catalog.settings;
  const el = cartModal.el;
  const name = el.querySelector("#cName").value.trim();
  const phone = normPhone(el.querySelector("#cPhone").value);
  const addr = el.querySelector("#cAddr")?.value.trim() || "";
  const note = el.querySelector("#cNote").value.trim();
  const mark = (id) => { const i = el.querySelector(id); i?.classList.add("invalid"); i?.focus(); };
  if (!canOrder()) return toast("Quán chưa nhận đơn lúc này", "warn");
  if (!name) { mark("#cName"); return toast("Vui lòng nhập tên", "warn"); }
  if (!validPhone(phone)) { mark("#cPhone"); return toast("Số điện thoại chưa đúng", "warn"); }
  if (checkout.type === "delivery" && addr.length < 6) { mark("#cAddr"); return toast("Vui lòng nhập địa chỉ giao hàng", "warn"); }
  const t = totals();
  if (s.online.minOrder && t.subtotal < s.online.minOrder) return toast(`Đơn tối thiểu ${money(s.online.minOrder)}`, "warn");
  // Kiểm tra món còn bán & giá mới nhất
  for (const l of cart) {
    const p = catalog.products.find((x) => x.id === l.productId);
    if (!p || p.active === false || p.soldOut) return toast(`${l.name} hiện đã hết, vui lòng bỏ khỏi giỏ`, "warn", 4000);
    const sz = (p.sizes || []).find((x) => x.name === l.size);
    if (!sz) return toast(`${l.name}: size ${l.size} không còn bán`, "warn");
    l.price = toNumber(sz.price);
    l.toppings = l.toppings.map((tp) => { const x = catalog.toppings.find((y) => y.id === tp.id); return x ? { ...tp, price: toNumber(x.price) } : tp; });
    l.lineTotal = lineTotal(l);
  }
  const tt = totals();
  Object.assign(me, { name, phone, address: addr || me.address || "" });
  localStorage.setItem(ME_KEY, JSON.stringify(me));
  try {
    const order = await placeOnlineOrder({
      type: checkout.type,
      items: cart.map(({ key, ...l }) => ({ ...l, cost: 0, lineTotal: lineTotal(l), toppings: l.toppings.map((x) => ({ ...x, cost: 0 })) })),
      itemCount: tt.itemCount, subtotal: tt.subtotal, discount: tt.discount,
      discounts: { promo: tt.promoDiscount ? { id: tt.promo.id || "", name: tt.promo.name, amount: tt.promoDiscount } : null },
      shippingFee: tt.shippingFee, total: tt.total,
      payment: { method: checkout.pay, paid: false },
      customer: { name, phone, address: checkout.type === "delivery" ? addr : "" },
      note,
    });
    myOrders.unshift({ id: order.id, number: order.number, createdAt: order.createdAt, total: order.total, items: order.items.map((l) => `${l.qty} ${l.name}`).join(", "), pay: checkout.pay });
    saveMy();
    cart = []; saveCart(); code = { text: "", promo: null, msg: "" };
    cartModal.close();
    renderMenu(); renderCartBadge(); renderMyBtn();
    track(order.id);
  } catch (err) {
    console.error(err);
    toast("Chưa gửi được đơn. Kiểm tra mạng hoặc gọi quán: " + s.phone, "error", 6000);
  }
}

// ---------------- Theo dõi đơn ----------------
const STEPS = { pickup: [["pending", "Đã gửi"], ["confirmed", "Đang pha"], ["ready", "Mời lấy"], ["completed", "Hoàn tất"]],
  delivery: [["pending", "Đã gửi"], ["confirmed", "Đang pha"], ["ready", "Đang giao"], ["completed", "Đã giao"]] };
const MSG = {
  pending: "Đơn đã gửi — đang chờ quán xác nhận",
  confirmed: "Quán đã nhận đơn và đang pha chế",
  ready: { pickup: "Món đã xong — mời bạn đến lấy!", delivery: "Món đang trên đường giao tới bạn" },
  completed: "Hoàn tất. Cảm ơn bạn!",
  cancelled: "Đơn đã bị huỷ",
};
function track(id) {
  const local = myOrders.find((o) => o.id === id) || {};
  const s = catalog.settings;
  let unsub = null;
  const m = openModal(`<div id="trk"><div class="skeleton" style="height:160px"></div></div>`, { title: "Theo dõi đơn hàng", size: "sm", onClose: () => unsub?.() });
  unsub = onValue(ref(db, `orderStatus/${id}`), (snap) => {
    const st = snap.val();
    const box = m.el.querySelector("#trk");
    if (!box) return;
    if (!st) { box.innerHTML = `<div class="empty">Không tìm thấy đơn</div>`; return; }
    const steps = STEPS[st.type] || STEPS.pickup;
    const idx = steps.findIndex(([k]) => k === st.status);
    const msg = typeof MSG[st.status] === "object" ? MSG[st.status][st.type] || MSG[st.status].pickup : MSG[st.status];
    const qr = st.paymentMethod === "transfer" && !st.paid && st.status !== "cancelled" ? vietQR(s.bank, st.total, transferNote({ number: st.number }, s)) : "";
    box.innerHTML = `
      <div class="track-head"><div class="muted small">Mã đơn của bạn</div><div class="num">${orderCode({ number: st.number })}</div>
        <div class="st ${st.status === "cancelled" ? "text-danger" : ""}">${msg}</div>
        ${st.cancelReason ? `<div class="muted small">Lý do: ${esc(st.cancelReason)}</div>` : ""}</div>
      ${st.status !== "cancelled" ? `<div class="steps">${steps.map(([k, v], i) => `<div class="st ${i < idx || st.status === "completed" ? "done" : i === idx ? "now" : ""}">${v}</div>`).join("")}</div>` : ""}
      <div class="card-lite mt-3 small"><div>${esc(local.items || "")}</div><div class="sum-row mt-1"><span>Đặt lúc ${fmtTime(st.createdAt)}</span><b>${money(st.total)}</b></div></div>
      ${qr ? `<div class="track-qr"><p class="b mb-2">Quét mã để chuyển khoản ${money(st.total)}</p><img src="${qr}" alt="Mã QR chuyển khoản"><p class="muted xs mt-1">${esc(s.bank.accountName || "")} · ${esc(s.bank.accountNo)}<br>Nội dung: ${esc(transferNote({ number: st.number }, s))}</p></div>` : ""}
      <a class="btn btn-outline btn-block mt-3" href="tel:${esc(String(s.phone).replace(/[^\d+]/g, ""))}"><i class='fa-solid fa-phone'></i> Gọi quán ${esc(s.phone)}</a>`;
    const mo = myOrders.find((o) => o.id === id);
    if (mo && mo.status !== st.status) {
      if (mo.status && st.status === "ready") toast(typeof MSG.ready === "object" ? MSG.ready[st.type] || MSG.ready.pickup : "", "success", 6000);
      mo.status = st.status; saveMy(); renderMyBtn();
    }
  });
  return m;
}

function renderMyBtn() {
  const active = myOrders.filter((o) => !["completed", "cancelled"].includes(o.status));
  $("#myOrdersBtn").hidden = !myOrders.length;
  $("#myCount").hidden = !active.length;
  $("#myCount").textContent = active.length;
}
function openMyOrders() {
  const m = openModal(myOrders.map((o) => `<div class="my-order" data-id="${esc(o.id)}">
    <div class="b" style="font-size:18px;color:var(--brand)">${orderCode(o)}</div>
    <div class="grow small"><div class="ellipsis">${esc(o.items)}</div><div class="muted xs">${fmtDateTime(o.createdAt)}</div></div>
    <div class="r"><b>${money(o.total)}</b><div class="xs">${STATUS[o.status || "pending"]?.label || ""}</div></div></div>`).join("") || `<div class="empty">Chưa có đơn</div>`,
  { title: "Đơn của tôi", size: "sm" });
  m.el.querySelectorAll("[data-id]").forEach((r) => (r.onclick = () => { m.close(); track(r.dataset.id); }));
}

// Theo dõi trạng thái các đơn gần đây để cập nhật huy hiệu
function watchMine() {
  myOrders.filter((o) => !["completed", "cancelled"].includes(o.status)).forEach((o) => {
    onValue(ref(db, `orderStatus/${o.id}/status`), (s) => {
      const v = s.val();
      if (!v) return;
      if (o.status && o.status !== v && v === "ready") toast(`Đơn ${orderCode(o)}: món đã sẵn sàng!`, "success", 6000);
      o.status = v; saveMy(); renderMyBtn();
    });
  });
}

// ---------------- Khởi động ----------------
function renderAll() {
  if (!catalog) return;
  renderInfo(); renderMenu(); renderCartBadge();
}
renderAll();
renderMyBtn();
watchMine();
const trackId = new URLSearchParams(location.search).get("order");
let tracked = false;
watchCatalog((c) => {
  catalog = c;
  renderAll();
  if (trackId && !tracked) { tracked = true; track(trackId); }
}, { promotions: "public" });

$("#menuList").addEventListener("click", (e) => {
  const c = e.target.closest(".scard");
  if (!c || c.disabled) return;
  const p = catalog.products.find((x) => x.id === c.dataset.id);
  if (p) addProduct(p);
});
$("#search").addEventListener("input", debounce((e) => { searchText = e.target.value.trim(); renderMenu(); }, 150));
$("#cats").addEventListener("click", (e) => {
  const a = e.target.closest("a.chip");
  if (!a) return;
  e.preventDefault();
  document.getElementById("cat-" + a.dataset.cat)?.scrollIntoView({ behavior: "smooth" });
});
$("#cartBtn").onclick = openCart;
$("#cartFab").onclick = openCart;
$("#myOrdersBtn").onclick = openMyOrders;
window.addEventListener("scroll", () => { $("#top").classList.toggle("scrolled", scrollY > 10); spy(); }, { passive: true });
setInterval(() => catalog && renderInfo(), 60000);


if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
