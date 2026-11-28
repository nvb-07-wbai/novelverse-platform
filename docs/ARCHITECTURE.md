# ARCHITECTURE — Kiến trúc kỹ thuật (C4)

> Phiên bản 0.2. Quyết định nền tảng: D-03 (0đ), D-20 (TypeScript), D-21 (Studio riêng), D-22 (audio iOS), D-23 (sẵn sàng VPS), D-24 (cổng AI), D-25 (TTS).

## 1. Nguyên tắc
1. **Một web, một worker, một package dùng chung.** Không có microservice.
2. **0đ ngay bây giờ, chuyển VPS được bằng cách thay adapter** (§8).
3. **Không có bí mật trong trình duyệt.** Mọi khóa API nằm trên laptop.
4. **Interface chỉ tạo khi có ≥ 2 implementation thật:**
   - `TtsProvider`: vieneu-gpu, vieneu-cpu.
   - `SourceAdapter`: mỗi web nguồn một adapter.
   
   Mọi thứ khác là hàm thường.
5. **Mọi ranh giới dữ liệu được kiểm tra bằng zod** trong `packages/shared`: dữ liệu Firestore, payload job, đầu ra AI.

## 2. C4 — Mức 1: Ngữ cảnh

```
            ┌────────────┐                       ┌────────────┐
            │   Owner    │                       │  Reader    │
            └─────┬──────┘                       └─────┬──────┘
                  │ đọc/nghe/quản trị/Studio           │ đọc/nghe
                  ▼                                    ▼
        ┌───────────────────────────────────────────────────────┐
        │                    NovelVerse                         │
        └──┬──────────┬───────────┬────────────┬────────────┬───┘
           │          │           │            │            │
           ▼          ▼           ▼            ▼            ▼
   Google Identity  Google     Gemini API   Web nguồn    Ollama (cục bộ)
   (đăng nhập)      Drive      (AI)         (faloo, …)   (dịch dự phòng)
```

## 3. C4 — Mức 2: Container

| Container | Công nghệ | Trách nhiệm | Chạy ở |
|---|---|---|---|
| **Web (Frontend)** | React + TypeScript + Vite, PWA (vite-plugin-pwa), Dexie, MiniSearch | Giao diện, trình đọc, trình phát và gói phiên nghe, Studio UI, tạo job | Firebase Hosting (file tĩnh) |
| **Data API (Backend đồng bộ)** | Cloud Firestore + Security Rules | Lưu metadata và trạng thái, phân quyền, realtime | Firebase (Spark) |
| **Queue** | Collection `jobs` trong Firestore | Hàng đợi bền: ưu tiên, lease, thử lại, chống trùng | Firebase |
| **Worker (Backend bất đồng bộ)** | Node.js LTS + TypeScript | Chạy job: nhập truyện, dịch, TTS, Studio, xuất bản, sao lưu, heartbeat | Laptop Owner |
| **TTS Sidecar** | Python + VieNeu-TTS, HTTP ở `127.0.0.1:8765` | Chuyển văn bản thành WAV (GPU/CPU) | Laptop Owner |
| **Storage** | Google Drive (tài khoản Owner) | File chương, audio, ảnh, bản sao lưu | Google |
| **AI Provider** | Gemini API (chính), Ollama (dịch dự phòng) | Sinh văn bản/JSON | Google / laptop |

```
 Web ──Auth + Firestore SDK──▶ Data API ◀──Admin SDK── Worker ──HTTP──▶ TTS Sidecar
  │                             (jobs = Queue)            │  ├──Drive API (đọc/ghi)──▶ Storage
  └──Drive API (chỉ đọc)──────────────────────▶ Storage   │  ├──Gemini API──▶ AI Provider
                                                          │  ├──HTTP──▶ Ollama
                                                          │  └──HTTP──▶ Web nguồn
```

## 4. C4 — Mức 3: Thành phần

