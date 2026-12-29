# AFF Studio – hướng dẫn cho Claude Code

Người dùng là chủ shop affiliate người Việt, giao tiếp **bằng tiếng Việt**. Mọi giao diện, thông báo lỗi, tài liệu hướng dẫn đều viết tiếng Việt có dấu, trừ các trang gửi TikTok duyệt (`docs/`, tiếng Anh).

## Sản phẩm

Ứng dụng Windows (Electron) quản lý affiliate cho **TikTok** và **Shopee**:
- **TikTok:** kết nối nhiều tài khoản bằng Login Kit (OAuth Desktop, có PKCE), tải video lên một lần rồi đăng cho nhiều tài khoản. Có 2 chế độ: "gửi vào bản nháp" (người dùng tự gắn giỏ hàng rồi đăng) và "đăng trực tiếp theo lịch". Mỗi bài phải được người dùng bấm Duyệt mới đăng. Có trang phân tích số liệu video.
- **Shopee Affiliate:** nhiều tài khoản (App ID + Secret của Open API), nghiên cứu sản phẩm (`productOfferV2`), tạo link rút gọn kèm Sub ID, kế hoạch Shopee Video (bảng 4 cột, mỗi video có mã theo dõi dùng làm Sub ID), báo cáo đơn và hoa hồng (`conversionReport`).
- **Tính năng chung của app desktop:** giao diện tối/sáng, khay hệ thống (đóng cửa sổ thì app vẫn chạy để đăng bài hẹn giờ), mỗi tài khoản có một cửa sổ trình duyệt riêng (`persist:acc-<key>`) để người dùng **tự thao tác tay**, trang Cài đặt.

## Ranh giới đã thống nhất (không làm)

- Không lưu mật khẩu TikTok/Shopee. Không tự đăng nhập hàng loạt. Không proxy theo tài khoản. Không anti-detect.
- Không để phần mềm tự bấm đăng bài qua trình duyệt. Không tăng view/like/seeding ảo.
- Đăng tự động **chỉ qua API chính thức**. Shopee chưa có API đăng Shopee Video, nên phần này chỉ là kế hoạch và theo dõi bằng link.
- Không dùng chữ "TikTok" trong tên app.

## Lệnh

```bash
npm install
npm start            # chỉ chạy máy chủ web (node src/main.js), mở http://localhost:3000
npm run demo         # máy chủ web + máy chủ TikTok/Shopee giả lập (cổng 4000)
npm run app          # mở ứng dụng Electron
npm run app:demo     # app Electron với dữ liệu giả lập (dữ liệu nằm riêng ở %APPDATA%/AFF Studio Demo)
npm run dist         # đóng gói NSIS + portable (chỉ chạy trên Windows; CI làm việc này)
npx electron . --demo --smoke-test   # tự kiểm tra rồi thoát, mã 0 = ổn, ghi smoke.txt
```

Yêu cầu Node ≥ 22.13, vì dùng `node:sqlite` (không có thư viện native). Electron đang dùng bản 45.

## Cấu trúc

