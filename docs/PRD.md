# PRD — NovelVerse

> Phiên bản 0.2 · 2026-11-27 · Trạng thái: chờ Owner duyệt
> Quyết định gốc: PRODUCT_DECISIONS.md (D-xx). Mỗi tính năng có mã **FR-xx** và tiêu chí nghiệm thu **AC-xx**. DEVELOPMENT_TASKS.md tham chiếu đúng các mã này.

## 1. Bối cảnh

Owner chủ yếu **nghe truyện trên iPhone**. App truyenaudiocv đã ngừng hoạt động. Những điều Owner khó chịu:
- quảng cáo;
- chương phải trả phí;
- ít nguồn truyện;
- phụ thuộc vào web của người khác.

Owner muốn một kho truyện riêng có tag và ảnh bìa, nhập được truyện từ nhiều web, và có AI viết truyện theo hướng mình muốn, **bắt buộc theo thiết lập**.

**Tầm nhìn:** thư viện truyện riêng tư, ưu tiên nghe, không quảng cáo, không VIP, chi phí vận hành 0đ, sẵn sàng chuyển lên VPS khi cần.

## 2. Người dùng và quyền

| Vai trò | Ai | Được làm |
|---|---|---|
| **Owner** | Chủ dự án (1 người) | Mọi thứ: thư viện, nhập truyện, dịch, audio, Studio, quản trị, giám sát |
| **Reader** | Bạn bè được mời (tối đa 20, **[Đề xuất]**) | Đọc và nghe truyện ở chế độ `shared`; tủ truyện và tiến độ của mình; xếp hàng tạo audio trước cho truyện đang nghe (có hạn mức) |

Chế độ hiển thị của truyện thư viện:
- `private`: chỉ Owner thấy.
- `shared`: mọi Reader thấy.

**Không có VIP, không có thanh toán** (D-02).

## 3. Mục tiêu, phi mục tiêu, phản mục tiêu

**Mục tiêu**
- G1. Nghe nền trên iPhone: tắt màn hình vẫn nghe, tự sang chương kế tiếp.
- G2. Kho truyện độc lập với web nguồn.
- G3. Nhập truyện từ link, cập nhật chương mới bằng tay.
- G4. Dịch truyện tiếng Trung khi bấm nút.
- G5. Giọng AI miễn phí (VieNeu).
- G6. Studio viết truyện tuân thủ thiết lập.
- G7. Chi phí 0đ.
- G8. Sẵn sàng chuyển lên VPS.

**Phi mục tiêu:**
- VIP, thanh toán, quảng cáo.
- Cộng đồng công khai.
- App native.
- Tự động kiểm tra chương mới theo lịch.
- SEO.
- Kiến trúc microservices.

**Phản mục tiêu (dù chạy được vẫn tính là thất bại):**
- Phát sinh hóa đơn.
- Truyện bị lộ ra công khai hoặc bị index.
- Vượt VIP hoặc captcha của web nguồn.
- AI phá thiết lập mà không báo.
- API key lọt vào trình duyệt.
- Mất dữ liệu.
- Reader thấy dữ liệu Studio.

## 4. Tính năng và tiêu chí nghiệm thu

### FR-01. Đăng nhập và mời người dùng
- Đăng nhập bằng Google. Chỉ email có trong `members` và `status = active` mới dùng được.
- Owner mời hoặc thu hồi bằng email. Khi mời, Drive tự chia sẻ `library/`; khi thu hồi, quyền đó bị gỡ.

| AC | Tiêu chí |
|---|---|
| AC-01.1 | Email không có trong `members` đăng nhập → thấy màn hình "Bạn chưa được mời"; mọi truy vấn Firestore bị từ chối (rules test) |
| AC-01.2 | Owner mời email X → trong vòng 2 phút khi laptop online, `members/X.driveShared = true` và X đọc được một chương `shared` |
| AC-01.3 | Owner thu hồi X → X bị từ chối ngay ở Firestore; quyền Drive bị gỡ trong vòng 2 phút khi laptop online. Web hiện cảnh báo nếu chưa gỡ được |
| AC-01.4 | Reader không sửa được `role` của mình (rules test) |

