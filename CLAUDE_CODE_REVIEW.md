# CLAUDE_CODE_REVIEW — NovelVerse (Antigravity implementation, M0–M6)

- **Reviewer:** Claude (independent review, read-only)
- **Date:** 2026-11-28
- **Code reviewed:** `D:\Projects\NovelVerse` (local working copy, ~200 source files)
- **Spec baseline:** `docs/` v0.2 (PRD, ARCHITECTURE, DATABASE_SCHEMA, API_SPEC, SECURITY_REQUIREMENTS, DEVELOPMENT_TASKS)

> **Note on the GitHub repo.** `https://github.com/nvb-07-wbai/novelverse-platform` has **no branches and no commits** (`git ls-remote` returns nothing). The local `.git` also has no refs and no index, so **nothing has ever been committed**. This review therefore covers the uncommitted working tree on the Owner's laptop.
>
> **Secrets.** `apps/worker/.env`, `apps/worker/.secrets/sa.json` and `apps/web/.env.local` were intentionally **not** opened.

---

## 1. Overall Assessment: **FAIL**

The code is well organized:
- typecheck and lint are clean;
- import boundaries are enforced by ESLint;
- Firestore rules closely follow the spec;
- unit tests that do not need the emulator pass.

However, **two confirmed defects break the core product in production**:
1. **Every Drive read fails**, so Readers can neither read nor listen.
2. **Every Owner job except TTS fails with `FORBIDDEN`**: import, translate, Studio, share, backup and the rest.

Several Major defects also block the Studio and continuous-listening flows. Many of these were hidden because the tests seed data that production never creates.

Legend:
- **Confirmed**: proven by code reading, plus build or bundle evidence where applicable.
- **Likely / Potential**: needs a device test or the emulator to prove.

---

## 2. Critical Issues

### C-1 Google Identity Services is never loaded → all Drive downloads fail (Confirmed)
- **Files:**
  - `apps/web/src/storage/drive.ts:40-64`: `requestGisToken()` reads `globalThis.google.accounts.oauth2` and throws `"Google Identity Services SDK is not loaded."` when it is missing.
  - `apps/web/index.html:1-14`: no `<script src="https://accounts.google.com/gsi/client">`.
  - `apps/web/src/storage/drive.ts:32`: `configureDriveTokenRequester` is defined but **never called** anywhere in `src/`.
- **Evidence:**
  - The deployed `firebase/dist/index.html` has no GIS script.
  - The deployed bundle `firebase/dist/assets/index-DH0JOZtY.js` contains the OAuth client ID and the error string, but no reference to `gsi/client`.
- **Impact:**
  - `downloadText` / `downloadBlob` always throw `DriveError('NETWORK')`, so no chapter text, audio or cover image loads for anyone.
  - FR-03 and FR-04 are non-functional in production.
  - AC-03.1, AC-04.1 and AC-04.2 cannot pass.
- **Why the tests missed it:** `drive.test.ts` injects a fake `requestToken`.

### C-2 Owner identity is checked via `members.uid`, which no production code ever writes (Confirmed)
- **Files:**
  - `apps/worker/src/data/jobs.ts:136-141`: `isJobOwnerAuthorized(uid)` runs `members.where('uid','==',uid)`.
  - `apps/worker/src/data/audio.ts:18-23`: `isOwnerUid(uid)` uses the same query.
  - `apps/worker/src/runner/queue.ts:42-48`: every non-`tts` job is failed with `FORBIDDEN` when the check returns false.
- **Writers of `members`:** none of them set `uid`:
  - `apps/worker/src/data/members.ts:4-15` (`nv-worker invite`);
  - `apps/web/src/data/members.ts:13-24` (`inviteMember`);
  - `scripts/seed.ts`;
  - `apps/web/src/data/auth.ts` never writes `members` at all.
- **Why the tests missed it:** only the test seed adds `uid` (`apps/worker/src/runner/queue.test.ts:26`).
- **Impact:**
  - Every Owner job fails as a permanent `FORBIDDEN`: `import`, `translate`, `share_library`, `studio_*`, `backup`, `set_visibility`, and others.
  - Owner `tts` jobs are treated as Reader jobs (`tts.ts:55-73`). Imported and uploaded stories are `private` by default, so the Owner **cannot generate audio for them**.
  - FR-01 (Drive sharing), FR-06, FR-07, FR-09, FR-10 and FR-11 are all blocked.

