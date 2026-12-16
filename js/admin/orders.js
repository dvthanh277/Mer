import { esc, money, num, startOfDay, endOfDay, addDays, fmtDateTime, orderCode, normalize, toInputDate, fromInputDate, downloadCSV, debounce } from "../utils.js";
import { queryOrders } from "../db.js";
import { statusBadge, sourceBadge, openOrderDetail, PAY_LABEL, STATUS, TYPE_LABEL } from "../orders-ui.js";
import { lineOptions } from "../cart.js";
import { summarize } from "./stats.js";

export const title = "Đơn hàng";

export async function render(view, ctx) {
  let from = startOfDay(), to = endOfDay();
  let orders = [];
  let page = 0;
  const PAGE = 50;
  view.innerHTML = `
    <div class="toolbar">
      <input class="input" type="date" id="from" value="${toInputDate(from)}">
      <span class="muted">→</span>
      <input class="input" type="date" id="to" value="${toInputDate(to)}">
      <div class="chips" id="presets">
        <button class="chip active" data-p="0">Hôm nay</button><button class="chip" data-p="1">Hôm qua</button><button class="chip" data-p="7">7 ngày</button><button class="chip" data-p="30">30 ngày</button>
      </div>
    </div>
    <div class="toolbar">
      <div class="search"><input class="input" id="q" placeholder="Tìm mã đơn, SĐT, tên khách, món…"></div>
      <select class="input" id="status"><option value="">Mọi trạng thái</option>${Object.entries(STATUS).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join("")}</select>
      <select class="input" id="source"><option value="">Mọi nguồn</option><option value="pos">Tại quầy</option><option value="online">Online</option></select>
      <select class="input" id="pay"><option value="">Mọi hình thức</option><option value="cash">Tiền mặt</option><option value="transfer">Chuyển khoản</option></select>
      <span class="grow"></span>
      <button class="btn btn-outline" id="export"><i class='fa-solid fa-download'></i> Xuất Excel</button>
    </div>
    <div class="kpi-grid" id="sum"></div>
    <div class="card"><div class="table-wrap"><table class="table">
      <thead><tr><th>Mã</th><th>Thời gian</th><th>Món</th><th class="hide-md">Khách</th><th>Nguồn</th><th>Thanh toán</th><th class="r">Tổng</th><th>Trạng thái</th></tr></thead>
      <tbody id="rows"></tbody></table></div><div class="pager" id="pager"></div></div>`;
  const $ = (s) => view.querySelector(s);

  const filtered = () => {
    const q = normalize($("#q").value);
    const st = $("#status").value, src = $("#source").value, pay = $("#pay").value;
    return orders.filter((o) => (!st || o.status === st) && (!src || o.source === src) && (!pay || (o.payment?.method || "cash") === pay) &&
      (!q || normalize([orderCode(o), o.customer?.phone, o.customer?.name, o.legacyId, ...(o.items || []).map((l) => l.name)].join(" ")).includes(q)));
  };
  const draw = () => {
    const list = filtered();
    const s = summarize(list);
    $("#sum").innerHTML = `
      <div class="kpi"><div class="l">Doanh thu</div><div class="v">${money(s.revenue)}</div></div>
      <div class="kpi"><div class="l">Đơn hoàn tất</div><div class="v">${num(s.orders)}</div></div>
      <div class="kpi"><div class="l">Số món</div><div class="v">${num(s.items)}</div></div>
      <div class="kpi"><div class="l">Đơn huỷ</div><div class="v">${num(s.cancelled)}</div></div>`;
    const pages = Math.ceil(list.length / PAGE);
    page = Math.min(page, Math.max(0, pages - 1));
    const slice = list.slice(page * PAGE, page * PAGE + PAGE);
    $("#rows").innerHTML = slice.length ? slice.map((o) => `
      <tr class="clickable ${o.status === "cancelled" ? "inactive" : ""}" data-id="${esc(o.id)}">
        <td class="b">${orderCode(o)}</td>
        <td class="nowrap small">${fmtDateTime(o.createdAt)}</td>
        <td class="small" style="max-width:300px"><div class="ellipsis">${(o.items || []).map((l) => `${l.qty} ${esc(l.name)}`).join(", ")}</div></td>
        <td class="small hide-md">${esc(o.customer?.name || "")}<div class="muted xs">${esc(o.customer?.phone || "")}</div></td>
        <td>${sourceBadge(o)}</td>
        <td class="small">${PAY_LABEL[o.payment?.method] || "—"}</td>
        <td class="r b nowrap">${money(o.total)}</td>
        <td>${statusBadge(o.status)}</td></tr>`).join("")
      : `<tr><td colspan="8"><div class="empty"><div class="em-ic"><i class='fa-solid fa-receipt'></i></div>Không có đơn trong khoảng này</div></td></tr>`;
    $("#pager").innerHTML = pages > 1 ? Array.from({ length: pages }, (_, i) => `<button class="btn btn-sm ${i === page ? "btn-primary" : "btn-outline"}" data-pg="${i}">${i + 1}</button>`).join("") : "";
  };
  const load = async () => {
    $("#rows").innerHTML = `<tr><td colspan="8"><div class="skeleton" style="height:60px"></div></td></tr>`;
    orders = await queryOrders(from, to);
    page = 0;
    draw();
  };

  $("#rows").onclick = (e) => {
    const tr = e.target.closest("[data-id]");
    if (tr) openOrderDetail(orders.find((o) => o.id === tr.dataset.id), { catalog: ctx.catalog, user: ctx.user, onChanged: load });
  };
  $("#pager").onclick = (e) => { const b = e.target.closest("[data-pg]"); if (b) { page = +b.dataset.pg; draw(); } };
  $("#presets").onclick = (e) => {
    const b = e.target.closest("[data-p]");
    if (!b) return;
    view.querySelectorAll("#presets .chip").forEach((c) => c.classList.toggle("active", c === b));
    const p = +b.dataset.p;
    if (p === 1) { from = startOfDay(addDays(Date.now(), -1)); to = endOfDay(from); }
    else { from = startOfDay(addDays(Date.now(), -Math.max(0, p - 1))); to = endOfDay(); }
    $("#from").value = toInputDate(from); $("#to").value = toInputDate(to);
    load();
  };
  const onDate = () => {
    from = startOfDay(fromInputDate($("#from").value)); to = endOfDay(fromInputDate($("#to").value));
    view.querySelectorAll("#presets .chip").forEach((c) => c.classList.remove("active"));
    load();
  };
  $("#from").onchange = onDate; $("#to").onchange = onDate;
  $("#q").oninput = debounce(() => { page = 0; draw(); }, 150);
  ["#status", "#source", "#pay"].forEach((s) => ($(s).onchange = () => { page = 0; draw(); }));
  $("#export").onclick = () => exportOrders(filtered(), from, to, ctx);
  await load();
}

