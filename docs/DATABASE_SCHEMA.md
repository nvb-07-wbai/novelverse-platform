# DATABASE_SCHEMA — Mô hình dữ liệu

> Phiên bản 0.2. §2 là **mô hình quan hệ chuẩn** (cũng là schema Postgres đích khi chuyển VPS). §3–§6 ánh xạ mô hình này sang Firestore hiện tại.
> Schema zod tương ứng nằm ở `packages/shared/src/schemas/`. Tên trường trong Firestore dùng camelCase của tên cột.

## 1. Nguyên tắc
1. **Một sự thật, một nơi lưu.** Dữ liệu dẫn xuất chỉ được giữ khi cần cho hiệu năng hoặc hạn mức; khi đó phải ghi rõ **nguồn** và **ai ghi** (§7).
2. **File không nằm trong database.** Mọi file Drive đi qua bảng `assets`. Các bảng khác chỉ giữ `asset_id`.
3. **Thư viện và Studio tách biệt** (D-21). Hai không gian chỉ nối với nhau qua `stories.source_project_id` và `studio_projects.published_story_id`.
4. **ID xác định theo nội dung** ở những chỗ cần chống trùng: `jobs.id`, `audio_assets.audio_key`.
5. **Không có bảng hay cột VIP hoặc thanh toán** (D-02).

## 2. Mô hình quan hệ chuẩn

### 2.1 Danh tính và quyền
| Bảng | Cột (PK **đậm**, FK →) | Ràng buộc |
|---|---|---|
| `members` | **email**, role (`owner`\|`reader`), status (`active`\|`revoked`), drive_shared bool, invited_at, uid? | Đúng 1 dòng role = owner |
| `profiles` | **uid**, email → members, display_name, prefs jsonb, created_at, last_seen_at | email UNIQUE |
| `shelf` | **uid → profiles, story_id → stories**, status (`reading`\|`later`\|`done`\|`dropped`), favorite bool, added_at | |
| `progress` | **uid → profiles, story_id → stories**, chapter_no, mode (`read`\|`listen`), scroll_ratio, position_sec, updated_at | |

### 2.2 Thư viện
| Bảng | Cột | Ràng buộc |
|---|---|---|
| `stories` | **id**, title, author, description, status (`ongoing`\|`completed`\|`dropped`), origin (`imported`\|`uploaded`\|`studio`\|`derived`), visibility (`private`\|`shared`), language, source_language, cover_asset_id → assets?, source_project_id → studio_projects?, chapter_count*, audio_ready_count*, created_at, updated_at | `origin=derived` ⇒ khi tạo thì `visibility=private` |
| `story_sources` | **story_id → stories, url**, site, last_checked_at, last_seen_chapter | url UNIQUE |
| `tags` | **id** (slug), name, group (`genre`\|`setting`\|`protagonist`\|`trope`\|`tone`\|`custom`) | |
| `story_tags` | **story_id → stories, tag_id → tags**, ai_suggested bool, approved bool | |
| `chapters` | **story_id → stories, no**, title, text_asset_id → assets?, raw_asset_id → assets?, text_hash, word_count, state (`ok`\|`locked`\|`missing`\|`raw_only`), source_url?, translation_status (`none`\|`done`\|`failed`), translation_engine?, audio_key → audio_assets?, updated_at | `audio_key` chỉ hợp lệ khi `audio_assets.text_hash = chapters.text_hash` (ngược lại = audio cũ) |
| `glossary_terms` | **story_id → stories, id**, source, target, type (`person`\|`place`\|`skill`\|`realm`\|`item`\|`other`), status (`approved`\|`suggested`), first_chapter | UNIQUE (story_id, source) |
| `assets` | **id**, kind (`chapter_text`\|`chapter_raw`\|`audio`\|`cover`\|`illustration`\|`inbox`\|`backup`), drive_file_id, folder (`library`\|`private`\|`backups`), mime, bytes, sha256, story_id → stories?, created_at | drive_file_id UNIQUE |
| `audio_assets` | **audio_key**, asset_id → assets, text_hash, provider_id, model_version, voice_id, duration_sec, created_at | |

