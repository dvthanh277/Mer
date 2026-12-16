// ============================================================
//  CẤU HÌNH FIREBASE — Tiệm Trà MER
//  Lấy các giá trị này tại: Firebase Console → Project settings
//  → General → "Your apps" → Web app → SDK setup and configuration.
//  (Xem hướng dẫn chi tiết trong README.md)
// ============================================================
export const firebaseConfig = {
  apiKey: "",
  authDomain: "tiemtramer.firebaseapp.com",
  databaseURL:
    "https://tiemtramer-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "tiemtramer",
  appId: "",
};

// Nhân viên có thể đăng nhập bằng "tên đăng nhập" thay vì email.
// Tên đăng nhập sẽ được ghép thành: <ten>@<LOGIN_DOMAIN>
export const LOGIN_DOMAIN = "tiemtramer.app";
