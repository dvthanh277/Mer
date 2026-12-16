import { esc, num, money, openModal, confirmDialog, toast, busy, clean, toNumber, toInputDate, fromInputDate, endOfDay, WEEKDAYS, fmtDate } from "../utils.js";
import { db, ref, update, push } from "../firebase.js";
import { checkPromo } from "../cart.js";

export const title = "Khuyến mãi";

const describe = (p) => {
  const parts = [p.type === "percent" ? `Giảm ${p.value}%${p.maxDiscount ? ` (tối đa ${money(p.maxDiscount)})` : ""}` : `Giảm ${money(p.value)}`];
  if (p.minSubtotal) parts.push(`đơn từ ${money(p.minSubtotal)}`);
  if (p.days?.length && p.days.length < 7) parts.push(p.days.map((d) => WEEKDAYS[d]).join(", "));
  if (p.timeFrom && p.timeTo) parts.push(`${p.timeFrom}–${p.timeTo}`);
  if (p.dateFrom || p.dateTo) parts.push(`${p.dateFrom ? fmtDate(p.dateFrom) : "…"} → ${p.dateTo ? fmtDate(p.dateTo) : "…"}`);
  return parts.join(" · ");
};

/** Ghi khuyến mãi + bản sao công khai cho trang khách */
export function promoUpdates(id, data, old) {
  const u = { [`promotions/${id}`]: data };
  const online = data && data.active !== false && data.channels?.online !== false;
  u[`publicPromotions/${id}`] = data && online && data.auto && !data.code ? data : null;
  if (old?.code && old.code !== data?.code) u[`promoCodes/${old.code}`] = null;
  if (data?.code) u[`promoCodes/${data.code}`] = online ? { ...data, id } : null;
  return u;
}

