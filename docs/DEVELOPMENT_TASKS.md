# NovelVerse — Kế hoạch triển khai (DEVELOPMENT_TASKS)

> **Dành cho agent thực thi (Antigravity):** làm **từng task một, theo thứ tự**. Trước mỗi task, đọc: task đó, phần *Global Constraints*, và các mục tài liệu mà task tham chiếu. Mỗi task kết thúc bằng: test xanh → `pnpm -r typecheck && pnpm -r lint` xanh → commit. **Không** làm phần việc của task khác. Gặp chỗ tài liệu chưa quyết thì dừng lại và hỏi Owner, không tự bịa.

**Goal:** Xây NovelVerse MVP theo PRD v0.2: thư viện riêng tư, nghe nền trên iPhone, nhập/dịch truyện, AI Writing Studio của Owner, chi phí 0đ.

**Architecture:**
- **Web:** React PWA trên Firebase Hosting, đọc Firestore (Rules làm backend đồng bộ) và Drive (chỉ đọc).
- **Worker:** Node/TS trên laptop, xử lý hàng đợi `jobs` trong Firestore, gọi VieNeu sidecar, Gemini (qua một cổng duy nhất), Drive, web nguồn.
- **Shared:** `packages/shared` chứa mọi kiểu dữ liệu và hàm thuần.

**Tech Stack:**
- Chung: pnpm workspaces, TypeScript strict, zod, Vitest.
- Web: React + Vite + vite-plugin-pwa, Dexie, MiniSearch, marked + DOMPurify, diff-match-patch.
- Worker: firebase-admin, googleapis (Drive), @google/genai, cheerio, pino, ffmpeg (CLI).
- Hạ tầng: Firebase (Auth, Firestore, Hosting, Emulator), @firebase/rules-unit-testing, Python + VieNeu-TTS (sidecar), Ollama.

**Spec:** `docs/PRD.md` (FR/AC), `docs/ARCHITECTURE.md`, `docs/DATABASE_SCHEMA.md`, `docs/API_SPEC.md`, `docs/SECURITY_REQUIREMENTS.md`, `docs/PRODUCT_DECISIONS.md`.

## Global Constraints
- TypeScript `strict: true`, `noUncheckedIndexedAccess: true`. Cấm `any` (chỉ dùng khi có comment giải thích).
- Mọi kiểu dữ liệu Firestore, payload job, đầu ra AI được định nghĩa **một lần** bằng zod trong `packages/shared/src/schemas/`; web và worker import từ đó.
- Chỉ `apps/web/src/data/**` và `apps/worker/src/data/**` được import Firebase. Chỉ `apps/*/src/storage/**` gọi Drive. Chỉ `apps/worker/src/ai/gateway.ts` import `@google/genai`. Áp dụng bằng ESLint `no-restricted-imports` (T0.1).
- Interface chỉ có ở `TtsProvider` và `SourceAdapter`. Không thêm Repository, Service hay Factory.
- Không có API key trong source code. Worker đọc `apps/worker/.env`; web chỉ có biến `VITE_FIREBASE_*`.
- Không hardcode dữ liệu giả trên UI. Dev dùng Firebase Emulator + `pnpm seed`.
- Hàm < 40 dòng, file < 300 dòng. Logic dùng chung đặt ở `shared`, không chép lại.
- UI tiếng Việt. Ngày dùng cho hạn mức và ngân sách tính theo `Asia/Saigon`.
- Không thêm package npm ngoài danh sách Tech Stack khi chưa ghi lý do trong commit message.
- Adapter: tối thiểu 2.500 ms giữa các request cùng web; không gửi cookie, không vượt captcha hay chống bot; chương `locked` không được tải.
- Không có tính năng VIP, thanh toán hay quảng cáo (D-02).

## Review Focus
1. **Mã hóa ký tự từ web nguồn** (GBK/GB18030 ở trang Trung Quốc): text phải ra đúng tiếng Trung, không lỗi font. → Test trong T0.7.
2. **Bộ nhớ trình duyệt iPhone đầy** (IndexedDB `QuotaExceededError`): xóa LRU rồi phát tiếp, không làm hỏng gói đang phát. → Test trong T2.4.
3. **Token Drive hết hạn giữa phiên nghe dài** (> 1 giờ): làm mới token trước khi tải gói kế tiếp, không dừng phát. → Test trong T0.6.
4. **Owner sửa chương Studio trong lúc job viết arc đang chạy:** job không được ghi đè (khóa lạc quan theo `version`). → Test trong T4.5.
5. **Hạn mức ngày qua nửa đêm** (23:59 → 00:01 giờ Saigon): bộ đếm `aiUsageDaily` và hạn mức TTS của Reader bắt đầu lại đúng ngày mới. → Test trong T2.3 và T3.3.

---

# M0 — Nền móng và thử nghiệm

