# Tiệm Trà MER — Web bán hàng & đặt món online

Hệ thống gồm 3 phần, chạy trên trình duyệt (máy tính, máy tính bảng, điện thoại), dữ liệu lưu trên **Firebase Realtime Database**. Code viết bằng HTML/CSS/JavaScript thuần, **không cần build**.

| Trang | Dành cho | Chức năng chính |
|---|---|---|
| `index.html` | Khách hàng | Menu online, tìm món, chọn size/đường/đá/topping, giỏ hàng, mã giảm giá, đặt món (tự lấy / giao hàng), thanh toán tiền mặt hoặc VietQR, theo dõi trạng thái đơn trực tiếp |
| `pos.html` | Nhân viên | Bán tại quầy: nhiều đơn chờ cùng lúc, tuỳ chọn món, khuyến mãi tự động / mã / giảm tay, tích & dùng điểm, thanh toán tiền mặt (tính tiền thối) hoặc chuyển khoản (QR), in bill & tem ly, nhận đơn online kèm âm báo, mở/đóng ca chốt két, xem & huỷ đơn trong ngày |
| `admin.html` | Chủ quán | Tổng quan, đơn hàng, báo cáo (theo ngày/giờ/thứ, món bán chạy, danh mục, thanh toán, lợi nhuận ước tính), ca làm việc, quản lý món/danh mục/topping/khuyến mãi, khách hàng, nhân viên, cài đặt, sao lưu & chuyển dữ liệu cũ |

Ngoài ra: `login.html` (đăng nhập nhân viên), cài được như ứng dụng (PWA) trên điện thoại/máy tính.

---

## 1. Cài đặt lần đầu (làm một lần)