### FR-02. Thư viện và tìm kiếm
- Lưới truyện gồm bìa, tên, tác giả, tag, trạng thái, số chương, số chương đã có audio.
- Tìm theo tên, tác giả, mô tả; lọc nhiều tag (AND/OR); sắp xếp theo mới cập nhật hoặc tên.

| AC | Tiêu chí |
|---|---|
| AC-02.1 | Tải trang thư viện tốn đúng **1** lượt đọc Firestore (catalog) khi chưa có cache |
| AC-02.2 | Gõ từ khóa thì có kết quả trong ≤ 100 ms với 1.000 truyện (đo trên iPhone) |
| AC-02.3 | Reader không bao giờ thấy truyện `private` trong catalog |

### FR-03. Trình đọc
- Hiển thị văn bản thuần. Có theme sáng/tối/sepia, cỡ chữ, giãn dòng, font, mục lục, chương trước/sau.
- Tự lưu vị trí đọc; đồng bộ giữa các thiết bị.

| AC | Tiêu chí |
|---|---|
| AC-03.1 | Mở chương đã có cache: hiển thị ≤ 1 giây. Chưa có cache, 4G: ≤ 4 giây |
| AC-03.2 | Đọc tới 60% chương trên máy A → mở máy B thấy "Đọc tiếp" đúng chương, sai lệch cuộn ≤ 5% |
| AC-03.3 | Chương chứa chuỗi `<script>` hiển thị đúng như văn bản, không thực thi |

### FR-04. Nghe (audio)
- Phát MP3 VieNeu từ Drive. Màn hình khóa có điều khiển (Media Session). Có tốc độ 0,75–2x và hẹn giờ tắt (15/30/60 phút, hết chương).
- **Gói phiên nghe** (D-22): ghép chương hiện tại và K chương kế tiếp thành một luồng liên tục.
- Chương chưa có MP3: có thể nghe bằng giọng trình duyệt (chỉ khi mở màn hình) hoặc bấm "Tạo giọng".
- Lưu vị trí nghe mỗi 30 giây, khi tạm dừng và khi qua ranh giới chương.

| AC | Tiêu chí |
|---|---|
| AC-04.1 | iPhone, tab Safari: khóa màn hình, nghe liên tục ≥ 60 phút, qua ≥ 3 chương mà không phải mở máy (thử nghiệm S1) |
| AC-04.2 | Đang nghe chương k, quay lại web → tiêu đề và vị trí hiện đúng chương đang phát (sai lệch ≤ 2 giây) |
| AC-04.3 | Nhấn "next" trên màn hình khóa → nhảy tới đầu chương kế tiếp trong gói |
| AC-04.4 | Chương k+1 chưa có audio khi gói kết thúc → dừng, Media Session hiện "Chưa có audio – chương k+1" |
| AC-04.5 | Bộ nhớ đệm audio trên máy không vượt giới hạn cấu hình (mặc định 500 MB); xóa theo LRU, không xóa gói đang phát |

### FR-05. Tạo audio (TTS)
- Job `tts` tạo MP3 bằng VieNeu, có cache theo nội dung, thử lại và chuyển dự phòng sang provider kế tiếp.
- **Tạo trước:** khi nghe chương k, đảm bảo audio cho k..k+N (Owner 30, Reader 10). Reader tối đa 30 chương mỗi ngày.
- Owner có thể bấm "Tạo audio" cho một khoảng chương.

| AC | Tiêu chí |
|---|---|
| AC-05.1 | Hai chương có text giống hệt nhau, cùng giọng → chỉ tạo 1 file (cùng `audioKey`) |
| AC-05.2 | Sửa text chương → audio cũ bị đánh dấu `stale`; lần nghe sau tạo lại |
| AC-05.3 | Sidecar GPU chết giữa job → job tiếp tục bằng `vieneu-cpu`, ghi `providerId` thực tế vào asset |
| AC-05.4 | Tắt laptop giữa job → khi bật lại, job tiếp tục từ đoạn văn bản đã xong (checkpoint), không làm lại từ đầu |
| AC-05.5 | Bấm Nghe chương k với N = 10 → tối đa 10 job được tạo; không có job trùng (ID job xác định theo nội dung) |
| AC-05.6 | Reader vượt 30 chương/ngày → job bị từ chối với `QUOTA_READER_TTS`, web báo rõ |

