import { esc, money, num, normalize, openModal, confirmDialog, toast, busy, toNumber, productImage, resizeImage, clean, debounce } from "../utils.js";
import { db, ref, set, update, push, remove } from "../firebase.js";
import { MENU_IMAGES } from "./menu-images.js";

export const title = "Món";

export async function render(view, ctx) {
  let q = "", cat = "", st = "";
  view.innerHTML = `
    <div class="toolbar">
      <div class="search"><input class="input" id="q" placeholder="Tìm món…"></div>
      <select class="input" id="cat"></select>
      <select class="input" id="st"><option value="">Tất cả</option><option value="on">Đang bán</option><option value="out">Hết hàng</option><option value="off">Đã ẩn</option></select>
      <span class="grow"></span>
      <button class="btn btn-primary" id="add">＋ Thêm món</button>
    </div>
    <div class="card"><div class="table-wrap"><table class="table">
      <thead><tr><th style="width:60px">Thứ tự</th><th>Món</th><th>Danh mục</th><th>Giá</th><th class="r hide-md">Đã bán</th><th>Đang bán</th><th>Hết hàng</th><th></th></tr></thead>
      <tbody id="rows"></tbody></table></div></div>`;
  const $ = (s) => view.querySelector(s);

  const draw = () => {
    const c = ctx.catalog;
    $("#cat").innerHTML = `<option value="">Mọi danh mục</option>` + c.categories.map((x) => `<option value="${esc(x.id)}" ${x.id === cat ? "selected" : ""}>${esc(x.name)}</option>`).join("");
    const nq = normalize(q);
    const list = c.products.filter((p) => (!nq || normalize(p.name).includes(nq)) && (!cat || p.categoryId === cat) &&
      (!st || (st === "on" && p.active !== false && !p.soldOut) || (st === "out" && p.soldOut) || (st === "off" && p.active === false)));
    $("#rows").innerHTML = list.length ? list.map((p) => `
      <tr class="${p.active === false ? "inactive" : ""}" data-id="${esc(p.id)}">
        <td><div class="row" style="gap:2px"><button class="icon-btn" data-up title="Lên"><i class='fa-solid fa-chevron-up'></i></button><button class="icon-btn" data-down title="Xuống"><i class='fa-solid fa-chevron-down'></i></button></div></td>
        <td><div class="prod-cell"><img class="thumb" src="${productImage(p, c.images)}" alt=""><div><div class="b">${esc(p.name)}</div>${p.description ? `<div class="muted xs ellipsis" style="max-width:260px">${esc(p.description)}</div>` : ""}</div></div></td>
        <td class="small">${esc(c.categories.find((x) => x.id === p.categoryId)?.name || "—")}</td>
        <td class="small nowrap">${(p.sizes || []).map((s) => `${s.name ? `<span class="muted">${esc(s.name)}</span> ` : ""}${num(s.price)}`).join("<br>")}</td>
        <td class="r hide-md">${num(c.stats[p.id] || 0)}</td>
        <td><label class="switch"><input type="checkbox" data-toggle="active" ${p.active !== false ? "checked" : ""}></label></td>
        <td><label class="switch"><input type="checkbox" data-toggle="soldOut" ${p.soldOut ? "checked" : ""}></label></td>
        <td class="actions"><button class="btn btn-sm btn-soft" data-edit>Sửa</button> <button class="icon-btn" data-copy title="Nhân bản"><i class='fa-solid fa-copy'></i></button> <button class="icon-btn" data-del title="Xoá"><i class='fa-solid fa-trash-can'></i></button></td>
      </tr>`).join("") : `<tr><td colspan="8"><div class="empty"><div class="em-ic"><i class='fa-solid fa-mug-hot'></i></div>Chưa có món nào${c.categories.length ? "" : " — hãy tạo danh mục trước"}</div></td></tr>`;
  };
  draw();
  ctx.onCatalog(draw);

  $("#q").oninput = debounce((e) => { q = e.target.value; draw(); }, 120);
  $("#cat").onchange = (e) => { cat = e.target.value; draw(); };
  $("#st").onchange = (e) => { st = e.target.value; draw(); };
  $("#add").onclick = () => editProduct(null, ctx);

  $("#rows").addEventListener("change", async (e) => {
    const t = e.target.closest("[data-toggle]");
    if (!t) return;
    const id = t.closest("tr").dataset.id;
    try {
      await update(ref(db, `products/${id}`), { [t.dataset.toggle]: t.checked });
      toast(t.dataset.toggle === "soldOut" ? (t.checked ? "Đã báo hết hàng" : "Đã bán lại") : (t.checked ? "Đã hiện món" : "Đã ẩn món"), "success");
    } catch (err) { toast("Lỗi: " + err.message, "error"); t.checked = !t.checked; }
  });
  $("#rows").addEventListener("click", async (e) => {
    const tr = e.target.closest("tr[data-id]");
    if (!tr) return;
    const p = ctx.catalog.products.find((x) => x.id === tr.dataset.id);
    if (e.target.closest("[data-edit]")) editProduct(p, ctx);
    if (e.target.closest("[data-copy]")) editProduct({ ...p, id: null, __img: ctx.catalog.images[p.id], order: undefined, name: p.name + " (bản sao)" }, ctx);
    if (e.target.closest("[data-del]")) {
      if (!(await confirmDialog({ title: "Xoá món?", message: `Xoá <b>${esc(p.name)}</b> khỏi menu? Đơn cũ vẫn giữ nguyên. Nếu chỉ tạm ngưng bán, hãy tắt “Đang bán”.`, danger: true, okText: "Xoá" }))) return;
      await update(ref(db), { [`products/${p.id}`]: null, [`productImages/${p.id}`]: null });
      toast("Đã xoá món", "success");
    }
    const up = e.target.closest("[data-up]"), down = e.target.closest("[data-down]");
    if (up || down) {
      // Sắp xếp lại thứ tự trong cùng danh mục
      const same = ctx.catalog.products.filter((x) => x.categoryId === p.categoryId);
      const i = same.findIndex((x) => x.id === p.id);
      const j = up ? i - 1 : i + 1;
      if (j < 0 || j >= same.length) return;
      [same[i], same[j]] = [same[j], same[i]];
      const u = {};
      same.forEach((x, k) => (u[`products/${x.id}/order`] = k));
      await update(ref(db), u);
    }
  });
}

