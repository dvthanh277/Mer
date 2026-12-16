import { esc, num, toast, busy, toNumber, clean, $$ } from "../utils.js";
import { db, ref, set } from "../firebase.js";
import { vietQR } from "../print.js";
import { printBill } from "../print.js";

export const title = "Cài đặt";

export const BANKS = [
  ["970436", "Vietcombank"], ["970415", "VietinBank"], ["970418", "BIDV"], ["970405", "Agribank"], ["970422", "MB Bank"],
  ["970407", "Techcombank"], ["970416", "ACB"], ["970432", "VPBank"], ["970423", "TPBank"], ["970403", "Sacombank"],
  ["970441", "VIB"], ["970443", "SHB"], ["970437", "HDBank"], ["970448", "OCB"], ["970426", "MSB"], ["970440", "SeABank"],
  ["970431", "Eximbank"], ["970449", "LPBank"], ["970428", "Nam A Bank"], ["970409", "Bac A Bank"], ["970454", "Viet Capital Bank"],
  ["970429", "SCB"], ["970412", "PVcomBank"], ["970452", "KienlongBank"], ["970425", "ABBANK"], ["970427", "VietABank"],
  ["970433", "Vietbank"], ["970438", "BaoViet Bank"], ["970400", "Saigonbank"], ["970419", "NCB"], ["970430", "PG Bank"],
  ["546034", "CAKE by VPBank"], ["546035", "Ubank by VPBank"], ["963388", "Timo"], ["971005", "Viettel Money"], ["971011", "VNPT Money"],
];