---

## 3. Major Issues

| # | Issue | Evidence | Status |
|---|---|---|---|
| M-1 | **Reader prefetch is denied by rules.** `enqueue` runs `tx.get(jobs/{id})` before creating the job. The read rule `resource.data.createdBy == request.auth.uid` cannot pass for a document that does not exist yet (`resource` is null), so the transaction is rejected. The error is also swallowed by `void enqueuePrefetch(...)`. | `apps/web/src/data/jobs.ts:66-69`; `firebase/firestore.rules:116`; `apps/web/src/main.tsx:87` | Confirmed by rules semantics (not executed: emulator unavailable) |
| M-2 | **"Xóa dữ liệu của tôi" fails halfway.** The `progress` query uses `where('uid','==',uid)`, but the rule only allows access by document ID (`progressId.matches(uid_…)`), so the list query is rejected. Shelf items are already deleted; progress and the profile remain. SEC-61 is not met, although `SECURITY_REQUIREMENTS.md §12` marks it verified. | `apps/web/src/data/progress.ts:65-80` (l.74); `firebase/firestore.rules:54-56` | Confirmed by rules semantics |
| M-3 | **A Studio arc can never resume after a critical violation.** The worker sets the arc to `needs_review`. "Viết Arc" stays visible for `needs_review`, but it enqueues a **new random-ID job** with no checkpoint. The worker rejects any arc not in `approved`/`writing` (`INVALID_PAYLOAD`). No code moves an arc back to `approved` after violations are resolved. Even if it did, the new job would restart from `arc.startChapter` and overwrite every chapter. | `apps/web/src/features/studio/ArcBoard.tsx:32-35, 67-71`; `apps/worker/src/jobs/studio/writeArc.ts:95-97, 104-105` | Confirmed |
| M-4 | **`studio_canon_update` writes directly and may corrupt an unrelated bible entry.** Spec F12/AC-09.6 requires a proposed patch that the Owner approves. Here the patch is applied immediately. When `violation.ruleTitle` does not exactly match an entry title, it falls back to **the first non-dropped entry** and overwrites its title and body. | `apps/worker/src/jobs/studio/review.ts:105-108, 125-146` | Confirmed |
| M-5 | **No optimistic lock on Studio chapters** (Review Focus 4). `StudioChapterSchema` has no `version`. `writeArc` writes chapter text with `set(..., {merge:true})` without comparing versions. Only the ledger is version-checked. | `apps/worker/src/jobs/studio/writeArc.ts:142-157`; `packages/shared/src/schemas/studio.ts` (no `version` on studio chapter) | Confirmed |
| M-6 | **Continuous listening stops after one bundle.** Spec F5.4 requires rebuilding the bundle when ≤ 1 chapter remains. `handleEnded` only shows a notice, and prefetch runs only once, at "Nghe". With K = 4, playback stops after 5 chapters even when more audio exists. | `apps/web/src/features/player/PlayerController.ts:198-204`; `apps/web/src/main.tsx:70-96` | Confirmed |
| M-7 | **"Nghe tiếp" ignores the saved position.** `startListening` never passes `atSec` from `progress.positionSec`, so playback always starts at 0:00 of the chapter. | `apps/web/src/main.tsx:90-95`; `apps/web/src/features/library/StoryPage.tsx:62, 88` | Confirmed |
| M-8 | **The audio cache never evicts.** Every downloaded MP3 is stored with `pinned = true` and never unpinned. `evictAudioLru` skips pinned rows, so the cache grows until the browser quota is hit. AC-04.5 fails. | `apps/web/src/main.tsx:61`; `apps/web/src/storage/cache.ts:65-77` (l.73) | Confirmed |
| M-9 | **Queue starvation.** `claimNextJob` fetches only the top 20 queued jobs by priority, then filters out `runAfter` in the future, the `--only` filter and `noGpu` tts jobs. If 20 higher-priority jobs are ineligible (for example 20+ backoff or tts jobs while running `--no-gpu`), eligible jobs never run. | `apps/worker/src/data/jobs.ts:67-91` | Confirmed (logic) |
| M-10 | **`tts_range` overwrites active jobs.** `createJobDoc` uses `.set()` unconditionally. A running or queued `tts:` job is reset to `queued` with its lease cleared, which can cause duplicate synthesis. This contradicts API_SPEC §3.2 (skip active jobs). | `apps/worker/src/jobs/tts.ts:167-177`; `apps/worker/src/data/jobs.ts:28-50` | Confirmed |
| M-11 | **File-handle leak in the long-running worker.** `createLogger()` opens a new `pino.destination` (SonicBoom) **for every job** and never closes it. Thousands of tts prefetch jobs will exhaust file descriptors. | `apps/worker/src/runner/queue.ts:39`; `apps/worker/src/log.ts:25-34` | Confirmed (code) |
| M-12 | **No adapters for the Owner's actual sources.** The Owner named faloo, coucdoctruyen, bientruyen, audiotruyenfull and truyendichfull. Implemented adapters are truyenfull, tangthuvien and biquge. Tasks T0.7/T3.2 required asking the Owner first. | `apps/worker/src/sources/registry.ts:5-9`; `packages/shared/src/sources.ts` | Confirmed |
| M-13 | **Nothing is under version control.** No commits locally, and the GitHub repo is empty. Every task's "commit" step was skipped. There is no history or rollback point, and a single disk failure loses all the code. | `.git/refs/heads` empty, no `.git/index` | Confirmed |
| M-14 | **Gemini "thinking" tokens are not counted.** Only `promptTokenCount` and `candidatesTokenCount` are recorded. The default model `gemini-2.5-flash` also emits `thoughtsTokenCount`, which is billed and also uses up `maxOutputTokens`, so budgets and cost are under-reported (FR-08). | `apps/worker/src/ai/gateway.ts:77-79`; default models in `apps/worker/src/data/ai.ts` | Likely (depends on model and thinking config) |
| M-15 | **iOS may block `play()`.** `loadAndPlay` awaits up to 5 sequential Firestore reads and Drive downloads (~10 MB each) *before* calling `audio.play()`. The audio element is created lazily and never unlocked inside the tap gesture, so iOS Safari will likely reject `play()` with `NotAllowedError`. A slow first play is guaranteed either way. | `apps/web/src/features/player/PlayerController.ts:84-89, 122`; `apps/web/src/main.tsx:41-44` | Potential (must test on iPhone; S1 results were never recorded) |

