# PRODUCT_DECISIONS — Nhật ký quyết định

> Phiên bản 0.2 · 2026-11-27
> Nguồn: **[Chủ dự án]** = chủ dự án quyết định · **[Đề xuất]** = người viết tài liệu tự quyết, chủ dự án có thể sửa.
> Quyết định bị thay thế vẫn giữ lại, đánh dấu ~~gạch ngang~~ kèm tham chiếu tới quyết định mới.

## Thay đổi so với v0.1
| Thay đổi | Lý do | Quyết định |
|---|---|---|
| "Admin" đổi thành **Owner** | Studio là không gian riêng của chủ dự án | D-21 |
| Worker viết bằng **TypeScript** thay vì Python | Quy tắc code: TypeScript có type rõ; dùng chung type với web | D-20 |
| **Bỏ** gọi Gemini từ trình duyệt | Gom key, quota và chi phí về một chỗ | D-16 → D-24 |
| Studio tách thành dữ liệu riêng (`studioProjects`), không nằm trong thư viện | Owner yêu cầu tách AI Writing Studio | D-21 |
| Audio trên iPhone dùng **gói phiên nghe** (ghép nhiều chương thành một luồng) | Lỗi WebKit đã kiểm chứng: không tự chuyển bài khi khóa màn hình | D-06 → D-22 |
| Kiến trúc **sẵn sàng chuyển lên VPS**, nhưng vẫn chạy 0đ | [Chủ dự án] giữ 0đ, chừa đường lên VPS | D-23 |
| **Không có VIP** dưới mọi hình thức | [Chủ dự án] chọn bỏ VIP | D-02 |

---

## D-01. Thư viện cá nhân, riêng tư — [Chủ dự án]
- Chỉ vào được bằng lời mời, có noindex, không quảng bá.
- **Phương án loại:** nền tảng công khai (rủi ro bản quyền, tốn chi phí vận hành).

## D-02. Không quảng cáo, không thanh toán, **không VIP** — [Chủ dự án]
- Không có cấp độ nội dung trả phí, không có cấp độ người dùng VIP.
- Phân quyền chỉ gồm: vai trò (Owner/Reader) và chế độ hiển thị truyện (riêng tư/chia sẻ).
- **Lý do:** phần lớn truyện lấy từ web khác, chưa có quyền; thu tiền trên nội dung đó là rủi ro pháp lý lớn.
- Mở lại chỉ khi có nội dung hợp pháp và pháp nhân; khi đó phải viết PRD mới.

## D-03. Chi phí 0đ: Firebase Spark + Google Drive + laptop — [Chủ dự án]
- Firebase Spark không cần thẻ. Firebase Storage **không** dùng được vì bắt buộc gói Blaze (đã kiểm chứng).
- Nội dung lớn (chương, audio, ảnh) lưu trên Drive của Owner (dung lượng gói AI Pro). Việc nặng chạy trên laptop.

## D-04. Laptop là "nhà máy", không phải máy chủ — [Đề xuất]
- Laptop tắt thì web vẫn đọc và nghe được; chỉ các job mới phải chờ.
- Web hiển thị trạng thái laptop (online/offline) dựa trên heartbeat.

## D-05. Giọng đọc VieNeu-TTS chạy trên máy — [Chủ dự án: giọng AI miễn phí]
- **Chính (`fast`, mặc định ở sidecar):** VieNeu-TTS v3-Turbo + MOSS-Audio-Tokenizer-Nano chạy GPU (`~0.1s` mỗi đoạn ngắn, `MODEL_VERSIONS.md`).
- **Tùy chọn (`standard`):** VieNeu-TTS 0.5B (Apache 2.0) chạy GPU.
- **Dự phòng 1:** bản GGUF chạy CPU (cùng sidecar).
- **Dự phòng 2:** giọng có sẵn của trình duyệt (Web Speech), chỉ dùng khi màn hình mở.
- Bản 0.3B dùng giấy phép CC BY-NC, chỉ được dùng nếu bản 0.5B quá chậm.
- Mọi nhà cung cấp đều đi qua `TtsProvider` (D-25).

## ~~D-06. PWA + MP3 tạo trước~~ → thay bằng D-22

## D-07. Tách dữ liệu khỏi giao diện — [Đề xuất]
- Chỉ các module `data/` và `storage/` được gọi Firebase hoặc Drive. Xem D-23.

