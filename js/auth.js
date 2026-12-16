// Đăng nhập & phân quyền nhân viên
import { auth, db, configMissing, activeConfig, ref, get, update } from "./firebase.js";
import {
  onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  signOut, updatePassword, EmailAuthProvider, reauthenticateWithCredential, getAuth,
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import { initializeApp, deleteApp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";
import { LOGIN_DOMAIN } from "./config.js";
import { isEmulator } from "./firebase.js";

/** "thu" → "thu@tiemtramer.app"; email giữ nguyên */
export const toEmail = (login) => {
  const s = String(login || "").trim().toLowerCase();
  return s.includes("@") ? s : `${s}@${LOGIN_DOMAIN}`;
};
export const displayLogin = (email) => String(email || "").replace("@" + LOGIN_DOMAIN, "");

export function currentUser() {
  return new Promise((resolve) => {
    if (!auth) return resolve(null);
    const unsub = onAuthStateChanged(auth, (u) => { unsub(); resolve(u); });
  });
}

export async function loadProfile(uid) {
  const snap = await get(ref(db, `users/${uid}`));
  return snap.val();
}

const AUTH_ERRORS = {
  "auth/invalid-credential": "Sai tên đăng nhập hoặc mật khẩu",
  "auth/wrong-password": "Sai mật khẩu",
  "auth/user-not-found": "Tài khoản không tồn tại",
  "auth/invalid-email": "Tên đăng nhập / email không hợp lệ",
  "auth/too-many-requests": "Đăng nhập sai quá nhiều lần, thử lại sau ít phút",
  "auth/network-request-failed": "Không có kết nối mạng",
  "auth/email-already-in-use": "Tên đăng nhập / email đã được dùng",
  "auth/weak-password": "Mật khẩu cần ít nhất 6 ký tự",
  "auth/operation-not-allowed": "Chưa bật đăng nhập Email/Password trong Firebase Console",
  "auth/configuration-not-found": "Chưa bật Firebase Authentication cho dự án",
  "auth/api-key-not-valid.-please-pass-a-valid-api-key.": "apiKey trong js/config.js không đúng",
  PERMISSION_DENIED: "Không có quyền truy cập dữ liệu",
};
export const authError = (e) => AUTH_ERRORS[e?.code] || AUTH_ERRORS[e?.message?.split(":")[0]] || e?.message || "Có lỗi xảy ra";

export async function login(loginName, password) {
  const cred = await signInWithEmailAndPassword(auth, toEmail(loginName), password);
  return cred.user;
}
export const logout = () => signOut(auth).then(() => { location.href = "login.html"; });

/** Chủ quán đã được thiết lập chưa? */
export async function ownerExists() {
  const snap = await get(ref(db, "meta/ownerUid"));
  return snap.exists();
}

/** Tạo tài khoản chủ quán đầu tiên (chỉ khi chưa có chủ quán) */
export async function registerOwner({ name, login: loginName, password }) {
  const cred = await createUserWithEmailAndPassword(auth, toEmail(loginName), password);
  const uid = cred.user.uid;
  await update(ref(db), {
    "meta/ownerUid": uid,
    [`users/${uid}`]: { name, email: toEmail(loginName), role: "owner", active: true, createdAt: Date.now() },
  });
  return cred.user;
}

/** Chủ quán tạo tài khoản nhân viên (dùng app phụ để không bị đăng xuất) */
export async function createStaffAccount({ name, login: loginName, password, role = "staff" }) {
  const secondary = initializeApp(activeConfig, "staff-" + Date.now());
  try {
    const a2 = getAuth(secondary);
    if (isEmulator) {
      const { connectAuthEmulator } = await import("https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js");
      connectAuthEmulator(a2, "http://127.0.0.1:9099", { disableWarnings: true });
    }
    const cred = await createUserWithEmailAndPassword(a2, toEmail(loginName), password);
    const uid = cred.user.uid;
    await update(ref(db), {
      [`users/${uid}`]: { name, email: toEmail(loginName), role, active: true, createdAt: Date.now() },
    });
    await signOut(a2);
    return uid;
  } finally {
    await deleteApp(secondary).catch(() => {});
  }
}

export async function changeMyPassword(oldPassword, newPassword) {
  const u = auth.currentUser;
  await reauthenticateWithCredential(u, EmailAuthProvider.credential(u.email, oldPassword));
  await updatePassword(u, newPassword);
}

/**
 * Bảo vệ trang: yêu cầu đăng nhập & tài khoản nhân viên đang hoạt động.
 * Trả về { uid, email, name, role }. Tự chuyển về login.html nếu chưa đăng nhập.
 */
export async function requireStaff({ ownerOnly = false } = {}) {
  const next = encodeURIComponent(location.pathname.split("/").pop() + location.search + location.hash);
  if (configMissing) {
    location.href = "login.html?next=" + next;
    return new Promise(() => {});
  }
  const u = await currentUser();
  if (!u) {
    location.href = "login.html?next=" + next;
    return new Promise(() => {});
  }
  let profile = null;
  try { profile = await loadProfile(u.uid); } catch {}
  if (!profile || profile.active !== true) {
    await signOut(auth);
    location.href = "login.html?reason=inactive";
    return new Promise(() => {});
  }
  if (ownerOnly && profile.role !== "owner") {
    location.href = "pos.html";
    return new Promise(() => {});
  }
  return { uid: u.uid, email: u.email, name: profile.name || displayLogin(u.email), role: profile.role };
}

export { configMissing };
