// Tiện ích dùng chung: định dạng, ngày giờ, DOM, toast, hộp thoại

// ---------- Định dạng ----------
const nf = new Intl.NumberFormat("vi-VN");
export const num = (n) => nf.format(Math.round(Number(n) || 0));
export const money = (n) => num(n) + "đ";
export const toNumber = (v) => {
  if (typeof v === "number") return isFinite(v) ? v : 0;
  // Tiền VNĐ là số nguyên: bỏ mọi dấu ngăn cách (100.000 / 100,000 → 100000)
  const s = String(v ?? "").trim();
  const n = Number((s.startsWith("-") ? "-" : "") + s.replace(/\D/g, ""));
  return isFinite(n) ? n : 0;
};

/** Escape HTML để chống chèn mã (XSS) khi render dữ liệu người dùng nhập */
export const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** Bỏ dấu tiếng Việt, chữ thường — dùng cho tìm kiếm */
export const normalize = (s) =>
  String(s ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "d")
    .toLowerCase()
    .trim();

export const pad = (n, l = 2) => String(n).padStart(l, "0");
export const orderCode = (o) => "#" + pad(o?.number ?? 0, 3);

// ---------- Ngày giờ ----------
export const dayKey = (t = Date.now()) => {
  const d = new Date(t);
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
};
export const startOfDay = (t = Date.now()) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
export const endOfDay = (t = Date.now()) => { const d = new Date(t); d.setHours(23, 59, 59, 999); return d.getTime(); };
export const addDays = (t, n) => { const d = new Date(t); d.setDate(d.getDate() + n); return d.getTime(); };
export const fmtTime = (t) => { const d = new Date(t); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
export const fmtDate = (t, year = true) => {
  const d = new Date(t);
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}` + (year ? `/${d.getFullYear()}` : "");
};
export const fmtDateTime = (t) => `${fmtTime(t)} ${fmtDate(t)}`;
export const toInputDate = (t) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
export const fromInputDate = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d).getTime(); };
export const WEEKDAYS = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];
export const timeAgo = (t) => {
  const s = Math.floor((Date.now() - t) / 1000);
  if (s < 60) return "vừa xong";
  if (s < 3600) return Math.floor(s / 60) + " phút trước";
  if (s < 86400) return Math.floor(s / 3600) + " giờ trước";
  return fmtDateTime(t);
};
/** "HH:MM" → số phút trong ngày */
export const hm = (s) => { const [h, m] = String(s || "0:0").split(":").map(Number); return (h || 0) * 60 + (m || 0); };

// ---------- DOM ----------
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export const html = (str) => { const t = document.createElement("template"); t.innerHTML = str.trim(); return t.content.firstElementChild; };
export const debounce = (fn, ms = 200) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

/** Chuyển object {id: {...}} của Realtime Database thành mảng có id */
export const toList = (obj) =>
  obj ? Object.entries(obj).filter(([, v]) => v && typeof v === "object").map(([id, v]) => ({ ...v, id })) : [];
export const byOrder = (a, b) => (a.order ?? 999) - (b.order ?? 999) || String(a.name).localeCompare(String(b.name), "vi");

/** Xoá các giá trị undefined (Realtime Database không chấp nhận undefined) */
export const clean = (v) => JSON.parse(JSON.stringify(v ?? null));

export const withTimeout = (p, ms, fallback) =>
  Promise.race([p, new Promise((res) => setTimeout(() => res(fallback), ms))]);

// ---------- Toast ----------
let toastWrap;
export function toast(message, type = "info", ms = 2800) {
  if (!toastWrap) {
    toastWrap = html(`<div class="toast-wrap" role="status" aria-live="polite"></div>`);
    document.body.appendChild(toastWrap);
  }
  const icon = { success: "check", error: "xmark", warn: "exclamation", info: "info" }[type] || "info";
  const el = html(`<div class="toast toast-${type}"><span class="toast-ic"><i class="fa-solid fa-${icon}"></i></span><span>${esc(message)}</span></div>`);
  toastWrap.appendChild(el);
  requestAnimationFrame(() => el.classList.add("show"));
  setTimeout(() => { el.classList.remove("show"); setTimeout(() => el.remove(), 300); }, ms);
}

// ---------- Modal / Sheet ----------
/**
 * Mở hộp thoại. content: chuỗi HTML.
 * opts: { title, size: 'sm'|'md'|'lg', sheet: bool (dạng trượt từ dưới trên mobile), onClose, footer }
 * Trả về { el, body, close }
 */
export function openModal(content, opts = {}) {
  const el = html(`
    <div class="modal-backdrop">
      <div class="modal modal-${opts.size || "md"} ${opts.sheet ? "modal-sheet" : ""}" role="dialog" aria-modal="true">
        ${opts.title !== undefined ? `<div class="modal-head"><h3>${opts.title}</h3><button class="icon-btn modal-x" aria-label="Đóng"><i class='fa-solid fa-xmark'></i></button></div>` : ""}
        <div class="modal-body"></div>
        ${opts.footer ? `<div class="modal-foot">${opts.footer}</div>` : ""}
      </div>
    </div>`);
  const body = el.querySelector(".modal-body");
  body.innerHTML = content;
  document.body.appendChild(el);
  document.body.classList.add("modal-open");
  requestAnimationFrame(() => el.classList.add("show"));
  let closed = false;
  const close = (result) => {
    if (closed) return;
    closed = true;
    document.removeEventListener("keydown", onKey, true);
    el.classList.remove("show");
    setTimeout(() => {
      el.remove();
      if (!document.querySelector(".modal-backdrop")) document.body.classList.remove("modal-open");
    }, 200);
    opts.onClose?.(result);
  };
  const onKey = (e) => {
    if (e.key === "Escape" && el === [...document.querySelectorAll(".modal-backdrop")].pop()) {
      e.preventDefault(); e.stopPropagation(); close();
    }
  };
  document.addEventListener("keydown", onKey, true);
  el.addEventListener("mousedown", (e) => { if (e.target === el && !opts.persistent) close(); });
  el.querySelector(".modal-x")?.addEventListener("click", () => close());
  setTimeout(() => el.querySelector("[autofocus]")?.focus(), 50);
  return { el, body, close };
}

/** Hộp thoại xác nhận. Trả về Promise<boolean> */
export function confirmDialog({ title = "Xác nhận", message = "", okText = "Đồng ý", cancelText = "Huỷ", danger = false } = {}) {
  return new Promise((resolve) => {
    let ok = false;
    const m = openModal(`<p class="confirm-msg">${message}</p>`, {
      title, size: "sm",
      footer: `<button class="btn btn-ghost" data-act="cancel">${cancelText}</button>
               <button class="btn ${danger ? "btn-danger" : "btn-primary"}" data-act="ok" autofocus>${okText}</button>`,
      onClose: () => resolve(ok),
    });
    m.el.querySelector('[data-act="cancel"]').onclick = () => m.close();
    m.el.querySelector('[data-act="ok"]').onclick = () => { ok = true; m.close(); };
  });
}

/** Hộp thoại nhập liệu. Trả về Promise<string|null> */
export function promptDialog({ title = "Nhập", label = "", value = "", placeholder = "", okText = "Lưu", required = false, type = "text", options } = {}) {
  return new Promise((resolve) => {
    let result = null;
    const field = options
      ? `<select class="input" id="pd-input">${options.map((o) => `<option ${o === value ? "selected" : ""}>${esc(o)}</option>`).join("")}</select>`
      : `<input class="input" id="pd-input" type="${type}" value="${esc(value)}" placeholder="${esc(placeholder)}" autofocus>`;
    const m = openModal(`<label class="field"><span>${label}</span>${field}</label>`, {
      title, size: "sm",
      footer: `<button class="btn btn-ghost" data-act="cancel">Huỷ</button><button class="btn btn-primary" data-act="ok">${okText}</button>`,
      onClose: () => resolve(result),
    });
    const input = m.el.querySelector("#pd-input");
    const submit = () => {
      if (required && !input.value.trim()) { input.classList.add("invalid"); input.focus(); return; }
      result = input.value.trim(); m.close();
    };
    m.el.querySelector('[data-act="cancel"]').onclick = () => m.close();
    m.el.querySelector('[data-act="ok"]').onclick = submit;
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") submit(); });
  });
}

/** Đặt nút về trạng thái đang xử lý */
export async function busy(btn, fn) {
  if (!btn) return fn();
  if (btn.disabled) return;
  const old = btn.innerHTML;
  btn.disabled = true;
  btn.innerHTML = `<span class="spinner"></span>${old}`;
  try { return await fn(); }
  catch (err) {
    console.error(err);
    const msg = /permission/i.test(err?.message || "") ? "Không có quyền thực hiện thao tác này" : err?.message || "Có lỗi xảy ra";
    toast(msg, "error", 5000);
  }
  finally { btn.disabled = false; btn.innerHTML = old; }
}

// ---------- Tải file ----------
export function download(filename, content, mime = "text/plain;charset=utf-8") {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mime });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}
/** Xuất CSV (UTF-8 có BOM để Excel đọc đúng tiếng Việt) */
export function downloadCSV(filename, rows) {
  const cell = (v) => {
    const s = String(v ?? "");
    return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = "﻿" + rows.map((r) => r.map(cell).join(",")).join("\r\n");
  download(filename, csv, "text/csv;charset=utf-8");
}

// ---------- Âm báo ----------
let audioCtx;
export function beep(times = 3) {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    for (let i = 0; i < times; i++) {
      const o = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      o.type = "sine";
      o.frequency.value = i % 2 ? 660 : 880;
      const t = audioCtx.currentTime + i * 0.28;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.35, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
      o.connect(g).connect(audioCtx.destination);
      o.start(t);
      o.stop(t + 0.25);
    }
  } catch {}
}

/** Ảnh sản phẩm: tên file tĩnh trong assets/img/menu hoặc ảnh tải lên (data URL) */
export function productImage(p, images = {}, base = "") {
  if (images && images[p.id]) return images[p.id];
  if (p.image && /^(data:|https?:)/.test(p.image)) return p.image;
  if (p.image) return `${base}assets/img/menu/${p.image}`;
  return `${base}assets/img/placeholder.svg`;
}

/** Thu nhỏ ảnh người dùng chọn thành WebP (để lưu nhẹ vào database) */
export function resizeImage(file, max = 480, quality = 0.78) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const w = Math.round(img.width * scale), h = Math.round(img.height * scale);
      const c = document.createElement("canvas");
      c.width = w; c.height = h;
      c.getContext("2d").drawImage(img, 0, 0, w, h);
      let url = c.toDataURL("image/webp", quality);
      if (!url.startsWith("data:image/webp")) url = c.toDataURL("image/jpeg", quality);
      URL.revokeObjectURL(img.src);
      resolve(url);
    };
    img.onerror = reject;
    img.src = URL.createObjectURL(file);
  });
}

/** Chuẩn hoá số điện thoại VN: chỉ giữ số, đổi +84 → 0 */
export const normPhone = (s) => {
  let p = String(s || "").replace(/\D/g, "");
  if (p.startsWith("84") && p.length >= 11) p = "0" + p.slice(2);
  return p;
};
export const validPhone = (s) => /^0\d{9,10}$/.test(normPhone(s));