```
electron/main.js       Cửa sổ, khay hệ thống, auto-login token, cửa sổ tài khoản, --demo, --smoke-test
electron/preload.js    window.affDesktop (openAccount, clearAccount, openDemo, relaunch, openDataFolder, info)
src/main.js            Điểm vào khi chạy bằng dòng lệnh (CLI)
src/config.js          Đọc .env (CLI) hoặc %APPDATA%/aff-studio/cau-hinh.txt (app); AFF_DATA_DIR do Electron đặt
src/server.js          Express: đăng nhập, /auto-login, OAuth TikTok, API /api/*, /api/status, /api/settings
                       /auth/tiktok/callback nằm trước lớp kiểm tra đăng nhập vì OAuth chạy ở trình duyệt ngoài
src/tiktok.js          Token (mã hóa), refresh, user info, creator_info, đăng video theo khúc, status, video list
src/scheduler.js       Mỗi 30 giây: đăng bài đến hạn, kiểm tra trạng thái. Mỗi giờ: đồng bộ số liệu
src/shopee.js          Client GraphQL có ký SHA256 (appId+ts+body+secret); có truy vấn dự phòng tối giản
src/shopee-import.js   Đọc báo cáo đơn CSV/Excel của Shopee (thủ công) và TikTok Shop (đoán cột, người dùng xác nhận)
src/links.js           Nhận link sản phẩm TikTok Shop / Shopee (dùng chung cho Làm video và Hàng chờ)
src/qr.js              Mã QR dạng SVG (gói qrcode-generator, tạo trong máy) cho hộp "Gắn giỏ"
src/xlsx.js            Đọc sheet đầu của file .xlsx, không cần thư viện
src/market.js          Sản phẩm của sàn: bảng market_products + market_snaps (mốc lượt bán theo ngày), điểm tiềm năng, tự lấy từ API Shopee mỗi ngày
src/market-routes.js   /api/market/:platform (shopee | tiktok): danh sách, nhập file, đồng bộ, đánh dấu
src/ffmpeg.js          Chạy ffmpeg đi kèm (gói ffmpeg-static, asarUnpack khi đóng gói): run, probe, selfTest (smoke test gọi)
src/studio-render.js   Dựng video dọc/ngang, 720p đến 2K, 24/30/60 fps: mỗi đoạn thành file tạm rồi nối, chồng PNG chữ, trộn tiếng gốc + nhạc + giọng
src/studio-routes.js   /api/studio: dự án, file, tải ảnh đã chọn, giọng Vclip, xuất video, đưa sang hàng chờ. File ở data/studio
src/vclip.js           Client Vclip (JSON-RPC, lỗi vẫn trả HTTP 200). Khóa mã hóa trong bảng kv, đổi trong app không cần khởi động lại
src/ai-script.js       AI viết kịch bản: Gemini (REST, gemini-flash-latest rồi flash-lite-latest) hoặc Claude (SDK chính thức), khóa của người dùng trong bảng kv, hoặc chép yêu cầu sang chatbot rồi dán JSON về
src/account-score.js   Chi tiết và chấm điểm tài khoản TikTok (thang điểm riêng của app)
src/top-routes.js      /api/top: xếp hạng sản phẩm từ sp_orders + tt_orders, nhập báo cáo TikTok Shop
src/shopee-routes.js   /api/sp/* (accounts, search, products, links, videos, results)
src/db.js              Lược đồ SQLite, giao dịch db.transaction(fn)(), migration nhỏ (ALTER)
src/crypto.js          AES-256-GCM cho token/secret, ký cookie phiên
src/mock-server.js     TikTok + Shopee giả lập; Shopee demo nhận Secret = "demo" và kiểm tra chữ ký
public/                Giao diện JS thuần, không build: index.html, app.js (TikTok, Tổng quan, Cài đặt), shopee.js, top.js (Top sản phẩm: của sàn + đơn của tôi), account.js (chi tiết tài khoản), studio.js (Làm video), style.css
docs/                  GitHub Pages: trang chủ, terms, privacy, file xác minh URL của TikTok (không xóa)
release-files/         HUONG-DAN.txt và RELEASE.md đính kèm khi phát hành
build-res/icon.ico     Icon cho bản Windows
```

## Quy ước

- Giao diện: dùng CSS variables (`--surface`, `--ink`, `--accent`…) để chủ đề tối/sáng đều chạy. Không đặt màu cứng như `#fff` trong JS. Luôn escape HTML bằng `esc()`.
- Mọi request API thay đổi dữ liệu phải có header `X-AFF: 1` (chống CSRF). Hàm `api()` trong app.js đã tự gắn.
- Lỗi trả JSON `{ error: "<tiếng Việt>" }`. Bọc route bằng `wrap()`.
- Kiểm tra dữ liệu đầu vào cho hết trước, rồi mới ghi DB trong một giao dịch, để không ghi dở dang.
- Sau khi sửa: chạy `npm run demo`, gọi thử API bằng curl, và chạy smoke test Electron (`xvfb-run` trên Linux).

## Phát hành

- Đẩy lên `main` thì GitHub Actions (`.github/workflows/build-windows.yml`) build trên máy Windows: smoke test mã nguồn → `npm run dist` → smoke test bản đã đóng gói → đính kèm file vào lần build.
- Muốn ra bản mới: tăng `version` trong package.json, rồi vào Actions → Run workflow, nhập `vX.Y.Z`. Workflow tự tạo Release. Từ máy cục bộ có thể không đẩy được tag, nên dùng cách này.

## Tình trạng hiện tại (12/2026)

- Đã phát hành tới v1.9.0 (Làm video, AI tự làm từ link, AI sửa lời thoại, tùy chọn xuất video, AI chọn ảnh bìa, link sản phẩm và nhắc gắn giỏ trong Hàng chờ).
- App TikTok "AFF Studio" trên developers.tiktok.com:
  - Nền tảng Desktop, Redirect URI `http://localhost:3000/auth/tiktok/callback`.
  - Đã xác minh URL prefix `https://seen241097-hue.github.io/aff-studio/`.
  - Có Login Kit và Content Posting API (bật Direct Post). 6 scope: user.info.basic/profile/stats, video.list, video.upload, video.publish.
  - Đã tạo Sandbox "AFF Studio Test".
  - **Chưa gửi duyệt**: còn chờ người dùng thêm Target users, dán khóa Sandbox vào app, thử kết nối rồi quay video demo.