### FR-06. Nhập truyện (Owner)
- Dán link → nhận diện web nguồn → job `import` lấy metadata, mục lục và các chương công khai.
- Phát hiện trùng truyện thì hỏi Owner. Có nút "Kiểm tra chương mới".
- Nhập file txt/epub từ hộp thư đến (`private/inbox/` trên Drive).

| AC | Tiêu chí |
|---|---|
| AC-06.1 | Link của web có adapter → truyện xuất hiện trong thư viện `private`; chương khóa có `state = locked`, không bị tải |
| AC-06.2 | Web nguồn trả 403/429/captcha → job `failed` với `SOURCE_BLOCKED`, không thử lại tự động |
| AC-06.3 | Hai request liên tiếp tới cùng web cách nhau ≥ 2,5 giây (test có đồng hồ giả) |
| AC-06.4 | Truyện cùng tên chuẩn hóa và cùng tác giả → job `needs_input`, Owner chọn gộp hoặc tạo mới |
| AC-06.5 | "Kiểm tra chương mới" chỉ tải các chương chưa có |
| AC-06.6 | File txt 5 MB có tiêu đề kiểu "Chương 12: …" được tách chương đúng (fixture) |

### FR-07. Dịch (Owner)
- Dịch một khoảng chương bằng Gemini; dự phòng bằng Ollama. Có bảng thuật ngữ; thuật ngữ mới cần Owner duyệt.

| AC | Tiêu chí |
|---|---|
| AC-07.1 | Thuật ngữ đã duyệt "青云门 → Thanh Vân Môn" xuất hiện đúng trong mọi chương dịch sau đó (kiểm tra bằng chuỗi) |
| AC-07.2 | Hết ngân sách Gemini → job `paused_quota`; Owner chọn "Dùng Ollama" thì job chạy tiếp từ chương chưa dịch |
| AC-07.3 | Chương đã dịch không bị dịch lại trừ khi Owner chọn "Dịch lại" |

### FR-08. Cổng AI và chi phí
- Mọi lượt gọi Gemini đều được ghi lại: tính năng, model, token, chi phí ước tính, kết quả.
- Ngân sách ngày (tổng và theo tính năng). Bảng giá do Owner sửa được.

| AC | Tiêu chí |
|---|---|
| AC-08.1 | Không có đoạn code nào ngoài `apps/worker/src/ai/` import SDK Gemini (kiểm tra lint) |
| AC-08.2 | Ngân sách ngày còn 1.000 token, request ước tính 5.000 → không gọi API; job `paused_quota` |
| AC-08.3 | Sau mỗi lượt gọi, `aiUsageDaily/{date}` tăng đúng số token thực tế từ `usageMetadata` |
| AC-08.4 | Đầu ra JSON sai schema → thử lại tối đa 2 lần → `MODEL_OUTPUT_INVALID`; không ghi dữ liệu hỏng |
| AC-08.5 | Bundle web không chứa chuỗi API key Gemini (`AIza…` khác `apiKey` của cấu hình Firebase) |

### FR-09. AI Writing Studio (Owner, không gian riêng)
- **Dự án Studio:** tag + định hướng → nghiên cứu xu hướng (thư viện + hiểu biết của model) → gợi ý thiết lập điền vào trình soạn (Giữ/Sửa/Bỏ) → 3 văn án → dàn ý các arc → dàn ý chương.
- Owner duyệt arc → job viết từng chương → kiểm tra (vi phạm, tóm tắt, bảng trạng thái) → dừng khi có vi phạm `critical`.
- Xử lý vi phạm: sửa chương (xem diff), chấp nhận và cập nhật thiết lập, hoặc bỏ qua.
- Sửa tay chương → các chương sau được đánh dấu `needsRecheck`.
- Bộ kỹ năng viết: tải lên, gắn vào dự án.
- **Xuất bản** sang thư viện (riêng tư/chia sẻ).