### 4.1 Web (`apps/web/src`)
| Thư mục | Trách nhiệm | Được import |
|---|---|---|
| `app/` | Router, layout, guard theo vai trò | features |
| `features/library/` | Catalog, tìm kiếm, trang truyện | data, storage |
| `features/reader/` | Trình đọc, tiến độ đọc | data, storage |
| `features/player/` | Gói phiên nghe, Media Session, tạo trước, Web Speech dự phòng | data, storage |
| `features/studio/` | Dự án, thiết lập, arc, chương, vi phạm, diff, prompt ảnh | data |
| `features/owner/` | Thư viện quản trị, nhập truyện, dịch, thành viên, bảng việc, giám sát, cài đặt | data |
| `data/` | **Nơi duy nhất import Firebase.** Mỗi aggregate một file: `auth`, `members`, `catalog`, `stories`, `progress`, `jobs`, `studio`, `settings`, `usage` | shared |
| `storage/` | **Nơi duy nhất gọi Drive** (`drive.ts`) và cache IndexedDB (`cache.ts`) | shared |

### 4.2 Worker (`apps/worker/src`)
| Thư mục | Trách nhiệm |
|---|---|
| `cli.ts` | Lệnh `start`, `status`, `auth-drive`, `init-drive`, `bench-tts`, `test-adapter`, `backup`, `restore`, `invite` |
| `runner/` | `queue.ts` (claim/lease/thử lại/dọn job treo), `handlers.ts` (bảng ánh xạ type → handler), `heartbeat.ts`, `gpuLock.ts` |
| `jobs/` | Một file cho mỗi nhóm job: `tts.ts`, `import.ts`, `translate.ts`, `library.ts` (catalog, share, upload_import, set_visibility, delete), `studio/*.ts`, `backup.ts` |
| `tts/` | `provider.ts` (interface), `vieneu.ts` (một class, 2 cấu hình gpu/cpu), `synthesize.ts` (chia đoạn, thử lại, chuyển dự phòng, checkpoint), `encode.ts` (ffmpeg) |
| `ai/` | `gateway.ts` (**nơi duy nhất** import SDK Gemini), `budget.ts`, `rateLimit.ts`, `ollama.ts`, `prompts/` (mỗi tác vụ một file, chỉ chứa template) |
| `sources/` | `adapter.ts` (interface), `politeFetch.ts`, `clean.ts`, `sites/<site>.ts` |
| `data/` | **Nơi duy nhất import firebase-admin** |
| `storage/drive.ts` | **Nơi duy nhất gọi Drive** |
| `log.ts` | pino → file JSON xoay vòng theo ngày |

### 4.3 Shared (`packages/shared/src`)
- `schemas/`: zod schema cho mọi tài liệu Firestore và kiểu TS suy ra từ đó.
- `jobs.ts`: union `JobPayload` theo `type`, mã lỗi, chính sách thử lại.
- `ids.ts`: `jobId()`, `audioKey()`, `slugify()`.
- `text.ts`: chuẩn hóa văn bản, tách chương txt, chia câu cho TTS.
- `catalog.ts`: `buildCatalog()`.
- `imagePrompt.ts`: ghép prompt ảnh + danh sách chặn.
- `sources.ts`: danh sách web nguồn và tên miền.

### 4.4 Quy ước code (áp dụng cho mọi task)
- `strict: true`, `noUncheckedIndexedAccess: true`. Cấm `any` (chỉ dùng khi có lý do trong comment).
- Hàm < 40 dòng; file < 300 dòng. Logic dùng chung đặt ở `shared`, không chép lại.
- Không tạo file, package hay abstraction không có trong tài liệu này, trừ khi có lý do ghi trong PR.
- Không hardcode dữ liệu giả trên UI. Môi trường dev dùng Emulator + script seed `pnpm seed` (dữ liệu ghi rõ là seed).
- Không có API key trong source. Cấu hình đọc từ `.env` (worker) hoặc biến `VITE_*` công khai (web, chỉ cấu hình Firebase).

## 5. Pipeline audio (D-22, D-25)

### 5.1 Interface
```ts
interface TtsProvider {
  readonly id: "vieneu-gpu" | "vieneu-cpu";
  readonly modelVersion: string;
  health(): Promise<{ ok: boolean; reason?: string }>;
  synthesize(input: { text: string; voiceId: string }, signal: AbortSignal): Promise<Buffer>; // WAV PCM 24 kHz mono
}
```
- Thêm nhà cung cấp mới (ví dụ Gemini TTS, FPT.AI): thêm 1 file implement interface + thêm id vào `settings/tts.providerChain`. Không phải sửa job.
- Giọng trình duyệt (Web Speech) **không** thuộc interface này. Nó chỉ là chế độ phát dự phòng ở web.

