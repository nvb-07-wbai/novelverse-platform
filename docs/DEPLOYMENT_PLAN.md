# DEPLOYMENT_PLAN — Triển khai, log, giám sát, sao lưu

> Phiên bản 0.2. Hạ tầng 0đ (D-03), sẵn sàng chuyển VPS (D-23, §9).

## 1. Môi trường
| Môi trường | Thành phần | Dùng để |
|---|---|---|
| **local** | Vite dev server + Firebase Emulator Suite (Auth, Firestore, Hosting) + worker trỏ vào emulator (`FIRESTORE_EMULATOR_HOST`) + Drive thật trong thư mục `NovelVerse-dev/` | Phát triển, test rules, test job |
| **prod** | Firebase project `novelverse-<suffix>` (Spark) + Drive `NovelVerse/` + worker trên laptop | Dùng thật |

Dữ liệu dev chỉ đến từ `pnpm seed` (script ghi rõ là seed vào emulator). **Không** có dữ liệu giả hardcode trong UI.

## 2. Cấu trúc repo (`D:\Projects\NovelVerse`)
```
apps/web/            React + Vite PWA
apps/worker/         Node + TS worker; tts-sidecar/ (Python, 1 file + requirements.txt)
packages/shared/     zod schemas, types, hàm thuần dùng chung
firebase/            firebase.json, firestore.rules, firestore.indexes.json, tests/
docs/                tài liệu
backups/ logs/       (gitignore)
pnpm-workspace.yaml  package.json  tsconfig.base.json  .gitignore  .env.example
```

## 3. Thiết lập một lần
1. **Firebase:** tạo project ở gói Spark, **không liên kết billing**. Bật Auth Google; tạo Firestore tại `asia-southeast1`. Thêm tên miền ủy quyền `<project>.web.app` và `geihaykogei.com` (O-1).
2. **Google Cloud (cùng project):**
   - Bật Drive API và Generative Language API.
   - OAuth consent: External, trạng thái Testing, thêm test user.
   - Tạo OAuth client loại **Web** (origin `https://<project>.web.app`, `https://geihaykogei.com`, `http://localhost:5173`).
   - Giới hạn Firebase Web API key theo HTTP referrer gồm `https://<project>.web.app/*` và `https://geihaykogei.com/*` (khi đã trỏ tên miền).
   - Tạo OAuth client loại **Desktop** (cho worker).
   - Tạo service account vai trò "Cloud Datastore User", tải key về `apps/worker/.secrets/sa.json`.
3. **Gemini:** tạo API key trong AI Studio, giới hạn chỉ cho Generative Language API, ghi vào `apps/worker/.env`. Xem hạn mức free tier hiện tại của từng model rồi điền `settings/ai.rpm` và `dailyTokenBudget`.
4. **Laptop:**
   - Node LTS + pnpm, Git, ffmpeg (trong PATH), driver NVIDIA + CUDA theo yêu cầu của VieNeu, Python 3.11+ (chỉ cho sidecar), Ollama (đã có).
   - `pnpm install`.
   - `cd apps/worker/tts-sidecar && python -m venv .venv && .venv\Scripts\pip install -r requirements.txt`.
   - `pnpm --filter worker cli auth-drive`, rồi `init-drive`, rồi `invite <email-owner> --owner`.
   - `ollama pull <model dịch>` (chọn sau khi thử 3 chương mẫu, ghi vào `settings/ai`).
5. **Task Scheduler** (khi đăng nhập Windows):
   - `apps/worker/scripts/start-sidecar.cmd`;
   - `apps/worker/scripts/start-worker.cmd` (chạy `node dist/cli.js start`).
6. **Tên miền riêng `geihaykogei.com` (O-1, khi đã mua tên miền):**
   - Trong **Firebase Console → Hosting → Add custom domain**, nhập `geihaykogei.com` và gắn bản ghi DNS (`TXT` xác minh + `A`) tại nhà đăng ký tên miền để cấp SSL tự động.

## 4. Triển khai web và rules
```
pnpm -r typecheck && pnpm -r test
pnpm test:rules          # firebase emulators:exec
pnpm --filter web build && pnpm check:bundle   # không có API key Gemini trong dist (AC-08.5)
pnpm audit --prod
firebase deploy --only firestore:rules,firestore:indexes,hosting
```
- `firebase.json` gồm header CSP, noindex, cache (SEC-21, SEC-22), và rewrite SPA.
- **Rollback:** `firebase hosting:rollback`; rules thì deploy lại commit trước.
- Service worker hiện "Có bản mới – Tải lại" khi `version` thay đổi.