---

## 4. Minor Issues

| # | Issue | File:line |
|---|---|---|
| m-1 | The logs directory resolves to `D:\Projects\logs` (one level too high) instead of `D:\Projects\NovelVerse\logs`. Test runs also write `j-high` / `j-transient` entries into it. | `apps/worker/src/log.ts:9`; observed in `D:\Projects\logs\worker-2026-11-28.jsonl` |
| m-2 | `reclaimExpiredLeases` runs only at startup. Spec requires every 5 minutes. | `apps/worker/src/runner/queue.ts:106` |
| m-3 | `currentJobId` is never assigned, so the heartbeat never reports the current job. | `apps/worker/src/runner/queue.ts:103, 112` |
| m-4 | The Reader daily TTS quota is consumed before the cache-hit check and again on every retry attempt. | `apps/worker/src/jobs/tts.ts:64-72` vs `:96` |
| m-5 | `finally` deletes the tmp WAVs on any error, so the checkpoint only helps after a hard crash, not after a transient retry. | `apps/worker/src/jobs/tts.ts:156-158` |
| m-6 | Failover can mix GPU and CPU voices inside one chapter. `audioKey` records only the last provider. | `apps/worker/src/tts/synthesize.ts:52-62` |
| m-7 | The captcha regex matches the bare word "captcha" anywhere in the page, so a page with a reCAPTCHA comment form can falsely fail as `SOURCE_BLOCKED`. | `apps/worker/src/sources/politeFetch.ts:28, 120` |
| m-8 | Firestore is accessed directly from 23 job files (`getAdminDb()` + `db.doc`), not only from `data/`. This weakens the D-23 VPS-portability boundary (NFR-6). | `apps/worker/src/jobs/**` |
| m-9 | The default TTS model is VieNeu **v3-Turbo**, while D-05 chose the **0.5B Apache-2.0** model. The license change was never recorded in PRODUCT_DECISIONS. | `apps/worker/tts-sidecar/server.py:19-20`; `MODEL_VERSIONS.md` |
| m-10 | `audioReadyCount` is updated on the story, but the catalog is not rebuilt, so the library grid shows stale audio counts. | `apps/worker/src/data/audio.ts:74-99` |
| m-11 | The violation status `rewritten` diverges from the spec's `fixed_chapter`. | `packages/shared/src/schemas/studio.ts:161`; `apps/web/src/data/studio.ts:240` |
| m-12 | The web bundle is a single 1.2 MB chunk (Vite warning). That is slow on 4G for first load (AC-03.1). | build output |
| m-13 | `SECURITY_REQUIREMENTS.md §12` (written by Antigravity) marks SEC-61 and others as verified although M-2 shows otherwise, and the rules tests never ran here. Treat that section as unverified. | `docs/SECURITY_REQUIREMENTS.md:133-142` |