function editProduct(p, ctx) {
  const c = ctx.catalog;
  const isNew = !p?.id;
  p = p || { name: "", categoryId: c.categories[0]?.id || "", sizes: [{ name: "M", price: 0, cost: 0 }], active: true, soldOut: false, image: "", description: "" };
  let uploaded = p.id ? c.images[p.id] || null : (p.__img || null);
  let image = p.image || "";
  const sizeRow = (s = {}) => `<div class="size-row">
      <input class="input" data-k="name" placeholder="Size (M, L… để trống nếu 1 cỡ)" value="${esc(s.name || "")}">
      <input class="input" data-k="price" inputmode="numeric" placeholder="Giá bán" value="${s.price ? num(s.price) : ""}">
      <input class="input" data-k="cost" inputmode="numeric" placeholder="Giá vốn (tuỳ chọn)" value="${s.cost ? num(s.cost) : ""}">
      <button class="icon-btn" data-rm title="Xoá size"><i class='fa-solid fa-xmark'></i></button></div>`;
  const m = openModal(`
    <div class="img-pick mb-3">
      <img id="pimg" src="${uploaded || productImage({ ...p, image }, {})}" alt="">
      <div class="col" style="gap:6px">
        <label class="btn btn-outline btn-sm"><i class='fa-solid fa-camera'></i> Tải ảnh lên<input type="file" accept="image/*" id="file" hidden></label>
        <select class="input input-sm" id="builtin"><option value="">— hoặc chọn ảnh có sẵn —</option>${MENU_IMAGES.map((f) => `<option ${f === image ? "selected" : ""}>${f}</option>`).join("")}</select>
        <button class="btn btn-ghost btn-sm" id="noimg" type="button">Bỏ ảnh</button>
      </div>
    </div>
    <label class="field"><span>Tên món *</span><input class="input" id="name" value="${esc(p.name)}" maxlength="60" autofocus></label>
    <div class="grid-2">
      <label class="field"><span>Danh mục</span><select class="input" id="catSel">${c.categories.map((x) => `<option value="${esc(x.id)}" ${x.id === p.categoryId ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select></label>
      <label class="field"><span>Topping</span><select class="input" id="tp">
        <option value="">Theo danh mục</option><option value="yes" ${p.allowToppings === true ? "selected" : ""}>Cho thêm topping</option><option value="no" ${p.allowToppings === false ? "selected" : ""}>Không topping</option></select></label>
    </div>
    <label class="field"><span>Mô tả (hiện trên trang khách)</span><textarea class="input" id="desc" maxlength="200" rows="2">${esc(p.description || "")}</textarea></label>
    <div class="field"><span>Size & giá</span><div class="sizes-editor" id="sizes">${(p.sizes || []).map(sizeRow).join("")}</div>
      <button class="btn btn-soft btn-sm" id="addSize" type="button" style="align-self:flex-start">＋ Thêm size</button></div>
    <div class="row gap-3 wrap">
      <label class="switch"><input type="checkbox" id="active" ${p.active !== false ? "checked" : ""}> Đang bán</label>
      <label class="switch"><input type="checkbox" id="soldOut" ${p.soldOut ? "checked" : ""}> Hết hàng</label>
      <label class="switch"><input type="checkbox" id="featured" ${p.featured ? "checked" : ""}> Món nổi bật</label>
    </div>`, {
    title: isNew ? "Thêm món" : "Sửa món", size: "md",
    footer: `<button class="btn btn-ghost" data-x>Huỷ</button><button class="btn btn-primary" id="save">Lưu</button>`,
  });
  const el = m.el;
  el.querySelector("[data-x]").onclick = () => m.close();
  el.querySelector("#addSize").onclick = () => el.querySelector("#sizes").insertAdjacentHTML("beforeend", sizeRow({ name: ["M", "L", "XL"][el.querySelectorAll(".size-row").length] || "" }));
  el.querySelector("#sizes").addEventListener("click", (e) => { if (e.target.closest("[data-rm]") && el.querySelectorAll(".size-row").length > 1) e.target.closest(".size-row").remove(); });
  el.querySelector("#sizes").addEventListener("input", (e) => {
    if (e.target.dataset.k === "price" || e.target.dataset.k === "cost") { const v = toNumber(e.target.value); e.target.value = v ? num(v) : ""; }
  });
  el.querySelector("#file").onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    uploaded = await resizeImage(f, 480);
    image = "";
    el.querySelector("#builtin").value = "";
    el.querySelector("#pimg").src = uploaded;
    if (uploaded.length > 200000) toast("Ảnh khá nặng, nên dùng ảnh nhỏ hơn", "warn");
  };
  el.querySelector("#builtin").onchange = (e) => { image = e.target.value; uploaded = null; el.querySelector("#pimg").src = productImage({ image }, {}); };
  el.querySelector("#noimg").onclick = () => { image = ""; uploaded = null; el.querySelector("#builtin").value = ""; el.querySelector("#pimg").src = productImage({}, {}); };

  el.querySelector("#save").onclick = (e) => busy(e.currentTarget, async () => {
    const name = el.querySelector("#name").value.trim();
    if (!name) { el.querySelector("#name").classList.add("invalid"); return toast("Nhập tên món", "warn"); }
    const sizes = [...el.querySelectorAll(".size-row")].map((r) => ({
      name: r.querySelector('[data-k="name"]').value.trim(),
      price: toNumber(r.querySelector('[data-k="price"]').value),
      cost: toNumber(r.querySelector('[data-k="cost"]').value),
    }));
    if (!sizes.length || sizes.some((s) => !s.price)) return toast("Nhập giá cho mọi size", "warn");
    if (new Set(sizes.map((s) => s.name)).size !== sizes.length) return toast("Tên size bị trùng", "warn");
    const tpv = el.querySelector("#tp").value;
    const id = p.id || push(ref(db, "products")).key;
    const data = clean({
      ...Object.fromEntries(Object.entries(p).filter(([k]) => !["id", "__img"].includes(k))),
      name, categoryId: el.querySelector("#catSel").value, description: el.querySelector("#desc").value.trim(),
      sizes, image, active: el.querySelector("#active").checked, soldOut: el.querySelector("#soldOut").checked,
      featured: el.querySelector("#featured").checked,
      allowToppings: tpv === "yes" ? true : tpv === "no" ? false : null,
      order: p.order ?? c.products.length,
    });
    const u = { [`products/${id}`]: data };
    if (uploaded && uploaded !== c.images[id]) u[`productImages/${id}`] = uploaded;
    if (!uploaded) u[`productImages/${id}`] = null;
    try {
      await update(ref(db), u);
      toast(isNew ? "Đã thêm món" : "Đã lưu", "success");
      m.close();
    } catch (err) { toast("Lỗi: " + err.message, "error"); }
  });
}