`*` = cột dẫn xuất, xem §7.

### 2.3 Studio (chỉ Owner)
| Bảng | Cột | Ràng buộc |
|---|---|---|
| `studio_projects` | **id**, title, direction, synopsis, status (`drafting`\|`writing`\|`paused`\|`archived`), image_prompts_enabled bool, source_story_id → stories? (truyện drop gốc), published_story_id → stories?, last_published_at?, context_budget_tokens, cover_prompts jsonb?, created_at, updated_at | |
| `project_tags` | **project_id, tag_id** | |
| `project_skills` | **project_id, skill_id → skills**, position | |
| `skills` | **id**, name, description, content (≤ 50 KB), est_tokens, created_at | |
| `bible_entries` | **project_id, id**, kind (`hard_rule`\|`character`\|`power_system`\|`world`\|`faction`\|`item`\|`timeline`\|`style`\|`visual_style`\|`other`), title, body, keys text[], always_include bool, origin (`user`\|`ai_suggestion`\|`extracted`), suggestion_state (`pending`\|`kept`\|`edited`\|`dropped`)?, visual jsonb? (chỉ dùng cho `character`: appearance, outfit, signature, prompt_fragment, valid_from_chapter), version, updated_at | Job viết chỉ dùng các mục có `suggestion_state` null, `kept` hoặc `edited` |
| `arcs` | **project_id, id**, position, title, goal, ending, status (`draft`\|`approved`\|`writing`\|`needs_review`\|`done`), approved_at? | |
| `arc_chapter_outlines` | **project_id, arc_id, chapter_no**, outline | chapter_no UNIQUE trong project |
| `studio_chapters` | **project_id, no**, arc_id → arcs, title, text, version, summary?, needs_recheck bool, last_checked_at?, pending_rewrite jsonb?, image_prompts jsonb?, updated_at | |
| `chapter_illustrations` | **project_id, chapter_no, asset_id → assets** | |
| `ledgers` | **project_id**, as_of_chapter, state jsonb, stale bool | |
| `ledger_diffs` | **project_id, chapter_no**, patch jsonb (JSON Patch) | |
| `violations` | **project_id, id**, chapter_no, severity (`critical`\|`minor`), entry_id → bible_entries?, quote (≤ 300 ký tự), explanation, suggestion, status (`open`\|`fixed_chapter`\|`accepted_canon`\|`dismissed`), created_at, resolved_at? | |
| `research_reports` | **project_id, id**, source (`library`\|`model`\|`web`), report jsonb, expires_at? | `source=web` thì bắt buộc có `expires_at` |

### 2.4 Vận hành
| Bảng | Cột | Ghi chú |
|---|---|---|
| `jobs` | **id** (xác định theo nội dung hoặc ngẫu nhiên), type, payload jsonb, status (`queued`\|`running`\|`done`\|`failed`\|`needs_input`\|`paused_quota`\|`cancelled`), priority int, attempts, max_attempts, run_after, lease_until?, worker_id?, checkpoint jsonb?, progress jsonb?, result jsonb?, error jsonb?, created_by → profiles, created_at, started_at?, finished_at? | Payload theo từng type: API_SPEC §3 |
| `ai_calls` | **id**, at, feature, model, job_id → jobs, project_id?, input_tokens, output_tokens, cost_usd, outcome (`ok`\|`quota`\|`invalid_output`\|`safety`\|`error`), latency_ms | Giữ 90 ngày |
| `ai_usage_daily`* | **date**, by_model jsonb, by_feature jsonb, total_tokens, total_cost_usd | Dẫn xuất từ `ai_calls` |
| `workers` | **id**, last_seen_at, version, gpu_ok, charging, current_job_id?, queue_depth | Heartbeat |
| `audit_log` | **id**, at, actor_uid, action, target, detail jsonb | |
| `settings` | **key** (`app`\|`tts`\|`ai`), value jsonb | Xem §6 |

