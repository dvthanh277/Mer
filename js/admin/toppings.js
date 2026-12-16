import { esc, num, money, openModal, confirmDialog, toast, busy, clean, toNumber } from "../utils.js";
import { db, ref, update, push } from "../firebase.js";

export const title = "Topping";

export async function render(view, ctx) {
  view.innerHTML = `
    <div class="toolbar"><p class="muted small grow">Topping hiện khi chọn món thuộc danh mục đồ uống. Có thể giới hạn topping chỉ dùng cho một số size (VD: “Up size” chỉ cho size M).</p>
      <button class="btn btn-primary" id="add">＋ Thêm topping</button></div>
    <div class="card"><div class="table-wrap"><table class="table">
      <thead><tr><th style="width:80px">Thứ tự</th><th>Tên</th><th class="r">Giá</th><th class="r">Giá vốn</th><th>Chỉ cho size</th><th>Đang bán</th><th>Hết</th><th></th></tr></thead>
      <tbody id="rows"></tbody></table></div></div>`;
  const draw = () => {
    const list = ctx.catalog.toppings;
    view.querySelector("#rows").innerHTML = list.length ? list.map((t) => `
      <tr data-id="${esc(t.id)}" class="${t.active === false ? "inactive" : ""}">
        <td><button class="icon-btn" data-up title="LÃªn"><i class='fa-solid fa-chevron-up'></i></button><button class="icon-btn" data-down title="Xuá»ng"><i class='fa-solid fa-chevron-down'></i></button></td>
        <td class="b">${esc(t.name)}</td><td class="r">${money(t.price)}</td><td class="r muted">${t.cost ? money(t.cost) : "—"}</td>
        <td>${(t.onlySizes || []).map((s) => `<span class="badge">${esc(s)}</span>`).join(" ") || '<span class="muted small">Mọi size</span>'}</td>
        <td><label class="switch"><input type="checkbox" data-t="active" ${t.active !== false ? "checked" : ""}></label></td>
        <td><label class="switch"><input type="checkbox" data-t="soldOut" ${t.soldOut ? "checked" : ""}></label></td>
        <td class="actions"><button class="btn btn-sm btn-soft" data-edit>Sửa</button> <button class="icon-btn" data-del><i class='fa-solid fa-trash-can'></i></button></td></tr>`).join("")
      : `<tr><td colspan="8"><div class="empty"><div class="em-ic"><i class='fa-solid fa-cookie-bite'></i></div>Chưa có topping</div></td></tr>`;
  };
  draw();
  ctx.onCatalog(draw);
  view.querySelector("#add").onclick = () => edit(null);
  view.querySelector("#rows").addEventListener("change", async (e) => {
    const t = e.target.closest("[data-t]");
    if (t) await update(ref(db, `toppings/${t.closest("tr").dataset.id}`), { [t.dataset.t]: t.checked });
  });
  view.querySelector("#rows").addEventListener("click", async (e) => {
    const tr = e.target.closest("tr[data-id]");
    if (!tr) return;
    const list = ctx.catalog.toppings;
    const i = list.findIndex((x) => x.id === tr.dataset.id);
    const t = list[i];
    if (e.target.closest("[data-edit]")) edit(t);
    if (e.target.closest("[data-del]") && await confirmDialog({ title: "Xoá topping?", message: `Xoá <b>${esc(t.name)}</b>?`, danger: true, okText: "Xoá" }))
      await update(ref(db), { [`toppings/${t.id}`]: null });
    const up = e.target.closest("[data-up]"), down = e.target.closest("[data-down]");
    if (up || down) {
      const j = up ? i - 1 : i + 1;
      if (j < 0 || j >= list.length) return;
      const arr = [...list];
      [arr[i], arr[j]] = [arr[j], arr[i]];
      const u = {};
      arr.forEach((x, k) => (u[`toppings/${x.id}/order`] = k));
      await update(ref(db), u);
    }
  });

  function edit(t) {
    const isNew = !t;
    t = t || { name: "", price: 0, cost: 0, active: true };
    const allSizes = [...new Set(ctx.catalog.products.flatMap((p) => (p.sizes || []).map((s) => s.name)).filter(Boolean))];
    const m = openModal(`
      <label class="field"><span>Tên topping *</span><input class="input" id="n" value="${esc(t.name)}" maxlength="40" autofocus></label>
      <div class="grid-2">
        <label class="field"><span>Giá bán *</span><input class="input" id="p" inputmode="numeric" value="${t.price ? num(t.price) : ""}"></label>
        <label class="field"><span>Giá vốn</span><input class="input" id="c" inputmode="numeric" value="${t.cost ? num(t.cost) : ""}"></label>
      </div>
      <div class="field"><span>Chỉ áp dụng cho size <span class="hint">(bỏ trống = mọi size)</span></span>
        <div class="chips">${allSizes.map((s) => `<label class="chip-radio"><input type="checkbox" value="${esc(s)}" ${(t.onlySizes || []).includes(s) ? "checked" : ""}><span class="chip">${esc(s)}</span></label>`).join("")}</div></div>`,
    { title: isNew ? "Thêm topping" : "Sửa topping", size: "sm", footer: `<button class="btn btn-primary" id="s">Lưu</button>` });
    m.el.querySelectorAll("#p,#c").forEach((i) => i.addEventListener("input", () => { const v = toNumber(i.value); i.value = v ? num(v) : ""; }));
    m.el.querySelector("#s").onclick = (e) => busy(e.currentTarget, async () => {
      const name = m.el.querySelector("#n").value.trim(), price = toNumber(m.el.querySelector("#p").value);
      if (!name || !price) return toast("Nhập tên và giá", "warn");
      const only = [...m.el.querySelectorAll(".chips input:checked")].map((i) => i.value);
      const id = t.id || push(ref(db, "toppings")).key;
      const { id: _, ...rest } = t;
      await update(ref(db), { [`toppings/${id}`]: clean({ ...rest, name, price, cost: toNumber(m.el.querySelector("#c").value), onlySizes: only.length ? only : null, order: t.order ?? ctx.catalog.toppings.length }) });
      toast("Đã lưu", "success");
      m.close();
    });
  }
}