---

## 5. Missing Requirements

| Requirement | Status |
|---|---|
| S1 (iOS background audio), S3 (Drive on iPhone), S4 (live adapter) results recorded in PRODUCT_DECISIONS (T0.4, T0.6, T0.7) | **Not recorded.** Only S2 appears in `MODEL_VERSIONS.md`. |
| AC-04.1 iPhone 60-minute background acceptance (T2.6) | No evidence; blocked by C-1 and M-6. |
| Bundle rolling and continuous prefetch (F5.4) | Missing (M-6). |
| Resume listening at the saved second | Missing (M-7). |
| Owner approval of canon patches (F12, AC-09.6) | Missing (M-4). |
| Arc resume after violations resolved (F12, AC-09.5/09.6 flow) | Missing (M-3). |
| Studio chapter optimistic lock (Review Focus 4) | Missing (M-5). |
| Adapters for the Owner's chosen sites | Missing (M-12). |
| Periodic stale-lease recovery (API_SPEC §3.2) | Partial (m-2). |
| Version control and commits per task | Missing (M-13). |

---

## 6. Test Results (executed in an isolated copy; no source modified)

| Check | Result |
|---|---|
| `pnpm install --frozen-lockfile` | ✅ OK; lockfile passes supply-chain policy |
| `pnpm -r typecheck` (shared, web, worker) | ✅ Pass |
| `pnpm lint` | ✅ 0 problems |
| `vitest eslint.config.test.ts` | ✅ 7/7 |
| `@novelverse/shared` tests | ✅ 16/16 (7 files) |
| `@novelverse/web` tests | ✅ 32/32 (14 files) |
| `@novelverse/worker` tests | ⚠️ 17 passed, 22 failed, 5 skipped. **All 22 failures need the Firestore emulator**: errors are `Could not load the default credentials` and `FIRESTORE_EMULATOR_HOST is required`. The emulator JAR download was blocked by this environment's network allowlist (`storage.googleapis.com`). This is not a code verdict. |
| `firebase/tests/rules.test.ts` | ⛔ Not run (emulator unavailable) |
| `pnpm audit --prod --audit-level=high` | ✅ No known vulnerabilities |
| `vite build` | ✅ Builds; ⚠️ chunk > 500 kB |
| Deployed bundle inspection | Confirms C-1. Only one `AIza…` key is present (the Firebase web key, expected). No Gemini key leaked (SEC-10 OK). |

**Coverage gap that let C-1, C-2, M-1 and M-2 through:**
- Tests inject a GIS token stub.
- Tests seed `members.uid`, which production never writes.
- Rules tests use `setDoc` instead of the real `enqueue` transaction.
- Rules tests never run the `deleteMyData` query.

**Owner should run on the laptop** (where the emulator works): `pnpm test` and `pnpm test:rules`.

---

## 7. File References
Every finding above lists exact `path:line`. Summary index:
- **Web:**
  - `storage/drive.ts:32,40-64`
  - `index.html`
  - `main.tsx:41-44,61,70-96`
  - `data/jobs.ts:66-69`
  - `data/progress.ts:65-80`
  - `data/members.ts:13-24`
  - `storage/cache.ts:65-77`
  - `features/player/PlayerController.ts:84-89,122,198-204`
  - `features/studio/ArcBoard.tsx:32-35,67-71`
  - `features/library/StoryPage.tsx:62,88`
  - `data/studio.ts:240`
- **Worker:**
  - `data/jobs.ts:28-50,67-91,136-141`
  - `data/audio.ts:18-23,74-99`
  - `data/members.ts:4-15`
  - `runner/queue.ts:39,42-48,103,106,112`
  - `log.ts:9,25-34`
  - `jobs/tts.ts:55-73,96,156-158,167-177`
  - `jobs/studio/writeArc.ts:95-97,104-105,142-157`
  - `jobs/studio/review.ts:105-108,125-146`
  - `ai/gateway.ts:77-79`
  - `sources/politeFetch.ts:28,120`
  - `sources/registry.ts:5-9`
  - `tts/synthesize.ts:52-62`
  - `tts-sidecar/server.py:19-20`
