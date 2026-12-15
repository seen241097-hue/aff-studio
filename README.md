# AFF Studio

Phần mềm quản lý affiliate cho **TikTok** và **Shopee**. Là một ứng dụng Windows riêng (Electron), cũng chạy được như web trên máy chủ (Node.js).

> **Tải bản Windows:** vào mục **Releases** và tải `AFF-Studio-Setup-x.y.z.exe` (bộ cài) hoặc `AFF-Studio-Portable-x.y.z.exe` (không cần cài).

### Ứng dụng Windows
- Cửa sổ riêng, giao diện tối/sáng, menu nhóm TikTok / Shopee, thanh trạng thái, trang Tổng quan và Cài đặt.
- Mỗi tài khoản có **trình duyệt riêng** (phiên đăng nhập riêng) để bạn tự thao tác: gắn giỏ hàng, đăng Shopee Video…
- Thu nhỏ xuống khay hệ thống để bài hẹn giờ vẫn được đăng khi đóng cửa sổ. Tự đăng nhập, dữ liệu lưu ở `%APPDATA%\AFF Studio`.

### Shopee Affiliate

- **Tài khoản & link:** thêm nhiều tài khoản affiliate bằng App ID và Secret của Open API. Tạo link rút gọn có Sub ID để biết đơn đến từ kênh nào.
- **Nghiên cứu sản phẩm:** tìm theo từ khóa, lọc theo % hoa hồng, lượt bán và khoảng giá. Mỗi sản phẩm có điểm "Tiềm năng" (hoa hồng × độ bán chạy). Lưu sản phẩm vào danh sách, ghi chú, lấy link.
- **Shopee Video:** bảng kế hoạch 4 cột (Ý tưởng → Đang quay → Sẵn sàng đăng → Đã đăng). Mỗi video gắn tối đa 6 sản phẩm và có mã theo dõi riêng. Ứng dụng tạo sẵn link theo dõi và nội dung để đăng. Shopee chưa có API cho phần mềm tự đăng video, nên bạn đăng trong app Shopee.
- **Kết quả:** hoa hồng ước tính, số đơn, doanh số, tỉ lệ hủy, biểu đồ theo ngày, so sánh theo tài khoản, sản phẩm mang về nhiều hoa hồng nhất, hiệu quả từng video, đơn gần đây. Xuất được CSV. Dữ liệu lấy từ báo cáo chuyển đổi (`conversionReport`) và tự đồng bộ mỗi giờ.

### TikTok

- **Tài khoản:** kết nối từng tài khoản bằng nút "Kết nối với TikTok" (OAuth chính thức, không lưu mật khẩu), chia nhóm, xem trạng thái kết nối, số người theo dõi, số bài đã đăng trong 24 giờ.
- **Hàng chờ & lịch đăng:** tải video lên một lần, chọn nhiều tài khoản, hẹn giờ. Có 2 cách đăng:
  - **Gửi vào bản nháp:** video vào hộp nháp TikTok của tài khoản. Bạn mở app TikTok, **gắn giỏ hàng** rồi bấm đăng, sau đó bấm "Đã gắn & đăng" trong AFF Studio.
  - **Đăng trực tiếp theo lịch:** ứng dụng tự đăng đúng giờ sau khi bạn bấm **Duyệt**.
- **Phân tích:** lượt xem, tương tác, tỉ lệ tương tác, so sánh giữa các tài khoản, video hiệu quả nhất, khung giờ đăng tốt nhất, xuất CSV. Số liệu tự đồng bộ mỗi giờ.

Mọi thao tác đều đi qua API chính thức của TikTok (Login Kit, Display API, Content Posting API).

---

## 1. Cài đặt