export async function render(view, ctx) {
  const s = structuredClone(ctx.catalog.settings);
  const known = BANKS.some(([b]) => b === s.bank.bin);
  view.innerHTML = `
  <form id="f" class="settings-grid" autocomplete="off">
    <div class="col gap-3">
      <div class="card"><div class="section-title"><i class='fa-solid fa-store'></i> Thông tin quán</div>
        <label class="field"><span>Tên quán</span><input class="input" name="shopName" value="${esc(s.shopName)}"></label>
        <label class="field"><span>Khẩu hiệu</span><input class="input" name="slogan" value="${esc(s.slogan)}"></label>
        <label class="field"><span>Địa chỉ</span><input class="input" name="address" value="${esc(s.address)}"></label>
        <label class="field"><span>Chỉ đường thêm</span><input class="input" name="addressNote" value="${esc(s.addressNote)}"></label>
        <div class="grid-2">
          <label class="field"><span>Số điện thoại</span><input class="input" name="phone" value="${esc(s.phone)}"></label>
          <label class="field"><span>Zalo (SĐT hoặc link)</span><input class="input" name="zalo" value="${esc(s.zalo)}"></label>
        </div>
        <label class="field"><span>Facebook (link trang)</span><input class="input" name="facebook" value="${esc(s.facebook)}" placeholder="https://facebook.com/..."></label>
        <label class="field"><span>Link Google Maps</span><input class="input" name="mapUrl" value="${esc(s.mapUrl)}" placeholder="https://maps.app.goo.gl/..."></label>
        <div class="grid-2">
          <label class="field"><span>Giờ mở cửa</span><input class="input" type="time" name="hours.open" value="${esc(s.hours.open)}"></label>
          <label class="field"><span>Giờ đóng cửa</span><input class="input" type="time" name="hours.close" value="${esc(s.hours.close)}"></label>
        </div>
      </div>

      <div class="card"><div class="section-title"><i class='fa-solid fa-building-columns'></i> Tài khoản nhận chuyển khoản (VietQR)</div>
        <label class="field"><span>Ngân hàng</span><select class="input" id="bankSel">
          <option value="">— Chọn ngân hàng —</option>${BANKS.map(([b, n]) => `<option value="${b}" ${b === s.bank.bin ? "selected" : ""}>${n}</option>`).join("")}
          <option value="other" ${s.bank.bin && !known ? "selected" : ""}>Khác (nhập mã BIN)</option></select></label>
        <label class="field" id="binField" ${s.bank.bin && !known ? "" : "hidden"}><span>Mã BIN ngân hàng</span><input class="input" name="bank.bin" value="${esc(s.bank.bin)}"></label>
        <div class="grid-2">
          <label class="field"><span>Số tài khoản</span><input class="input" name="bank.accountNo" value="${esc(s.bank.accountNo)}" inputmode="numeric"></label>
          <label class="field"><span>Tên chủ tài khoản</span><input class="input" name="bank.accountName" value="${esc(s.bank.accountName)}" style="text-transform:uppercase"></label>
        </div>
        <div class="row gap-3"><img id="qrPrev" style="width:120px;border-radius:10px;border:1px solid var(--line)" hidden><p class="muted small grow">Mã QR có sẵn số tiền & nội dung, khách quét bằng mọi app ngân hàng. Kiểm tra kỹ số tài khoản bằng cách quét thử.</p></div>
      </div>

      <div class="card"><div class="section-title"><i class='fa-solid fa-mug-hot'></i> Tuỳ chọn đồ uống</div>
        <div class="field"><span>Mức đường</span><div class="tag-input" data-tags="sugarLevels"></div></div>
        <div class="field"><span>Mức đá</span><div class="tag-input" data-tags="iceLevels"></div></div>
        <p class="muted xs">Gõ rồi Enter để thêm. Lựa chọn trống = mặc định của quán (không in lên tem).</p>
      </div>
    </div>

    <div class="col gap-3">
      <div class="card"><div class="section-title"><i class='fa-solid fa-motorcycle'></i> Đặt món online</div>
        <label class="switch mb-3"><input type="checkbox" name="online.enabled" ${s.online.enabled ? "checked" : ""}> Nhận đơn online trên trang khách</label>
        <div class="row gap-3 wrap mb-3">
          <label class="check"><input type="checkbox" name="online.pickup" ${s.online.pickup ? "checked" : ""}> Khách tự đến lấy</label>
          <label class="check"><input type="checkbox" name="online.delivery" ${s.online.delivery ? "checked" : ""}> Giao hàng</label>
        </div>
        <div class="row gap-3 wrap mb-3">
          <label class="check"><input type="checkbox" name="online.cash" ${s.online.cash ? "checked" : ""}> Trả tiền mặt khi nhận</label>
          <label class="check"><input type="checkbox" name="online.transfer" ${s.online.transfer ? "checked" : ""}> Chuyển khoản (VietQR)</label>
        </div>
        <div class="grid-2">
          <label class="field"><span>Phí giao hàng</span><input class="input money" name="online.deliveryFee" value="${num(s.online.deliveryFee)}"></label>
          <label class="field"><span>Đơn tối thiểu</span><input class="input money" name="online.minOrder" value="${num(s.online.minOrder)}"></label>
        </div>
        <label class="field"><span>Thông báo trên trang khách <span class="hint">(VD: tạm nghỉ Tết, khuyến mãi…)</span></span><textarea class="input" name="online.notice" rows="2">${esc(s.online.notice)}</textarea></label>
      </div>

      <div class="card"><div class="section-title"><i class='fa-solid fa-star'></i> Tích điểm khách hàng</div>
        <label class="switch mb-3"><input type="checkbox" name="loyalty.enabled" ${s.loyalty.enabled ? "checked" : ""}> Bật tích điểm theo số điện thoại</label>
        <div class="grid-2">
          <label class="field"><span>Mỗi … được 1 điểm</span><input class="input money" name="loyalty.earnPer" value="${num(s.loyalty.earnPer)}"></label>
          <label class="field"><span>1 điểm đổi được</span><input class="input money" name="loyalty.pointValue" value="${num(s.loyalty.pointValue)}"></label>
        </div>
        <p class="muted xs" id="loyEx"></p>
      </div>

      <div class="card"><div class="section-title"><i class='fa-solid fa-print'></i> In bill & tem</div>
        <label class="field"><span>Tiêu đề bill</span><input class="input" name="billTitle" value="${esc(s.billTitle)}"></label>
        <label class="field"><span>Lời cảm ơn cuối bill</span><input class="input" name="billFooter" value="${esc(s.billFooter)}"></label>
        <label class="field"><span>Tên quán trên tem ly</span><input class="input" name="labelShopName" value="${esc(s.labelShopName)}"></label>
        <div class="grid-2">
          <label class="field"><span>Khổ giấy bill</span><select class="input" name="print.billWidth"><option value="80" ${s.print.billWidth != 58 ? "selected" : ""}>80mm</option><option value="58" ${s.print.billWidth == 58 ? "selected" : ""}>58mm</option></select></label>
          <label class="field"><span>Bố cục tem</span><select class="input" name="print.labelLayout"><option value="2col" ${s.print.labelLayout !== "1col" ? "selected" : ""}>2 tem / hàng (như cũ)</option><option value="1col" ${s.print.labelLayout === "1col" ? "selected" : ""}>1 tem / hàng</option></select></label>
        </div>
        <label class="check"><input type="checkbox" name="print.qrOnBill" ${s.print.qrOnBill !== false ? "checked" : ""}> In mã QR chuyển khoản trên phiếu tạm tính / đơn chưa thanh toán</label>
        <div class="mt-3"><button type="button" class="btn btn-outline btn-sm" id="testPrint"><i class='fa-solid fa-print'></i> In thử bill</button></div>
      </div>
    </div>
  </form>
  <div style="position:sticky;bottom:0;padding:14px 0;background:linear-gradient(transparent,var(--bg) 30%);display:flex;justify-content:flex-end">
    <button class="btn btn-primary btn-lg" id="save"><i class='fa-solid fa-floppy-disk'></i> Lưu cài đặt</button></div>`;
  const f = view.querySelector("#f");
  const tags = { sugarLevels: [...s.sugarLevels], iceLevels: [...s.iceLevels] };

  const drawTags = () => $$("[data-tags]", view).forEach((box) => {
    const k = box.dataset.tags;
    box.innerHTML = tags[k].map((t, i) => `<span class="tag">${esc(t)}<button type="button" data-rm="${i}"><i class='fa-solid fa-xmark'></i></button></span>`).join("") + `<input placeholder="Thêm…">`;
    box.querySelector("input").onkeydown = (e) => {
      if (e.key === "Enter" || e.key === ",") {
        e.preventDefault();
        const v = e.target.value.trim();
        if (v && !tags[k].includes(v)) { tags[k].push(v); drawTags(); box.querySelector("input").focus(); }
      }
    };
    box.querySelectorAll("[data-rm]").forEach((b) => (b.onclick = () => { tags[k].splice(+b.dataset.rm, 1); drawTags(); }));
  });
  drawTags();

  const collect = () => {
    const out = structuredClone(s);
    f.querySelectorAll("[name]").forEach((i) => {
      const path = i.name.split(".");
      let v = i.type === "checkbox" ? i.checked : i.classList.contains("money") ? toNumber(i.value) : i.value.trim();
      if (i.name === "print.billWidth") v = +v;
      let o = out;
      path.slice(0, -1).forEach((p) => (o = o[p] = o[p] || {}));
      o[path.at(-1)] = v;
    });
    const sel = view.querySelector("#bankSel").value;
    if (sel !== "other") out.bank.bin = sel;
    out.bank.accountName = (out.bank.accountName || "").toUpperCase();
    out.sugarLevels = tags.sugarLevels;
    out.iceLevels = tags.iceLevels;
    return out;
  };
  const preview = () => {
    const c = collect();
    const url = vietQR(c.bank, 10000, "TEST", "qr_only");
    const img = view.querySelector("#qrPrev");
    img.hidden = !url; if (url) img.src = url;
    view.querySelector("#loyEx").textContent = c.loyalty.enabled ? `VD: đơn 100.000đ được ${Math.floor(100000 / (c.loyalty.earnPer || 1))} điểm; 10 điểm giảm ${num(10 * c.loyalty.pointValue)}đ.` : "";
  };
  f.addEventListener("input", (e) => {
    if (e.target.classList.contains("money")) { const v = toNumber(e.target.value); e.target.value = v ? num(v) : "0"; }
  });
  f.addEventListener("change", preview);
  view.querySelector("#bankSel").onchange = (e) => { view.querySelector("#binField").hidden = e.target.value !== "other"; preview(); };
  preview();

  view.querySelector("#testPrint").onclick = () => printBill({
    number: 1, createdAt: Date.now(), subtotal: 54000, total: 54000, discount: 0,
    items: [{ name: "Trà sữa truyền thống", size: "L", showSize: true, price: 25000, qty: 1, sugar: "70%", ice: "Ít đá", toppings: [{ name: "Trân châu", price: 5000, qty: 1 }], note: "" },
      { name: "Trà đào", size: "L", showSize: false, price: 24000, qty: 1, toppings: [] }],
    payment: { method: "cash", paid: true, received: 100000, change: 46000 }, createdBy: { name: ctx.user.name },
  }, collect());

  view.querySelector("#save").onclick = (e) => busy(e.currentTarget, async () => {
    const c = collect();
    if (!c.shopName) return toast("Nhập tên quán", "warn");
    if (c.loyalty.earnPer <= 0) c.loyalty.earnPer = 10000;
    try {
      await set(ref(db, "settings"), clean(c));
      toast("Đã lưu cài đặt", "success");
    } catch (err) { toast("Lỗi: " + err.message, "error"); }
  });
}
