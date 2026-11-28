# USER_FLOWS — Luồng người dùng

Ký hiệu: 👤 người dùng · 🌐 web · 🔥 Firestore · 📁 Drive · 💻 worker trên laptop · ✨ Gemini (luôn qua cổng AI trong worker)
Mỗi luồng ghi tính năng (FR) mà nó hiện thực.

## F1. Đăng nhập (FR-01)
1. 👤 Bấm "Đăng nhập bằng Google" → Firebase Auth trả về uid và email.
2. 🌐 Đọc `members/{email}`:
   - không có hoặc `status ≠ active` → màn hình "Bạn chưa được mời", đăng xuất;
   - có → tạo `profiles/{uid}` nếu chưa có.
3. 🌐 Xin token Drive phạm vi `drive.readonly`. Lần đầu hướng dẫn qua màn hình "app chưa xác minh".
4. iPhone: gợi ý **dùng trong tab Safari** để nghe nền ổn định nhất (D-22); "Thêm vào màn hình chính" là tùy chọn.

## F2. Mời và thu hồi (FR-01, Owner)
1. Quản trị → Mời email → 🔥 tạo `members/{email}` `{role: reader, status: active, driveShared: false}` + job `share_library` (ID `share_library:{email}`).
2. 💻 Chia sẻ `library/` (Viewer) → `driveShared = true`.
3. Thu hồi: `status = revoked` (rules chặn ngay) + job `unshare_library`. Web hiện cảnh báo tới khi `driveShared = false`.

## F3. Thư viện (FR-02)
1. 🌐 Đọc `catalog/shared` (Reader) hoặc `catalog/shared` + `catalog/private` (Owner). Lưu cache IndexedDB theo `version`.
2. 👤 Tìm kiếm hoặc lọc tag → MiniSearch chạy trên máy.
3. Trang truyện: bìa, văn án, tag, mục lục (truy vấn `stories/{id}/chapters` theo trang 100 chương), nút Đọc tiếp / Nghe tiếp.

## F4. Đọc (FR-03)
1. 🌐 Lấy metadata chương → `textAssetId` → `assets/{id}.driveFileId` → tải 📁 → cache IndexedDB.
2. Hiển thị dạng text thuần.
3. Vị trí cuộn được lưu vào `progress/{uid}_{storyId}`: debounce 5 giây, và khi rời trang.

## F5. Nghe (FR-04, FR-05)
1. 👤 Bấm Nghe chương k.
2. 🌐 **Tạo trước:** với mỗi chương k..k+N chưa có `audio.status = ready` mà `audioKey` hiện tại khớp, tạo job `tts` với ID xác định `tts:{storyId}:{no}:{voiceProfileId}`. Job đã tồn tại thì tạo thất bại, coi như bỏ qua.
3. 🌐 **Gói phiên nghe:**
   - Tải MP3 của k..k+K đã sẵn sàng, liên tiếp nhau (dừng ở chương đầu tiên chưa có audio).
   - Ghép thành một Blob `audio/mpeg`, ghi lại bảng ranh giới `[{chapterNo, startSec, durationSec}]`.
   - Phát bằng phần tử `<audio>` duy nhất.
4. Trong lúc phát:
   - `timeupdate` → xác định chương hiện tại theo ranh giới → cập nhật Media Session và lưu tiến độ (mỗi 30 giây và khi qua ranh giới).
   - Còn ≤ 1 chương trong gói và JS đang chạy → dựng gói mới từ chương hiện tại, giữ nguyên vị trí (chuyển gói khi qua ranh giới chương kế tiếp).
5. Màn hình khóa, nút next/prev → nhảy tới ranh giới chương kế tiếp/trước trong gói.
6. Hết gói mà chương kế tiếp chưa có audio → dừng, Media Session hiện "Chưa có audio – chương X" (AC-04.4).
7. Chương chưa có audio, màn hình đang mở → tùy chọn "Nghe bằng giọng máy" (Web Speech), có cảnh báo không phát nền.

## F6. Nhập truyện từ link (FR-06, Owner)
1. Dán link → 🌐 so khớp tên miền với `SOURCE_SITES` (shared) → job `import`.
2. 💻 Adapter lấy metadata → kiểm tra trùng (tên chuẩn hóa + tác giả) → trùng thì `needs_input`.
3. 💻 Lấy mục lục → lần lượt lấy chương công khai (giãn cách 2,5 giây). Chương khóa → `state = locked`.
4. 💻 Ghi text lên 📁, tạo `assets` và `chapters`, cập nhật catalog.
5. Lỗi 403/429/captcha → `failed: SOURCE_BLOCKED`.