export function exportOrders(list, from, to, ctx) {
  const name = `${toInputDate(from)}_${toInputDate(to)}`;
  const rows = [["Mã đơn", "Ngày giờ", "Nguồn", "Hình thức", "Trạng thái", "Khách", "SĐT", "Số món", "Tạm tính", "Giảm giá", "Phí giao", "Tổng", "Thanh toán", "Thu ngân", "Lý do huỷ", "Ghi chú"]];
  list.forEach((o) => rows.push([orderCode(o), fmtDateTime(o.createdAt), o.source === "online" ? "Online" : "Tại quầy", TYPE_LABEL[o.type] || "", STATUS[o.status]?.label || o.status,
    o.customer?.name || "", o.customer?.phone || "", o.itemCount || 0, o.subtotal || 0, o.discount || 0, o.shippingFee || 0, o.total || 0,
    PAY_LABEL[o.payment?.method] || "", o.createdBy?.name || "", o.cancel?.reason || "", o.note || ""]));
  downloadCSV(`don-hang_${name}.csv`, rows);
  const items = [["Mã đơn", "Ngày giờ", "Trạng thái", "Món", "Danh mục", "Size", "Tuỳ chọn", "Topping", "Số lượng", "Đơn giá", "Thành tiền"]];
  list.forEach((o) => (o.items || []).forEach((l) => items.push([orderCode(o), fmtDateTime(o.createdAt), STATUS[o.status]?.label || o.status, l.name,
    ctx.catalog.categories.find((c) => c.id === l.categoryId)?.name || "", l.size || "", lineOptions(l, { withSize: false }),
    (l.toppings || []).map((t) => t.name + (t.qty > 1 ? " x" + t.qty : "")).join("; "), l.qty, l.lineTotal / (l.qty || 1), l.lineTotal])));
  setTimeout(() => downloadCSV(`chi-tiet-mon_${name}.csv`, items), 400);
}