### 5.2 Luồng job `tts`
1. Đọc chương → text → `textHash = sha256(normalize(text))`.
2. Lấy `voiceProfile` từ `settings/tts` → tính `audioKey = sha256(textHash|providerId|modelVersion|voiceId|AUDIO_FORMAT_VERSION)` cho provider đầu tiên khỏe mạnh.
   - **Cache:** đã có `audioAssets/{audioKey}` → gắn vào chương, xong.
3. Chia câu thành các đoạn ≤ 300 ký tự (`shared/text.ts`).
4. Với từng đoạn chưa có trong checkpoint:
   - `synthesize`, thử tối đa 3 lần (chờ 2, 4, 8 giây);
   - vẫn lỗi → chuyển sang provider kế tiếp trong chuỗi (**failover**), tính lại `audioKey` theo provider mới;
   - lưu WAV đoạn vào `worker/tmp/{jobId}/{i}.wav`; cập nhật `checkpoint.doneChunks` sau mỗi 10 đoạn.
5. Ghép đoạn → ffmpeg: MP3 **CBR 64 kbps, mono, 24 kHz, không có ID3**, chuẩn hóa âm lượng −16 LUFS. Thiếu ID3 và dùng CBR thì ghép nối được và tính thời lượng chính xác.
6. Tải lên 📁 → tạo `assets` + `audioAssets/{audioKey}` → cập nhật `chapters.audio` → xóa thư mục tạm.

### 5.3 Thử lại ở mức job (dùng cho mọi loại job)
| Loại lỗi | Hành vi |
|---|---|
| Tạm thời (mạng, 5xx, sidecar timeout, `DRIVE_ERROR`) | `attempts++`, `runAfter = now + [1, 5, 30] phút`, tối đa `maxAttempts` (mặc định 3) |
| Hạn mức (`QUOTA_*`) | `paused_quota`, không tính vào attempts |
| Vĩnh viễn (`FORBIDDEN`, `SOURCE_BLOCKED`, `UNSUPPORTED_SITE`, `MODEL_OUTPUT_INVALID`, `SAFETY_BLOCKED`) | `failed` ngay |

### 5.4 Tạo trước
- Web tạo job (F5) khi Nghe. Ưu tiên `priority = khoảng cách tới chương đang nghe` (0 = cao nhất).
- `settings/tts`:
  - `prefetchOwner = 30`, `prefetchReader = 10`, `bundleSize (K) = 4`, `readerDailyTtsQuota = 30`;
  - `gpuOnlyWhenCharging = true` (không sạc thì bỏ qua vieneu-gpu).

### 5.5 Cache phía web
- Dexie lưu `chapterText` và `audioBlob`, khóa theo `assetId`. Giới hạn audio là `settings.clientAudioCacheMB` (mặc định 500), xóa theo LRU, trừ các asset thuộc gói đang phát.

### 5.6 Gói phiên nghe (web, `features/player/bundle.ts`)
```ts
type BundlePart = { chapterNo: number; startSec: number; durationSec: number };
function buildBundle(blobs: { chapterNo: number; blob: Blob; durationSec: number }[]): { blob: Blob; parts: BundlePart[] };
function chapterAt(parts: BundlePart[], t: number): BundlePart;
```

## 6. Cổng AI (D-24)

```ts
type AiFeature = "translate" | "suggest_tags" | "research" | "draft_bible" | "synopsis" | "outline"
               | "write_chapter" | "check_chapter" | "rewrite" | "canon_update" | "visual_bible" | "cover_prompts";
interface AiRequest<T> {
  feature: AiFeature;
  jobId: string;
  projectId?: string;
  system: string;
  content: string;                 // dữ liệu không tin cậy, được bọc trong <content>
  schema?: z.ZodType<T>;           // có schema → JSON mode + kiểm tra
  maxOutputTokens: number;
}
function generate<T>(req: AiRequest<T>): Promise<{ data: T; usage: AiUsage }>;
```
Trình tự trong `generate`:
1. **Chọn model:** `settings/ai.models[feature]` là một danh sách theo thứ tự fallback, ví dụ `["gemini-pro-latest", "gemini-flash-latest"]`. Tên model thật được cấu hình trong settings, không viết cứng trong code.
2. **Ước tính token:** gọi `countTokens`; lỗi thì ước tính theo ký tự / 3.
3. **Kiểm tra ngân sách** (`budget.ts`): `aiUsageDaily/{today}` + ước tính ≤ `dailyTokenBudget` và ≤ `featureBudgets[feature]`. Vượt → ném `QuotaError` (job chuyển `paused_quota`).
4. **Giới hạn tốc độ** theo model (`rpm` trong settings), dùng token bucket trong bộ nhớ.
5. **Gọi API.**
   - 429 → chờ theo `retry-after` rồi thử lại tối đa 2 lần; hết ngày thì chuyển sang model kế tiếp trong danh sách.
   - Bị bộ lọc an toàn chặn → `SAFETY_BLOCKED`.
