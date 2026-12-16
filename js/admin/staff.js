import { esc, openModal, confirmDialog, toast, busy, fmtDate, toList } from "../utils.js";
import { db, ref, onValue, update } from "../firebase.js";
import { createStaffAccount, authError, displayLogin } from "../auth.js";
import { LOGIN_DOMAIN } from "../config.js";

export const title = "Nhân viên";

export async function render(view, ctx) {
  let users = [];
  view.innerHTML = `
    <div class="toolbar"><p class="muted small grow"><b>Nhân viên</b> chỉ dùng màn hình bán hàng (bán, nhận đơn online, mở/đóng ca, huỷ đơn có lý do). <b>Chủ quán</b> vào được trang quản lý.</p>
      <button class="btn btn-primary" id="add">＋ Thêm nhân viên</button></div>
    <div class="card"><div class="table-wrap"><table class="table">
      <thead><tr><th>Tên</th><th>Tên đăng nhập</th><th>Vai trò</th><th>Ngày tạo</th><th>Hoạt động</th><th></th></tr></thead>
      <tbody id="rows"></tbody></table></div>
      <p class="muted xs mt-3">Khoá tài khoản (tắt “Hoạt động”) sẽ chặn ngay việc đăng nhập và truy cập dữ liệu. Nhân viên tự đổi mật khẩu trong menu tài khoản ở màn hình bán hàng.</p></div>`;
  const draw = () => {
    view.querySelector("#rows").innerHTML = users.map((u) => `
      <tr data-id="${esc(u.id)}" class="${u.active ? "" : "inactive"}">
        <td class="b">${esc(u.name)}${u.id === ctx.user.uid ? ' <span class="badge">Bạn</span>' : ""}</td>
        <td>${esc(displayLogin(u.email))}</td>
        <td>${u.role === "owner" ? '<span class="badge badge-warn">Chủ quán</span>' : '<span class="badge badge-muted">Nhân viên</span>'}</td>
        <td class="small">${u.createdAt ? fmtDate(u.createdAt) : ""}</td>
        <td><label class="switch"><input type="checkbox" data-active ${u.active ? "checked" : ""} ${u.id === ctx.user.uid ? "disabled" : ""}></label></td>
        <td class="actions">${u.id === ctx.user.uid ? "" : `<button class="btn btn-sm btn-soft" data-edit>Sửa</button>`}</td></tr>`).join("");
  };
  const unsub = onValue(ref(db, "users"), (s) => { users = toList(s.val()).sort((a, b) => (a.role === "owner" ? -1 : 1) - (b.role === "owner" ? -1 : 1) || (a.createdAt || 0) - (b.createdAt || 0)); draw(); });

  view.querySelector("#rows").addEventListener("change", async (e) => {
    if (!e.target.matches("[data-active]")) return;
    const id = e.target.closest("tr").dataset.id;
    await update(ref(db, `users/${id}`), { active: e.target.checked });
    toast(e.target.checked ? "Đã mở khoá" : "Đã khoá tài khoản", "success");
  });
  view.querySelector("#rows").addEventListener("click", (e) => {
    if (!e.target.closest("[data-edit]")) return;
    const u = users.find((x) => x.id === e.target.closest("tr").dataset.id);
    const m = openModal(`
      <label class="field"><span>Tên hiển thị</span><input class="input" id="n" value="${esc(u.name)}"></label>
      <label class="field"><span>Vai trò</span><select class="input" id="r"><option value="staff" ${u.role !== "owner" ? "selected" : ""}>Nhân viên</option><option value="owner" ${u.role === "owner" ? "selected" : ""}>Chủ quán (toàn quyền)</option></select></label>`,
    { title: "Sửa nhân viên", size: "sm", footer: `<button class="btn btn-primary" id="s">Lưu</button>` });
    m.el.querySelector("#s").onclick = (ev) => busy(ev.currentTarget, async () => {
      await update(ref(db, `users/${u.id}`), { name: m.el.querySelector("#n").value.trim() || u.name, role: m.el.querySelector("#r").value });
      toast("Đã lưu", "success"); m.close();
    });
  });
  view.querySelector("#add").onclick = () => {
    const m = openModal(`
      <label class="field"><span>Tên hiển thị *</span><input class="input" id="n" placeholder="VD: Thu" autofocus></label>
      <label class="field"><span>Tên đăng nhập * <span class="hint">(chữ thường, không dấu — hoặc email)</span></span><input class="input" id="l" placeholder="VD: thu" autocomplete="off"></label>
      <label class="field"><span>Mật khẩu * <span class="hint">(ít nhất 6 ký tự)</span></span><input class="input" id="p" type="text" autocomplete="new-password"></label>
      <label class="field"><span>Vai trò</span><select class="input" id="r"><option value="staff">Nhân viên</option><option value="owner">Chủ quán (toàn quyền)</option></select></label>
      <p class="muted xs">Tên đăng nhập không có “@” sẽ được lưu thành <code>ten@${LOGIN_DOMAIN}</code>.</p>`,
    { title: "Thêm nhân viên", size: "sm", footer: `<button class="btn btn-primary" id="s">Tạo tài khoản</button>` });
    m.el.querySelector("#s").onclick = (ev) => busy(ev.currentTarget, async () => {
      const name = m.el.querySelector("#n").value.trim(), login = m.el.querySelector("#l").value.trim(), password = m.el.querySelector("#p").value;
      if (!name || !login || password.length < 6) return toast("Điền đủ thông tin, mật khẩu ≥ 6 ký tự", "warn");
      if (!login.includes("@") && !/^[a-z0-9._-]+$/i.test(login)) return toast("Tên đăng nhập chỉ gồm chữ không dấu, số, dấu . _ -", "warn");
      try {
        await createStaffAccount({ name, login, password, role: m.el.querySelector("#r").value });
        toast(`Đã tạo tài khoản cho ${name}`, "success");
        m.close();
      } catch (err) { toast(authError(err), "error", 5000); }
    });
  };
  return unsub;
}
