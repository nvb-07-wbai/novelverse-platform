# FINAL_RELIABILITY_FIXES

**Ngày hoàn thành:** 2026-11-28  
**Trạng thái cuối cùng:** **PASS WITH ISSUES**

Tài liệu này ghi nhận chi tiết việc triển khai và kiểm chứng **F-1** (Fixed-ID Job Requeue) và **F-2** (Firebase Auth Transient Error Handling) theo [FINAL_RECHECK.md](file:///d:/Projects/NovelVerse/FINAL_RECHECK.md), cùng toàn bộ kết quả chạy trên local và Firebase Firestore Emulator.

---

## 1. Chi tiết triển khai F-1 và F-2

### P0 — F-1: Fixed-ID Job Requeue
- **Nguyên nhân:** `enqueue` (nhánh Owner) và `enqueueOrResume` (nhánh tạo mới khi job cũ ở trạng thái `done`, `failed`, hoặc `cancelled`) gọi `tx.set(ref, fullDoc)`. Với tài liệu đã tồn tại trên Firestore, rules ở [firestore.rules](file:///d:/Projects/NovelVerse/firebase/firestore.rules#L127-L128) chỉ cho phép Owner cập nhật `['status', 'payload', 'attempts', 'runAfter']`; ghi đè cả doc làm đổi `createdAt` và xóa các trường của worker (`finishedAt`, `error`, `checkpoint`, `result`, `leaseUntil`), dẫn đến `permission-denied`.
- **Thay đổi ở Web ([apps/web/src/data/jobs.ts](file:///d:/Projects/NovelVerse/apps/web/src/data/jobs.ts)):**
  - Trong cả `enqueue` (nhánh Owner) và `enqueueOrResume` (nhánh `!already_active && !resume`): khi `snap.exists()` là `true`, dùng `tx.update(ref, { status: 'queued', payload, attempts: 0, runAfter: now })` đúng tập khóa rule cho phép.
  - Chỉ dùng `tx.set(ref, fullDoc)` khi `!snap.exists()`.
  - Giữ nguyên cơ chế chống trùng cho `queued`, `running`, `needs_input`, `paused_quota` và giữ nguyên `firestore.rules` (không nới quyền).
- **Thay đổi ở Worker ([apps/worker/src/data/jobs.ts](file:///d:/Projects/NovelVerse/apps/worker/src/data/jobs.ts#L140-L176)):**
  - Trong `claimNextJob`: nhận diện job vừa được requeue chạy lại (`isFreshRequeue`: `data.attempts === 0` kèm `finishedAt` tồn tại, hoặc `error` khác `QUOTA_GEMINI`, hoặc còn `leaseUntil` dạng chuỗi từ lượt chạy bị hủy).
  - Khi `isFreshRequeue` đúng, xóa sạch các trường thực thi cũ (`error`, `checkpoint`, `result`, `finishedAt`, `progress`) bằng `FieldValue.delete()`, đặt lại `startedAt: nowIso`, và xóa tương ứng trên object `JobRecord` trả về cho handler.
  - Bảo toàn `checkpoint` cho trường hợp resume từ `paused_quota` hoặc `needs_input` (`resumeJob` / `enqueueOrResume` `'resumed'`).

### P1 — F-2: Firebase Auth Transient Error Handling
- **Nguyên nhân:** `isOwnerUid` trong `apps/worker/src/data/members.ts` nuốt mọi lỗi từ `getAuth(getAdminApp()).getUser(uid)` và trả `false`, làm `processNextJob` gán mã lỗi vĩnh viễn `FORBIDDEN` cho job của Owner (hoặc hạ quyền `tts` Owner thành Reader) khi Auth gặp lỗi mạng/hạ tầng tạm thời. Đồng thời trong `queue.ts`, `isJobOwnerAuthorized` nằm ngoài khối `try/catch` của `processNextJob`.
- **Thay đổi ([apps/worker/src/data/members.ts](file:///d:/Projects/NovelVerse/apps/worker/src/data/members.ts), [apps/worker/src/runner/queue.ts](file:///d:/Projects/NovelVerse/apps/worker/src/runner/queue.ts), [apps/worker/src/jobs/tts.ts](file:///d:/Projects/NovelVerse/apps/worker/src/jobs/tts.ts)):**
  - Chỉ trả `false` khi `code === 'auth/user-not-found'`, tài khoản bị `disabled`, chưa `emailVerified`, không có `email`, hoặc không phải Owner active trong `members/{email}`.
  - Mọi lỗi Auth khác (lỗi mạng `app/network-error`, `auth/internal-error`, giới hạn tốc độ, lỗi dịch vụ bất ngờ) ghi log cảnh báo đã lọc nhạy cảm (`uid`, `authCode`, `detail` cắt ngắn và ẩn `Bearer ...` / API key, không lộ token/email) rồi ném `new JobError('TRANSIENT', ...)` để queue tự backoff và retry.
  - Đưa `isJobOwnerAuthorized(job.createdBy, log)` vào trong khối `try/catch` của `processNextJob` tại [queue.ts](file:///d:/Projects/NovelVerse/apps/worker/src/runner/queue.ts#L67-L99) và truyền `ctx.log` ở [tts.ts](file:///d:/Projects/NovelVerse/apps/worker/src/jobs/tts.ts#L55).

---

## 2. Danh sách tệp thay đổi

| Tệp | Mục đích |
|---|---|
| [apps/web/src/data/jobs.ts](file:///d:/Projects/NovelVerse/apps/web/src/data/jobs.ts) | Dùng `tx.update` chỉ gồm `['status', 'payload', 'attempts', 'runAfter']` khi `snap.exists()` ở `enqueue` & `enqueueOrResume`; `tx.set` chỉ khi doc chưa tồn tại (`F-1`) |
| [apps/worker/src/data/jobs.ts](file:///d:/Projects/NovelVerse/apps/worker/src/data/jobs.ts) | Dọn `error`, `checkpoint`, `result`, `finishedAt`, `progress` bằng `FieldValue.delete()` & reset `startedAt` khi claim job requeue; truyền `log` vào `isJobOwnerAuthorized` (`F-1`, `F-2`) |
| [apps/worker/src/data/members.ts](file:///d:/Projects/NovelVerse/apps/worker/src/data/members.ts) | Phân biệt `auth/user-not-found` với lỗi Auth tạm thời (`JobError('TRANSIENT')`), thêm sanitized log (`F-2`) |
| [apps/worker/src/runner/queue.ts](file:///d:/Projects/NovelVerse/apps/worker/src/runner/queue.ts) | Đưa `isJobOwnerAuthorized` vào trong `try/catch` của `processNextJob` để lỗi `TRANSIENT` được backoff retry (`F-2`) |
| [apps/worker/src/jobs/tts.ts](file:///d:/Projects/NovelVerse/apps/worker/src/jobs/tts.ts) | Truyền `ctx.log` vào `isOwnerUid` (`F-2`) |
| [firebase/tests/rules.test.ts](file:///d:/Projects/NovelVerse/firebase/tests/rules.test.ts) | Kiểm thử Owner requeue job `done`/`failed`/`cancelled`, từ chối `setDoc` ghi đè toàn bộ, và Reader bị chặn (`F-1`) |
| [apps/web/src/data/jobs.test.ts](file:///d:/Projects/NovelVerse/apps/web/src/data/jobs.test.ts) | Kiểm thử `share → unshare → share again`, retry Arc `failed`, retry TTS `failed`, và chống trùng `queued`/`running` (`F-1`) |
| [apps/worker/src/runner/queue.test.ts](file:///d:/Projects/NovelVerse/apps/worker/src/runner/queue.test.ts) | Kiểm thử dọn trường execution cũ trên `claimNextJob` trong khi giữ `checkpoint` khi resume `paused_quota`, và retry `TRANSIENT` khi Auth lỗi (`F-1`, `F-2`) |
| [apps/worker/src/data/members.test.ts](file:///d:/Projects/NovelVerse/apps/worker/src/data/members.test.ts) | Unit test `isOwnerUid` cho Owner verified, unverified, disabled, `auth/user-not-found`, network failure + log sạch, và `auth/internal-error` (`F-2`) |
| [apps/worker/src/jobs/tts.test.ts](file:///d:/Projects/NovelVerse/apps/worker/src/jobs/tts.test.ts) | Gắn mã lỗi chuẩn `code: 'auth/user-not-found'` cho mock missing user để tương thích `F-2` |

---

## 3. Các ca kiểm thử & Kết quả chạy thực tế (sau lần sửa cuối)

### Tổng hợp lệnh kiểm tra
| Lệnh kiểm tra | Môi trường | Kết quả | Chi tiết thực tế |
|---|---|---|---|
| `pnpm -r typecheck` | Local (`shared`, `web`, `worker`) | **PASS** | 0 lỗi TypeScript |
| `pnpm lint` | Local (`eslint .`) | **PASS** | 0 lỗi |
| `pnpm --filter @novelverse/web build` | Vite + PWA production build | **PASS** | 227 modules, 22 precache entries (`1204.22 KiB`); `index`: `160.68 kB`, `vendor-firestore`: `457.76 kB` |
| `pnpm check:bundle` | Bundle secret scan | **PASS** | `check:bundle passed.` |
| `pnpm audit --prod --audit-level=high` | Production dependencies | **PASS** | `No known vulnerabilities found` |
| `vitest run eslint.config.test.ts` | Local | **PASS** | 1 file, `7/7` tests passed |
| `pnpm --filter @novelverse/shared test` | Local | **PASS** | 7 files, `17/17` tests passed |
| `pnpm --filter @novelverse/web test` | Local (`jsdom`) | **PASS** | 15 files, `40/40` tests passed (gồm 4 tests trong `apps/web/src/data/jobs.test.ts`) |
| `pnpm --filter @novelverse/worker test` | **Firestore Emulator** (`firebase emulators:exec`) | **PASS** | 19 files, `57/57` tests passed (gồm `queue.test.ts` `8/8`, `members.test.ts` `2/2`, `tts.test.ts` `5/5`) |
| `pnpm test:rules` | **Firestore Emulator** (`firebase emulators:exec`) | **PASS** | 1 file, `7/7` tests passed (gồm kiểm thử `F-1` và `N-2` trên `firestore.rules`) |

### Chi tiết ca kiểm thử cho F-1 và F-2
- **Firestore Rules (`firebase/tests/rules.test.ts` — 7/7 PASS trên Emulator):**
  - Owner requeue job cố định trạng thái `done` (`share_library:reader@example.com`), `failed` (`studio_write_arc:p1:arc-01`), và `cancelled` (`tts:shared-1:4:vp1`) bằng `updateDoc` chỉ gồm `status, payload, attempts, runAfter` → **ALLOW**.
  - Owner dùng `setDoc` ghi đè toàn bộ doc `jobs/share_library:reader@example.com` đã tồn tại → **DENY**.
  - Reader gọi `updateDoc` requeue job `tts` của chính mình hoặc job của Owner → **DENY**.
- **Web Data (`apps/web/src/data/jobs.test.ts` — 4/4 PASS):**
  - `enqueue` doc chưa tồn tại dùng `tx.set`; doc `done`/`failed` dùng `tx.update(['attempts','payload','runAfter','status'])`.
  - Luồng `share → unshare → share again` thành công với cùng fixed ID.
  - Retry Arc `failed` qua `enqueueOrResume` cập nhật `attempts: 0`, giữ nguyên job đang `running` (`already_active`).
  - Owner retry TTS `failed` qua `enqueue` cập nhật `attempts: 0`, giữ nguyên job đang `queued` (`exists`).
- **Worker Queue & Members (`queue.test.ts` 8/8, `members.test.ts` 2/2 PASS trên Emulator):**
  - `claimNextJob` / `processNextJob` dọn sạch `error`, `checkpoint`, `result`, `finishedAt`, `progress` và reset `startedAt` trên job requeue `attempts: 0`, nhưng bảo toàn `checkpoint` khi resume `paused_quota`.
  - `isOwnerUid` trả `true` cho Owner verified active; trả `false` cho `auth/user-not-found`, unverified email, và disabled account; ném `JobError('TRANSIENT')` kèm sanitized log (che `Bearer`) cho `app/network-error` và `auth/internal-error`.
  - `processNextJob` chuyển job sang `queued` với `attempts: 1`, `error.code === 'TRANSIENT'` và `runAfter + 60s` khi Auth gặp sự cố mạng thay vì lỗi vĩnh viễn `FORBIDDEN`.

---

## 4. Vấn đề / Chặn còn lại (ngoài phạm vi tự động)
1. **Git commit/push (`M-13`) & Production Deploy:** Theo ràng buộc không commit/push/deploy, cần Owner kiểm tra secret hook (`SEC-15`), commit, push lên GitHub và chạy `firebase deploy --only firestore:rules,firestore:indexes,hosting`.
2. **Kiểm chứng thiết bị iPhone Safari (`M-15` / `S1`):** Cần đo thực tế trên iPhone (nghe nền 60 phút, khóa màn hình, chuyển app) sau khi deploy.
3. **Adapter Live HTML (`F-3` / `M-12`):** Hai adapter `faloo` và `bientruyen` cần kiểm chứng thêm bằng `test-adapter` trên chương thật; `faloo` / `bientruyen` / `geihaykogei.com` (`O-1`) đã cấu hình phần tài liệu hướng dẫn, chờ Owner mua tên miền `geihaykogei.com` khi triển khai custom domain.
4. **Giới hạn mock ở Auth test:** Suite worker mock `firebase-admin/auth` `getUser(uid)` do chạy trên `--only firestore` Emulator (không bật Auth Emulator).

---

## 5. Trạng thái cuối cùng
- **PASS WITH ISSUES** — Cả **F-1** (P0) và **F-2** (P1), cùng toàn bộ **N-1..N-6**, đều đã được sửa, kiểm chứng hoàn tất trên local + Firestore Emulator với 0 lỗi ở tất cả 128 tests (`7 + 17 + 40 + 57 + 7`) và build production đạt chuẩn. Các hạng mục còn lại hoàn toàn nằm ở bước vận hành/thiết bị thật của Owner (commit/deploy, kiểm tra iPhone thật, mua domain `O-1`).
