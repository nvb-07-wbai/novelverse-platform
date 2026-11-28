# SECURITY_REQUIREMENTS — Bảo mật, quyền riêng tư, pháp lý

> Phiên bản 0.2. Mức độ:
> - **P0**: bắt buộc trước khi mời Reader đầu tiên.
> - **P1**: bắt buộc trước khi kết thúc MVP.
> - **P2**: nên có.
>
> Mỗi yêu cầu có cách kiểm chứng (cột "Kiểm").

## 1. Mô hình mối đe dọa
| Tài sản | Mối đe dọa | Biện pháp chính |
|---|---|---|
| Khóa Gemini, service account, refresh token Drive | Lộ, bị lạm dụng | Chỉ nằm trên laptop (SEC-10..15) |
| Dữ liệu Studio, truyện private | Reader hoặc người lạ đọc được | Rules + thư mục Drive riêng (SEC-01..06, 30..31) |
| Thư viện | Bị lộ công khai, bị index | Chỉ mời, noindex, không có link công khai (SEC-22, 30) |
| Hạn mức (Gemini, Firestore, GPU) | Bị đốt cạn | Ngân sách, kiểm tra phía worker, hạn mức Reader (SEC-50..53) |
| Thiết bị người đọc | Mã độc từ text nhập về hoặc đầu ra AI | Hiển thị dạng text thuần, CSP (SEC-20..21, 40) |
| Pháp lý của Owner | Khiếu nại bản quyền | Lằn ranh sản phẩm (SEC-70..77) |

## 2. Xác thực và phân quyền
| Mã | Yêu cầu | Mức | Kiểm |
|---|---|---|---|
| SEC-01 | Chỉ bật đăng nhập Google; tắt ẩn danh và email/mật khẩu | P0 | Firebase console |
| SEC-02 | Mọi truy cập yêu cầu `email_verified` và `members/{email}.status == "active"` | P0 | Rules test |
| SEC-03 | Owner được xác định bằng `members/{email}.role == "owner"` trong rules. Rules không tin bất kỳ trường nào do client tự ghi | P0 | Rules test |
| SEC-04 | Chỉ Owner ghi được `members`, `settings`, `stories`, `studioProjects/**`, `skills` | P0 | Rules test |
| SEC-05 | Thu hồi: rules chặn ngay; job `unshare_library` gỡ quyền Drive; web cảnh báo tới khi `driveShared == false` | P1 | AC-01.3 |
| SEC-06 | Bộ test rules (`firebase/tests/rules.test.ts`) bao phủ toàn bộ ma trận ở API_SPEC §1, chạy trong CI cục bộ trước mỗi lần deploy | P0 | `pnpm test:rules` |
| SEC-07 | Worker tự kiểm tra lại quyền của job (API_SPEC §3.3) | P0 | Test đơn vị trong worker |

**Đặc tả rules** (giả mã, hiện thực ở `firebase/firestore.rules`):
```
member()  = get(/members/$(lower(auth.token.email))).data
active()  = auth != null && auth.token.email_verified && exists(member) && member().status == "active"
owner()   = active() && member().role == "owner"
self(uid) = active() && auth.uid == uid
sharedStory(id) = get(/stories/$(id)).data.visibility == "shared"

members/{e}                 read: owner() || (active() && e == lower(auth.token.email)); write: owner()
profiles/{uid}[/shelf/*]    read, write: self(uid)
progress/{id}               read, write: active() && id.matches(auth.uid + "_.*")
catalog/shared, tags/*      read: active(); write: owner()
catalog/private             read, write: owner()
stories/{id}[/chapters/*]   read: owner() || (active() && sharedStory(id)); write: owner()
stories/{id}/glossary/*     read, write: owner()
assets/{id}                 read: owner() || (active() && resource.data.folder == "library"); write: owner()
audioAssets/*               read: active(); write: owner()
jobs/{id}  create: owner() || (active() && req.type == "tts" && req.createdBy == auth.uid && req.status == "queued"
                               && req.attempts == 0 && id == "tts:" + req.payload.storyId + ":" + string(req.payload.chapterNo) + ":" + settingsVoice()
                               && sharedStory(req.payload.storyId) && keysOnly(type,payload,status,priority,attempts,maxAttempts,runAfter,createdBy,createdAt))
           read: owner() || resource.data.createdBy == auth.uid
           update: owner() && changedOnly(status, payload, attempts, runAfter)
studioProjects/**, skills/*, aiCalls/*, aiUsageDaily/*, workers/*, auditLog/*: owner() (aiCalls, aiUsageDaily, workers, auditLog: read only)
settings/*                  read: active(); write: owner()
mặc định: deny
```
(Reader được đọc `settings/*` vì web cần `prefetchReader`, `bundleSize`. Trong `settings` không có bí mật nào.)