### T0.1: Monorepo và quy ước code
**Files:** Create `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `eslint.config.js`, `.gitignore`, `.env.example`, `apps/web/package.json`, `apps/worker/package.json`, `packages/shared/package.json` (+ `tsconfig.json`, `vitest.config.ts` cho mỗi package)
**Produces:** script gốc `typecheck`, `lint`, `test`, `test:rules`, `seed`, `check:bundle`.
- [ ] Test: `eslint.config.test.ts` lint 3 file fixture, mong đợi lỗi `no-restricted-imports` khi (a) `apps/web/src/features/x.ts` import `firebase/firestore`, (b) `apps/worker/src/jobs/x.ts` import `@google/genai`, (c) `apps/web/src/features/y.ts` import `googleapis`, (d) `apps/worker/src/jobs/y.ts` import `@google/genai` mà không đi qua `ai/gateway.ts` *(AC-08.1)*.
- [ ] Chạy, thấy fail → cấu hình ESLint → chạy, thấy pass.
- [ ] `.gitignore` gồm `.env`, `.secrets/`, `logs/`, `backups/`, `dist/`, `node_modules/`, `.venv/`, `tmp/`.
- [ ] Commit `chore: monorepo scaffold and import boundaries`.

### T0.2: Firebase cấu hình và bộ test rules
**Files:** Create `firebase/firebase.json`, `firebase/firestore.rules` (deny-all), `firebase/firestore.indexes.json` (các index ở DATABASE_SCHEMA §8), `firebase/tests/rules.test.ts`, `firebase/tests/helpers.ts`
**Produces:** `asOwner()`, `asReader(email)`, `asStranger()`, `seedDoc(path, data)` trong `helpers.ts`.
- [ ] Test `denies everything by default`: stranger không đọc được `stories/x`.
- [ ] `firebase.json`:
  - header CSP, `X-Robots-Tag`, `Referrer-Policy`, `X-Content-Type-Options` (copy nguyên văn SEC-21, SEC-22);
  - rewrite SPA về `/index.html`;
  - cấu hình emulator.
- [ ] `pnpm test:rules` xanh → commit.

### T0.3: Shared — ID, văn bản, job
**Files:** Create `packages/shared/src/ids.ts`, `text.ts`, `jobs.ts`, `time.ts`, `index.ts`; tests `*.test.ts`
**Produces:**
```ts
jobId(type: JobType, parts: (string | number)[]): string           // "tts:abc:12:vp1"
audioKey(i: { textHash: string; providerId: string; modelVersion: string; voiceId: string }): Promise<string>  // sha256 hex, gồm AUDIO_FORMAT_VERSION = "mp3-cbr64-mono-24k-v1"
sha256Hex(s: string): Promise<string>
slugify(s: string): string                                          // bỏ dấu tiếng Việt
normalizeText(s: string): string                                    // bỏ ký tự điều khiển/zero-width/bidi, chuẩn hóa xuống dòng (SEC-40)
splitSentences(s: string, maxChars: number): string[]               // không cắt giữa từ
splitTxtChapters(s: string, pattern?: RegExp): { title: string; text: string }[]
saigonDate(d: Date): string                                         // "YYYY-MM-DD" theo Asia/Saigon
JobType, JobStatus, ErrorCode, PayloadSchemas (zod theo API_SPEC §3.3), RETRY_BACKOFF_MIN = [1, 5, 30], isPermanent(code): boolean
```
- [ ] Các test:
  - `audioKey` ổn định (cùng input → cùng output) và đổi khi `voiceId` đổi;
  - `normalizeText` bỏ ký tự U+200B (zero-width space) và U+202E (bidi override);
  - `splitSentences(…, 300)` cho mọi phần ≤ 300 ký tự;
  - `splitTxtChapters` tách đúng 3 chương từ fixture có dòng "Chương 1: …";
  - `saigonDate(new Date("2026-11-27T17:01:00Z")) === "2026-11-28"`;
  - `PayloadSchemas.tts` từ chối thiếu `chapterNo`.
- [ ] Commit.

### T0.4: Thử nghiệm S1 — nghe nền iOS (bỏ đi sau khi xong)
**Files:** Create `spikes/s1-ios-audio/index.html`, `bundle.js` (ngoài workspace, không build vào app)
- [ ] Trang tải 3 MP3 mẫu (CBR 64 kbps, không ID3), ghép thành một Blob, phát bằng một `<audio>`, có Media Session (next/prev nhảy theo ranh giới) và hiện chương theo `timeupdate`.
- [ ] Deploy lên Hosting kênh preview (`firebase hosting:channel:deploy s1`).
- [ ] Owner thử trên iPhone ở **(a) tab Safari** và **(b) app ở màn hình chính**: khóa màn hình 60 phút; ghi lại có qua ranh giới chương không, next/prev có hoạt động không.
- [ ] Ghi kết quả vào PRODUCT_DECISIONS D-22 ("Kết quả S1: …"). Xóa `spikes/s1-ios-audio/` → commit.

### T0.5: TTS sidecar và thử nghiệm S2
**Files:** Create `apps/worker/tts-sidecar/server.py`, `requirements.txt`, `MODEL_VERSIONS.md`, `apps/worker/scripts/start-sidecar.cmd`
**Produces:** HTTP API theo API_SPEC §4.1, lắng nghe `127.0.0.1:8765`.
- [ ] `server.py`:
  - nạp VieNeu 0.5B (GPU) khi có CUDA; nạp GGUF (CPU) khi được yêu cầu lần đầu;
  - `/health` trả đúng cấu trúc; `/synthesize` trả WAV 24 kHz mono; text > 500 ký tự → 400.
- [ ] Kiểm thủ công bằng `curl` cả 3 trường hợp.
- [ ] Ghi phiên bản model và hash vào `MODEL_VERSIONS.md` (SEC-82).
- [ ] Commit. (Lệnh `bench-tts` nằm ở T2.1.)

### T0.6: Web đọc Drive (S3)
**Files:** Create `apps/web/src/storage/drive.ts`, `apps/web/src/storage/drive.test.ts`
**Produces:** `getAccessToken(): Promise<string>`, `downloadText(id: string): Promise<string>`, `downloadBlob(id: string, mime: string): Promise<Blob>`, lớp lỗi `DriveError { code: "NOT_SHARED" | "NETWORK" }`.
- [ ] Các test (fetch thay bằng hàm giả qua tham số `fetchImpl`):
  - 401 → lấy token mới, gọi lại đúng 1 lần;
  - 403 → `NOT_SHARED`;
  - **không** gửi header `Range`;
  - token sắp hết hạn (< 5 phút) được làm mới trước khi gọi *(Review Focus 3)*.
- [ ] S3 thủ công: tài khoản thứ hai (được chia sẻ Viewer) tải được 1 file MP3 trên iPhone Safari. Ghi kết quả vào PRODUCT_DECISIONS D-10.
- [ ] Commit.

### T0.7: Khung adapter, politeFetch và adapter đầu tiên (S4)
**Files:** Create `apps/worker/src/sources/adapter.ts`, `politeFetch.ts`, `clean.ts`, `registry.ts`, `sites/<site1>.ts`, `tests/fixtures/<site1>/{story,toc,chapter}.html`, tests
**Produces:**
- interface `SourceAdapter` (API_SPEC §4.3);
- `politeFetch(site: string, url: string, opts?: { now?: () => number; sleep?: (ms: number) => Promise<void> }): Promise<string>`;
- `cleanChapterHtml(html: string): string`;
- `adapterFor(url: string): SourceAdapter | null`.

`<site1>` = web Owner dùng nhiều nhất (hỏi Owner trước khi làm).
- [ ] Các test:
  - hai request cùng web cách nhau ≥ 2.500 ms (đồng hồ giả) *(AC-06.3)*;
  - 403 hoặc HTML có dấu hiệu captcha → ném `SOURCE_BLOCKED`;
  - fixture GBK giải mã đúng *(Review Focus 1)*;
  - `listChapters` đánh dấu `locked` đúng theo fixture;
  - `cleanChapterHtml` bỏ `<script>` và dòng quảng cáo chèn.
- [ ] Lệnh `cli test-adapter <site> --live <url>` (tạm chạy trực tiếp bằng `tsx`), nhập thử 100 chương thật mà không ghi vào đâu. Ghi kết quả S4.
- [ ] Commit.

# M1 — Thư viện và đọc

### T1.1: Schema thư viện và buildCatalog
**Files:** Create `packages/shared/src/schemas/{member,profile,story,chapter,asset,progress,shelf,catalog,settings}.ts`, `packages/shared/src/catalog.ts`, tests
**Produces:** zod `MemberSchema`, `ProfileSchema`, `StorySchema`, `ChapterSchema`, `AssetSchema`, `AudioAssetSchema`, `ProgressSchema`, `ShelfSchema`, `CatalogSchema`, `SettingsAppSchema`, `SettingsTtsSchema`, `SettingsAiSchema` + kiểu suy ra; `buildCatalog(stories: Story[], scope: "shared" | "private"): Catalog[]` (tách phần khi > 900 KB JSON).
- [ ] Các test:
  - `buildCatalog(…, "shared")` không chứa truyện `private` *(AC-02.3)*;
  - 3.000 truyện → ≥ 2 phần, mỗi phần ≤ 900 KB;
  - `StorySchema` từ chối `visibility: "vip"`.
- [ ] Commit.

### T1.2: Firestore rules — danh tính và thư viện
**Files:** Modify `firebase/firestore.rules`, `firebase/tests/rules.test.ts`
- [ ] Viết test cho **từng dòng** của API_SPEC §1, trừ phần studio, skills và jobs (làm ở T1.4 và T4.1). Tối thiểu:
  - stranger bị từ chối *(AC-01.1)*;
  - reader không đọc được truyện private, chương của truyện private, asset `folder=private`;
  - reader không sửa được `members/*` *(AC-01.4)*;
  - reader đọc/ghi được `progress/{uid}_x` của mình, không đọc được của người khác;
  - member `revoked` bị từ chối.
- [ ] Hiện thực rules theo SECURITY §2 → xanh → commit.

### T1.3: Khung web, đăng nhập, phân quyền
**Files:** Create `apps/web/src/main.tsx`, `app/router.tsx`, `app/guards.tsx`, `app/layout.tsx`, `data/firebase.ts`, `data/auth.ts`, `data/members.ts`, `features/auth/{LoginPage,NotInvitedPage}.tsx`, tests
**Produces:** `signIn()`, `signOut()`, `watchSession(cb: (s: Session | null) => void): Unsubscribe` với `Session = { uid; email; role: "owner" | "reader" }`; `<RequireRole role="owner">`.
- [ ] Các test (React Testing Library + emulator):
  - email không có trong members → hiện `NotInvitedPage` và đăng xuất;
  - reader không render được route `/owner/*`.
- [ ] Trang đăng nhập hiện gợi ý "Nghe trong tab Safari" khi user agent là iOS (F1.4).
- [ ] Commit.

### T1.4: Lõi worker — queue, heartbeat, log, CLI
**Files:** Create `apps/worker/src/{cli.ts,log.ts}`, `data/firestore.ts`, `data/jobs.ts`, `data/workers.ts`, `runner/{queue.ts,handlers.ts,heartbeat.ts,gpuLock.ts}`, `scripts/start-worker.cmd`, tests; modify `firebase/firestore.rules` (khối `jobs`)
**Produces:**
```ts
type Handler<T extends JobType> = (job: Job<T>, ctx: JobContext) => Promise<HandlerResult>;
type HandlerResult = { status: "done"; result?: unknown } | { status: "needs_input"; question: string } | { status: "paused_quota" };
interface JobContext { log: Logger; progress(done: number, total: number, note?: string): Promise<void>;
                       checkpoint<C>(c: C): Promise<void>; isCancelled(): Promise<boolean>; signal: AbortSignal }
class JobError extends Error { constructor(code: ErrorCode, message: string) }
registerHandler<T extends JobType>(type: T, h: Handler<T>): void
runWorker(opts: { only?: JobType[]; noGpu?: boolean }): Promise<void>
withGpu<T>(fn: () => Promise<T>): Promise<T>
```
- [ ] Các test (Firestore emulator):
  - claim lấy job `priority` thấp nhất trước;
  - hai worker claim cùng lúc → chỉ một bên thắng;
  - `runAfter` ở tương lai thì bỏ qua;
  - lỗi `TRANSIENT` → `queued`, `attempts = 1`, `runAfter ≈ now + 1 phút`;
  - lỗi vĩnh viễn → `failed` ngay;
  - job hết lease → về `queued`;
  - `isCancelled()` trả true sau khi Owner đổi status;
  - payload sai zod → `failed: INVALID_PAYLOAD`;
  - mọi dòng log của handler có `jobId` *(AC-11.5)*.
- [ ] Heartbeat ghi `workers/{id}` mỗi 60 giây (`lastSeenAt`, `version`, `gpuOk`, `charging`, `queueDepth`).
- [ ] Rules `jobs` theo SECURITY §2 + test:
  - reader tạo job `tts` với ID sai bị từ chối;
  - reader tạo job `import` bị từ chối;
  - reader không đọc được job của người khác.
- [ ] Commit.

### T1.5: Drive phía worker, mời và thu hồi
**Files:** Create `apps/worker/src/storage/drive.ts`, `jobs/library.ts` (phần share/unshare), `data/members.ts`, `apps/web/src/features/owner/MembersPage.tsx`, `apps/web/src/data/jobs.ts`, tests
**Produces:**
- `uploadFile(folder: DriveFolder, name: string, body: Buffer, mime: string): Promise<{ fileId: string; bytes: number; sha256: string }>`
- `moveFile(fileId, to: DriveFolder)`, `trashFile(fileId)`, `shareFolder(email)`, `unshareFolder(email)`, `listPermissions()`, `downloadFile(fileId): Promise<Buffer>`, `storageQuota()`
- web: `enqueue(type, payload, opts?)`, `watchJobs(filter, cb)`, `cancelJob`, `resumeJob`, `retryJob`
- CLI `auth-drive`, `init-drive`, `invite`.
- [ ] Các test:
  - `share_library` gọi `shareFolder` với `role: "reader"`, `type: "user"`, **không** dùng `anyone` (SEC-30);
  - xong job thì `members.driveShared = true`;
  - `enqueue` trả `"exists"` khi job có ID xác định đã tồn tại.
- [ ] Trang Thành viên: mời, thu hồi, cảnh báo khi `driveShared` chưa đúng trạng thái *(AC-01.2, AC-01.3)*.
- [ ] Commit.

### T1.6: Nhập txt/epub từ hộp thư đến
**Files:** Create `apps/worker/src/jobs/upload.ts` (`list_inbox`, `upload_import`), `apps/worker/src/data/stories.ts`, `apps/web/src/features/owner/InboxImportPage.tsx`, tests
**Produces:**
- `createStoryWithChapters(input: NewStory, chapters: { title: string; text: string }[]): Promise<string>`: ghi file lên Drive, tạo `assets`, `chapters`, đếm, dựng lại catalog trong cùng luồng.
- epub đọc bằng `jszip` + OPF/spine (thêm `jszip` vào worker).
- [ ] Các test:
  - txt 5 MB tách đúng chương *(AC-06.6)*;
  - epub fixture 3 chương → 3 chương đúng thứ tự spine;
  - truyện mới có `visibility = "private"`;
  - `catalog/private` có truyện, `catalog/shared` không có.
- [ ] Commit.

### T1.7: Thư viện và trang truyện
**Files:** Create `apps/web/src/data/{catalog,stories}.ts`, `storage/cache.ts` (Dexie), `features/library/{LibraryPage,StoryPage,useSearch}.tsx`, tests
**Produces:**
- `getCatalog(scope)`, `getStory(id)`, `listChapters(id, {from, size})`, `getAsset(id)`;
- `cache.ts`: `getText(assetId)`, `putText`, `getAudio`, `putAudio(assetId, blob, pinned?: boolean)`, `evictAudioLru(maxBytes)`.
- [ ] Các test:
  - lần mở thứ hai với cùng `version` → 0 lượt đọc Firestore *(AC-02.1)*;
  - tìm kiếm trên 1.000 truyện ≤ 100 ms (benchmark Vitest) *(AC-02.2)*;
  - lọc tag AND/OR cho kết quả đúng.
- [ ] Commit.

### T1.8: Trình đọc, tiến độ, tủ truyện, xóa dữ liệu của tôi
**Files:** Create `apps/web/src/data/progress.ts`, `features/reader/{ReaderPage,ReaderSettings}.tsx`, `features/library/ShelfPage.tsx`, `features/profile/ProfilePage.tsx`, tests
**Produces:** `getProgress(storyId)`, `saveProgress(p)`, `listShelf()`, `setShelf(storyId, s)`, `deleteMyData()`.
- [ ] Các test:
  - nội dung chương `<script>alert(1)</script>` hiển thị đúng như text *(AC-03.3)*;
  - tiến độ lưu với debounce 5 giây và khi rời trang;
  - mở từ "máy khác" (xóa cache) → cuộn tới đúng tỉ lệ ±5% *(AC-03.2)*;
  - `deleteMyData` xóa `profiles/{uid}`, `shelf`, `progress` của mình (SEC-61);
  - đo thủ công trên iPhone: chương có cache hiển thị ≤ 1 giây; không cache, 4G ≤ 4 giây *(AC-03.1)*.
- [ ] Commit.

### T1.9: Bảng việc và trạng thái laptop
**Files:** Create `apps/web/src/features/owner/{JobsPage,WorkerBadge}.tsx`, `apps/web/src/data/workers.ts`, tests
- [ ] Các test:
  - `lastSeenAt` cũ hơn 3 phút → badge "Laptop offline" *(AC-11.1)*;
  - job failed hiện `code`, `message`, `attempts`; bấm "Chạy lại" → `queued`, `attempts = 0` *(AC-11.2)*.
- [ ] Commit. **Demo M1.**

# M2 — Audio

### T2.1: TtsProvider và VieNeuProvider
**Files:** Create `apps/worker/src/tts/{provider.ts,vieneu.ts,charging.ts}`, CLI `bench-tts`, tests
**Produces:** interface `TtsProvider` (ARCHITECTURE §5.1); `class VieNeuProvider implements TtsProvider { constructor(mode: "gpu" | "cpu", baseUrl = "http://127.0.0.1:8765") }`; `isCharging(): Promise<boolean>`; `providersFromSettings(s: SettingsTts): TtsProvider[]` (bỏ `vieneu-gpu` khi `gpuOnlyWhenCharging` và không sạc).
- [ ] Các test (server HTTP cục bộ trong test):
  - `health()` → `ok:false` khi sidecar 503;
  - `synthesize` timeout 60 giây → ném `TRANSIENT`;
  - `providersFromSettings` bỏ GPU khi không sạc.
- [ ] `bench-tts` đo thời lượng audio / thời gian chạy và in nhiệt độ GPU (`nvidia-smi`). Ghi kết quả S2 vào PRODUCT_DECISIONS O-2.
- [ ] Commit.

### T2.2: Tổng hợp theo đoạn, thử lại, chuyển dự phòng, mã hóa
**Files:** Create `apps/worker/src/tts/{synthesize.ts,encode.ts}`, tests
**Produces:**
```ts
synthesizeChapter(i: { text: string; voiceId: string; providers: TtsProvider[]; tmpDir: string;
                       done: number[]; onCheckpoint(done: number[]): Promise<void>; signal: AbortSignal })
  : Promise<{ wavPaths: string[]; providerId: string; modelVersion: string }>
encodeMp3(wavPaths: string[], outPath: string): Promise<{ durationSec: number; bytes: number }>  // CBR 64k, mono, 24k, không ID3, loudnorm -16
```
- [ ] Các test (provider giả):
  - một đoạn lỗi 2 lần rồi thành công → kết quả đủ đoạn;
  - provider 1 lỗi liên tục → chuyển sang provider 2, `providerId = "vieneu-cpu"` *(AC-05.3)*;
  - `done = [0..4]` → chỉ tổng hợp từ đoạn 5 *(AC-05.4)*;
  - `encodeMp3` ra file không có tag ID3 (byte đầu không phải `ID3`), thời lượng ±0,1 giây so với tổng WAV.
- [ ] Commit.

### T2.3: Job tts, cache theo nội dung, hạn mức Reader
**Files:** Create `apps/worker/src/jobs/tts.ts`, `apps/worker/src/data/audio.ts`, tests
- [ ] Handler `tts` theo ARCHITECTURE §5.2 và `tts_range`. Kiểm tra quyền Reader (API_SPEC §3.3).
- [ ] Các test:
  - hai chương text giống nhau → 1 lần upload, cùng `audioKey` *(AC-05.1)*;
  - text đổi → `audio.status = "stale"` và tài liệu job `tts:{storyId}:{no}:*` cũ bị xóa, để Reader tạo lại được *(AC-05.2)*;
  - Reader tạo job thứ 31 trong ngày → `QUOTA_READER_TTS` *(AC-05.6)*;
  - job lúc 23:59 và 00:01 giờ Saigon được tính vào hai ngày khác nhau *(Review Focus 5)*;
  - chương ngoài cửa sổ `prefetchReader` → `FORBIDDEN`;
  - `audioReadyCount` tăng đúng.
- [ ] Commit.

### T2.4: Trình phát và gói phiên nghe
**Files:** Create `apps/web/src/features/player/{bundle.ts,PlayerController.ts,mediaSession.ts,PlayerBar.tsx,sleepTimer.ts}`, tests
**Produces:** `buildBundle(parts: {chapterNo, blob, durationSec}[]): { blob: Blob; parts: BundlePart[] }`, `chapterAt(parts, t): BundlePart`; `PlayerController` có `play(storyId, chapterNo, atSec?)`, `next()`, `prev()`, `setRate(r)`, `setSleep(min | "chapter")`.
- [ ] Các test:
  - `chapterAt` ở biên (t = 0, t = start của phần 2, t = tổng) cho đúng phần;
  - `next()` nhảy tới `startSec` của phần kế tiếp *(AC-04.3)*;
  - gói dừng ở chương đầu tiên chưa có audio, và Media Session hiện "Chưa có audio – chương X" *(AC-04.4)*;
  - lưu tiến độ mỗi 30 giây và khi qua ranh giới;
  - `putAudio` ném `QuotaExceededError` → xóa LRU, giữ các asset đã `pinned` của gói hiện tại, phát tiếp *(AC-04.5, Review Focus 2)*.
- [ ] Commit.

### T2.5: Tạo trước và giọng trình duyệt dự phòng
**Files:** Create `apps/web/src/features/player/{prefetch.ts,webSpeech.ts}`, tests
**Produces:** `planPrefetch(i: { chapters: ChapterMeta[]; from: number; n: number; voiceProfileId: string }): { id: string; payload: TtsPayload; priority: number }[]`.
- [ ] Các test:
  - N = 10, chương k+3 đã `ready` → 9 job, priority = khoảng cách *(AC-05.5)*;
  - chương `locked` hoặc `raw_only` bị bỏ qua;
  - gọi lại lần hai → `enqueue` trả `exists`, không tạo trùng.
- [ ] Nút "Nghe bằng giọng máy" chỉ hiện khi chương chưa có audio, kèm cảnh báo không phát nền.
- [ ] Commit.

### T2.6: Nghiệm thu nghe nền trên iPhone
- [ ] Nhập 1 truyện thật (T1.6 hoặc T3.1), tạo audio 10 chương, Owner nghe ở tab Safari với màn hình khóa 60 phút *(AC-04.1)*. Kiểm AC-04.2 khi mở lại.
- [ ] Ghi kết quả vào PRODUCT_DECISIONS D-22. **Demo M2.**

# M3 — Nhập truyện, dịch, cổng AI

### T3.1: Job import và check_update
**Files:** Create `apps/worker/src/jobs/import.ts`, `apps/web/src/features/owner/ImportPage.tsx`, tests
- [ ] Handler `import`:
  - `adapterFor` → không có thì `UNSUPPORTED_SITE`;
  - kiểm tra trùng bằng `slugify(title) + slugify(author)` → `needs_input` có `result.question` *(AC-06.4)*;
  - lấy chương theo checkpoint;
  - truyện tiếng Trung lưu text vào `private/raw` với `state = "raw_only"`.
- [ ] Handler `check_update` chỉ lấy `no > lastSeenChapter` *(AC-06.5)*.
- [ ] Các test (adapter giả):
  - chương `locked` không gọi `fetchChapter` *(AC-06.1)*;
  - `SOURCE_BLOCKED` → `failed`, không thử lại *(AC-06.2)*;
  - checkpoint chạy tiếp từ chương 51.
- [ ] Commit.

### T3.2: Adapter thứ 2 và thứ 3
**Files:** Create `apps/worker/src/sources/sites/<site2>.ts`, `<site3>.ts` + fixtures + tests (Owner chọn web)
- [ ] Bộ test giống T0.7 cho mỗi adapter → commit.

### T3.3: Cổng AI, ngân sách, chi phí, trang cài đặt
**Files:** Create `apps/worker/src/ai/{gateway.ts,budget.ts,rateLimit.ts}`, `apps/worker/src/data/ai.ts`, `packages/shared/src/schemas/ai.ts`, `apps/web/src/features/owner/{SettingsPage,UsageWidget}.tsx`, `apps/web/src/data/{settings,usage}.ts`, tests
**Produces:** `generate<T>(req: AiRequest<T>, deps?: { client?: GeminiCallFn; now?: () => Date }): Promise<{ data: T; usage: AiUsage }>`; `type GeminiCallFn = (model: string, body: GenerateBody) => Promise<GenerateResponse>` (mặc định là SDK thật); `QuotaError`; `AiFeature`.
- [ ] Các test (`client` giả truyền qua `deps`):
  - ngân sách còn 1.000, ước tính 5.000 → không gọi client, ném `QuotaError` *(AC-08.2)*;
  - gọi thành công → tạo đúng 1 `aiCalls` và `aiUsageDaily/{saigonDate}` tăng đúng `usageMetadata` *(AC-08.3)*;
  - JSON sai schema 3 lần → `MODEL_OUTPUT_INVALID`, không có ghi dữ liệu nào ngoài `aiCalls` *(AC-08.4)*;
  - 429 lặp lại → chuyển sang model kế tiếp trong `settings/ai.models[feature]`;
  - chi phí = token × `priceTable`;
  - nửa đêm Saigon sang tài liệu ngày mới *(Review Focus 5)*.
- [ ] Script `check:bundle` (T0.1): grep `dist/` tìm `AIza`, trừ giá trị `VITE_FIREBASE_API_KEY` *(AC-08.5)*.
- [ ] Trang Cài đặt sửa `settings/tts` và `settings/ai`, kiểm tra bằng zod trước khi ghi. Hiện cảnh báo free tier (SEC-60).
- [ ] Commit.

### T3.4: Dịch và bảng thuật ngữ
**Files:** Create `apps/worker/src/jobs/translate.ts`, `apps/worker/src/ai/{ollama.ts,prompts/translate.ts}`, `apps/web/src/features/owner/{TranslatePanel,GlossaryPage}.tsx`, tests
- [ ] Handler:
  - chỉ dịch chương `raw_only` (hoặc tất cả nếu `retranslate`) *(AC-07.3)*;
  - nạp thuật ngữ `approved`; thuật ngữ mới → `suggested`;
  - `QuotaError` → `paused_quota`; `resumeJob(id, {engine: "ollama"})` → chạy tiếp từ checkpoint *(AC-07.2)*.
- [ ] Các test:
  - prompt chứa mọi thuật ngữ đã duyệt;
  - kiểm tra sau dịch: mọi `source` đã duyệt có xuất hiện trong bản gốc thì `target` xuất hiện trong bản dịch, nếu không thì cảnh báo trong log *(AC-07.1)*.
- [ ] Panel hiển thị ước tính token so với ngân sách còn lại.
- [ ] Commit.

### T3.5: Quản lý truyện — tag, metadata, chế độ hiển thị, xóa
**Files:** Create `apps/worker/src/jobs/library.ts` (bổ sung `suggest_tags`, `set_visibility`, `delete_story`, `rebuild_catalog`), `apps/web/src/features/owner/StoryAdminPage.tsx`, tests
- [ ] Các test:
  - `set_visibility` → gọi `moveFile` cho mọi asset, cập nhật `assets.folder`, catalog;
  - truyện `derived` → `shared` mà không có `confirmDerived` → `FORBIDDEN` *(AC-09.9 phía thư viện)*;
  - `delete_story` → file vào thùng rác, xóa tài liệu, ghi `auditLog` (SEC-75);
  - `updateStoryMeta` (web) dựng lại catalog bằng `buildCatalog`.
- [ ] Commit. **Demo M3.**

# M4 — AI Writing Studio

### T4.1: Schema Studio, rules, bộ kỹ năng
**Files:** Create `packages/shared/src/schemas/studio.ts`, `apps/web/src/data/studio.ts`, `apps/web/src/features/studio/SkillsPage.tsx`; modify rules + tests
- [ ] Test rules: reader bị từ chối đọc/ghi mọi đường dẫn `studioProjects/**` và `skills/*` *(AC-09.1)*.
- [ ] Kỹ năng: chỉ nhận `.md`/`.txt` ≤ 50 KB, hiển thị text thuần, `estTokens = ceil(chars / 3)` (SEC-43).
- [ ] Commit.

### T4.2: Dự án, nghiên cứu, gợi ý thiết lập, trình soạn thiết lập
**Files:** Create `apps/worker/src/jobs/studio/{research.ts,draftBible.ts}`, `ai/prompts/{research,draftBible}.ts`, `apps/web/src/features/studio/{ProjectListPage,NewProjectPage,BibleEditor}.tsx`, tests
- [ ] `research` lấy tối đa 10 truyện thư viện có ≥ 1 tag trùng (văn án + tóm tắt thiết lập nếu có).
- [ ] `draft_bible` ghi các mục `origin: "ai_suggestion"`, `suggestionState: "pending"`.
- [ ] Test: các nút Giữ/Sửa/Bỏ đặt `suggestionState` thành `kept`/`edited`/`dropped`; sửa thì tăng `version` *(AC-09.2)*.
- [ ] Commit.

### T4.3: Văn án, dàn ý, duyệt arc
**Files:** Create `apps/worker/src/jobs/studio/{synopsis.ts,outline.ts}`, prompts, `apps/web/src/features/studio/{SynopsisPicker,ArcBoard}.tsx`, tests
- [ ] Test:
  - outline arc ghi `outlines[]` với số chương liên tục, không trùng với arc khác;
  - nút Duyệt đặt `status = "approved"` và `approvedAt`.
- [ ] Commit.

### T4.4: Dựng ngữ cảnh
**Files:** Create `apps/worker/src/jobs/studio/context.ts`, tests
**Produces:** `buildContext(i: { entries: BibleEntry[]; ledger: Ledger; summaries: { no: number; summary: string }[]; prevText?: string; outline: string; recentTexts: string[]; skills: Skill[]; budgetTokens: number }): { system: string; content: string; estTokens: number; dropped: string[] }`.
- [ ] Các test:
  - mục `pending`/`dropped` không có trong ngữ cảnh *(AC-09.2)*;
  - mục có `keys` xuất hiện trong outline thì có mặt;
  - vượt ngân sách → cắt tóm tắt cũ trước, rồi tới mục không `alwaysInclude`, và liệt kê trong `dropped`;
  - `hard_rule` luôn có mặt.
- [ ] Commit.

### T4.5: Viết arc — viết, kiểm tra, bảng trạng thái, dừng khi critical
**Files:** Create `apps/worker/src/jobs/studio/{writeArc.ts,applyLedgerDiff.ts}`, `ai/prompts/{writeChapter,checkChapter}.ts`, tests
- [ ] Handler:
  - arc không `approved` → `FORBIDDEN` *(AC-09.3)*;
  - mỗi chương: `generate(write_chapter)` → `generate(check_chapter)` → lưu chương (`version = 1`) + vi phạm + `ledgerDiffs` + áp diff.
- [ ] `applyLedgerDiff(state, ops)`: từ chối đường dẫn ngoài `/characters` và `/world` (SEC-42).
- [ ] Các test:
  - có vi phạm `critical` → arc `needs_review`, job `needs_input`, không viết chương kế tiếp *(AC-09.5)*;
  - `outline_deviation.affects_arc_ending` được tính là `critical`;
  - Owner sửa chương k (version 2) trong lúc job đang chạy → job phát hiện `version ≠` giá trị đã đọc, không ghi đè, dừng với `needs_input` *(Review Focus 4)*.
- [ ] Commit.

### T4.6: Xử lý vi phạm
**Files:** Create `apps/worker/src/jobs/studio/{rewrite.ts,canonUpdate.ts}`, prompts, `apps/web/src/features/studio/{ViolationsPanel,DiffView}.tsx`, tests
- [ ] Các test:
  - rewrite → `pendingRewrite`; Chấp nhận → `text` mới, `version + 1`, vi phạm `fixed_chapter`;
  - canon update được duyệt → mục thiết lập `version + 1`, vi phạm `accepted_canon` *(AC-09.6)*;
  - hết vi phạm `critical` đang mở → arc về `approved`, nút "Viết tiếp" tạo lại job từ chương kế tiếp.
- [ ] Commit.

### T4.7: Sửa tay và kiểm tra lại
**Files:** Create `apps/web/src/features/studio/ChapterEditor.tsx`, `apps/worker/src/jobs/studio/recheck.ts`, tests
- [ ] Các test:
  - lưu chương 20 → chương 21..cuối `needsRecheck = true`, `ledger.stale = true` *(AC-09.7)*;
  - `studio_recheck` tạo vi phạm và xóa cờ `needsRecheck`.
- [ ] Commit.

### T4.8: Bộ kiểm thử vi phạm (gọi Gemini thật)
**Files:** Create `apps/worker/test-fixtures/violations/{bible.json,chapters/*.md,expected.json}`, `apps/worker/scripts/eval-violations.ts`
- [ ] 5 chương cài sẵn vi phạm: người chết xuất hiện lại, nhảy cảnh giới sai hệ thống, nhân vật biết bí mật sớm, vật phẩm đã mất được dùng lại, sai mốc thời gian.
- [ ] Script gọi `check_chapter` thật qua cổng AI (tốn ngân sách, chạy tay) → in số vi phạm `critical` phát hiện được. Đạt ≥ 4/5 *(AC-09.4)*. Ghi kết quả vào ROADMAP.
- [ ] Commit. **Demo M4.**

# M5 — Xuất bản và prompt ảnh

### T5.1: Xuất bản Studio sang thư viện
**Files:** Create `apps/worker/src/jobs/studio/publish.ts`, `apps/web/src/features/studio/PublishDialog.tsx`, tests
- [ ] Các test:
  - lần đầu tạo `stories/{id}` với `origin = "studio"` (hoặc `"derived"` nếu có `sourceStoryId`) và `sourceProjectId`;
  - lần sau cập nhật chương đã đổi (so `textHash`), đánh dấu audio `stale`;
  - sửa Studio sau khi xuất bản không đổi thư viện *(AC-09.8)*;
  - `derived` + `shared` mà không có `confirmDerived` → `FORBIDDEN` *(AC-09.9)*.
- [ ] Commit.

### T5.2: Prompt ảnh và minh họa
**Files:** Create `packages/shared/src/imagePrompt.ts` (+ `IMAGE_PROMPT_BLOCKLIST`), `apps/worker/src/jobs/studio/{visualBible.ts,coverPrompts.ts,uploadImage.ts}`, prompts, `apps/web/src/features/studio/{VisualStylePanel,ImagePromptsTab}.tsx`; modify `checkChapter.ts` (schema có `image_prompts` khi bật), `ReaderPage.tsx` (hiện ảnh minh họa đầu chương)
- [ ] Các test:
  - tắt ô tick → schema `check_chapter` không có `image_prompts` *(AC-10.1)*;
  - `buildImagePrompt` chứa nguyên văn `promptFragment` của mọi nhân vật có mặt *(AC-10.2)*;
  - prompt có từ trong danh sách chặn → nằm trong `blocked`, không được lưu *(AC-10.3)*;
  - `upload_image` > 700 KB → `INVALID_PAYLOAD`; thành công thì xóa `dataBase64` khỏi job.
- [ ] Commit. **Demo M5.**

# M6 — Vận hành

### T6.1: Sao lưu, khôi phục, bảo trì
**Files:** Create `apps/worker/src/jobs/{backup.ts,maintenance.ts}`, CLI `backup`/`restore`, tests
- [ ] `backup`: xuất mọi collection (kể cả subcollection) ra JSONL → zip → ổ D: + Drive `backups/` → giữ 8 bản *(AC-11.3)*. Không chứa `.env`/`.secrets` (SEC-90).
- [ ] `maintenance` (lịch hằng ngày trong worker):
  - dọn dẹp theo DATABASE_SCHEMA §9;
  - kiểm tra quyền Drive (SEC-32);
  - ghi `storageQuota` vào `workers/{id}`.
- [ ] Test: `restore --emulator` khôi phục đúng số tài liệu từng collection *(AC-11.4)*.
- [ ] Commit.

### T6.2: Trang giám sát
**Files:** Create `apps/web/src/features/owner/MonitorPage.tsx`, tests
- [ ] Hiện mọi tín hiệu ở DEPLOYMENT_PLAN §7 với đúng ngưỡng.
- [ ] Test: backup > 8 ngày → đỏ; usage ≥ 80% → vàng.
- [ ] Commit.

### T6.3: Rà soát bảo mật và đo NFR
- [ ] Đối chiếu từng dòng SEC P0/P1 → ghi "đạt / chưa đạt + lý do" vào cuối SECURITY_REQUIREMENTS.md.
- [ ] Bật pre-commit gitleaks (SEC-15). `curl -I` xác nhận header (SEC-21, SEC-22).
- [ ] Dùng thật 7 ngày, đo lượt đọc/ghi Firestore (NFR-3), ghi vào ROADMAP. **Nghiệm thu MVP.**

---

## Ma trận truy vết (kiểm tra nhất quán)

| FR (PRD) | Dữ liệu (DATABASE_SCHEMA) | Hợp đồng (API_SPEC) | Kiến trúc | Task | Milestone |
|---|---|---|---|---|---|
| FR-01 Đăng nhập/mời | members, profiles | §1, `share_library`/`unshare_library` | §4.1 data/auth | T1.2, T1.3, T1.5 | M1 |
| FR-02 Thư viện | stories, catalog | §1, §7 catalog | §4.1, D-17 | T1.1, T1.7 | M1 |
| FR-03 Trình đọc | chapters, assets, progress, shelf | §2, §7 | §4.1 | T0.6, T1.8 | M0–M1 |
| FR-04 Nghe | chapters.audio, audio_assets | §2 | §5.5, §5.6 | T0.4, T2.4, T2.6 | M0, M2 |
| FR-05 TTS | audio_assets, settings/tts, jobs | §3 `tts`, §4.1, §4.2 | §5.1–5.4 | T0.5, T2.1–T2.3, T2.5 | M0, M2 |
| FR-06 Nhập truyện | stories, story_sources, chapters, assets | §3 `import`/`check_update`/`upload_import`, §4.3 | §4.2 sources | T0.7, T1.6, T3.1, T3.2 | M0, M1, M3 |
| FR-07 Dịch | glossary_terms, chapters.translation | §3 `translate`, §4.4, §5 | §6 | T3.4 | M3 |
| FR-08 Cổng AI | ai_calls, ai_usage_daily, settings/ai | §5 | §6 | T3.3 | M3 |
| FR-09 Studio | studio_* (DB §2.3) | §3 `studio_*`, §5 | §7 | T4.1–T4.8, T5.1 | M4–M5 |
| FR-10 Prompt ảnh | bible_entries.visual, studio_chapters.image_prompts | §5 `visual_bible`/`cover_prompts`, buildImagePrompt | §7 | T5.2 | M5 |
| FR-11 Vận hành | jobs, workers, audit_log | §3 `backup`/`maintenance`, §6 | DEPLOYMENT §6–7 | T1.4, T1.9, T6.1, T6.2 | M1, M6 |
| SEC P0/P1 | — | §1 | §4.4 | T0.1, T0.2, T1.2, T1.4, T3.3, T6.3 | M0–M6 |

### Kết quả tự kiểm tra (v0.2)
| Kiểm tra | Kết quả |
|---|---|
| Mọi FR đều có ≥ 1 task và mọi AC đều được một task tham chiếu | Đạt: AC-01.1..AC-11.5 đều có trong task |
| Tên job trong API_SPEC §3.3 khớp USER_FLOWS và task | Đạt: đã thống nhất `studio_canon_update`, `studio_publish`, `list_inbox`, `maintenance` |
| Collection trong rules (SECURITY §2) khớp DATABASE_SCHEMA §3 | Đạt: `members` thay cho `allowlist`; `profiles` thay cho `users`; Studio nằm trong `studioProjects` |
| Không còn dấu vết thiết kế cũ | Đã bỏ: gọi Gemini từ trình duyệt (D-16), Python worker, `chapterText` trong `stories`, vai trò `admin`, trường `role` trùng trong `users` |
| Không có VIP hay thanh toán ở bất kỳ tài liệu nào | Đạt (D-02, SEC-70; `StorySchema` từ chối `vip`, T1.1) |
| Milestone trong ROADMAP = MVP_SCOPE = DEVELOPMENT_TASKS | Đạt: M0–M6 |
| Giới hạn hạ tầng đã kiểm chứng | Firebase Storage cần Blaze → dùng Drive; Drive chặn `Range` qua CORS → tải trọn file; lỗi WebKit phát nền → gói phiên nghe |
| Job nằm ngoài API_SPEC | Chỉ có `studio_extract_bible` (viết tiếp truyện drop), được ghi rõ là **sau MVP** trong MVP_SCOPE và ROADMAP. Khi làm sẽ bổ sung vào API_SPEC §3.3 |
| Chưa kiểm chứng được (còn mở) | Hạn mức free tier Gemini cụ thể từng model (điền ở T3.3 từ AI Studio); tốc độ VieNeu trên RTX 4070 Laptop (S2); hành vi iOS 26 với gói phiên nghe (S1) |