- Shopee: dùng được ngay khi có App ID và Secret thật. Một số trường chi tiết của `conversionReport` chưa được kiểm chứng với API thật, nên code có truy vấn dự phòng.
- Shopee chế độ thủ công (tài khoản có `app_id` rỗng) dành cho lúc chưa được cấp Open API. Tên cột CSV mới chỉ đoán, chưa đối chiếu với file báo cáo thật. Đơn nhập từ CSV có `conversion_key` bắt đầu bằng `csv:` và bị thay bằng đơn API khi tài khoản có API.
- Đơn affiliate TikTok Shop nằm ở bảng `tt_orders`, chỉ có khi người dùng nhập file (Login Kit không cho lấy đơn). Tên cột báo cáo TikTok Shop cũng mới chỉ đoán, chưa đối chiếu với file thật.
- Người dùng đã kết nối được tài khoản TikTok đầu tiên qua Sandbox (24/12/2026).
- Dữ liệu sàn: không cào web. Shopee lấy từ CSV "Lấy link hàng loạt" hoặc Open API; TikTok Shop lấy từ file xuất của công cụ bên thứ ba. Tên cột các file này chưa đối chiếu với file thật.
- Làm video: chữ và phụ đề do canvas vẽ thành PNG (ffmpeg đi kèm có thể không có `drawtext`), giờ phụ đề chia theo số ký tự nên chỉ gần đúng. Lấy ảnh sản phẩm qua cửa sổ Electron người dùng tự xem (IPC `grab-*`), không tải trang từ máy chủ, không vượt captcha. AIdancing không có API tự đăng ký: chỉ mở web và chép nội dung, không tự bấm.
- Link sản phẩm của bài đăng (`posts.product_link`, `product_name`) chỉ để nhắc người dùng tự gắn giỏ: API TikTok không có trường sản phẩm, bản nháp cũng không nhận mô tả. Bài vào Hộp thư thì `scheduler.events` phát `needs-cart`, Electron hiện thông báo Windows.
- Cửa sổ Electron không có `prompt()`: dùng `askText()` trong shopee.js.
- Kiểu video (`FORMATS` trong ai-script.js): mỗi dự án giữ một kịch bản cho mỗi kiểu ở `studio_projects.scripts`, bản đang xem ở `script`. Cố ý không có kiểu "trước và sau". Nhân vật nằm ở `studio_characters`; ảnh nhân vật không gửi cho AI, chỉ gửi phần chữ, và giao diện tự ghép câu tả giống hệt nhau vào prompt cảnh có người (`scenePrompt`, `fullPrompt`).
- Ảnh bìa là một lớp phủ nửa giây đầu video (canvas vẽ, `coverCanvas`), nên nó là khung hình đầu tiên, TikTok lấy làm bìa mặc định khi đăng qua API.
- Gemini và Vclip đã chạy được với khóa thật của người dùng (24/12/2026); khóa Claude thật thì chưa thử. Khóa demo của cả ba là `demo`.
- Giọng Vclip thật đọc khoảng 25 ký tự mỗi giây. App đo lại theo từng giọng sau mỗi lần tạo (`kv.vclip_rates`), chưa đo thì dùng 21. Độ dài kịch bản và nút "AI sửa" lời thoại đều tính theo số này.
- Đọc ảnh từ trang TikTok Shop thật đã chạy được (người dùng xác nhận 24/12/2026), Shopee thì chưa thử.
- "AI tự làm từ link": mỗi lần người dùng bấm chỉ mở đúng một trang sản phẩm, tự đọc khi trang tải xong. Gặp đăng nhập hay captcha thì chờ người dùng làm, không tự điền, không vượt. Phiên đăng nhập nằm ở `persist:shop-view`.
- Việc nên làm tiếp:
  - Hỗ trợ người dùng hoàn tất Sandbox và video demo.
  - Kiểm tra trường báo cáo Shopee với tài khoản thật.
  - Chứng chỉ ký số cho file exe (để bớt cảnh báo SmartScreen), nếu người dùng muốn.

## Bảo mật

Không commit `.env`, `cau-hinh.txt`, `data/`, `data-demo/`. Không in Client secret, token hay App Secret ra log hay chat. Người dùng tự nhập các khóa này trong Cài đặt.