## D-08. Nhập truyện bằng adapter theo từng web, bấm tay mới chạy — [Chủ dự án]
- Chỉ lấy chương công khai. Không vượt VIP, captcha hay chống bot.
- Mỗi web tối đa 1 request mỗi 2,5 giây, chạy tuần tự.

## D-09. Dịch: Gemini là chính, Ollama là dự phòng — [Đề xuất]
- Dùng bảng thuật ngữ cho từng truyện. Bản dịch được lưu vĩnh viễn.

## D-10. Reader đọc file trực tiếp từ Drive bằng tài khoản Google của họ — [Đề xuất]
- Chia sẻ thư mục `library/` quyền Viewer cho từng email. Web dùng phạm vi `drive.readonly`.
- OAuth để ở chế độ "Testing" (tối đa 100 test user).
- Drive chặn header `Range` khi gọi từ trình duyệt (CORS), nên web tải **trọn file** về dạng blob.

## D-11. Gemini dùng bản miễn phí, không gắn thẻ — [Đề xuất]
- Bản miễn phí: Google có thể dùng nội dung gửi lên để cải thiện sản phẩm. Web hiện cảnh báo.
- Tùy chọn sau: bật Cloud Billing (dùng $10 tín dụng mỗi tháng của gói AI Pro). Khi đó cổng AI (D-24) đã có sẵn bảng giá và ngân sách để kiểm soát.

## D-12. Studio duyệt theo dàn ý arc, chỉ dừng khi phá thiết lập — [Chủ dự án]

## D-13. Thiết lập là luật; mỗi chương có một lượt kiểm tra riêng — [Chủ dự án]

## D-14. Truyện mới tạo từ tag và định hướng; AI tham khảo rồi điền gợi ý vào thiết lập — [Chủ dự án]
- Nguồn tham khảo, theo thứ tự: (1) thư viện, (2) hiểu biết của model, (3) tìm kiếm Google (sau MVP).
- Chỉ rút xu hướng, không chép nguyên văn.

## D-15. Chỉ Owner dùng được Studio, nhập truyện, dịch và tạo audio hàng loạt — [Đề xuất]
- Reader chỉ được xếp hàng tạo audio trước cho truyện đang nghe, có hạn mức mỗi ngày.

## ~~D-16. Gọi Gemini từ trình duyệt~~ → thay bằng D-24

## D-17. Tìm kiếm chạy phía trình duyệt trên catalog — [Đề xuất]

## D-18. Lằn ranh bản quyền — [Đồng thuận]
- Truyện phái sinh (viết tiếp truyện drop) mặc định để riêng tư.
- Có chức năng "Gỡ truyện" khi chủ sở hữu yêu cầu.

## D-19. Prompt tạo ảnh nhất quán, bật bằng ô tick cho từng dự án Studio — [Chủ dự án]
- Có mục `visual_style` và thẻ ngoại hình cho mỗi nhân vật.
- Prompt cảnh được tạo trong cùng request kiểm tra chương. Prompt bìa tạo khi Owner yêu cầu.
- Không đưa tên họa sĩ còn sống hay IP có bản quyền vào prompt. Bản đầu chưa tự tạo ảnh.

## D-20. Toàn bộ code dùng TypeScript; chỉ VieNeu là một sidecar Python nhỏ — [Đề xuất]
- **Bối cảnh:** chủ dự án yêu cầu TypeScript có type rõ; web và worker cần dùng chung type (job, schema dữ liệu, đầu ra AI).
- **Quyết định:** monorepo pnpm gồm 3 package: `apps/web`, `apps/worker`, `packages/shared`.
  - VieNeu chỉ có Python, nên chạy dưới dạng **sidecar HTTP cục bộ** (`127.0.0.1`), khoảng 1 file Python.
- **Phương án loại:**
  - Worker viết bằng Python: hai ngôn ngữ, type phải khai báo lặp lại ở hai nơi.
  - Tách package nhỏ hơn: thừa, không có nhu cầu.

## D-21. AI Writing Studio là không gian riêng của Owner — [Chủ dự án]
- Dữ liệu Studio nằm trong `studioProjects/**`, tách hẳn khỏi `stories/**` của thư viện. Rules chỉ cho Owner truy cập.
- Truyện Studio chỉ vào thư viện khi Owner bấm **Xuất bản**. Hệ thống chép một bản chụp các chương sang thư viện, chọn chế độ riêng tư hoặc chia sẻ.
- Reader không bao giờ thấy bản nháp, thiết lập, vi phạm hay prompt.