## 3. Bí mật và khóa
| Mã | Yêu cầu | Mức | Kiểm |
|---|---|---|---|
| SEC-10 | Không có bí mật nào trong code web hoặc trong bundle. Chỉ có cấu hình Firebase web (định danh công khai) | P0 | AC-08.5 (script `check:bundle`) |
| SEC-11 | Bí mật của worker (`GEMINI_API_KEY`, đường dẫn service account, refresh token Drive) nằm trong `apps/worker/.env` và `apps/worker/.secrets/`; cả hai được liệt kê trong `.gitignore` | P0 | `git check-ignore` |
| SEC-12 | Chỉ `apps/worker/src/ai/gateway.ts` import SDK Gemini; chỉ `apps/worker/src/storage/drive.ts` dùng token ghi Drive | P0 | Lint `no-restricted-imports` (AC-08.1) |
| SEC-13 | API key Gemini bị giới hạn trong Cloud Console: chỉ cho phép Generative Language API | P1 | Console |
| SEC-14 | Có quy trình xoay vòng khóa (DEPLOYMENT_PLAN §8) | P1 | Tài liệu |
| SEC-15 | Pre-commit chạy gitleaks. Repo GitHub (nếu có) phải ở chế độ private | P1 | Hook |

## 4. Web
| Mã | Yêu cầu | Mức | Kiểm |
|---|---|---|---|
| SEC-20 | Nội dung chương và đầu ra AI được render dạng text thuần. Markdown trong Studio đi qua `marked` + DOMPurify, tắt HTML thô. Cấm dùng `dangerouslySetInnerHTML` ngoài component `SafeMarkdown` | P0 | Lint + AC-03.3 |
| SEC-21 | CSP trên Hosting: `default-src 'self'`; `script-src 'self' https://accounts.google.com https://apis.google.com`; `connect-src 'self' https://*.googleapis.com https://*.firebaseio.com https://securetoken.googleapis.com https://identitytoolkit.googleapis.com`; `media-src 'self' blob:`; `img-src 'self' blob: data:`; `frame-src https://accounts.google.com https://*.firebaseapp.com`; `object-src 'none'`; `frame-ancestors 'none'` | P0 | `curl -I` |
| SEC-22 | `X-Robots-Tag: noindex, nofollow`, `robots.txt` chặn toàn bộ, thẻ meta noindex. Ngoài màn hình đăng nhập, không trang nào xem được khi chưa đăng nhập | P0 | `curl -I` |
| SEC-23 | Có lockfile; chạy `pnpm audit --prod` trước khi deploy, không có lỗi high/critical | P1 | Script |