## 5. Triển khai worker
```
git pull && pnpm install && pnpm --filter worker build && pnpm --filter worker test
(đóng worker cũ) → start-worker.cmd
```
- Worker ghi `version` vào `workers/{id}`. Nếu `settings/app.schemaVersion` lớn hơn phiên bản worker hỗ trợ, worker từ chối chạy và ghi lỗi rõ ràng.

## 6. Logging
| Nguồn | Nơi ghi | Định dạng | Lưu giữ |
|---|---|---|---|
| Worker | `D:\Projects\NovelVerse\logs\worker-YYYY-MM-DD.jsonl` (pino, xoay vòng theo ngày) | JSON: `time, level, msg, jobId?, type?, storyId?, projectId?, durationMs?, err?` | 14 ngày |
| Sidecar | `logs\sidecar-YYYY-MM-DD.log` | text | 14 ngày |
| Lỗi job | `jobs/{id}.error` | `{code, message}` | Theo DATABASE_SCHEMA §9 |
| Lượt gọi AI | `aiCalls` | xem DB | 90 ngày |
| Hành động quản trị | `auditLog` | xem DB | 1 năm |

- **Không** ghi nội dung truyện, prompt đầy đủ hay khóa vào log. Chỉ ghi độ dài và hash.

## 7. Giám sát (0đ, không có hệ thống ngoài)
| Tín hiệu | Nguồn | Hiển thị / ngưỡng |
|---|---|---|
| Laptop online | `workers/{id}.lastSeenAt` (heartbeat 60 giây) | Đỏ khi > 3 phút (AC-11.1) |
| GPU/sạc | `workers.gpuOk`, `charging` | Biểu tượng trên trang Giám sát |
| Hàng đợi | Đếm `jobs` theo status | Có job `failed` trong 24 giờ → huy hiệu đỏ |
| Usage AI | `aiUsageDaily` | Thanh tiến độ theo ngân sách; vàng ở 80%, đỏ ở 100% |
| Dung lượng Drive | Job `maintenance` gọi `about.get` | Vàng khi dùng > 80% |
| Sao lưu | `jobs backup:*` gần nhất | Đỏ nếu > 8 ngày |
| Quyền Drive | Kết quả kiểm tra SEC-32 | Đỏ khi có quyền lạ |
| Firestore usage | Firebase console (thủ công, mỗi tuần) | Ghi chú trong DEVELOPMENT_ROADMAP M6 |

## 8. Sự cố và xử lý
| Sự cố | Xử lý |
|---|---|
| Nghi lộ key Gemini | Xóa key trong AI Studio → tạo key mới → sửa `.env` → khởi động lại worker |
| Nghi lộ service account | IAM → xóa key → tạo key mới → thay `sa.json` |
| Nghi lộ token Drive | myaccount.google.com/permissions → gỡ quyền app → `auth-drive` lại |
| Lỡ chia sẻ Drive công khai | Gỡ ngay; xem Drive Activity; ghi `auditLog` |
| Chạm hạn mức Firestore | Web dùng cache; dịch vụ tự hồi phục vào ngày hôm sau; giảm tần suất lưu tiến độ |
| Web nguồn đổi giao diện | `test-adapter <site> --live <url>` → cập nhật fixture và adapter |
| Mất laptop | Dữ liệu chính nằm ở Firestore và Drive. Cài lại theo §3.4, tạo khóa mới |
| Nhận yêu cầu gỡ bản quyền | Job `delete_story` ngay; ghi `auditLog` |

## 9. Chuyển lên VPS (khi cần; chưa làm)
1. Dựng VPS (Docker Compose): `caddy` (HTTPS, file tĩnh), `api` (Fastify + kiểm tra Firebase ID token), `postgres`, `worker` (chạy `--no-gpu`).
2. Tạo schema Postgres theo DATABASE_SCHEMA §2. Script chuyển dữ liệu: đọc bản sao lưu JSON → chèn vào Postgres.
3. Viết lại `apps/web/src/data/*` (gọi HTTP), `apps/worker/src/data/*` và `runner/queue.ts` (Postgres, `SKIP LOCKED`), `storage/*` (ổ đĩa VPS, API có Range).
4. Laptop chỉ chạy `nv-worker start --only tts`, trỏ tới API của VPS.
5. Chạy song song 1 tuần ở chế độ chỉ đọc, rồi chuyển hẳn.

## 10. Chi phí
| Hạng mục | Chi phí |
|---|---|
| Firebase Spark, Drive (gói AI Pro đang có), Gemini free tier, VieNeu/Ollama/ffmpeg | 0đ |
| Điện laptop | Nhỏ |
| Tùy chọn: tên miền, billing Gemini (trừ vào $10 tín dụng), VPS (~100–300 nghìn/tháng), Apple Developer (99 USD/năm) | Chỉ khi Owner quyết định |
