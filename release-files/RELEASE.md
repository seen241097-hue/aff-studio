## Tải về

- **AFF-Studio-Setup-x.y.z.exe** (khuyên dùng): bộ cài đặt. Tạo biểu tượng ngoài màn hình và trong menu Start.
- **AFF-Studio-Portable-x.y.z.exe**: chạy luôn, không cần cài đặt.
- **HUONG-DAN.txt**: hướng dẫn sử dụng.

Lần đầu mở, Windows có thể hiện "Windows protected your PC". Bấm **More info** rồi bấm **Run anyway**.

## Có gì trong bản này

- **Mới (1.10.0): kiểu video, nhân vật và mã QR.** Chọn kiểu video (giải quyết rắc rối, mở hộp, giới thiệu trên tay, đồ gia dụng trong nhà, cận cảnh) hoặc để AI viết 3 kiểu cùng lúc cho một sản phẩm, rồi tách thành video riêng. Lưu nhân vật của kênh một lần, app tự ghép phần tả nhân vật vào prompt từng cảnh. Chép một prompt cho cả video. Hộp "Gắn giỏ" có mã QR để đưa mô tả và link sang điện thoại.
- **Mới (1.9.0): link sản phẩm trong Hàng chờ.** Lưu sẵn link và tên thẻ giỏ hàng cho từng bài. Khi video vào Hộp thư TikTok, app hiện thông báo và có nút "Gắn giỏ" để chép tên thẻ, link, mô tả. Bạn vẫn tự gắn và đăng trên điện thoại vì TikTok không cho app gắn sản phẩm. Sửa luôn: các nút "Dời lịch", tạo nhóm và ghi chú sản phẩm không mở được ô nhập trong app Windows.
- **Mới (1.8.0): tùy chọn xuất video và ảnh bìa.** Chọn khổ dọc hoặc ngang, 720p, 1080p hoặc 2K, 24, 30 hoặc 60 khung hình mỗi giây. AI chọn một ảnh sản phẩm làm ảnh bìa kèm chữ lớn, sửa được và lưu riêng được.
- **Sửa (1.7.1):** mạng chập chờn thì app tự thử lại Gemini tới 3 lần, Gemini trả lời chậm thì chuyển sang bản nhẹ, báo lỗi ghi rõ nguyên nhân.
- **Mới (1.7.0): AI sửa lời thoại.** Trong phần Lồng tiếng, chọn dài hơn, ngắn hơn, vừa với video hoặc số giây, ghi thêm ý muốn sửa rồi bấm "AI sửa". Có nút lấy lại lời cũ. App đo tốc độ thật của từng giọng Vclip nên ước tính thời lượng sát hơn, và AI viết kịch bản không còn bị ngắn.
- **Mới (1.6.0): AI tự làm từ link.** Dán link sản phẩm, app mở trang, đọc thông tin và ảnh, rồi AI chấm từng ảnh, viết kịch bản, lời thoại và prompt tạo video cho từng cảnh. Có ô yêu cầu riêng cho AI và nút ghép ảnh theo kịch bản. Trang hỏi đăng nhập hay xác minh thì bạn tự làm một lần.
- **Mới (1.5.0): mục Làm video.** Dán link sản phẩm TikTok Shop hoặc Shopee, chọn ảnh ngay từ trang sản phẩm, ghép clip và ảnh thành video dọc 1080×1920 có chữ, phụ đề và nhạc. AI viết kịch bản, lời thoại, mô tả và hashtag (bằng khóa Gemini miễn phí hoặc Claude trả phí của bạn, hoặc chép sang chatbot). Lồng tiếng bằng Vclip (cần khóa API của bạn), chuẩn bị sẵn nội dung cho AIdancing, rồi đưa video vào Hàng chờ để duyệt đăng. App đi kèm FFmpeg (giấy phép GPL-3.0, chạy như chương trình riêng, https://ffmpeg.org).
- **Mới (1.4.0): sản phẩm hot và tiềm năng của sàn.** Nhập danh sách sản phẩm của Shopee hoặc TikTok Shop (CSV, Excel), app chấm điểm tiềm năng, xếp hạng bán chạy, tăng nhanh, hoa hồng cao. Có Open API Shopee thì tự cập nhật mỗi ngày.
- **Mới (1.4.0): chi tiết và chấm điểm từng tài khoản TikTok**, kèm gợi ý cần cải thiện.
- **Mới (1.3.0): trang Top sản phẩm.** Xếp hạng sản phẩm affiliate theo đơn, số lượng, doanh số, hoa hồng, hoa hồng mỗi đơn, % hoa hồng thực, % hủy và thay đổi hạng so với kỳ trước. Gộp đơn Shopee và đơn TikTok Shop (nhập từ file báo cáo CSV hoặc Excel).
- **Sửa lỗi (1.2.1):** kết nối TikTok không hoàn tất trong app Windows. Trang TikTok giờ mở bằng trình duyệt mặc định, cấp quyền xong thì quay lại app.
- **Mới (1.2.0): dùng Shopee Affiliate không cần Open API.** Thêm sản phẩm bằng link, dán link affiliate tạo trên web Shopee, nhập báo cáo đơn hàng từ file CSV. Khi được cấp API thì chuyển sang tự động, giữ nguyên dữ liệu.
- **Sửa lỗi (1.1.3):** khóa TikTok và mật khẩu vừa đổi trong Cài đặt có tác dụng ngay sau "Lưu & khởi động lại".
- **Sửa lỗi (1.1.2):** không còn báo "Object has been destroyed" khi mở lại app từ khay hoặc biểu tượng.
- Ứng dụng Windows riêng: giao diện tối/sáng, menu nhóm TikTok / Shopee, thanh trạng thái, trang Tổng quan và Cài đặt.
- Mỗi tài khoản có trình duyệt riêng để thao tác thủ công, ví dụ gắn giỏ hàng hoặc đăng Shopee Video.
- Chạy dưới khay hệ thống để bài hẹn giờ vẫn được đăng khi đóng cửa sổ.
- TikTok: đăng và lên lịch qua API chính thức. Shopee Affiliate: tài khoản & link, nghiên cứu sản phẩm, kế hoạch Shopee Video, kết quả.