6. **Kiểm tra schema** (JSON). Sai → thử lại tối đa 2 lần với lời nhắc sửa → `MODEL_OUTPUT_INVALID`.
7. **Ghi nhận:** tạo 1 tài liệu `aiCalls`, và trong cùng transaction cộng `aiUsageDaily`. Chi phí = token × `priceTable[model]` (USD trên 1 triệu token, Owner sửa được). Khi chưa bật billing, đây là chi phí "ước tính nếu trả tiền".

**Dịch dự phòng:** `ollama.ts` có `translateWithOllama(text, glossary)`, gọi `http://127.0.0.1:11434`. Không đi qua ngân sách. Không dùng chung interface với Gemini vì chỉ có một tác vụ dùng.

## 7. Studio (D-21)
- Dữ liệu: `studioProjects/{projectId}/…` (DATABASE_SCHEMA §5). Text chương Studio lưu trong Firestore (Owner sửa trực tiếp trên web).
- **Dựng ngữ cảnh** (`jobs/studio/context.ts`):
  - quy tắc cứng + các mục `alwaysInclude`;
  - các mục thiết lập có `keys` xuất hiện trong dàn ý chương hoặc trong 3 chương gần nhất;
  - bảng trạng thái;
  - tóm tắt 10 chương gần nhất;
  - toàn văn chương trước;
  - bộ kỹ năng đã bật.
  
  Ngân sách ngữ cảnh mặc định 40K token. Vượt thì cắt bớt tóm tắt cũ trước, rồi tới các mục thiết lập ít liên quan.
- **Xuất bản:** job `studio_publish` chép bản chụp sang thư viện. Hai không gian không bao giờ dùng chung tài liệu.

## 8. Lộ trình chuyển lên VPS (D-23, chỉ là thiết kế)

| Thành phần hiện tại | Trên VPS | Phải thay |
|---|---|---|
| Firestore + Rules | PostgreSQL + API Node (Fastify) với middleware phân quyền theo bảng rules hiện có | `apps/web/src/data/*` gọi HTTP; thêm `apps/api` |
| `jobs` trong Firestore | Bảng `jobs` trên Postgres (`SELECT … FOR UPDATE SKIP LOCKED`) | `apps/worker/src/runner/queue.ts`, `apps/worker/src/data/*` |
| Google Drive | Ổ đĩa VPS hoặc S3 tương thích, phục vụ qua API có kiểm tra quyền (hỗ trợ Range) | `storage/drive.ts` ở web và worker |
| Firebase Auth | Giữ nguyên (xác minh ID token ở API), hoặc OAuth Google trực tiếp | `data/auth.ts` |
| Worker trên laptop | Worker CPU trên VPS cho import/dịch/Studio; laptop chỉ chạy TTS GPU (cùng code, cờ `--only tts`) | Không đổi |

Mô hình quan hệ trong DATABASE_SCHEMA §2 chính là schema Postgres đích.

## 9. Các phương án đã loại
| Phương án | Lý do |
|---|---|
| Microservices (TTS service, AI service riêng) | Một người vận hành, một máy; worker đơn khối đủ dùng |
| Laptop làm máy chủ web | Laptop tắt thì web chết |
| Firebase Storage / Cloud Functions | Bắt buộc gói Blaze (cần thẻ) |
| Lưu audio trong Firestore | Vượt 1 GiB, tài liệu tối đa 1 MiB |
| Vector DB cho bộ nhớ truyện | Chọn ngữ cảnh theo `keys` đủ cho quy mô này |
| Gemini gọi từ trình duyệt | Lộ key, khó kiểm soát quota (D-24) |
| PWA dựa vào sự kiện `ended` để chuyển chương | Lỗi WebKit khi chạy nền (D-22) |
