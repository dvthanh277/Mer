// Hộp chọn tuỳ chọn món: size, đường, đá, topping, ghi chú, số lượng — dùng chung POS & trang khách
import { esc, money, openModal, productImage } from "./utils.js";
import { makeLine, unitPrice } from "./cart.js";

export const categoryOf = (catalog, p) => catalog.categories.find((c) => c.id === p.categoryId);
export const isDrink = (catalog, p) => (categoryOf(catalog, p)?.kind || "drink") === "drink";
export const allowToppings = (catalog, p) => p.allowToppings ?? isDrink(catalog, p);

/**
 * Mở hộp chọn món.
 * opts: { initial: line (khi sửa), submitText, showImage, base, onSubmit(line) }
 */
export function openProductSheet(product, catalog, opts = {}) {
  const s = catalog.settings;
  const init = opts.initial || {};
  const drink = isDrink(catalog, product);
  const sizes = product.sizes || [];
  let size = init.size || sizes[0]?.name;
  let sugar = init.sugar ?? "";
  let ice = init.ice ?? "";
  let qty = init.qty || 1;
  const tq = {};
  (init.toppings || []).forEach((t) => (tq[t.id] = t.qty));
  const toppings = allowToppings(catalog, product) ? catalog.toppings.filter((t) => t.active !== false) : [];

  const sizeHTML = sizes.length > 1 || (sizes[0] && sizes[0].name && sizes[0].name !== "M")
    ? `<div class="opt-group"><div class="opt-title">Size</div><div class="chips">${sizes.map((z) =>
        `<label class="chip-radio"><input type="radio" name="size" value="${esc(z.name)}" ${z.name === size ? "checked" : ""}><span class="chip">${esc(z.name)} <small>${money(z.price)}</small></span></label>`).join("")}</div></div>`
    : "";
  const levelHTML = (title, name, levels, cur) => levels?.length ? `<div class="opt-group"><div class="opt-title">${title}</div><div class="chips">
      ${levels.map((v) => `<label class="chip-radio"><input type="radio" name="${name}" value="${esc(v)}" ${v === cur ? "checked" : ""}><span class="chip">${esc(v)}</span></label>`).join("")}</div></div>` : "";

  const body = `
    <div class="psheet">
      ${opts.showImage ? `<img class="psheet-img" src="${productImage(product, catalog.images, opts.base || "")}" alt="">` : ""}
      <div class="psheet-head">
        <h3>${esc(product.name)}</h3>
        ${product.description ? `<p class="muted small">${esc(product.description)}</p>` : ""}
      </div>
      ${sizeHTML}
      ${drink ? levelHTML("Mức đường", "sugar", s.sugarLevels, sugar) : ""}
      ${drink ? levelHTML("Mức đá", "ice", s.iceLevels, ice) : ""}
      ${toppings.length ? `<div class="opt-group"><div class="opt-title">Topping <span class="muted xs">(tuỳ chọn)</span></div>
        <div class="tp-list">${toppings.map((t) => `
          <div class="tp-row ${t.soldOut ? "is-out" : ""}" data-tp="${esc(t.id)}" data-sizes="${esc((t.onlySizes || []).join(","))}">
            <div class="grow"><div class="b small">${esc(t.name)}</div><div class="muted xs">+${money(t.price)}${t.soldOut ? " · Hết" : ""}</div></div>
            <div class="stepper"><button type="button" data-d="-1" aria-label="Bớt"><i class='fa-solid fa-minus'></i></button><span>${tq[t.id] || 0}</span><button type="button" data-d="1" aria-label="Thêm" ${t.soldOut ? "disabled" : ""}><i class='fa-solid fa-plus'></i></button></div>
          </div>`).join("")}</div></div>` : ""}
      <div class="opt-group"><div class="opt-title">Ghi chú</div>
        <input class="input" name="note" maxlength="120" placeholder="VD: ít ngọt, thêm đá riêng…" value="${esc(init.note || "")}"></div>
    </div>`;

  const m = openModal(body, {
    title: "", size: "md", sheet: true,
    footer: `<div class="stepper stepper-lg"><button type="button" data-q="-1" aria-label="Bớt"><i class='fa-solid fa-minus'></i></button><span id="ps-qty">${qty}</span><button type="button" data-q="1" aria-label="Thêm"><i class='fa-solid fa-plus'></i></button></div>
             <button class="btn btn-primary btn-lg grow" id="ps-submit"></button>`,
  });
  m.el.querySelector(".modal").classList.add("modal-product");
  const root = m.el;

  const build = () => makeLine(product, size, {
    toppings: toppings.filter((t) => tq[t.id] > 0).map((t) => ({ ...t, qty: tq[t.id] })),
    sugar, ice, note: root.querySelector('[name="note"]').value, qty,
  });
  const refresh = () => {
    // Ẩn topping không dùng cho size hiện tại (vd. "Up size" chỉ cho size M)
    root.querySelectorAll(".tp-row").forEach((row) => {
      const only = row.dataset.sizes ? row.dataset.sizes.split(",") : [];
      const hide = only.length && !only.includes(size);
      row.hidden = !!hide;
      if (hide) tq[row.dataset.tp] = 0;
      row.querySelector(".stepper span").textContent = tq[row.dataset.tp] || 0;
      row.classList.toggle("on", (tq[row.dataset.tp] || 0) > 0);
    });
    root.querySelector("#ps-qty").textContent = qty;
    const line = build();
    root.querySelector("#ps-submit").innerHTML = `${opts.submitText || "Thêm vào đơn"} · ${money(unitPrice(line) * qty)}`;
  };

  root.addEventListener("change", (e) => {
    if (e.target.name === "size") size = e.target.value;
    if (e.target.name === "sugar") sugar = e.target.value;
    if (e.target.name === "ice") ice = e.target.value;
    refresh();
  });
  // Bấm lại chip đường/đá đang chọn để bỏ chọn (về mặc định)
  root.addEventListener("click", (e) => {
    const lab = e.target.closest(".chip-radio");
    if (lab && e.target.tagName !== "INPUT") {
      const input = lab.querySelector("input");
      if ((input.name === "sugar" || input.name === "ice") && input.checked) {
        e.preventDefault();
        input.checked = false;
        if (input.name === "sugar") sugar = ""; else ice = "";
        refresh();
        return;
      }
    }
    const tpBtn = e.target.closest(".tp-row [data-d]");
    if (tpBtn) {
      const id = tpBtn.closest(".tp-row").dataset.tp;
      tq[id] = Math.max(0, Math.min(5, (tq[id] || 0) + Number(tpBtn.dataset.d)));
      refresh();
    }
    const qBtn = e.target.closest("[data-q]");
    if (qBtn) { qty = Math.max(1, Math.min(99, qty + Number(qBtn.dataset.q))); refresh(); }
  });
  root.querySelector("#ps-submit").addEventListener("click", () => {
    const line = build();
    m.close();
    opts.onSubmit?.(line);
  });
  root.querySelector('[name="note"]').addEventListener("keydown", (e) => { if (e.key === "Enter") root.querySelector("#ps-submit").click(); });
  refresh();
  return m;
}