Cần **Node.js 22.13 trở lên**. Nếu chỉ muốn chạy trên Windows mà không cài gì, dùng bản `AFF-Studio.exe` (mục 7) (tải tại https://nodejs.org).

```bash
cd aff-studio
npm install
cp .env.example .env      # Windows: copy .env.example .env
```

Mở file `.env` và điền:

| Biến | Ý nghĩa |
|---|---|
| `BASE_URL` | Địa chỉ ứng dụng. Chạy thật phải là **https** (xem mục 3) |
| `APP_PASSWORD` | Mật khẩu để bạn đăng nhập vào AFF Studio |
| `APP_SECRET` | Chuỗi ngẫu nhiên dài. Tạo bằng: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET` | Lấy từ app trên TikTok for Developers (mục 2) |

Chạy:

```bash
npm start
```

Mở `BASE_URL` trên trình duyệt và đăng nhập bằng `APP_PASSWORD`.

> **Giữ bí mật** file `.env` và thư mục `data/`. Token TikTok trong database được mã hóa bằng `APP_SECRET`, nên nếu đổi `APP_SECRET` thì phải kết nối lại tất cả tài khoản.

## 2. Tạo app trên TikTok for Developers

1. Vào https://developers.tiktok.com, đăng nhập rồi chọn **Manage apps → Connect an app**.
2. Điền thông tin app:
   - Tên: **AFF Studio**. TikTok không chấp nhận tên app có chữ "TikTok".
   - Icon, mô tả.
   - Link Điều khoản và Chính sách quyền riêng tư (bạn cần có trang web cho 2 link này).
3. Thêm các **Products**:
   - **Login Kit**: khai báo Redirect URI đúng như dòng app in ra khi khởi động, ví dụ `https://aff.ten-mien.com/auth/tiktok/callback`.
   - **Content Posting API**: bật **Direct Post**.
4. Thêm các **Scopes**: `user.info.basic`, `user.info.profile`, `user.info.stats`, `video.list`, `video.upload`, `video.publish`.
5. Gửi **App review** (thường mất vài ngày đến 2 tuần). Trong lúc chờ, bạn có thể dùng chế độ Sandbox và thêm tài khoản của mình làm *target user* để thử.
6. Muốn video đăng trực tiếp hiện **công khai**, app phải qua thêm một đợt **kiểm duyệt Content Posting API** (audit). Trước khi qua audit:
   - Đăng trực tiếp chỉ ra video **riêng tư** (`SELF_ONLY`).
   - Tối đa 5 tài khoản đăng mỗi 24 giờ.
   - Các tài khoản phải để chế độ riêng tư.

   Chế độ **Gửi vào bản nháp** không bị giới hạn công khai này, vì bạn tự bấm đăng trong app TikTok.

Màn hình "Tạo bài mới" đã làm theo các yêu cầu giao diện mà TikTok kiểm tra khi audit:

- Hiện tên tài khoản sẽ đăng.
- "Ai được xem" không có sẵn mặc định, người dùng phải tự chọn.
- Các ô Bình luận / Duet / Stitch mặc định tắt và tôn trọng cài đặt của tài khoản.
- Có phần khai báo nội dung thương mại.
- Có ô xác nhận đồng ý.
- Có bước xem trước video và bước bấm Duyệt.

## 3. Đưa lên mạng (https)

TikTok chỉ chấp nhận Redirect URI dạng https. Có hai cách:

- **Chạy thử trên máy:** dùng [ngrok](https://ngrok.com): `ngrok http 3000`. Lấy địa chỉ `https://xxxx.ngrok-free.app` điền vào `BASE_URL` và khai báo Redirect URI trên TikTok. Địa chỉ ngrok miễn phí đổi mỗi lần chạy, nên mỗi lần phải sửa lại cả 2 chỗ.
- **Chạy lâu dài:** thuê một VPS nhỏ (1 CPU, 1 GB RAM là đủ), trỏ tên miền về VPS rồi chạy sau Nginx/Caddy có https. Dùng `pm2 start src/server.js --name aff-studio` để ứng dụng tự chạy lại khi máy khởi động lại.

Máy chủ phải **chạy liên tục** thì bài hẹn giờ mới được đăng đúng giờ.

## 4. Cách dùng hằng ngày

1. **Tài khoản → + Kết nối với TikTok:** đăng nhập một tài khoản TikTok và bấm cho phép. Muốn thêm tài khoản tiếp theo thì đăng xuất TikTok trên trình duyệt (hoặc dùng cửa sổ ẩn danh) rồi bấm kết nối lại.
2. **Hàng chờ:**
   - Kéo video vào ô tải lên, viết mô tả, chọn cách đăng, tick các tài khoản, chọn giờ.
   - Bấm **Thêm vào hàng chờ**.
   - Ở danh sách bên phải, bấm **Duyệt** (hoặc **Duyệt tất cả**). Chỉ bài đã duyệt mới được đăng.
3. **Bài "Chờ gắn giỏ":**
   - Mở app TikTok của tài khoản đó, vào thông báo hoặc hộp nháp.
   - Gắn sản phẩm từ TikTok Shop rồi đăng.
   - Quay lại bấm **Đã gắn & đăng**.
4. **Phân tích:** chọn 7/30/90 ngày hoặc từng tài khoản. Bấm **Xuất CSV** để mở bằng Excel.

Trạng thái bài:

| Trạng thái | Ý nghĩa |
|---|---|
| Chờ duyệt | Bài chưa được duyệt |
| Đã lên lịch | Bài sẽ đăng đúng giờ |
| Đang tải lên | Video đang được gửi lên TikTok |
| TikTok đang xử lý | TikTok đã nhận video và đang xử lý |
| Chờ gắn giỏ | Video đã nằm trong hộp nháp |
| Đã đăng | Video đã lên tài khoản |
| Lỗi | Rê chuột vào để xem lý do, bấm **Dời lịch** để thử lại |

Giới hạn cần biết:

- Khoảng 15 bài đăng trực tiếp mỗi tài khoản mỗi ngày (chỉnh bằng `DAILY_POST_LIMIT`).
- 6 lượt gọi API đăng mỗi phút cho mỗi tài khoản. Ứng dụng đăng lần lượt từng bài nên không vượt mức này.

## 5. Chạy thử khi chưa có tài khoản API (giả lập)

```bash
npm run demo
```

Lệnh này bật kèm một máy chủ TikTok giả. Mỗi lần bấm "Kết nối với TikTok" sẽ tạo một tài khoản mẫu có 12 video kèm số liệu. Với Shopee, thêm tài khoản bằng App ID bất kỳ và Secret `demo`. Dữ liệu dùng thử nằm riêng trong `data-demo/`.

## 6. Cấu trúc mã nguồn

```
src/main.js       Điểm khởi động (cả bản exe), chế độ --demo, tự mở trình duyệt
src/server.js     Web server, đăng nhập, OAuth, các API cho giao diện
src/shopee.js     Gọi Shopee Affiliate Open API (GraphQL, ký SHA256): sản phẩm, link, báo cáo đơn
src/shopee-routes.js  API cho 4 màn hình Shopee
src/tiktok.js     Gọi API TikTok: token, thông tin tài khoản, đăng video (chia khúc), danh sách video
src/scheduler.js  Tiến trình nền: đăng bài đến giờ, theo dõi trạng thái, đồng bộ số liệu mỗi giờ
src/db.js         Database SQLite tích hợp sẵn của Node (data/aff-studio.db)
src/crypto.js     Mã hóa token, ký cookie đăng nhập
public/           Giao diện (HTML/CSS/JS thuần, không cần build). shopee.js = các màn hình Shopee
src/mock-tiktok.js  Máy chủ TikTok giả lập cho chế độ dùng thử
electron/          Ứng dụng Windows (cửa sổ, khay hệ thống, trình duyệt từng tài khoản)
```

**Sao lưu:** chép thư mục `data/` (database + video đã tải lên). Video đã đăng xong được tự xóa khỏi máy chủ sau 7 ngày.

## 7. Ứng dụng Windows (Electron)

```bash
npm install
npm run app          # mở ứng dụng
npm run app:demo     # mở bản dùng thử với dữ liệu giả lập
npm run dist         # đóng gói dist/AFF-Studio-Setup-x.y.z.exe và bản portable (chạy trên Windows)
```

`electron/main.js` khởi động máy chủ nội bộ, mở cửa sổ và tự đăng nhập bằng mã ngẫu nhiên. Nó còn lo biểu tượng dưới khay, trình duyệt riêng cho từng tài khoản (`persist:acc-…`) và chế độ `--smoke-test` dùng để kiểm tra tự động.

GitHub Actions (`.github/workflows/build-windows.yml`) chạy trên máy Windows theo các bước:
1. Chạy thử mã nguồn.
2. Đóng gói.
3. Chạy thử ứng dụng đã đóng gói.
4. Đính kèm file vào lần build.

Muốn phát hành, vào **Actions → Build AFF Studio (Windows) → Run workflow** và nhập phiên bản (ví dụ `v1.1.0`). File sẽ được đăng lên Releases.
