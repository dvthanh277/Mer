import { esc, openModal, confirmDialog, toast, busy, clean } from "../utils.js";
import { db, ref, update, push } from "../firebase.js";

export const title = "Danh mục";

export async function render(view, ctx) {
  view.innerHTML = `
    <div class="toolbar"><p class="muted small grow">Danh mục giúp nhóm món trên màn hình bán hàng và trang khách. Kéo thứ tự bằng nút mũi tên.</p>
      <button class="btn btn-primary" id="add">＋ Thêm danh mục</button></div>
    <div class="card"><div class="table-wrap"><table class="table">
      <thead><tr><th style="width:80px">Thứ tự</th><th>Tên</th><th>Loại</th><th>In tem ly</th><th class="r">Số món</th><th>Hiển thị</th><th></th></tr></thead>
      <tbody id="rows"></tbody></table></div></div>`;
  const draw = () => {
    const c = ctx.catalog;
    view.querySelector("#rows").innerHTML = c.categories.length ? c.categories.map((x) => `
      <tr data-id="${esc(x.id)}" class="${x.active === false ? "inactive" : ""}">
        <td><button class="icon-btn" data-up title="LÃªn"><i class='fa-solid fa-chevron-up'></i></button><button class="icon-btn" data-down title="Xuá»ng"><i class='fa-solid fa-chevron-down'></i></button></td>
        <td class="b">${esc(x.name)}</td>
        <td>${(x.kind || "drink") === "drink" ? `<span class="badge">Đồ uống</span>` : `<span class="badge badge-warn">Đồ ăn</span>`}</td>
        <td>${x.printLabel === false ? "Không" : "Có"}</td>
        <td class="r">${c.products.filter((p) => p.categoryId === x.id).length}</td>
        <td><label class="switch"><input type="checkbox" data-active ${x.active !== false ? "checked" : ""}></label></td>
        <td class="actions"><button class="btn btn-sm btn-soft" data-edit>Sửa</button> <button class="icon-btn" data-del><i class='fa-solid fa-trash-can'></i></button></td></tr>`).join("")
      : `<tr><td colspan="7"><div class="empty"><div class="em-ic"><i class='fa-solid fa-layer-group'></i></div>Chưa có danh mục</div></td></tr>`;
  };
  draw();
  ctx.onCatalog(draw);
  view.querySelector("#add").onclick = () => edit(null);
  view.querySelector("#rows").addEventListener("change", async (e) => {
    if (!e.target.matches("[data-active]")) return;
    await update(ref(db, `categories/${e.target.closest("tr").dataset.id}`), { active: e.target.checked });
  });
  view.querySelector("#rows").addEventListener("click", async (e) => {
    const tr = e.target.closest("tr[data-id]");
    if (!tr) return;
    const cats = ctx.catalog.categories;
    const i = cats.findIndex((x) => x.id === tr.dataset.id);
    const x = cats[i];
    if (e.target.closest("[data-edit]")) edit(x);
    if (e.target.closest("[data-del]")) {
      const n = ctx.catalog.products.filter((p) => p.categoryId === x.id).length;
      if (n) return toast(`Danh mục còn ${n} món — chuyển món sang danh mục khác trước khi xoá`, "warn", 4000);
      if (await confirmDialog({ title: "Xoá danh mục?", message: `Xoá <b>${esc(x.name)}</b>?`, danger: true, okText: "Xoá" })) await update(ref(db), { [`categories/${x.id}`]: null });
    }
    const up = e.target.closest("[data-up]"), down = e.target.closest("[data-down]");
    if (up || down) {
      const j = up ? i - 1 : i + 1;
      if (j < 0 || j >= cats.length) return;
      const arr = [...cats];
      [arr[i], arr[j]] = [arr[j], arr[i]];
      const u = {};
      arr.forEach((c, k) => (u[`categories/${c.id}/order`] = k));
      await update(ref(db), u);
    }
  });

  function edit(x) {
    const isNew = !x;
    x = x || { name: "", kind: "drink", printLabel: true, active: true };
    const m = openModal(`
      <label class="field"><span>Tên danh mục *</span><input class="input" id="n" value="${esc(x.name)}" maxlength="40" autofocus></label>
      <label class="field"><span>Loại</span><select class="input" id="k">
        <option value="drink" ${x.kind !== "food" ? "selected" : ""}>Đồ uống — có chọn đường, đá, topping</option>
        <option value="food" ${x.kind === "food" ? "selected" : ""}>Đồ ăn — không có tuỳ chọn đường/đá</option></select></label>
      <label class="switch"><input type="checkbox" id="pl" ${x.printLabel !== false ? "checked" : ""}> In tem dán ly cho món thuộc danh mục này</label>`,
    { title: isNew ? "Thêm danh mục" : "Sửa danh mục", size: "sm", footer: `<button class="btn btn-primary" id="s">Lưu</button>` });
    m.el.querySelector("#s").onclick = (e) => busy(e.currentTarget, async () => {
      const name = m.el.querySelector("#n").value.trim();
      if (!name) return toast("Nhập tên danh mục", "warn");
      const id = x.id || push(ref(db, "categories")).key;
      const { id: _, ...rest } = x;
      await update(ref(db), { [`categories/${id}`]: clean({ ...rest, name, kind: m.el.querySelector("#k").value, printLabel: m.el.querySelector("#pl").checked, order: x.order ?? ctx.catalog.categories.length }) });
      toast("Đã lưu", "success");
      m.close();
    });
  }
}