## F7. Kiểm tra chương mới (FR-06)
- Nút trên trang truyện → job `check_update` → chỉ tải chương mới → báo "+n chương". Truyện tiếng Trung hiện thêm nút "Dịch n chương".

## F8. Nhập txt/epub (FR-06)
- Owner thả file vào `private/inbox/` trên Drive → web liệt kê qua job `list_inbox` (kết quả ghi vào `jobs.result`) → chọn file → job `upload_import`.

## F9. Dịch (FR-07)
1. Chọn khoảng chương → web hiện ước tính token so với ngân sách còn lại (đọc `aiUsageDaily` và `settings/ai`).
2. Job `translate` → 💻 với mỗi chương: nạp thuật ngữ đã duyệt → ✨ → lưu bản dịch → thuật ngữ mới đưa vào trạng thái `suggested`.
3. Hết ngân sách → `paused_quota` → Owner chọn "Dùng Ollama" (cập nhật `payload.engine`) hoặc chờ sang ngày mới.

## F10. Tạo dự án Studio (FR-09, Owner)
1. Studio → Dự án mới → chọn tag + viết định hướng (+ ô tick "Tạo prompt ảnh", FR-10).
2. Job `studio_research` → báo cáo xu hướng.
3. Job `studio_draft_bible` → các mục thiết lập `ai_suggestion/pending` → Owner bấm Giữ / Sửa / Bỏ.
4. Job `studio_synopsis` → 3 văn án → Owner chọn và sửa.
5. Job `studio_outline {scope: story}` → các arc ở trạng thái `draft`.
6. Job `studio_outline {scope: arc}` → dàn ý chương → Owner sửa → **Duyệt** (`approved`).

## F11. Viết arc (FR-09)
1. Owner bấm "Viết arc" → job `studio_write_arc`.
2. 💻 Với mỗi chương trong arc:
   1. Dựng ngữ cảnh.
   2. ✨ `write_chapter`.
   3. ✨ `check_chapter`: vi phạm, tóm tắt, `ledger_diff`, prompt cảnh nếu bật.
   4. Lưu `studioProjects/{p}/chapters/{no}`, áp diff vào bảng trạng thái.
   5. Có `critical` → arc `needs_review`, dừng.
3. Xong arc → trạng thái `done` → Owner duyệt arc tiếp theo.

## F12. Xử lý vi phạm (FR-09)
- **Sửa chương:** job `studio_rewrite` → bản nháp được lưu vào `chapter.pendingRewrite` → web hiện diff → Chấp nhận (ghi đè `text`, tăng `version`) hoặc Hủy.
- **Chấp nhận và cập nhật thiết lập:** job `studio_canon_update` → đề xuất bản vá → Owner duyệt → mục thiết lập tăng `version`, vi phạm `accepted_canon`.
- **Bỏ qua** → `dismissed`.
- Mọi vi phạm `critical` đã xử lý → arc về `approved`, Owner bấm "Viết tiếp".

## F13. Sửa tay chương Studio (FR-09)
- Lưu `text` (Firestore). Các chương sau → `needsRecheck = true`. Nút "Kiểm tra lại" → job `studio_recheck`.

## F14. Xuất bản (FR-09)
- Studio → Xuất bản → chọn chế độ (`private`/`shared`; truyện `derived` cần xác nhận) → job `studio_publish`.
- 💻 Chép bản chụp các chương sang `stories/{storyId}` + 📁 `library/` hoặc `private/` → cập nhật catalog.

## F15. Prompt ảnh (FR-10)
1. Bật ô tick → job `studio_visual_bible` → `visual_style` + thẻ ngoại hình (gợi ý) → Owner duyệt.
2. Nút "Prompt bìa" → job `studio_cover_prompts`.
3. Mỗi chương: tab Ảnh có prompt + nút Sao chép + Tải ảnh lên (job `upload_image`, ≤ 700 KB WebP).

## F16. Vận hành (FR-11)
- Thanh trên cùng của Owner: chấm xanh/đỏ trạng thái laptop, số job đang chờ, số job lỗi, token AI hôm nay/ngân sách.
- Trang Giám sát: bảng việc, usage AI 30 ngày, dung lượng Drive, lần sao lưu gần nhất, kết quả kiểm tra quyền Drive.