## 3. Ánh xạ sang Firestore

| Bảng | Đường dẫn Firestore | Ghi chú ánh xạ |
|---|---|---|
| members | `members/{email}` | email viết thường làm ID, để rules tra cứu được |
| profiles | `profiles/{uid}` | |
| shelf | `profiles/{uid}/shelf/{storyId}` | |
| progress | `progress/{uid}_{storyId}` | |
| stories + story_sources + story_tags | `stories/{storyId}` có `sources[]`, `tags[]: {id, aiSuggested, approved}` | Nhúng vào vì số lượng nhỏ (≤ 10 nguồn, ≤ 30 tag) và luôn đọc cùng nhau |
| tags | `tags/{tagId}` | |
| chapters | `stories/{storyId}/chapters/{no4}` | `no4` = số chương có số 0 đứng trước (`0001`), sắp xếp theo ID |
| glossary_terms | `stories/{storyId}/glossary/{termId}` | |
| assets | `assets/{assetId}` | |
| audio_assets | `audioAssets/{audioKey}` | |
| studio_projects + project_tags + project_skills | `studioProjects/{pid}` có `tagIds[]`, `skillIds[]` | Nhúng (thứ tự = vị trí trong mảng) |
| bible_entries | `studioProjects/{pid}/bible/{entryId}` | |
| arcs + arc_chapter_outlines | `studioProjects/{pid}/arcs/{arcId}` có `outlines[]: {no, outline}` | Nhúng; mỗi arc ≤ 100 chương |
| studio_chapters + chapter_illustrations | `studioProjects/{pid}/chapters/{no4}` có `illustrationAssetIds[]` | `text` ≤ 200 KB |
| ledgers | `studioProjects/{pid}/ledger/current` | |
| ledger_diffs | `studioProjects/{pid}/ledgerDiffs/{no4}` | |
| violations | `studioProjects/{pid}/violations/{vid}` | |
| research_reports | `studioProjects/{pid}/research/{rid}` | |
| skills | `skills/{skillId}` | |
| jobs | `jobs/{jobId}` | |
| ai_calls | `aiCalls/{autoId}` | |
| ai_usage_daily | `aiUsageDaily/{yyyy-mm-dd}` | Ngày tính theo giờ Asia/Saigon |
| workers | `workers/{workerId}` | |
| audit_log | `auditLog/{autoId}` | |
| settings | `settings/{app\|tts\|ai}` | |
| *(read model)* | `catalog/shared`, `catalog/private` | §7 |

## 4. Tài liệu thư viện (chi tiết trường quan trọng)

**`chapters/{no4}`**
```ts
{ no: number; title: string; state: "ok" | "locked" | "missing" | "raw_only";
  textAssetId?: string; rawAssetId?: string; textHash?: string; wordCount?: number; sourceUrl?: string;
  translation: { status: "none" | "done" | "failed"; engine?: "gemini" | "ollama" };
  audio: { status: "none" | "queued" | "ready" | "stale" | "failed"; audioKey?: string };
  updatedAt: Timestamp }
```
- `audio.status = stale` khi `textHash` đổi sau lúc tạo audio. Người ghi: job `tts` và mọi job sửa text.

**`catalog/shared`** (và `catalog/private`, cùng dạng)
```ts
{ version: number; updatedAt: Timestamp;
  items: { id: string; title: string; author: string; tagIds: string[]; status: string;
           coverAssetId?: string; chapterCount: number; audioReadyCount: number; updatedAt: string }[] }
```
- Một tài liệu tối đa 1 MiB, đủ khoảng 2.500 truyện. Vượt mức đó thì tách `catalog/shared_2` (`buildCatalog` trả về mảng các phần).

## 5. Tài liệu Studio (chi tiết)