export async function render(view, ctx) {
  view.innerHTML = `
    <div class="toolbar"><p class="muted small grow"><b>Tự động</b>: tự áp dụng khi đơn đủ điều kiện (chọn KM có lợi nhất). <b>Mã giảm giá</b>: khách nhập mã khi đặt online, hoặc nhân viên chọn ở quầy.</p>
      <button class="btn btn-primary" id="add">＋ Tạo khuyến mãi</button></div>
    <div class="card"><div class="table-wrap"><table class="table">
      <thead><tr><th>Tên</th><th>Kiểu</th><th>Điều kiện</th><th>Kênh</th><th>Hiện tại</th><th>Bật</th><th></th></tr></thead>
      <tbody id="rows"></tbody></table></div></div>`;
  const draw = () => {
    const list = ctx.catalog.promotions || [];
    view.querySelector("#rows").innerHTML = list.length ? list.map((p) => {
      const now = checkPromo({ ...p, minSubtotal: 0 }, { subtotal: 0, channel: p.channels?.pos !== false ? "pos" : "online" });
      return `<tr data-id="${esc(p.id)}" class="${p.active === false ? "inactive" : ""}">
        <td class="b">${esc(p.name)}</td>
        <td>${p.code ? `<span class="badge badge-info">Mã: ${esc(p.code)}</span>` : p.auto ? `<span class="badge badge-ok">Tự động</span>` : `<span class="badge badge-muted">Chọn tay</span>`}</td>
        <td class="small">${esc(describe(p))}</td>
        <td class="small">${[p.channels?.pos !== false && "Quầy", p.channels?.online !== false && "Online"].filter(Boolean).join(" + ")}</td>
        <td>${p.active === false ? "" : now.ok ? `<span class="badge badge-ok">Đang chạy</span>` : `<span class="badge badge-muted">${esc(now.reason)}</span>`}</td>
        <td><label class="switch"><input type="checkbox" data-active ${p.active !== false ? "checked" : ""}></label></td>
        <td class="actions"><button class="btn btn-sm btn-soft" data-edit>Sửa</button> <button class="icon-btn" data-del><i class='fa-solid fa-trash-can'></i></button></td></tr>`;
    }).join("") : `<tr><td colspan="7"><div class="empty"><div class="em-ic"><i class='fa-solid fa-gift'></i></div>Chưa có khuyến mãi.<br><span class="small">VD: “Giờ vàng 14h–16h giảm 10%”, mã “MER20” giảm 20k cho đơn từ 100k.</span></div></td></tr>`;
  };
  draw();
  ctx.onCatalog(draw);
  view.querySelector("#add").onclick = () => edit(null);
  view.querySelector("#rows").addEventListener("change", async (e) => {
    if (!e.target.matches("[data-active]")) return;
    const p = ctx.catalog.promotions.find((x) => x.id === e.target.closest("tr").dataset.id);
    const { id, ...data } = p;
    await update(ref(db), promoUpdates(id, { ...data, active: e.target.checked }, p));
  });
  view.querySelector("#rows").addEventListener("click", async (e) => {
    const tr = e.target.closest("tr[data-id]");
    if (!tr) return;
    const p = ctx.catalog.promotions.find((x) => x.id === tr.dataset.id);
    if (e.target.closest("[data-edit]")) edit(p);
    if (e.target.closest("[data-del]") && await confirmDialog({ title: "Xoá khuyến mãi?", message: `Xoá <b>${esc(p.name)}</b>?`, danger: true, okText: "Xoá" }))
      await update(ref(db), promoUpdates(p.id, null, p));
  });

  function edit(p) {
    const isNew = !p;
    p = p || { name: "", type: "percent", value: 10, auto: true, active: true, channels: { pos: true, online: true }, days: [] };
    const kind = p.code ? "code" : p.auto ? "auto" : "manual";
    const m = openModal(`
      <label class="field"><span>Tên khuyến mãi *</span><input class="input" id="n" value="${esc(p.name)}" maxlength="50" placeholder="VD: Giờ vàng giảm 10%" autofocus></label>
      <div class="field"><span>Cách áp dụng</span><div class="seg" id="kind">
        <button type="button" data-k="auto" class="${kind === "auto" ? "active" : ""}">Tự động</button>
        <button type="button" data-k="code" class="${kind === "code" ? "active" : ""}">Mã giảm giá</button>
        <button type="button" data-k="manual" class="${kind === "manual" ? "active" : ""}">Nhân viên chọn</button></div></div>
      <label class="field" id="codeField" ${kind === "code" ? "" : "hidden"}><span>Mã (chữ in hoa, số)</span><input class="input" id="code" value="${esc(p.code || "")}" maxlength="20" placeholder="VD: MER20" style="text-transform:uppercase"></label>
      <div class="grid-3">
        <label class="field"><span>Kiểu giảm</span><select class="input" id="type"><option value="percent" ${p.type === "percent" ? "selected" : ""}>Theo %</option><option value="amount" ${p.type === "amount" ? "selected" : ""}>Số tiền</option></select></label>
        <label class="field"><span>Giá trị *</span><input class="input" id="v" inputmode="numeric" value="${p.type === "amount" ? num(p.value) : p.value || ""}"></label>
        <label class="field" id="maxField"><span>Giảm tối đa</span><input class="input" id="max" inputmode="numeric" value="${p.maxDiscount ? num(p.maxDiscount) : ""}" placeholder="Không giới hạn"></label>
      </div>
      <label class="field"><span>Đơn tối thiểu</span><input class="input" id="min" inputmode="numeric" value="${p.minSubtotal ? num(p.minSubtotal) : ""}" placeholder="0"></label>
      <div class="field"><span>Ngày trong tuần <span class="hint">(bỏ trống = mọi ngày)</span></span><div class="days">
        ${[1, 2, 3, 4, 5, 6, 0].map((d) => `<label><input type="checkbox" value="${d}" ${(p.days || []).includes(d) ? "checked" : ""}><span>${WEEKDAYS[d]}</span></label>`).join("")}</div></div>
      <div class="grid-2">
        <label class="field"><span>Từ giờ</span><input class="input" type="time" id="tf" value="${p.timeFrom || ""}"></label>
        <label class="field"><span>Đến giờ</span><input class="input" type="time" id="tt" value="${p.timeTo || ""}"></label>
        <label class="field"><span>Từ ngày</span><input class="input" type="date" id="df" value="${p.dateFrom ? toInputDate(p.dateFrom) : ""}"></label>
        <label class="field"><span>Đến ngày</span><input class="input" type="date" id="dt" value="${p.dateTo ? toInputDate(p.dateTo) : ""}"></label>
      </div>
      <div class="row gap-3 wrap">
        <label class="check"><input type="checkbox" id="chPos" ${p.channels?.pos !== false ? "checked" : ""}> Áp dụng tại quầy</label>
        <label class="check"><input type="checkbox" id="chOn" ${p.channels?.online !== false ? "checked" : ""}> Áp dụng đặt online</label>
      </div>`, { title: isNew ? "Tạo khuyến mãi" : "Sửa khuyến mãi", size: "md", footer: `<button class="btn btn-primary" id="s">Lưu</button>` });
    const el = m.el;
    let k = kind;
    el.querySelectorAll("#kind button").forEach((b) => (b.onclick = () => {
      k = b.dataset.k;
      el.querySelectorAll("#kind button").forEach((x) => x.classList.toggle("active", x === b));
      el.querySelector("#codeField").hidden = k !== "code";
    }));
    const syncType = () => { el.querySelector("#maxField").style.visibility = el.querySelector("#type").value === "percent" ? "visible" : "hidden"; };
    el.querySelector("#type").onchange = syncType; syncType();
    el.querySelectorAll("#max,#min").forEach((i) => i.addEventListener("input", () => { const v = toNumber(i.value); i.value = v ? num(v) : ""; }));
    el.querySelector("#s").onclick = (e) => busy(e.currentTarget, async () => {
      const name = el.querySelector("#n").value.trim();
      const type = el.querySelector("#type").value;
      const value = toNumber(el.querySelector("#v").value);
      const code = k === "code" ? el.querySelector("#code").value.trim().toUpperCase().replace(/[^A-Z0-9]/g, "") : "";
      if (!name || !value) return toast("Nhập tên và giá trị giảm", "warn");
      if (type === "percent" && value > 100) return toast("Phần trăm tối đa 100", "warn");
      if (k === "code" && code.length < 3) return toast("Mã cần ít nhất 3 ký tự", "warn");
      if (code && (ctx.catalog.promotions || []).some((x) => x.code === code && x.id !== p.id)) return toast("Mã đã tồn tại", "warn");
      const tf = el.querySelector("#tf").value, tt = el.querySelector("#tt").value;
      const df = el.querySelector("#df").value, dt = el.querySelector("#dt").value;
      const data = clean({
        name, type, value, code: code || null, auto: k === "auto",
        maxDiscount: type === "percent" ? toNumber(el.querySelector("#max").value) || null : null,
        minSubtotal: toNumber(el.querySelector("#min").value) || 0,
        days: [...el.querySelectorAll(".days input:checked")].map((i) => +i.value),
        timeFrom: tf && tt ? tf : null, timeTo: tf && tt ? tt : null,
        dateFrom: df ? fromInputDate(df) : null, dateTo: dt ? endOfDay(fromInputDate(dt)) : null,
        channels: { pos: el.querySelector("#chPos").checked, online: el.querySelector("#chOn").checked },
        active: p.active !== false,
      });
      const id = p.id || push(ref(db, "promotions")).key;
      try {
        await update(ref(db), promoUpdates(id, data, p.id ? p : null));
        toast("Đã lưu khuyến mãi", "success");
        m.close();
      } catch (err) { toast("Lỗi: " + err.message, "error"); }
    });
  }
}
