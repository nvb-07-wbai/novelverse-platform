# DEVELOPMENT_ROADMAP — Lộ trình

> Phiên bản 0.2. Danh sách task chi tiết: DEVELOPMENT_TASKS.md. Phạm vi: MVP_SCOPE.md.
> Giả định: 1 người làm ngoài giờ, có AI (Antigravity) hỗ trợ code. Thời lượng chỉ dùng để sắp thứ tự, không phải cam kết.

## Nguyên tắc
1. **Gỡ rủi ro lớn nhất trước:** S1 (nghe nền iOS) và S2 (tốc độ VieNeu) phải có kết quả trước M2.
2. **Mỗi milestone dùng được ngay.**
3. **Hạ tầng dùng chung làm sớm:** queue, heartbeat, cổng AI làm trước các tính năng cần chúng.

## Sơ đồ
```
Tuần:   1   2   3   4   5   6   7   8   9  10  11  12  13  14  15  16  17
M0     ███
M1         ██████
M2                 ██████
M3                         ██████
M4                                 █████████
M5                                          ███
M6                                             ███
```

| Milestone | Mục tiêu | Phụ thuộc | Demo khi xong | Cổng chặn |
|---|---|---|---|---|
| **M0** Nền móng và thử nghiệm (1–2 tuần) | Monorepo, Emulator, quy ước code, S1–S4 | — | Báo cáo S1–S4 trong PRODUCT_DECISIONS | S1 thất bại cả hai chế độ → họp lại về D-22 trước khi làm M2 |
| **M1** Thư viện và đọc (2–3 tuần) | Đăng nhập, mời, rules, catalog, trình đọc, tiến độ, nhập txt/epub, khung worker, bảng việc | M0 | Owner đọc một truyện txt trên iPhone; Reader đầu tiên đăng nhập được | SEC P0 phần auth và rules đạt |
| **M2** Audio (2–3 tuần) | Sidecar, `TtsProvider`, job tts, cache, thử lại, chuyển dự phòng, tạo trước, gói phiên nghe | M1, S1, S2 | Nghe nền 60 phút qua ≥ 3 chương (AC-04.1) | AC-04.1 đạt |
| **M3** Nhập truyện, dịch, cổng AI (2–3 tuần) | Adapter, import/check_update, cổng Gemini + ngân sách, dịch, gợi ý tag | M1 | Dán link faloo → nhập → dịch 20 chương → nghe | AC-08.* đạt |
| **M4** Studio lõi (3–4 tuần) | Dự án, thiết lập, nghiên cứu, văn án, dàn ý, viết và kiểm tra arc, vi phạm, sửa tay, kỹ năng | M3 | Viết một arc 10 chương; phát hiện ≥ 4/5 vi phạm cài sẵn | AC-09.4 đạt |
| **M5** Xuất bản và prompt ảnh (1 tuần) | Xuất bản, prompt ảnh, tải ảnh lên | M4 | Truyện Studio có bìa xuất hiện trong thư viện | |
| **M6** Vận hành (1 tuần) | Sao lưu/khôi phục, maintenance, trang Giám sát, rà soát bảo mật, đo NFR-3 | M1–M5 | Diễn tập khôi phục; checklist SEC P0/P1 | Tiêu chí MVP (MVP_SCOPE) |

## Sau MVP (ưu tiên đề xuất)
1. Viết tiếp truyện drop (`studio_extract_bible`).
2. Cảnh báo lan truyền nâng cao + tự đề xuất sửa văn án.
3. Grounding khi nghiên cứu (sau khi đọc điều khoản).
4. Thêm adapter cho các web còn lại.
5. Nút "Tạo ảnh" gọi thẳng model.
6. Nhiều giọng đọc theo nhân vật (VieNeu voice cloning).
7. Chuyển VPS (DEPLOYMENT_PLAN §9) nếu Firestore/Drive không còn đủ.
8. App iOS native nếu PWA không đáp ứng được.

## Rủi ro lộ trình
| Rủi ro | Dấu hiệu | Phản ứng |
|---|---|---|
| iOS chặn gói phiên nghe | S1 thất bại | Thử chế độ tab Safari; nếu vẫn hỏng thì xem xét app iOS (99 USD/năm) |
| VieNeu chậm hơn tốc độ nghe | S2 < 1× thời gian thực | Dùng GGUF, giảm N, tạo hàng loạt qua đêm |
| Studio tốn token | Ngân sách cạn sau < 10 chương | Model Flash cho `write_chapter`, rút gọn ngữ cảnh, cân nhắc billing |
| Phát hiện vi phạm kém | AC-09.4 < 4/5 | Tách `check_chapter` thành 2 lượt gọi (quy tắc cứng / bảng trạng thái) |
| Phình phạm vi | M4 > 5 tuần | Đẩy kỹ năng viết và prompt bìa sang sau MVP |