| AC | Tiêu chí |
|---|---|
| AC-09.1 | Reader không đọc được bất kỳ tài liệu nào dưới `studioProjects/**` hay `skills/**` (rules test) |
| AC-09.2 | Gợi ý thiết lập được đánh dấu `origin = ai_suggestion`, `suggestionState = pending`; job viết chương bỏ qua mục `pending` và `dropped` |
| AC-09.3 | Job viết arc chỉ chạy với arc `approved` |
| AC-09.4 | Bộ kiểm thử 5 vi phạm cài sẵn: phát hiện ≥ 4/5 ở mức `critical` |
| AC-09.5 | Có vi phạm `critical` → arc chuyển `needs_review`, không viết chương kế tiếp |
| AC-09.6 | Chấp nhận và cập nhật thiết lập → mục thiết lập tăng `version`, vi phạm thành `accepted_canon` |
| AC-09.7 | Sửa chương 20 → các chương 21..cuối có `needsRecheck = true` |
| AC-09.8 | Xuất bản → truyện xuất hiện trong thư viện với đúng chế độ; sửa Studio sau đó **không** đổi thư viện cho tới lần xuất bản sau |
| AC-09.9 | Truyện `derived` (từ truyện drop) xuất bản ở chế độ `shared` phải qua hộp xác nhận |

### FR-10. Prompt ảnh (ô tick theo dự án)
- `visual_style` + thẻ ngoại hình + prompt bìa (2–3 phương án) + 1–2 prompt cảnh mỗi chương.
- Prompt = phong cách + ngoại hình + cảnh, ghép bằng code. Có nút sao chép và tải ảnh lên.

| AC | Tiêu chí |
|---|---|
| AC-10.1 | Tắt ô tick → schema kiểm tra chương không có `image_prompts`, không tốn thêm token |
| AC-10.2 | Mọi prompt cảnh có nhân vật X đều chứa nguyên văn `promptFragment` của X |
| AC-10.3 | Prompt chứa từ trong danh sách chặn (tên họa sĩ còn sống hoặc IP) → bị loại và ghi cảnh báo |

### FR-11. Vận hành
- Bảng việc (lọc theo trạng thái/loại, hủy, chạy lại); trạng thái laptop; dung lượng Drive; usage AI; sao lưu hằng tuần.

| AC | Tiêu chí |
|---|---|
| AC-11.1 | Laptop không gửi heartbeat > 3 phút → web hiện "Laptop offline" |
| AC-11.2 | Job thất bại hiển thị mã lỗi, thông báo, số lần đã thử; nút "Chạy lại" đưa về `queued` |
| AC-11.3 | Sao lưu hằng tuần tạo file zip trong `D:\Projects\NovelVerse\backups\` và `backups/` trên Drive; giữ 8 bản |
| AC-11.4 | Lệnh `restore` vào Firebase Emulator khôi phục đúng số tài liệu |
| AC-11.5 | Log worker là JSON, xoay vòng theo ngày, giữ 14 ngày; mọi dòng log của job có `jobId` |

## 5. Yêu cầu phi chức năng
| Mã | Yêu cầu |
|---|---|
| NFR-1 | 0đ/tháng: Firebase Spark (Firestore ≤ 1 GiB, ≤ 50K đọc và ≤ 20K ghi mỗi ngày), Drive trong gói AI Pro, Gemini free tier |
| NFR-2 | Laptop tắt: đọc và nghe nội dung đã có vẫn hoạt động |
| NFR-3 | Đọc dưới 2K lượt và ghi dưới 2K lượt Firestore mỗi ngày với 1 Owner + 10 Reader dùng bình thường (ước tính, đo ở M6) |
| NFR-4 | TypeScript `strict`; không dùng `any` trừ khi có chú thích lý do |
| NFR-5 | Giao diện tiếng Việt; hỗ trợ iPhone Safari, Chrome/Edge desktop, Android Chrome |
| NFR-6 | Chuyển VPS chỉ cần thay `data/` và `storage/` (D-23) |

## 6. Rủi ro chính
| Rủi ro | Giảm thiểu |
|---|---|
| iOS chặn phát nền (lỗi WebKit) | Gói phiên nghe + tab Safari (D-22); thử nghiệm S1 trước tiên |
| VieNeu chậm | Thử nghiệm S2; dùng GGUF; tạo trước sớm |
| Gemini free tier thấp | Ngân sách, hàng đợi, Ollama dự phòng, tùy chọn billing |
| Web nguồn đổi giao diện hoặc chặn | Adapter tách riêng + fixture; nhập txt/epub |
| Bản quyền | Riêng tư, không thu tiền, không vượt bảo vệ kỹ thuật, có nút gỡ truyện |