## D-22. Nghe nền trên iPhone: tab Safari + "gói phiên nghe" — [Đề xuất, thay D-06]
- **Bằng chứng:** WebKit có lỗi tồn tại lâu năm: khi chạy nền, sự kiện `ended` không kích hoạt nên không chuyển bài tiếp theo. App thêm vào màn hình chính còn có thêm lỗi dừng audio, và tái phát trên iOS 26. Tab Safari thường thì phát nền ổn định hơn.
- **Quyết định:**
  1. Web ghép các MP3 của chương hiện tại và K chương kế tiếp (mặc định K = 4) thành **một Blob liên tục**. MP3 ghép nối khung được, nên ranh giới chương nằm *bên trong* một track; không cần JS chạy để chuyển chương.
  2. Vị trí chương được tính từ thời lượng từng phần. Media Session cập nhật khi JS chạy lại.
  3. Hướng dẫn mặc định: nghe trong **tab Safari**. App ở màn hình chính được hỗ trợ nhưng ghi rõ giới hạn.
  4. Thử nghiệm S1 kiểm tra cả hai chế độ. Nếu cả hai đều thất bại, xem xét lại app iOS (99 USD/năm).
- **Hệ quả:** cần đủ MP3 cho K chương kế tiếp, nên cơ chế tạo trước (D-25) là bắt buộc.

## D-23. Sẵn sàng chuyển lên VPS, nhưng hiện chạy 0đ — [Chủ dự án]
- **Không xây trước** backend VPS. Chỉ giữ 3 quy tắc để việc chuyển chỉ phải thay adapter:
  1. Chỉ `apps/web/src/data/*` và `apps/worker/src/data/*` được import Firebase.
  2. Chỉ `apps/*/src/storage/*` được gọi Drive.
  3. Mọi kiểu dữ liệu và payload job được định nghĩa một lần trong `packages/shared` (zod).
- Bảng ánh xạ khi chuyển VPS nằm ở ARCHITECTURE §8.
- **Phương án loại:** dựng sẵn interface Repository/Queue với một implementation duy nhất (vi phạm quy tắc "không tạo abstraction khi chưa có nhu cầu").

## D-24. Cổng Gemini duy nhất trong worker, có quota và theo dõi chi phí — [Đề xuất, thay D-16]
- Mọi lượt gọi Gemini đi qua `ai/gateway.ts` trong worker. Trình tự: kiểm tra ngân sách → giới hạn tốc độ → gọi → kiểm tra schema → ghi `aiCalls` và cộng `aiUsageDaily`.
- Trình duyệt **không giữ API key**. Thao tác AI tương tác (viết lại đoạn) trở thành job ưu tiên cao.
- **Hệ quả:** laptop tắt thì Studio không gọi AI được, nhưng sửa tay vẫn được.

## D-25. TTS: interface nhà cung cấp, cache theo nội dung, thử lại, chuyển dự phòng, tạo trước — [Đề xuất]
- `TtsProvider` có 2 implementation ngay ở MVP: `vieneu-gpu`, `vieneu-cpu`. Đây là nhu cầu thật, không phải abstraction thừa.
- **Khóa cache:** `audioKey = sha256(textHash + providerId + modelVersion + voiceId + audioFormatVersion)`. Trùng khóa thì dùng lại, không tạo lại.
- **Thử lại:** từng đoạn văn bản thử tối đa 3 lần; mỗi job thử tối đa 3 lần với thời gian chờ tăng dần 1, 5, 30 phút.
- **Chuyển dự phòng:** theo chuỗi `settings/tts.providerChain`.
- **Tạo trước:** khi đang nghe chương k, đảm bảo có audio cho k..k+N (Owner N = 30, Reader N = 10).

## Còn mở
- **O-1 (Đã chốt tên miền, chờ mua & trỏ DNS):** Chủ dự án chốt mở web NovelVerse qua tên miền riêng `https://geihaykogei.com` (hiện DNS còn `NXDOMAIN`, dùng tạm `*.web.app` trong lúc chưa mua tên miền).
- O-2. Giá trị N và K sau khi có số đo của S1/S2.
- O-3. Có bật billing Gemini không (D-11).
