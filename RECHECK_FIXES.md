# RECHECK_FIXES

**Ngày hoàn thành:** 2026-11-28  
**Trạng thái cuối cùng:** **PASS WITH ISSUES**

Tài liệu này ghi nhận kết quả xác minh và sửa toàn bộ 6 phát hiện mới trong [CLAUDE_CODE_RECHECK.md](file:///d:/Projects/NovelVerse/CLAUDE_CODE_RECHECK.md) (`N-1` đến `N-6`), các tệp đã chỉnh sửa, kết quả kiểm tra thực tế trên local và Firebase Emulator, cùng các hạng mục môi trường/phần cứng còn chờ Owner thực hiện.

---

## 1. Xác minh từng phát hiện từ `CLAUDE_CODE_RECHECK.md`

| Mã | Mức độ | Kết quả xác minh | Căn cứ trong mã nguồn | Trạng thái |
|---|---|---|---|---|
| **N-1** | Critical | **CONFIRMED** | `StudioChapterSchema.pendingRewrite` và `ViolationSchema.pendingCanonPatch` chỉ dùng `.optional()`, trong khi `apps/web/src/data/studio.ts` ghi `null` khi duyệt/hủy canon patch, bỏ qua violation, hoặc chấp nhận/hủy rewrite. | Đã sửa & có regression test |
| **N-2** | Major (Security) | **CONFIRMED** | `apps/worker/src/data/members.ts` đọc `profiles/{uid}.email` trong khi `firebase/firestore.rules` cho phép `profiles/{uid}` ghi tự do bởi chính user (`self(uid)`), giúp Reader tự sửa `email` trên profile để vượt `prefetchReader` và quota TTS. | Đã sửa cả worker + rules + test |
| **N-3** | Major | **CONFIRMED** | Sau khi `reopenResolvedNeedsReviewArc` đổi arc về `'approved'`, job `studio_write_arc` vẫn nằm ở `'needs_input'`; `ArcBoard.writeArc` chỉ gọi `resumeJob` khi `arc.status === 'needs_review'`, dẫn tới `enqueue()` trả `'exists'` mà không xếp hàng lại job. | Đã sửa & có unit/UI test |
| **N-4** | Minor | **CONFIRMED** | `apps/worker/src/jobs/tts.ts` kiểm tra `job.attempts === 0` khi trừ quota Reader; nếu lần chạy đầu lỗi trước bước trừ quota (tải Drive hoặc không có provider khỏe), các lần retry sẽ bỏ qua trừ quota; và `quotaCharged` chưa được checkpoint ngay lập tức. | Đã sửa & có integration test |
| **N-5** | Minor | **CONFIRMED** | `apps/worker/src/tts/synthesize.ts` chỉ lưu danh sách `doneChunks` mà không lưu `providerId`; khi retry đổi sang provider khác (vd GPU -> CPU), các WAV cũ không bị loại bỏ, gây trộn giọng trong cùng chương. | Đã sửa & có unit test |
| **N-6** | Minor (Potential Race) | **CONFIRMED** | `unlockPlaybackGesture()` gán `audioEl.src = SILENT_WAV_DATA_URI` và gọi `play()`, có thể phát sự kiện `ended` (kể cả đến trễ sau khi `loadAndPlay` đổi `src`), kích hoạt `handleEnded()` cuộn chương ngoài ý muốn. | Đã sửa & có unit test |

---

## 2. Chi tiết bản sửa & Tệp bị ảnh hưởng

### Priority 1 — Critical & Security
- **N-1: Sửa schema `null` và xóa trường sạch bằng `deleteField()`**
  - [packages/shared/src/schemas/studio.ts](file:///d:/Projects/NovelVerse/packages/shared/src/schemas/studio.ts): đổi `StudioChapterSchema.pendingRewrite` và `ViolationSchema.pendingCanonPatch` sang `.nullish()` để parse an toàn cả dữ liệu thiếu trường lẫn dữ liệu đã có giá trị `null`.
  - [apps/web/src/data/studio.ts](file:///d:/Projects/NovelVerse/apps/web/src/data/studio.ts): thay `null` bằng `deleteField()` của `firebase/firestore` trong `acceptPendingRewrite`, `cancelPendingRewrite`, `approvePendingCanonPatch`, `rejectPendingCanonPatch` và `dismissViolation`.
  - Tests:
    - [packages/shared/src/schemas/schemas.test.ts](file:///d:/Projects/NovelVerse/packages/shared/src/schemas/schemas.test.ts): kiểm thử `StudioChapterSchema` và `ViolationSchema` với thiếu trường, `null`, và object hợp lệ.
    - [apps/web/src/data/studio.test.ts](file:///d:/Projects/NovelVerse/apps/web/src/data/studio.test.ts): kiểm thử vòng đời `approvePendingCanonPatch` -> `rejectPendingCanonPatch` -> `dismissViolation` -> `acceptPendingRewrite` -> `cancelPendingRewrite`, xác nhận không ghi `null`, `reopenResolvedNeedsReviewArc` hoạt động và reload chương/vi phạm không lỗi.

- **N-2: Chặn leo thang đặc quyền Owner qua `profiles/{uid}.email`**
  - [apps/worker/src/data/members.ts](file:///d:/Projects/NovelVerse/apps/worker/src/data/members.ts): bỏ hoàn toàn đọc `profiles/{uid}.email` và fallback `members.where('uid', ...)`; `isOwnerUid(uid)` truy vấn trực tiếp Firebase Admin Auth `getAuth(getAdminApp()).getUser(uid)`, yêu cầu `emailVerified === true`, `disabled === false`, `email` hợp lệ rồi đối chiếu `members/{email}`.
  - [firebase/firestore.rules](file:///d:/Projects/NovelVerse/firebase/firestore.rules): siết `match /profiles/{uid}` — `allow create` bắt buộc `uid == request.auth.uid` và `email.lower() == request.auth.token.email.lower()`; `allow update` cấm sửa `uid` hoặc `email` sai lệch với token / bản ghi gốc.
  - [docs/SECURITY_REQUIREMENTS.md](file:///d:/Projects/NovelVerse/docs/SECURITY_REQUIREMENTS.md): cập nhật §12 ghi rõ cơ chế `getUser(uid)` và khóa `profiles.email`/`.uid`.
  - Tests:
    - [firebase/tests/rules.test.ts](file:///d:/Projects/NovelVerse/firebase/tests/rules.test.ts): xác nhận Reader cập nhật `lastSeenAt` hợp lệ nhưng bị chặn nếu ghi `email: OWNER_EMAIL` hoặc `uid: 'owner-uid'`.
    - [apps/worker/src/runner/queue.test.ts](file:///d:/Projects/NovelVerse/apps/worker/src/runner/queue.test.ts) & [apps/worker/src/jobs/tts.test.ts](file:///d:/Projects/NovelVerse/apps/worker/src/jobs/tts.test.ts): mock `firebase-admin/auth` `getUser(uid)` và thêm test chứng minh ngay cả khi `profiles/reader-uid` chứa email Owner giả mạo, `isOwnerUid('reader-uid')` vẫn là `false`, tài khoản chưa verify hoặc bị khóa trả `false`, và Reader vẫn bị chặn bởi `prefetchReader` và `QUOTA_READER_TTS`.

### Priority 2 — Functional Reliability
- **N-3: Tiếp tục job viết Arc đang chờ (`needs_input` / `paused_quota`)**
  - [apps/web/src/data/jobs.ts](file:///d:/Projects/NovelVerse/apps/web/src/data/jobs.ts): bổ sung `decideResumeOrEnqueueAction` và `enqueueOrResume` dùng transaction xử lý 3 trạng thái: tạo mới nếu chưa có/đã kết thúc (`created`), chuyển lại `queued` nếu đang ở `needs_input` hoặc `paused_quota` (`resumed`), giữ nguyên nếu đang `queued`/`running` (`already_active`).
  - [apps/web/src/features/studio/ArcBoard.tsx](file:///d:/Projects/NovelVerse/apps/web/src/features/studio/ArcBoard.tsx): gọi `enqueueOrResume` trong `writeArc` cho mọi trạng thái hiển thị nút và cập nhật thông báo UI tương ứng.
  - Tests:
    - [apps/web/src/data/jobs.test.ts](file:///d:/Projects/NovelVerse/apps/web/src/data/jobs.test.ts): kiểm thử ma trận chuyển trạng thái của `decideResumeOrEnqueueAction`.
    - [apps/web/src/features/studio/studioUi.test.tsx](file:///d:/Projects/NovelVerse/apps/web/src/features/studio/studioUi.test.tsx): kiểm thử `ArcBoard` với arc trạng thái `approved` khi job đang `needs_input`/`paused_quota` và khi job đang chạy.

- **N-4: Tính quota Reader dựa hoàn toàn vào checkpoint**
  - [apps/worker/src/jobs/tts.ts](file:///d:/Projects/NovelVerse/apps/worker/src/jobs/tts.ts): bỏ điều kiện `job.attempts === 0`, kiểm tra `!owner && !ckpt.quotaCharged`, gọi `ctx.checkpoint({ ...ckpt, quotaCharged: true })` ngay sau khi `consumeReaderTtsQuota` thành công, và giữ nguyên `quotaCharged` trong các checkpoint tổng hợp chunk sau đó.
  - Tests: [apps/worker/src/jobs/tts.test.ts](file:///d:/Projects/NovelVerse/apps/worker/src/jobs/tts.test.ts) xác nhận retry (`attempts === 1`) chưa có `quotaCharged` vẫn trừ quota + ghi checkpoint ngay, và retry khi đã có `quotaCharged: true` không trừ quota lần hai.

### Priority 3 — TTS & Playback
- **N-5: Lưu `providerId` trong checkpoint tổng hợp TTS**
  - [apps/worker/src/tts/synthesize.ts](file:///d:/Projects/NovelVerse/apps/worker/src/tts/synthesize.ts): lưu `providerId` qua `onCheckpoint(done, providerId)`, kiểm tra `checkpointProviderId !== activeProvider.id` khi resume để xóa WAV cũ và tổng hợp lại đồng nhất từ đầu, đồng thời dọn WAV cũ nếu chuyển provider giữa chừng.
  - [apps/worker/src/jobs/tts.ts](file:///d:/Projects/NovelVerse/apps/worker/src/jobs/tts.ts): truyền `checkpointProviderId: ckpt.providerId` và lưu `providerId` vào job checkpoint.
  - Tests: [apps/worker/src/tts/synthesize.test.ts](file:///d:/Projects/NovelVerse/apps/worker/src/tts/synthesize.test.ts) xác nhận giữ chunk khi trùng `providerId` và xóa chunk + reset checkpoint khi đổi provider giữa các lần retry.

- **N-6: Bỏ qua sự kiện `ended` từ silent WAV mở khóa iOS**
  - [apps/web/src/features/player/PlayerController.ts](file:///d:/Projects/NovelVerse/apps/web/src/features/player/PlayerController.ts): trích `SILENT_WAV_DATA_URI`, trong `handleEnded()` bỏ qua khi `audioEl.src === SILENT_WAV_DATA_URI` hoặc khi `typeof audioEl.ended === 'boolean' && !audioEl.ended` (sự kiện `ended` tồn đọng từ silent WAV bắn ra sau khi `src` đã đổi sang audio thật).
  - Tests: [apps/web/src/features/player/player.test.tsx](file:///d:/Projects/NovelVerse/apps/web/src/features/player/player.test.tsx) xác nhận `handleEnded()` bỏ qua cả silent WAV lẫn sự kiện trễ với `ended === false`, và chỉ cuộn sang chương kế tiếp khi `ended === true`.

---

## 3. Kết quả kiểm tra thực tế (sau lần sửa cuối cùng)

| Lệnh / Bộ kiểm tra | Môi trường | Kết quả | Chi tiết thực tế |
|---|---|---|---|
| `pnpm -r typecheck` | Local (`shared`, `web`, `worker`) | **PASS** | 0 lỗi TypeScript |
| `pnpm lint` | Local (`eslint .`) | **PASS** | 0 lỗi |
| `pnpm --filter @novelverse/web build` | Vite + PWA production build | **PASS** | 227 modules, 22 precache entries (1203.84 KiB); chunk `index`: 160.50 kB, lớn nhất `vendor-firestore`: 457.76 kB |
| `pnpm check:bundle` | Bundle secret scan | **PASS** | `check:bundle passed.` |
| `pnpm audit --prod --audit-level=high` | Production dependencies | **PASS** | `No known vulnerabilities found` |
| `vitest run eslint.config.test.ts` | Local | **PASS** | 1 file, `7/7` tests passed |
| `pnpm --filter @novelverse/shared test` | Local | **PASS** | 7 files, `17/17` tests passed |
| `pnpm --filter @novelverse/web test` | Local (`jsdom`) | **PASS** | 15 files, `38/38` tests passed (gồm Studio N-1/N-3, Player M-6/M-7/N-6) |
| `pnpm --filter @novelverse/worker test` | **Firestore Emulator** (`firebase emulators:exec`) | **PASS** | 18 files, `51/51` tests passed (gồm N-2, N-4, N-5, TTS, Studio, Queue, Backup) |
| `pnpm test:rules` | **Firestore Emulator** (`firebase emulators:exec`) | **PASS** | 1 file, `7/7` tests passed (gồm khóa `profiles.email`/`uid` N-2) |

---

## 4. Rủi ro & Hạng mục còn lại (ngoài phạm vi phiên tự động)
1. **Chưa commit, push hoặc deploy (`M-13`, Production Firebase):** Theo ràng buộc không commit/push/deploy, các thay đổi `firebase/firestore.rules` và `apps/web` chưa được đưa lên git hay Firebase Hosting thật.
2. **Adapter nguồn truyện thực tế (`M-12`):** Chưa thêm adapter cho `faloo`, `coucdoctruyen`, `bientruyen`, `audiotruyenfull`, `truyendichfull` vì cần URL/HTML mẫu từ Owner (`SEC-71`).
3. **Kiểm chứng thiết bị iPhone Safari (`M-15` / `S1`):** Chế độ nghe nền/khóa màn hình 60 phút và độ trễ khởi tạo trên iOS Safari thực tế cần đo sau khi deploy bản web mới.
4. **Lưu ý kỹ thuật cho worker test:** Các test worker chạy với `firebase-admin/auth` được mock `getUser(uid)` vì suite chạy cùng Firestore Emulator (`--only firestore`, không bật Auth Emulator); trên môi trường thật `isOwnerUid` gọi trực tiếp Firebase Admin Auth `getUser(uid)`.
5. **Nợ kiến trúc dài hạn (`m-8`):** Một số file trong `apps/worker/src/jobs/**` vẫn gọi `getAdminDb()` trực tiếp; chấp nhận giữ nguyên để tránh refactor ngoài phạm vi.

---

## 5. Kết luận nghiệm thu
- **Trạng thái: `PASS WITH ISSUES`** — Toàn bộ lỗi Critical (`N-1`), Security (`N-2`), Functional Reliability (`N-3`, `N-4`) và TTS/Playback (`N-5`, `N-6`) từ `CLAUDE_CODE_RECHECK.md` đã được xác minh, sửa triệt để và kiểm chứng tự động (kể cả trên Firebase Firestore Emulator) không còn lỗi nào. Chỉ còn các hạng mục phụ thuộc thao tác Owner / phần cứng thật (`M-12`, `M-13`, `M-15/S1`, deploy rules & hosting).