- **Rules:** `firebase/firestore.rules:54-56,116`
- **Tests masking bugs:** `apps/worker/src/runner/queue.test.ts:26`

---

## 8. Recommended Fixes (not implemented — awaiting approval)

1. **C-1:**
   - Load `https://accounts.google.com/gsi/client` (async script in `index.html`, or dynamic load inside `requestGisToken`). CSP already allows `accounts.google.com`.
   - Request the first token inside a user gesture (the "Nghe" or "Đọc" tap).
   - Add one test that fails when `globalThis.google` is absent and no requester is configured.
2. **C-2:** Pick one approach:
   - (a) have the worker look up the Owner by email: get the job creator's email from `profiles/{uid}.email`, or store `createdByEmail` on the job and validate it in rules; or
   - (b) on first sign-in, have a worker job (or an Owner-only path) write `members/{email}.uid`.
   
   Remove the hand-seeded `uid` from tests so they reproduce production.
3. **M-1:**
   - Reader `enqueue`: use `setDoc` with create semantics and treat `permission-denied`/`already-exists` as `"exists"`; or
   - add the rule `allow get: if active() && resource == null`; better, use a create-only path.
   - Surface errors instead of `void`.
4. **M-2:** Delete progress by ID (`progress/{uid}_{storyId}` for each story on the shelf or in the catalog), or change the rule to `resource.data.uid == request.auth.uid`. Add a rules test for `deleteMyData`.
5. **M-3 / M-5:**
   - Use the deterministic job ID `studio_write_arc:{project}:{arc}` and `resumeJob` (keeps the checkpoint).
   - Move the arc back to `approved` when no open critical violations remain.
   - After resolution, continue from `k+1` (the chapter that was fixed is kept).
   - Add `version` to studio chapters and compare-and-set before writing.
6. **M-4:** Store the canon patch in `job.result` and apply it only from an Owner "Duyệt" action. Never fall back to an arbitrary entry: when there is no match, propose a new entry.
7. **M-6 / M-7:**
   - In `handleTimeUpdate`, when entering the last part, build the next bundle (keep the current position).
   - Re-run `planPrefetch` on every chapter boundary.
   - Pass `atSec = progress.positionSec` when the saved mode is `listen`.
8. **M-8:** Pin only the parts of the current bundle, and unpin on bundle change. Call `evictAudioLru(settings.clientAudioCacheMB)`.
9. **M-9:** Query `status == queued && runAfter <= now` with an index on (status, runAfter, priority), or paginate until a claimable job is found.
10. **M-10:** Reuse the web's `decideEnqueueAction` logic in the worker (create if missing, skip if active).
11. **M-11:** Create one logger at worker start and derive `child()` loggers per job. Rotate by date inside a single destination.
12. **M-12:** Ask the Owner for the 2–3 priority sites from their list and add adapters with real fixtures.
13. **M-13:** `git add` (secrets are already ignored; run gitleaks first), make the first commit, push to the private repo, and commit per task from now on.
14. **M-14:** Include `thoughtsTokenCount` in the output and cost, or set an explicit thinking budget per feature.
15. **M-15:** Create and unlock the `<audio>` element inside the tap handler (`play()` first, then swap `src`), or start playing the first chapter as soon as it downloads and append the rest later.
16. **Minor items:** fix `resolveLogsDir` (`../../../logs`); reclaim leases every 5 minutes; set `currentJobId`; consume the Reader quota after the cache check and only once per job; tighten the captcha detection; record the VieNeu v3-Turbo decision and license in PRODUCT_DECISIONS; rebuild the catalog after audio changes; code-split the Studio and Owner routes.

---

## 9. Final Verdict

**Not ready for acceptance.** MVP acceptance criteria 1 (iPhone listening), 2 (a Reader uses the app 7 days) and 3 (a Studio arc) cannot be met while C-1 and C-2 stand.

Recommended order:
1. Fix **C-1, C-2, M-1, M-13** (small, high-leverage).
2. Run `pnpm test` and `pnpm test:rules` on the laptop with the emulator.
3. Do the on-device S1/T2.6 check.
4. Fix **M-3 … M-8** before using the Studio and before daily listening.
5. Re-review after those fixes.