**`studioProjects/{pid}/chapters/{no4}`**
```ts
{ no: number; arcId: string; title: string; text: string; version: number; summary?: string;
  needsRecheck: boolean; lastCheckedAt?: Timestamp;
  pendingRewrite?: { text: string; violationIds: string[]; createdAt: Timestamp };
  imagePrompts?: { scene: string; characterIds: string[]; prompt: string; negative: string; aspect: "16:9" | "2:3" | "1:1" }[];
  illustrationAssetIds: string[]; updatedAt: Timestamp }
```

**`ledger/current.state`**
```ts
{ characters: Record<string, { alive: boolean; location?: string; realm?: string; items: string[];
                               knows: string[]; relations: Record<string, string>; appearanceNotes: string[] }>;
  world: { currentDate?: string; openThreads: string[] } }
```

## 6. Cấu hình (`settings/*`)
```ts
settings/app: { schemaVersion: number; clientAudioCacheMB: 500; driveFolders: { root, library, private, inbox, backups: string } }
settings/tts: { providerChain: ("vieneu-gpu" | "vieneu-cpu")[]; voiceProfileId: string; voiceId: string;
                prefetchOwner: 30; prefetchReader: 10; bundleSize: 4; readerDailyTtsQuota: 30; gpuOnlyWhenCharging: true }
settings/ai:  { models: Record<AiFeature, string[]>; dailyTokenBudget: number; featureBudgets: Partial<Record<AiFeature, number>>;
                rpm: Record<string, number>; priceTable: Record<string, { inputPerM: number; outputPerM: number }>;
                freeTierWarning: true }
```

## 7. Dữ liệu dẫn xuất (được phép, có người ghi duy nhất)
| Dữ liệu dẫn xuất | Nguồn | Người ghi | Khi nào |
|---|---|---|---|
| `stories.chapterCount`, `audioReadyCount` | Đếm `chapters` | Worker, trong cùng batch với thay đổi chương | Mỗi lần ghi chương hoặc audio |
| `catalog/*` | `stories` | `buildCatalog()` (shared), gọi bởi worker **hoặc** web của Owner sau khi sửa metadata | Sau mỗi thay đổi `stories` |
| `aiUsageDaily` | `aiCalls` | Cổng AI, trong cùng transaction | Mỗi lượt gọi |
| `members.driveShared` | Quyền thực tế trên Drive | Job share/unshare và job kiểm tra quyền hằng tuần | |

## 8. Chỉ mục Firestore
| Collection | Trường | Dùng cho |
|---|---|---|
| `jobs` | status ASC, priority ASC, createdAt ASC | Worker lấy job tiếp theo |
| `jobs` | createdBy ASC, createdAt DESC | Reader xem job của mình |
| `jobs` | type ASC, status ASC, createdAt DESC | Bảng việc của Owner |
| `aiCalls` | at DESC | Giám sát |
| `studioProjects/*/violations` | status ASC, chapterNo ASC | Danh sách vi phạm đang mở |

## 9. Lưu giữ dữ liệu
- `jobs` ở trạng thái `done`/`cancelled`: xóa sau 30 ngày; `failed`: giữ 90 ngày.
- `aiCalls`: 90 ngày.
- `auditLog`: 1 năm.
- Việc dọn dẹp do job `maintenance` chạy hằng ngày.

## 10. Drive
```
NovelVerse/
├── library/stories/{storyId}/{chapters,audio,images}/   ← chia sẻ Viewer cho Reader
├── private/stories/{storyId}/…   (truyện private; đổi chế độ = chuyển thư mục cha, ID file giữ nguyên)
├── private/raw/{storyId}/…       (bản gốc trước khi dịch)
├── private/inbox/                (txt/epub chờ nhập)
└── backups/{yyyy-mm-dd}.zip
```
- MP3: CBR 64 kbps, mono, 24 kHz, không có ID3 (ghép nối được, §5.2 ARCHITECTURE).
- Text: UTF-8, dòng đầu là `# {title}`.
