# MVP_SCOPE — Phạm vi MVP

> **Định nghĩa MVP:** Owner bỏ hẳn truyenaudiocv. Owner nghe nền trên iPhone, dùng truyện tự nhập và giọng VieNeu. Studio viết được một arc tuân thủ thiết lập.
>
> Mỗi milestone (M) phải dùng được ngay khi xong. Danh sách task chi tiết: DEVELOPMENT_TASKS.md.

## Phạm vi theo milestone

| Milestone | Gồm | Tính năng (PRD) | Điều kiện xong |
|---|---|---|---|
| **M0** Nền móng và thử nghiệm | Monorepo, Emulator, CI cục bộ; S1–S4 | — | Kết quả S1–S4 được ghi vào PRODUCT_DECISIONS |
| **M1** Thư viện và đọc | Đăng nhập, mời người dùng, catalog, tìm kiếm, trình đọc, tiến độ, nhập txt/epub, khung worker (queue, heartbeat), bảng việc | FR-01, FR-02, FR-03, FR-06 (txt/epub), FR-11 (một phần) | AC-01.*, AC-02.*, AC-03.*, AC-06.6, AC-11.1–2 |
| **M2** Audio | Sidecar VieNeu, `TtsProvider`, job `tts`, cache, thử lại, chuyển dự phòng, tạo trước, trình phát và gói phiên nghe | FR-04, FR-05 | AC-04.*, AC-05.* |
| **M3** Nhập truyện, dịch, cổng AI | Adapter (2–3 web), import/check_update, cổng Gemini, ngân sách, dịch Gemini/Ollama, gợi ý tag | FR-06, FR-07, FR-08 | AC-06.*, AC-07.*, AC-08.* |
| **M4** Studio lõi | Dự án, thiết lập, nghiên cứu, văn án, dàn ý, viết và kiểm tra arc, vi phạm, sửa tay, bộ kỹ năng | FR-09 (trừ xuất bản) | AC-09.1–7 |
| **M5** Xuất bản và prompt ảnh | Xuất bản sang thư viện, prompt ảnh, tải ảnh lên | FR-09 (xuất bản), FR-10 | AC-09.8–9, AC-10.* |
| **M6** Vận hành | Sao lưu và khôi phục, log, trang giám sát, kiểm tra quyền Drive, checklist bảo mật | FR-11 | AC-11.3–5; checklist SEC P0/P1 |

## Ngoài MVP
- Tìm kiếm Google (grounding) khi nghiên cứu thiết lập.
- Viết tiếp truyện drop (`studio_extract_bible`).
- Nút "Tạo ảnh" gọi thẳng model.
- Nhiều giọng đọc theo nhân vật.
- Thêm adapter cho mọi web còn lại.
- App iOS native.
- Chuyển lên VPS (chỉ chuẩn bị theo D-23, không triển khai).
- Mọi hình thức VIP hay thanh toán (đã loại theo D-02).

## Tiêu chí hoàn thành MVP
1. Đạt AC-04.1 trên iPhone của Owner, với truyện nhập từ web nguồn và giọng VieNeu.
2. Một Reader dùng được 7 ngày mà không có lỗi chặn; không thấy menu Owner; không truy cập được dữ liệu Studio (AC-09.1).
3. Studio viết xong 1 arc 10 chương; đạt AC-09.4.
4. Sau 30 ngày dùng: Firebase, Drive và Gemini không phát sinh chi phí; Firestore nằm trong NFR-3.
