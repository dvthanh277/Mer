import { $, busy } from "./utils.js";
import { configMissing, isEmulator } from "./firebase.js";
import { login, logout, authError, ownerExists, registerOwner, currentUser, loadProfile } from "./auth.js";

const params = new URLSearchParams(location.search);
const next = params.get("next") || "pos.html";
const safeNext = /^[\w.-]+\.html/.test(next) ? next : "pos.html";

const showError = (msg) => { $("#error").textContent = msg; $("#error").hidden = !msg; };

async function goNext(user) {
  const profile = await loadProfile(user.uid).catch(() => null);
  if (!profile || !profile.active) {
    showError("Tài khoản chưa được cấp quyền hoặc đã bị khoá. Liên hệ chủ quán.");
    return;
  }
  location.replace(profile.role === "owner" && !params.get("next") ? "admin.html" : safeNext);
}

async function init() {
  if (configMissing) {
    $("#setup").hidden = false;
    $("#setup").innerHTML = `Chưa cấu hình Firebase. Mở file <code>js/config.js</code> và điền <code>apiKey</code>, <code>appId</code> (xem README.md).`;
    $("#submitBtn").disabled = true;
    return;
  }
  if (isEmulator) $("#subtitle").textContent = "Chế độ thử nghiệm (Emulator)";
  if (params.get("reason") === "inactive") showError("Tài khoản chưa được cấp quyền hoặc đã bị khoá.");

  const u = await currentUser();
  if (u && params.get("reason") !== "inactive") return goNext(u);

  try {
    if (!(await ownerExists())) {
      $("#loginForm").hidden = true;
      $("#ownerForm").hidden = false;
      $("#subtitle").textContent = "Thiết lập lần đầu";
    }
  } catch (e) { console.warn(e); }
}

$("#togglePw").onclick = () => {
  const i = $("#password");
  i.type = i.type === "password" ? "text" : "password";
};

$("#loginForm").addEventListener("submit", (e) => {
  e.preventDefault();
  showError("");
  busy($("#submitBtn"), async () => {
    try {
      const user = await login($("#login").value, $("#password").value);
      await goNext(user);
    } catch (err) { showError(authError(err)); }
  });
});

$("#ownerForm").addEventListener("submit", (e) => {
  e.preventDefault();
  showError("");
  busy($("#ownerBtn"), async () => {
    try {
      await registerOwner({ name: $("#oName").value.trim(), login: $("#oLogin").value, password: $("#oPassword").value });
      location.replace("admin.html");
    } catch (err) { showError(authError(err)); }
  });
});

window.__logout = logout;
init();