## 5. Drive (bảo vệ nội dung, không có VIP)
| Mã | Yêu cầu | Mức |
|---|---|---|
| SEC-30 | Không bao giờ chia sẻ dạng "bất kỳ ai có link". Chỉ chia sẻ cho email cụ thể, quyền Viewer, và chỉ thư mục `library/` | P0 |
| SEC-31 | `private/`, `backups/` không chia sẻ cho ai. Truyện `private` và mọi file Studio nằm trong `private/` | P0 |
| SEC-32 | Job `maintenance` liệt kê quyền trên `NovelVerse/`. Phát hiện quyền `anyone` hoặc email không có trong `members` thì ghi `auditLog` và hiện cảnh báo trên trang Giám sát | P1 |
| SEC-33 | OAuth ở chế độ Testing; danh sách test user = các email trong `members`. Phạm vi: web dùng `drive.readonly`, worker dùng `drive` | P1 |

## 6. Nội dung bên ngoài và AI
| Mã | Yêu cầu | Mức |
|---|---|---|
| SEC-40 | Text từ web nguồn: bỏ HTML, ký tự điều khiển, ký tự zero-width và bidi; mỗi chương ≤ 200 KB | P0 |
| SEC-41 | Prompt bọc dữ liệu trong `<content>`; Gemini không được cấp công cụ (tool) nào | P0 |
| SEC-42 | Mọi đầu ra AI được kiểm tra zod trước khi ghi. `ledger_diff` chỉ được sửa đường dẫn dưới `/characters` và `/world` | P1 |
| SEC-43 | Bộ kỹ năng viết chỉ nhận `.md`/`.txt`, ≤ 50 KB, hiển thị text thuần | P1 |
| SEC-44 | Không thử vượt bộ lọc an toàn của Gemini; ghi `SAFETY_BLOCKED` | P1 |
| SEC-45 | Prompt ảnh đi qua danh sách chặn (AC-10.3) | P1 |

## 7. Hạn mức và chi phí
| Mã | Yêu cầu | Mức |
|---|---|---|
| SEC-50 | Reader chỉ tạo được job `tts` theo đúng ID xác định, cho truyện `shared`. Worker kiểm tra cửa sổ tạo trước và hạn mức ngày | P0 |
| SEC-51 | Cổng AI chặn khi vượt `dailyTokenBudget` hoặc `featureBudgets` (AC-08.2) | P0 |
| SEC-52 | Project Firebase **không** liên kết billing (Spark). Nếu bật billing cho Gemini (D-11) thì phải đặt cảnh báo ngân sách và giới hạn quota request/ngày trong Cloud Console | P0 |
| SEC-53 | Trang Giám sát hiển thị token và chi phí ước tính theo ngày/tính năng (AC-08.3) | P1 |

## 8. Quyền riêng tư
| Mã | Yêu cầu | Mức |
|---|---|---|
| SEC-60 | Studio hiện cảnh báo cố định khi dùng Gemini free tier: nội dung có thể được Google dùng để cải thiện sản phẩm và người đánh giá có thể đọc | P0 |
| SEC-61 | Dữ liệu Reader chỉ gồm: email, tên, ảnh, tiến độ, tủ truyện. Có nút "Xóa dữ liệu của tôi" | P1 |
| SEC-62 | Không có analytics hay tracker của bên thứ ba | P0 |

## 9. Pháp lý (lằn ranh sản phẩm, không phải tư vấn pháp lý)
| Mã | Yêu cầu | Mức |
|---|---|---|
| SEC-70 | Không có tính năng thu tiền, VIP hay quảng cáo (D-02) | P0 |
| SEC-71 | Adapter: không dùng cookie của tài khoản trả phí, không giải captcha, không vượt Cloudflare hay chống bot, không lấy chương `locked` | P0 |
| SEC-72 | Web riêng tư (SEC-22, SEC-30) | P0 |
| SEC-73 | Mỗi web nguồn ≥ 2,5 giây giữa các request, tuần tự, User-Agent cố định (AC-06.3) | P1 |
| SEC-74 | Truyện `derived` tạo ra ở chế độ `private`; muốn chia sẻ phải xác nhận (AC-09.9) | P1 |
| SEC-75 | Nút "Gỡ truyện" (job `delete_story`) | P1 |
| SEC-76 | Grounding (sau MVP): đọc kỹ điều khoản về lưu trữ Grounded Results trước khi bật; báo cáo từ web có `expires_at` | P2 |

