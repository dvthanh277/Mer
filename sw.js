// Service worker — cho phép cài như ứng dụng và mở được khi mạng chập chờn.
// Trang & mã nguồn: ưu tiên mạng (luôn lấy bản mới), dự phòng bằng bản lưu.
// Ảnh, font, Firebase SDK: ưu tiên bản lưu.
const VERSION = "mer-v2";
const SHELL = [
  "./", "index.html", "pos.html", "admin.html", "login.html",
  "css/base.css", "css/pos.css", "css/admin.css", "css/shop.css", "css/print.css",
  "js/config.js", "js/firebase.js", "js/utils.js", "js/db.js", "js/cart.js", "js/auth.js", "js/print.js",
  "js/pos.js", "js/shop.js", "js/login.js", "js/product-sheet.js", "js/orders-ui.js", "js/charts.js",
  "assets/img/logo.webp", "assets/img/logo-bill.png", "assets/img/placeholder.svg", "assets/img/icons/icon-192.png",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

const cacheFirst = async (req) => {
  const hit = await caches.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok || res.type === "opaque") (await caches.open(VERSION)).put(req, res.clone());
  return res;
};
const networkFirst = async (req) => {
  try {
    const res = await fetch(req);
    if (res.ok) (await caches.open(VERSION)).put(req, res.clone());
    return res;
  } catch {
    const hit = await caches.match(req, { ignoreSearch: req.mode === "navigate" });
    if (hit) return hit;
    throw new Error("offline");
  }
};

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  // Không can thiệp dữ liệu Firebase (realtime) và đăng nhập
  if (/firebaseio\.com|firebasedatabase\.app|googleapis\.com\/identitytoolkit|securetoken|127\.0\.0\.1:9(000|099)/.test(url.href)) return;
  if (url.hostname === "www.gstatic.com" || url.hostname === "cdnjs.cloudflare.com" || url.hostname.endsWith("fonts.gstatic.com") || url.hostname === "fonts.googleapis.com") {
    e.respondWith(cacheFirst(req));
    return;
  }
  if (url.origin !== location.origin) return;
  if (/\/assets\/img\//.test(url.pathname)) { e.respondWith(cacheFirst(req)); return; }
  e.respondWith(networkFirst(req));
});