### Bước 1 — Bật đăng nhập trong Firebase
1. Vào [Firebase Console](https://console.firebase.google.com) → dự án **tiemtramer**.
2. **Build → Authentication → Get started → Sign-in method → Email/Password → Enable → Save**.

### Bước 2 — Lấy cấu hình web và điền vào `js/config.js`
1. **Project settings (bánh răng) → General → Your apps**. Nếu chưa có web app, bấm biểu tượng `</>` để tạo (không cần Firebase Hosting ở bước này).
2. Sao chép `apiKey` và `appId` vào `js/config.js`:
   ```js
   export const firebaseConfig = {
     apiKey: "AIza...",            // ← điền
     authDomain: "tiemtramer.firebaseapp.com",
     databaseURL: "https://tiemtramer-default-rtdb.asia-southeast1.firebasedatabase.app",
     projectId: "tiemtramer",
     appId: "1:...:web:...",       // ← điền
   };
   ```
   `apiKey` của Firebase web là thông tin công khai, được bảo vệ bằng Database Rules bên dưới, nên đưa vào code là bình thường.

### Bước 3 — Áp dụng Database Rules (bảo mật dữ liệu)
> ⚠️ Hiện database cũ **đang mở cho bất kỳ ai đọc/ghi**. Bước này đóng lại. Sau bước này web cũ sẽ ngừng hoạt động, vì web mới thay thế nó.

Cách 1 — dùng Firebase CLI (khuyên dùng):
```bash
npm install -g firebase-tools
firebase login
firebase deploy --only database
```
Cách 2 — thủ công: Firebase Console → Realtime Database → **Rules** → dán toàn bộ nội dung file `database.rules.json` → **Publish**.

### Bước 4 — Đưa web lên mạng
**Firebase Hosting** (miễn phí):
```bash
firebase deploy --only hosting
```
Web sẽ chạy tại `https://tiemtramer.web.app`. Có thể gắn tên miền riêng trong Console → Hosting.

Hoặc dùng **GitHub Pages** như trước: mọi đường dẫn đều là tương đối nên chạy được ở thư mục con.

### Bước 5 — Tạo tài khoản chủ quán & chuyển dữ liệu cũ
1. Mở `login.html`. Lần đầu sẽ hiện form **Tạo tài khoản chủ quán**. Tạo xong sẽ vào trang quản lý.
2. **Quản lý → Dữ liệu & sao lưu**:
   - Bấm **Tải dữ liệu cũ** để giữ một bản sao.
   - Bấm **Chuyển menu**: chuyển danh mục, món (kèm ảnh), topping và số đã bán.
   - Bấm **Chuyển hoá đơn**: chuyển toàn bộ hoá đơn cũ vào lịch sử đơn và báo cáo. Chạy lại cũng không bị trùng.
   - Kiểm tra xong, có thể **Xoá dữ liệu cũ** (tuỳ chọn).
3. **Cài đặt**: kiểm tra thông tin quán, giờ mở cửa, **tài khoản ngân hàng (để hiện mã VietQR)**, đặt món online, tích điểm, khổ giấy in.
4. **Nhân viên**: tạo tài khoản cho từng nhân viên (tên đăng nhập + mật khẩu).

---

## 2. Sử dụng hằng ngày

### Màn hình bán hàng (`pos.html`)
- **Đầu ca**: bấm **Mở ca**, nhập tiền lẻ trong két.
- Bấm vào **giá size** trên thẻ món để thêm nhanh. Bấm vào **ảnh/tên món** để chọn đường, đá, topping, ghi chú.
- Nút **＋** cạnh "Đơn 1" để giữ nhiều đơn chờ cùng lúc (bàn, khách gọi điện…). Bấm đúp vào tên đơn để đổi tên.
- Nhập **SĐT khách** để tích điểm và dùng điểm.
- **Phím tắt**: `F1` in tem · `F2` in tạm tính · `F3` thanh toán · `F4` xoá đơn · `/` tìm món · `Enter` xác nhận.
- **Đơn online** (🛵): đơn mới có âm báo. Quy trình: Nhận đơn → Đã pha xong → Hoàn tất & thu tiền.
- **Cuối ca**: bấm nút ca → nhập tiền mặt đếm được → **Chốt & đóng ca**.
- Mất mạng ngắn: vẫn bán được. Đơn được giữ trên máy và tự đồng bộ khi có mạng (không tải lại trang khi đang báo "chờ đồng bộ").

### In bill & tem
- Bill khổ 80mm (hoặc 58mm trong Cài đặt). Tem ly giữ bố cục cũ: 2 tem/hàng, rộng 272px.
- Để **in thẳng không hiện hộp thoại**, mở Chrome với tham số kiosk printing, ví dụ trên Windows tạo shortcut:
  `chrome.exe --kiosk-printing --app=https://tiemtramer.web.app/pos.html`
  (chọn máy in mặc định là máy in bill).

### Mã QR cho khách
Dán mã QR trỏ tới trang `index.html` tại quầy để khách tự xem menu và đặt món.

---

## 3. Cấu trúc thư mục

```
index.html, pos.html, admin.html, login.html
css/        base.css (giao diện chung) · pos.css · admin.css · shop.css · print.css
js/
  config.js        cấu hình Firebase
  firebase.js      khởi tạo SDK (CDN v13), chế độ Emulator
  db.js            đọc/ghi dữ liệu: menu, đơn, ca, khách
  cart.js          tính tiền, khuyến mãi, điểm
  auth.js          đăng nhập, phân quyền
  print.js         in bill, tem, VietQR
  pos.js / shop.js / login.js   logic từng trang
  product-sheet.js, orders-ui.js, charts.js   thành phần dùng chung
  migrate-core.js  chuyển dữ liệu từ phiên bản cũ
  admin/           các trang quản lý
assets/img/   ảnh đã nén (WebP), logo, icon
assets/images/  ảnh gốc (không đưa lên hosting)
database.rules.json  quy tắc bảo mật
firebase.json        cấu hình Hosting + Emulator
sw.js, *.webmanifest PWA
```

### Cấu trúc dữ liệu (Realtime Database)
| Nhánh | Nội dung | Ai đọc / ghi |
|---|---|---|
| `settings`, `categories`, `products`, `toppings`, `productImages`, `publicPromotions` | Menu & cài đặt | Mọi người đọc · chủ quán ghi |
| `promotions`, `promoCodes/{MÃ}` | Khuyến mãi (mã chỉ tra được từng mã) | Nhân viên đọc · chủ quán ghi |
| `orders/{id}` | Đơn hàng | Nhân viên đọc/ghi · khách chỉ **tạo** đơn online mới |
| `orderStatus/{id}` | Trạng thái công khai để khách theo dõi | Ai có mã đơn |
| `customers/{sđt}` | Khách & điểm | Nhân viên |
| `shifts`, `shiftCurrent` | Ca làm việc | Nhân viên |
| `users/{uid}`, `meta/ownerUid` | Tài khoản, vai trò | Chủ quán |
| `stats/sold`, `counters/{ngày}` | Số đã bán, số thứ tự đơn | Hệ thống |
| `product`, `topping`, `invoice`, `sales` | Dữ liệu web cũ | Chỉ chủ quán |

---

## 4. Chạy thử trên máy (không đụng dữ liệu thật)

Dùng Firebase Emulator (cần Java 11+ với `firebase-tools@13`, hoặc Java 21+ với bản mới nhất):
```bash
npx firebase-tools@13 emulators:start --only auth,database --project demo-tiemtramer
```
Mở một server tĩnh ở thư mục dự án (ví dụ `python3 -m http.server 5500`), rồi vào
`http://localhost:5500/login.html?emu=1`. Thêm `?emu=0` để quay về Firebase thật.

---

## 5. Lưu ý vận hành
- **Sao lưu**: Quản lý → Dữ liệu & sao lưu → Tải bản sao lưu (nên làm hằng tuần).
- **Đơn online** được tạo không cần đăng nhập. Hệ thống tự cảnh báo trên POS nếu giá trong đơn khác menu hiện tại. Nếu bị spam, có thể bật **Firebase App Check** hoặc tạm tắt "Nhận đơn online" trong Cài đặt.
- **Ảnh món**: tải lên trong trang Món, ảnh tự thu nhỏ còn khoảng 30–60KB và lưu trong database (không cần gói trả phí Firebase Storage).
- **Khoá nhân viên nghỉ việc**: trang Nhân viên → tắt "Hoạt động", hiệu lực ngay.
