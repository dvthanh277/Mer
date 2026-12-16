// Khung trang quản lý: đăng nhập, điều hướng theo #hash, nạp từng trang
import { $, $$, esc } from "../utils.js";
import { requireStaff, logout } from "../auth.js";
import { watchCatalog, cachedCatalog, onConnection } from "../db.js";

const PAGES = {
  dashboard: () => import("./dashboard.js"),
  orders: () => import("./orders.js"),
  reports: () => import("./reports.js"),
  shifts: () => import("./shifts.js"),
  products: () => import("./products.js"),
  categories: () => import("./categories.js"),
  toppings: () => import("./toppings.js"),
  promotions: () => import("./promotions.js"),
  customers: () => import("./customers.js"),
  staff: () => import("./staff.js"),
  settings: () => import("./settings.js"),
  data: () => import("./data.js"),
};

const listeners = new Set();
const ctx = {
  user: null,
  catalog: cachedCatalog(),
  onCatalog(fn) { listeners.add(fn); return () => listeners.delete(fn); },
};

let cleanup = null;
let current = null;

async function route() {
  const name = (location.hash.slice(1).split("?")[0] || "dashboard");
  const page = PAGES[name] ? name : "dashboard";
  $$("#nav a").forEach((a) => a.classList.toggle("active", a.dataset.page === page));
  $("#side").classList.remove("open");
  $("#sideBackdrop").classList.remove("show");
  if (!ctx.catalog) return; // chờ menu tải xong
  try { cleanup?.(); } catch {}
  cleanup = null;
  listeners.clear();
  current = page;
  const view = $("#view");
  view.innerHTML = `<div class="skeleton" style="height:120px"></div>`;
  try {
    const mod = await PAGES[page]();
    if (current !== page) return;
    $("#pageTitle").textContent = mod.title;
    document.title = `${mod.title} · Quản lý`;
    view.innerHTML = "";
    cleanup = (await mod.render(view, ctx)) || null;
  } catch (e) {
    console.error(e);
    view.innerHTML = `<div class="card"><b>Không tải được trang.</b><p class="muted small mt-1">${esc(e.message)}</p></div>`;
  }
  window.scrollTo(0, 0);
}

(async function init() {
  ctx.user = await requireStaff({ ownerOnly: true });
  $("#userName").textContent = ctx.user.name;
  $("#userAvatar").textContent = ctx.user.name.charAt(0).toUpperCase();
  $("#logoutBtn").onclick = logout;
  $("#menuBtn").onclick = () => { $("#side").classList.add("open"); $("#sideBackdrop").classList.add("show"); };
  $("#sideBackdrop").onclick = () => { $("#side").classList.remove("open"); $("#sideBackdrop").classList.remove("show"); };
  onConnection((on) => { const c = $("#conn"); c.className = "conn" + (on ? "" : " off"); c.textContent = on ? "Trực tuyến" : "Mất mạng"; });

  watchCatalog((c) => {
    ctx.catalog = c;
    $("#shopName").textContent = c.settings.shopName;
    if (!current) route();
    listeners.forEach((fn) => fn(c));
  }, { promotions: "staff" });
  if (ctx.catalog) route();
  window.addEventListener("hashchange", route);
})();

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