## 10. Laptop và worker
| Mã | Yêu cầu | Mức |
|---|---|---|
| SEC-80 | Worker không mở cổng nào. Sidecar và Ollama chỉ lắng nghe `127.0.0.1` | P0 |
| SEC-81 | Tài khoản Windows có mật khẩu/PIN; bật BitLocker nếu máy hỗ trợ | P1 |
| SEC-82 | Model chỉ tải từ nguồn chính thức; ghi phiên bản vào `apps/worker/tts-sidecar/MODEL_VERSIONS.md` | P1 |

## 11. Sao lưu
| Mã | Yêu cầu | Mức |
|---|---|---|
| SEC-90 | Sao lưu hằng tuần (AC-11.3); bản zip **không** chứa bí mật | P1 |
| SEC-91 | Mỗi quý diễn tập khôi phục vào Emulator một lần (AC-11.4) | P1 |

## 12. Trạng thái kiểm chứng (M6 — T6.3 & Review Fixes)
- **Đã kiểm chứng tự động (code + tests + static checks + Firebase Emulator):**
  - `SEC-02..06`: Rules matrix trong `firebase/firestore.rules` và `firebase/tests/rules.test.ts` (Firebase Emulator), bao gồm khóa `profiles/{uid}.email`/`.uid` không cho Reader giả mạo Owner; worker `isOwnerUid` xác thực qua Firebase Admin Auth `getUser(uid)` (không đọc `profiles/{uid}.email`).
  - `SEC-10, SEC-11`: `scripts/check-bundle.mjs`, `.gitignore` (`apps/worker/.env`, `apps/worker/.secrets/`, `apps/web/.env.*`), `gitleaks` trên source code sạch.
  - `SEC-12, SEC-20`: `eslint.config.js` + `eslint.config.test.ts` (`no-restricted-imports`, cấm `dangerouslySetInnerHTML` ngoài `SafeMarkdown.tsx`), DOMPurify + escape raw HTML trong `SafeMarkdown`.
  - `SEC-21, SEC-22`: Header CSP + `X-Robots-Tag: noindex, nofollow` trong `firebase/firebase.json`, `apps/web/public/robots.txt`, meta `noindex`, Auth guard trên toàn app.
  - `SEC-23`: `pnpm audit --prod --audit-level=high` không còn lỗi high/critical.
  - `SEC-32, SEC-40..42, SEC-44..45, SEC-50..51, SEC-53, SEC-60..62, SEC-70, SEC-72..75, SEC-90..91`: Đã hiện thực trong worker/web và kiểm chứng qua test suite (kết hợp mock SDK/Drive/HTTP và Emulator cho Firestore rules, queue, `backup`/`restore`, `maintenance`, `MonitorPage`, `ProfilePage`, `PublishDialog`, `gateway`, `applyLedgerDiff`, `cleanText`, `buildImagePrompt`).
- **Cần người dùng xác nhận/thực hiện trên môi trường thật:** `SEC-01` (Firebase Console Auth providers), `SEC-13` (giới hạn Gemini key trên Cloud Console), `SEC-15` (cài git pre-commit hook & kiểm tra repo private + tạo commit git), `SEC-30/31/33` (OAuth test users + quyền thư mục Drive thật sau khi chạy `auth-drive`/`init-drive`), `SEC-52` (xác nhận Spark / quota billing Cloud Console), `SEC-71` (bổ sung adapter HTML thật cho các web nguồn ưu tiên ngoài bộ generic HTML), `SEC-80..81` (BitLocker/PIN trên laptop), và kiểm tra nghe nền iPhone Safari thật (`S1/T2.6`).
