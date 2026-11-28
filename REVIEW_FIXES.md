# REVIEW_FIXES

**Ngày hoàn thành:** 2026-11-28  
**Trạng thái cuối cùng:** **PASS WITH ISSUES**

Tài liệu này ghi nhận kết quả xác minh toàn bộ phát hiện từ [CLAUDE_CODE_REVIEW.md](file:///d:/Projects/NovelVerse/CLAUDE_CODE_REVIEW.md), các bản sửa đã triển khai, kết quả chạy kiểm tra thực tế và các hạng mục còn chờ xác nhận/thực hiện ngoài phạm vi phiên làm việc tự động (không commit/push/deploy, cần HTML nguồn thật từ Owner cho adapter mới, và cần test phần cứng iPhone Safari thật).

---

## 1. Tổng hợp phân loại phát hiện

| Mã | Mức độ | Phân loại | Trạng thái xử lý |
|---|---|---|---|
| C-1 | Critical | CONFIRMED | Đã sửa & có unit test |
| C-2 | Critical | CONFIRMED | Đã sửa & có integration test trên Emulator |
| M-1 | Major | CONFIRMED | Đã sửa & có Emulator rules test |
| M-2 | Major | CONFIRMED | Đã sửa & có Emulator rules test |
| M-3 | Major | CONFIRMED | Đã sửa & có integration/UI test |
| M-4 | Major | CONFIRMED | Đã sửa & có integration/UI test |
| M-5 | Major | CONFIRMED | Đã sửa & có transaction conflict test |
| M-6 | Major | CONFIRMED | Đã sửa & có unit test PlayerController |
| M-7 | Major | CONFIRMED | Đã sửa & có unit test `atSec`/`loadedmetadata` |
| M-8 | Major | CONFIRMED | Đã sửa (`pinOnlyAudioAssets` + cấu hình `clientAudioCacheMB`) |
| M-9 | Major | CONFIRMED | Đã sửa & có Emulator queue pagination test |
| M-10 | Major | CONFIRMED | Đã sửa & có test `tts_range` bỏ qua job active |
| M-11 | Major | CONFIRMED | Đã sửa (logger dùng chung theo ngày + đóng stream khi dừng) |
| M-12 | Major | CONFIRMED | Còn mở — cần HTML/URL các web nguồn ưu tiên từ Owner |
| M-13 | Major | CONFIRMED | Còn mở — chưa commit theo Execution Rules (`Do not commit, push, or deploy`) |
| M-14 | Major | CONFIRMED | Đã sửa & có unit test `extractOutputTokens` |
| M-15 | Major | NEEDS INVESTIGATION | Đã sửa phía code (`unlockPlaybackGesture`, tải song song); cần đo trên iPhone thật |
| m-1 | Minor | CONFIRMED | Đã sửa (`resolveLogsDir()` -> `NovelVerse/logs` + `nullLogDest` cho test) |
| m-2 | Minor | CONFIRMED | Đã sửa (timer `reclaimExpiredLeases()` mỗi 5 phút) |
| m-3 | Minor | CONFIRMED | Đã sửa (gán `currentJobId` qua `onJobActive` trong queue runner) |
| m-4 | Minor | CONFIRMED | Đã sửa (chỉ trừ quota Reader khi chưa cache-hit và ở lần thử đầu `attempts === 0`) |
| m-5 | Minor | CONFIRMED | Đã sửa (chỉ xóa `tmpDir` WAV khi thành công, lỗi vĩnh viễn, hoặc hết retry) |
| m-6 | Minor | CONFIRMED | Đã sửa & có unit test đồng bộ voice provider khi failover |
| m-7 | Minor | CONFIRMED | Đã sửa & có unit test không chặn nhầm từ `"captcha"` vô hại |
| m-8 | Minor | CONFIRMED | Chưa refactor diện rộng — giữ phạm vi thay đổi cục bộ theo Execution Rules |
| m-9 | Minor | CONFIRMED | Đã sửa tài liệu `D-05` trong `docs/PRODUCT_DECISIONS.md` |
| m-10 | Minor | CONFIRMED | Đã sửa (gọi `rebuildCatalogDocs()` sau cập nhật trạng thái audio) |
| m-11 | Minor | CONFIRMED | Đã sửa (`'rewritten'` -> `'fixed_chapter'` đồng bộ schema & UI) |
| m-12 | Minor | CONFIRMED | Đã sửa (`React.lazy` các trang Owner/Studio + `manualChunks` Vite) |
| m-13 | Minor | CONFIRMED | Đã sửa `docs/SECURITY_REQUIREMENTS.md §12` phản ánh đúng phạm vi kiểm chứng |

---

## 2. Chi tiết thay đổi theo từng hạng mục

### Critical Issues
- **C-1 (`CONFIRMED`) — Google Identity Services chưa được nạp:**
  - Nạp script GIS trong `apps/web/index.html` (`<script src="https://accounts.google.com/gsi/client" async defer></script>`).
  - Thêm `waitForGisSdk`, retry fallback sang consent prompt trong `requestGisToken`, và `warmDriveToken()` trong `apps/web/src/storage/drive.ts` (được gọi đồng bộ trong `startListening` ở `apps/web/src/main.tsx`).
  - Bổ sung test trường hợp thiếu GIS SDK trong `apps/web/src/storage/drive.test.ts`.
- **C-2 (`CONFIRMED`) — Kiểm tra quyền Owner qua `members.uid` không được code thật ghi:**
  - Tạo helper thống nhất `isOwnerUid(uid)` trong `apps/worker/src/data/members.ts`, ánh xạ `profiles/{uid}.email -> members/{email}` (giữ fallback legacy `members.where('uid', '==', uid)`).
  - Cập nhật `isJobOwnerAuthorized` trong `apps/worker/src/data/jobs.ts` và re-export `isOwnerUid` qua `apps/worker/src/data/audio.ts`.
  - Cập nhật fixture test trong `apps/worker/src/runner/queue.test.ts` và `apps/worker/src/jobs/tts.test.ts` dùng `profiles/{uid}` thay vì gán tay `members.uid`.

### Major Issues
- **M-1 (`CONFIRMED`) — Rules chặn transaction `enqueue` prefetch của Reader:**
  - Cập nhật `firebase/firestore.rules` cho `jobs/{jobId}` `allow get` chấp nhận `resource == null` cho thành viên hợp lệ khi kiểm tra ID job xác định.
  - Cập nhật `enqueue` cho Reader (`!(opts.isOwner ?? true)`) trong `apps/web/src/data/jobs.ts` dùng `setDoc` trực tiếp và xử lý `permission-denied`/`already-exists` thành `'exists'`; thay thế việc nuốt lỗi im lặng ở `apps/web/src/main.tsx` bằng `console.warn('[prefetch]', err)`.
  - Bổ sung test đọc doc chưa tồn tại trong transaction tại `firebase/tests/rules.test.ts`.
- **M-2 (`CONFIRMED`) — `"Xóa dữ liệu của tôi"` bị chặn truy vấn `progress`:**
  - Cập nhật `firebase/firestore.rules` (`match /progress/{progressId}`): `allow read, delete` chấp nhận `progressId.matches(request.auth.uid + '_.*') || resource.data.get('uid', '') == request.auth.uid`; `allow create, update` kiểm tra cả pattern `progressId` lẫn `request.resource.data.get('uid', '') == request.auth.uid`.
  - Đồng bộ test viết `progress` với trường `uid` và bổ sung test truy vấn `where('uid', '==', uid)` + xóa dữ liệu trong `firebase/tests/rules.test.ts`.
- **M-3 (`CONFIRMED`) — Studio arc kẹt ở `needs_review` không thể tiếp tục:**
  - `apps/worker/src/jobs/studio/writeArc.ts`: cho phép tiếp tục arc `needs_review` khi còn `0` vi phạm critical đang mở và giữ nguyên các chương đã checked/fixed thay vì viết lại từ đầu.
  - `apps/web/src/data/studio.ts`: thêm `reopenResolvedNeedsReviewArc`.
  - `apps/web/src/features/studio/ArcBoard.tsx`: dùng `jobId('studio_write_arc', ...)` xác định và `resumeJob` với nhãn `'Tiếp tục viết Arc'`.
  - Kiểm chứng qua `apps/worker/src/jobs/studio/writeArc.test.ts`.
- **M-4 (`CONFIRMED`) — `studio_canon_update` ghi đè trực tiếp bible và có fallback sai mục:**
  - `packages/shared/src/schemas/studio.ts`: thêm `PendingCanonPatchSchema` vào `ViolationSchema`.
  - `apps/worker/src/jobs/studio/review.ts`: bỏ fallback vào mục bible đầu tiên; lưu đề xuất chỉnh sửa vào `pendingCanonPatch` trên violation và `job.result`, không tự động sửa bible.
  - `apps/web/src/data/studio.ts`: thêm `approvePendingCanonPatch` và `rejectPendingCanonPatch`.
  - `apps/web/src/features/studio/ViolationsPanel.tsx`: hiển thị đề xuất `pendingCanonPatch` cùng nút `'Duyệt cập nhật Canon'` và `'Hủy đề xuất'`.
  - Cập nhật & kiểm chứng qua `apps/worker/src/jobs/studio/writeArc.test.ts` và `apps/web/src/features/studio/studioUi.test.tsx`.
- **M-5 (`CONFIRMED`) — Thiếu optimistic lock `version` trên Studio chapter:**
  - `packages/shared/src/schemas/studio.ts`: thêm `version` cho `StudioChapterSchema`.
  - `apps/worker/src/jobs/studio/writeArc.ts` & `review.ts`: thêm `ChapterVersionConflictError` và `writeStudioChapterTx`.
  - `apps/web/src/data/studio.ts` & `apps/web/src/features/studio/ChapterEditor.tsx`: truyền `version` vào transaction khi lưu chỉnh sửa tay hoặc chấp nhận bản viết lại.
  - Bổ sung test `ChapterVersionConflictError` trong `apps/worker/src/jobs/studio/writeArc.test.ts` và cập nhật `publishVisualUi.test.tsx`, `context.test.ts`, `studioUi.test.tsx`.
- **M-6 (`CONFIRMED`) — Nghe liên tục dừng sau 1 bundle và prefetch chỉ chạy 1 lần:**
  - `apps/web/src/features/player/PlayerController.ts`: preload dải bundle kế tiếp khi vào chương cuối của bundle hiện tại, tự động cuộn sang bundle `lastNo + 1` trong `handleEnded()` khi còn audio, và phát sự kiện `onChapterChange`.
  - `apps/web/src/main.tsx`: gắn `onChapterChange` gọi `triggerContinuousPrefetch` (tải thêm `listChapters` khi cần).
  - Kiểm chứng qua test mới trong `apps/web/src/features/player/player.test.tsx`.
- **M-7 (`CONFIRMED`) — `"Nghe tiếp"` bỏ qua vị trí giây đã lưu (`atSec`):**
  - `apps/web/src/features/library/StoryPage.tsx` & `apps/web/src/main.tsx`: truyền `positionSec` khi `progress.mode === 'listen' && progress.chapterNo === resumeNo`.
  - `apps/web/src/features/player/PlayerController.ts`: áp dụng `atSec` ngay lập tức và đồng bộ lại qua listener `loadedmetadata` nếu trình duyệt reset `currentTime` trước khi metadata sẵn sàng.
  - Kiểm chứng qua `apps/web/src/features/player/player.test.tsx`.
- **M-8 (`CONFIRMED`) — Cache audio không bao giờ unpin/evict:**
  - `apps/web/src/storage/cache.ts`: thêm `pinOnlyAudioAssets(keepAssetIds, maxBytes)` để bỏ pin các audio ngoài cửa sổ nghe hiện tại rồi chạy `evictAudioLru(maxBytes)`.
  - `apps/web/src/main.tsx`: đọc `clientAudioCacheMB` từ `getSettingsApp()` và gọi `pinOnlyAudioAssets` theo `onChapterChange`.
- **M-9 (`CONFIRMED`) — Queue starvation khi 20 job đầu không đủ điều kiện chạy:**
  - `apps/worker/src/data/jobs.ts`: phân trang `.startAfter(lastDoc)` trong `claimNextJob` cho tới khi tìm được job hợp lệ.
  - Kiểm chứng qua test 22 job delay trong `apps/worker/src/runner/queue.test.ts`.
- **M-10 (`CONFIRMED`) — `tts_range` ghi đè job đang chạy/chờ:**
  - `apps/worker/src/data/jobs.ts` & `apps/worker/src/jobs/tts.ts`: thêm `createJobIfNotActive` để bỏ qua job `tts` đang ở trạng thái hoạt động.
  - Kiểm chứng qua `apps/worker/src/jobs/tts.test.ts`.
- **M-11 (`CONFIRMED`) — Rò rỉ file handle logger mỗi job:**
  - `apps/worker/src/log.ts` & `apps/worker/src/runner/queue.ts`: chuyển sang `createSharedWorkerLogger()` dùng chung kèm xoay vòng theo ngày và đóng stream khi tắt worker.
- **M-12 (`CONFIRMED`) — Thiếu adapter cho các web nguồn thực tế của Owner:**
  - Chưa triển khai thêm adapter cho `faloo`, `coucdoctruyen`, `bientruyen`, `audiotruyenfull`, `truyendichfull` vì chưa có HTML mẫu/URL thật từ Owner (giữ nguyên nguyên tắc `SEC-71` không đoán selector hoặc vượt chống bot).
- **M-13 (`CONFIRMED`) — Chưa có git commit/push:**
  - Không thực hiện commit hay push theo Execution Rules (`Do not commit, push, or deploy`).
- **M-14 (`CONFIRMED`) — Thiếu `thoughtsTokenCount` trong thống kê token Gemini:**
  - `apps/worker/src/ai/gateway.ts`: tách `extractOutputTokens(usageMetadata)` cộng `candidatesTokenCount + thoughtsTokenCount`.
  - Bổ sung unit test trong `apps/worker/src/ai/gateway.test.ts`.
- **M-15 (`NEEDS INVESTIGATION`) — iOS Safari có thể chặn `play()` hoặc trễ khi mở khóa audio:**
  - `apps/web/src/features/player/PlayerController.ts` & `apps/web/src/main.tsx`: thêm `unlockPlaybackGesture()` gọi đồng bộ trong handler click trước khi await Firestore/Drive và tải song song các chương trong bundle via `Promise.all`.
  - Đã có unit test với mock `HTMLAudioElement` (`player.test.tsx`); cần kiểm chứng thực tế trên iPhone Safari sau khi deploy.

### Minor Issues
- **m-1 (`CONFIRMED`):** Sửa `resolveLogsDir()` trong `apps/worker/src/log.ts` trỏ về `NovelVerse/logs`, dùng `nullLogDest` trong `apps/worker/src/runner/queue.test.ts`.
- **m-2 (`CONFIRMED`):** Chạy `reclaimExpiredLeases()` định kỳ mỗi 5 phút trong `apps/worker/src/runner/queue.ts`.
- **m-3 (`CONFIRMED`):** Gán `currentJobId` qua callback `onJobActive` trong `apps/worker/src/runner/queue.ts`.
- **m-4 (`CONFIRMED`):** Trong `apps/worker/src/jobs/tts.ts`, kiểm tra `getAudioAssetByKey(primaryKey)` trước khi trừ quota Reader và chỉ trừ khi `!ckpt?.quotaCharged && job.attempts === 0`.
- **m-5 (`CONFIRMED`):** Trong `apps/worker/src/jobs/tts.ts`, giữ lại `tmpDir` WAV checkpoint khi gặp lỗi tạm thời (chỉ xóa khi xong, lỗi vĩnh viễn hoặc hết retry).
- **m-6 (`CONFIRMED`):** Trong `apps/worker/src/tts/synthesize.ts`, khi failover giữa chừng, tổng hợp lại các chunk trước bằng provider dự phòng để giữ đồng nhất giọng trong một chương; thêm test trong `apps/worker/src/tts/synthesize.test.ts`.
- **m-7 (`CONFIRMED`):** Siết `CAPTCHA_RE` trong `apps/worker/src/sources/politeFetch.ts` và thêm test cho văn bản chứa từ `"captcha"` vô hại trong `apps/worker/src/sources/sources.test.ts`.
- **m-8 (`CONFIRMED`):** Chưa tái cấu trúc toàn bộ `getAdminDb()` trong các file job khác để tránh refactor lan rộng ngoài phạm vi sửa lỗi review.
- **m-9 (`CONFIRMED`):** Cập nhật `D-05` trong `docs/PRODUCT_DECISIONS.md` ghi rõ chế độ mặc định `fast` (VieNeu-TTS v3-Turbo + MOSS-Audio-Tokenizer-Nano) bên cạnh tùy chọn `standard` (0.5B Apache-2.0) và CPU GGUF.
- **m-10 (`CONFIRMED`):** Gọi `rebuildCatalogDocs()` sau `linkChapterToAudio` và `markChapterAudioStale` trong `apps/worker/src/data/audio.ts`; đồng bộ fixture `stories/s1` trong `apps/worker/src/jobs/tts.test.ts`.
- **m-11 (`CONFIRMED`):** Đổi trạng thái violation `'rewritten'` sang `'fixed_chapter'` trong `packages/shared/src/schemas/studio.ts` và `apps/web/src/data/studio.ts`.
- **m-12 (`CONFIRMED`):** Chuyển các trang Studio/Owner trong `apps/web/src/main.tsx` sang `React.lazy` + `Suspense`, và cấu hình `manualChunks` trong `apps/web/vite.config.ts` (`vendor-firestore`, `vendor-firebase-auth`, `vendor-react`, `vendor-reader-libs`). Chunk chính `index` giảm từ ~1.2 MB xuống **159.63 kB** (gzip 47.82 kB); không còn chunk nào vượt 500 kB.
- **m-13 (`CONFIRMED`):** Cập nhật `docs/SECURITY_REQUIREMENTS.md §12` phân tách rõ phần kiểm chứng tự động/Emulator và phần cần xác nhận trên môi trường/thiết bị thật.

---

## 3. False Positives
- Không có phát hiện nào là false positive. Tất cả 30 hạng mục trong `CLAUDE_CODE_REVIEW.md` đều được xác nhận tồn tại trong mã nguồn/cấu hình tại thời điểm rà soát (ngoại trừ `M-15` mang tính phụ thuộc hành vi iOS Safari thực tế và `m-8` là nhận xét kiến trúc).

---

## 4. Kết quả kiểm tra & Build (sau lần sửa cuối cùng)

| Lệnh kiểm tra | Phạm vi | Kết quả | Chi tiết |
|---|---|---|---|
| `pnpm -r typecheck` | `shared`, `web`, `worker` | **PASS** | 0 lỗi TypeScript |
| `pnpm lint` | Toàn repo | **PASS** | `eslint .` sạch |
| `pnpm --filter @novelverse/web build` | Production Vite + PWA | **PASS** | 227 modules, 22 precache entries (1202.86 KiB); mọi JS chunk < 500 kB (`index`: 159.63 kB, `vendor-firestore`: 457.71 kB, `vendor-react`: 221.93 kB, `vendor-reader-libs`: 204.32 kB, `vendor-firebase-auth`: 99.26 kB, `StudioWorkspacePage`: 46.92 kB) |
| `pnpm check:bundle` | Quét lộ secret bundle web | **PASS** | `check:bundle passed.` |
| `pnpm audit --prod --audit-level=high` | Dependency production | **PASS** | `No known vulnerabilities found` |
| `pnpm test` (`eslint.config.test.ts`) | Rule biên giới Firebase web | **PASS** | 1 test file, 7/7 tests passed |
| `pnpm test` (`@novelverse/shared`) | Schemas, IDs, catalog, text | **PASS** | 7 test files, 16/16 tests passed |
| `pnpm test` (`@novelverse/web`) | Auth, Drive, Player, UI | **PASS** | 14 test files, 34/34 tests passed |
| `pnpm test` (`@novelverse/worker` + Emulator) | Queue, TTS, AI Gateway, Studio, Backup | **PASS** | 18 test files, 49/49 tests passed |
| `pnpm test:rules` (Emulator) | `firebase/tests/rules.test.ts` | **PASS** | 1 test file, 7/7 tests passed |

---

## 5. Vấn đề còn lại & Hành động tiếp theo cho Owner
1. **Deploy rules & web build lên Firebase thật (khi sẵn sàng):** Các sửa đổi ở `firebase/firestore.rules` và `apps/web` mới được kiểm chứng trên Emulator/local build, chưa deploy lên project production theo rule không deploy.
2. **Tạo commit git đầu tiên (`M-13`):** Kiểm tra `gitleaks`, tạo commit nội bộ và đẩy lên repo private.
3. **Bổ sung adapter nguồn truyện thực tế (`M-12`):** Cung cấp 2–3 URL/HTML mẫu của các web ưu tiên (`faloo`, `coucdoctruyen`, `bientruyen`, `audiotruyenfull`, `truyendichfull`) để viết adapter và test fixture thật.
4. **Kiểm chứng phần cứng iPhone Safari (`M-15` / `S1`):** Mở bản web đã deploy trên iOS Safari, bật nghe nền/khóa màn hình 60 phút để xác nhận `unlockPlaybackGesture` và cuộn bundle hoạt động mượt trên phần cứng thật.
5. **Nợ kiến trúc dài hạn (`m-8`):** Nếu chuyển Worker sang VPS ngoài Firestore, cần tách dần các lệnh `getAdminDb()` còn lại trong `apps/worker/src/jobs/**` về `apps/worker/src/data/**`.
