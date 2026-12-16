// Khởi tạo Firebase (SDK modular, tải từ CDN — không cần build)
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";
import {
  getAuth,
  connectAuthEmulator,
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import {
  getDatabase,
  connectDatabaseEmulator,
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-database.js";
import { firebaseConfig } from "./config.js";

export * from "https://www.gstatic.com/firebasejs/13.5.1/firebase-database.js";

// ---- Chế độ Emulator (chỉ dùng khi phát triển trên máy) ----
// Mở trang với ?emu=1 trên localhost để dùng Firebase Emulator, ?emu=0 để tắt.
const isLocal = ["localhost", "127.0.0.1"].includes(location.hostname);
const params = new URLSearchParams(location.search);
if (isLocal && params.has("emu")) {
  localStorage.setItem("mer_emu", params.get("emu") === "0" ? "0" : "1");
}
export const isEmulator = isLocal && localStorage.getItem("mer_emu") === "1";

const config = { ...firebaseConfig };
if (isEmulator) {
  config.apiKey = config.apiKey || "demo-key";
  config.projectId = "demo-tiemtramer";
  config.databaseURL = "http://127.0.0.1:9000?ns=demo-tiemtramer-default-rtdb";
}

/** true nếu chưa điền apiKey trong js/config.js (đăng nhập sẽ không hoạt động) */
export const configMissing = !config.apiKey;

export const app = initializeApp(config);
export const db = getDatabase(app);
export const auth = configMissing ? null : getAuth(app);

if (isEmulator) {
  connectDatabaseEmulator(db, "127.0.0.1", 9000);
  if (auth) connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
  console.info("[MER] Đang dùng Firebase Emulator");
}

export { config as activeConfig };
