import { esc, num, money, normalize, openModal, toast, busy, toNumber, fmtDateTime, fmtDate, downloadCSV, toInputDate, toList, debounce, orderCode } from "../utils.js";
import { db, ref, onValue, update, get, query, orderByChild, equalTo } from "../firebase.js";
import { statusBadge, openOrderDetail } from "../orders-ui.js";

export const title = "Khách hàng";

export async function render(view, ctx) {
  let customers = [];
  let q = "", sort = "lastOrderAt";
  const L = ctx.catalog.settings.loyalty;
  view.innerHTML = `
    <div class="toolbar">
      <div class="search"><input class="input" id="q" placeholder="Tìm tên hoặc SĐT…"></div>
      <select class="input" id="sort"><option value="lastOrderAt">Mới mua gần đây</option><option value="totalSpent">Chi tiêu nhiều nhất</option><option value="orderCount">Mua nhiều lần nhất</option><option value="points">Nhiều điểm nhất</option></select>
      <span class="grow"></span>
      <button class="btn btn-outline" id="exp"><i class='fa-solid fa-download'></i> Xuất Excel</button>
    </div>
    <p class="muted small mb-3">${L.enabled ? `Tích điểm: mỗi ${money(L.earnPer)} = 1 điểm · 1 điểm = ${money(L.pointValue)} khi đổi. Khách được tích điểm khi nhân viên nhập SĐT ở quầy hoặc đặt online.` : "Chương trình tích điểm đang tắt (bật trong Cài đặt)."}</p>
    <div class="kpi-grid" id="kpi"></div>
    <div class="card"><div class="table-wrap"><table class="table">
      <thead><tr><th>Khách</th><th>SĐT</th><th class="r">Số đơn</th><th class="r">Tổng chi tiêu</th><th class="r">Điểm</th><th>Mua gần nhất</th><th></th></tr></thead>
      <tbody id="rows"></tbody></table></div></div>`;
  const draw = () => {
    const nq = normalize(q);
    const list = customers.filter((c) => !nq || normalize(c.name).includes(nq) || String(c.phone || c.id).includes(nq))
      .sort((a, b) => (b[sort] || 0) - (a[sort] || 0));
    view.querySelector("#kpi").innerHTML = `
      <div class="kpi"><div class="l">Tổng khách</div><div class="v">${num(customers.length)}</div></div>
      <div class="kpi"><div class="l">Khách quay lại (≥2 đơn)</div><div class="v">${num(customers.filter((c) => (c.orderCount || 0) >= 2).length)}</div></div>
      <div class="kpi"><div class="l">Tổng điểm đang giữ</div><div class="v">${num(customers.reduce((s, c) => s + (c.points || 0), 0))}</div></div>`;
    view.querySelector("#rows").innerHTML = list.length ? list.slice(0, 300).map((c) => `
      <tr data-id="${esc(c.id)}"><td class="b">${esc(c.name || "—")}</td><td><a href="tel:${esc(c.id)}">${esc(c.id)}</a></td>
        <td class="r">${num(c.orderCount || 0)}</td><td class="r">${money(c.totalSpent || 0)}</td><td class="r b">${num(c.points || 0)}</td>
        <td class="small">${c.lastOrderAt ? fmtDateTime(c.lastOrderAt) : "—"}</td>
        <td class="actions"><button class="btn btn-sm btn-soft" data-open>Chi tiết</button></td></tr>`).join("")
      : `<tr><td colspan="7"><div class="empty"><div class="em-ic"><i class='fa-solid fa-users'></i></div>Chưa có khách hàng</div></td></tr>`;
  };
  const unsub = onValue(ref(db, "customers"), (s) => { customers = toList(s.val()); draw(); });
  view.querySelector("#q").oninput = debounce((e) => { q = e.target.value; draw(); }, 150);
  view.querySelector("#sort").onchange = (e) => { sort = e.target.value; draw(); };
  view.querySelector("#exp").onclick = () => downloadCSV(`khach-hang_${toInputDate(Date.now())}.csv`,
    [["Tên", "SĐT", "Số đơn", "Tổng chi tiêu", "Điểm", "Mua gần nhất"], ...customers.map((c) => [c.name || "", c.id, c.orderCount || 0, c.totalSpent || 0, c.points || 0, c.lastOrderAt ? fmtDateTime(c.lastOrderAt) : ""])]);
  view.querySelector("#rows").onclick = async (e) => {
    const tr = e.target.closest("tr[data-id]");
    if (!tr) return;
    const c = customers.find((x) => x.id === tr.dataset.id);
    const snap = await get(query(ref(db, "orders"), orderByChild("customer/phone"), equalTo(c.id))).catch(() => null);
    const orders = toList(snap?.val()).sort((a, b) => b.createdAt - a.createdAt);
    const m = openModal(`
      <div class="grid-2">
        <label class="field"><span>Tên khách</span><input class="input" id="n" value="${esc(c.name || "")}"></label>
        <label class="field"><span>Điểm tích luỹ</span><input class="input" id="p" inputmode="numeric" value="${c.points || 0}"></label>
      </div>
      <div class="section-title">Lịch sử mua (${orders.length})</div>
      ${orders.length ? orders.slice(0, 30).map((o) => `<div class="olist-row ${o.status}" data-oid="${esc(o.id)}" style="box-shadow:none;border-bottom:1px solid var(--line);border-radius:0;padding:8px 0">
        <div class="b">${orderCode(o)}</div><div class="grow small"><div class="ellipsis">${(o.items || []).map((l) => l.qty + " " + esc(l.name)).join(", ")}</div><div class="xs muted">${fmtDateTime(o.createdAt)}</div></div>
        <div class="r"><b>${money(o.total)}</b><div>${o.status === "completed" ? "" : statusBadge(o.status)}</div></div></div>`).join("") : `<div class="empty small">Chưa có đơn</div>`}`,
    { title: c.id, size: "md", footer: `<button class="btn btn-primary" id="s">Lưu</button>` });
    m.el.querySelectorAll("[data-oid]").forEach((r) => (r.onclick = () => openOrderDetail(orders.find((o) => o.id === r.dataset.oid), { catalog: ctx.catalog, user: ctx.user })));
    m.el.querySelector("#s").onclick = (ev) => busy(ev.currentTarget, async () => {
      await update(ref(db, `customers/${c.id}`), { name: m.el.querySelector("#n").value.trim(), points: Math.max(0, toNumber(m.el.querySelector("#p").value)) });
      toast("Đã lưu", "success");
      m.close();
    });
  };
  return unsub;
}
