# CLAUDE_CODE_RECHECK — NovelVerse (after Antigravity's review fixes)

- **Reviewer:** Claude (independent recheck, read-only)
- **Date:** 2026-11-28
- **Scope:** every finding in `CLAUDE_CODE_REVIEW.md` (C-1..C-2, M-1..M-15, m-1..m-13), checked against the code now in `D:\Projects\NovelVerse`, plus anything new the fixes introduced. Antigravity's own claims are in `REVIEW_FIXES.md`. This report checks those claims against the code.
- **Code source:** the laptop folder (staged 2026-11-28 20:08). The GitHub repo `nvb-07-wbai/novelverse-platform` still has **no commits**.
- **Rules followed:** no source, config, schema or dependency changed; nothing committed, pushed or deployed. Secret files (`.env`, `.env.local`, `.secrets/`) were not read.

---

## 1. Overall Assessment: **FAIL** (much improved)

Most of the original findings are genuinely fixed. The two original critical bugs (Drive token, Owner identification) are fixed in code. Continuous listening, resume-at-second and cache eviction now work; I ran the real `PlayerController` in headless Chrome to confirm. The Studio arc-resume, canon-approval and version-lock fixes are mostly right.

It still fails for one reason: **a Studio project stops loading after the Owner's first review action.** Dismissing a violation, approving or rejecting a canon patch, or accepting or cancelling a rewrite writes `null` into a field that the shared schema only allows to be missing. After that, every read of that project's violations or chapters throws. The canon part of this bug is new. The rewrite part was already there in the first review and I missed it.

The C-2 fix also introduced a new security hole. The worker now trusts an email field that Readers can write themselves.

| Area | Status |
|---|---|
| Library + listening (web) | Fixed in code; still needs the iPhone test |
| Worker queue / TTS / logging | Fixed, with two small gaps |
| Studio | **Broken after the first review action** (N-1) |
| Security | **New hole: Readers can be treated as the Owner by the worker** (N-2) |

---

## 2. Critical Issues

### N-1 (NEW + pre-existing, CONFIRMED): writing `null` makes the whole Studio project unloadable
- **Evidence:**
  - `packages/shared/src/schemas/studio.ts:187`: `pendingCanonPatch: PendingCanonPatchSchema.optional()`.
  - `packages/shared/src/schemas/studio.ts:135`: `pendingRewrite: PendingRewriteSchema.optional()`.
  - `.optional()` allows the field to be missing, but rejects `null`.
- **Where `null` gets written** (`apps/web/src/data/studio.ts`):
  - `pendingCanonPatch: null` at `:340` (approve), `:354` (reject) and `:361` (dismiss). This is new.
  - `pendingRewrite: null` at `:273` (accept rewrite) and `:290` (cancel rewrite). This was already in the first review and I missed it.
- **What reads those fields** (all use `.parse`):
  - `listViolations` (`studio.ts:311`) and `listStudioChapters` (`studio.ts:182`) on the web.
  - In the worker: `writeArc.ts:162`, `review.ts:48`, `review.ts:102`, `review.ts:160`, `context.ts:157` and `publish.ts:71`.
- **How I verified it:** I ran the real schemas with `tsx`.
  - `ViolationSchema.safeParse({... pendingCanonPatch: null})` gives `FAIL: pendingCanonPatch Invalid input: expected object, received null`.
  - `StudioChapterSchema.safeParse({... pendingRewrite: null})` gives `FAIL: pendingRewrite ... received null`.
- **What the Owner sees:**
  1. They click "Bỏ qua" on any violation.
  2. `dismissViolation` then calls `reopenResolvedNeedsReviewArc`, which calls `listViolations`. That throws, so the arc is never reopened.
  3. `StudioWorkspacePage.refresh()` uses `Promise.all` (`StudioWorkspacePage.tsx:59-68`), which rejects. On the next visit the page sits on "Đang tải Studio Project…" forever.
  4. After accepting a rewrite, worker jobs that parse chapters (write, check, context, publish) keep failing.
  5. Recovering requires manually deleting the field in the Firestore console.
- **Why the tests pass:** `studioUi.test.tsx` and `publishVisualUi.test.tsx` mock the data layer, so no test parses a document containing `null`.
- **Fix (small):** use `.nullish()` for these two fields (or write `deleteField()` instead of `null`). Add one test that parses each schema with the field set to `null`.

---

## 3. Major Issues

### N-2 (NEW, CONFIRMED, security): a Reader can make the worker treat them as the Owner
- **Evidence:**
  - `apps/worker/src/data/members.ts:4-11`: `isOwnerUid(uid)` reads `profiles/{uid}.email` and returns true if `members/{thatEmail}` is the active Owner.
  - `firebase/firestore.rules:46-47`: `match /profiles/{uid} { allow read, write: if self(uid); }`. There is no check on which fields are written, so the `email` field is client-controlled.
- **Attack:**
  1. A signed-in Reader runs `setDoc(doc(db,'profiles',myUid), {email:'<owner email>'}, {merge:true})`. The rules allow it.
  2. Their `tts` jobs (created as `createdBy == myUid`) reach `tts.ts:55`, where `isOwnerUid(job.createdBy)` now returns true.
  3. That skips the prefetch-window check (`tts.ts:56-63`) and the daily Reader quota (`tts.ts:94`).
  4. The rules only let a Reader create `tts` jobs for shared stories with any `chapterNo`. So they can queue every chapter of every shared story and keep the laptop GPU busy indefinitely.
- **Limits:** private stories are still protected by the rules (`sharedStory()` check on create). Non-tts job types are still blocked by the rules. So this is privilege escalation inside the worker, not a data leak.
- **Fix:** do not trust client-written data for authorization. Either:
  - in the worker, take the email from Firebase Auth: `getAuth().getUser(uid).email`; or
  - in the rules, require `request.resource.data.email == request.auth.token.email.lower()` on create and forbid changing `email` on update.

  The first option is more robust. Add a rules test that a Reader cannot set someone else's email on their profile.

### N-3 (NEW, CONFIRMED): after resolving violations in the panel, "Viết Arc" does nothing
- **Evidence:**
  - `reopenResolvedNeedsReviewArc` (`apps/web/src/data/studio.ts:185-200`) switches the arc to `approved` once no critical violations are open.
  - The arc's write job is still in `needs_input`, set by `writeArc.ts:271` and `data/jobs.ts:223-225`.
  - `ArcBoard.writeArc` (`ArcBoard.tsx:32-38`) only calls `resumeJob` when `arc.status === 'needs_review'`. For an `approved` arc it calls `enqueue` with the same deterministic ID. `enqueue` sees `needs_input` in `ACTIVE_STATUSES` (`apps/web/src/data/jobs.ts:43, 96-97`) and returns `'exists'`, yet the UI still shows "Đã xếp hàng viết …".
- **Workaround:** resume the job from the Jobs page.
- **Note:** the main path is currently masked by N-1, because `reopenResolvedNeedsReviewArc` throws first. Once N-1 is fixed, this becomes the next thing the Owner hits.
- **Fix:** in `writeArc`, call `resumeJob(id)` whenever the existing job is `needs_input` or `paused_quota`, whatever the arc status.

---

## 4. Minor Issues

| ID | Status | Evidence | Note |
|---|---|---|---|
| N-4 (new) | CONFIRMED | `apps/worker/src/jobs/tts.ts:66-76, 94` | The m-4 fix charges a Reader's quota only when `job.attempts === 0`. If attempt 0 fails before reaching the charge, the retry never charges. Failure points before the charge: Drive download (`:69`), no healthy TTS provider (`:76`, `TTS_UNAVAILABLE`, transient). Fix: decide on `!ckpt?.quotaCharged` alone, and save the checkpoint `{quotaCharged:true}` immediately after charging. |
| N-5 (m-6 partial) | CONFIRMED | `apps/worker/src/tts/synthesize.ts:61-70`; checkpoint saves only chunk numbers | Re-synthesis after a mid-chapter failover works within one run. But on a retry, chunks made by the GPU in the earlier run are kept while new ones come from the CPU provider (tts.ts only passes healthy providers), so voices can still mix and `audioKey` names the CPU provider. Fix: store `providerId` in the checkpoint and discard chunks made by another provider. |
| N-6 (risk) | POTENTIAL | `PlayerController.ts:83-101, 290-305` | The silent WAV played to unlock audio fires `ended`. In Chrome I confirmed it does. If `ended` arrives after `activeSession` is set, `handleEnded` starts a second `loadAndPlay` at `state.chapterNo + 1`. I reproduced this in Chrome only with a 0 ms gap: chapter 10 was requested and chapter 2 played. With ≥5 ms (the real app first waits for a Firestore read) it did not happen. Safari timing is unknown. Cheap guard: ignore `ended` while `src` is the silent WAV. |
| m-8 | Not fixed (accepted) | `getAdminDb()` still in `jobs/**` | Fine for now; only matters for the VPS move. |
| — | Note | `firestore.rules:117` `resource == null` | Lets a member check whether a job ID exists. Negligible. |

---

## 5. Recheck of the original findings

| ID | Antigravity says | My verdict | Evidence |
|---|---|---|---|
| C-1 GIS not loaded | Fixed | **Fixed** | `index.html:9` loads the GIS script; the built `dist/index.html` contains it; the CSP in `firebase.json` allows `accounts.google.com`. `drive.ts:56-122` waits for the SDK and retries with a consent prompt. Not testable here: that `VITE_GOOGLE_CLIENT_ID` is set in `.env.local` (I don't read secrets). |
| C-2 `members.uid` | Fixed | **Fixed, but opens N-2** | `members.ts:4-18`, `jobs.ts:184-186`. |
| M-1 Reader enqueue blocked | Fixed | **Fixed** | `web/data/jobs.ts:78-89` (plain `setDoc`, permission-denied treated as exists); `rules:117`; the warning is no longer swallowed (`main.tsx:94-96`). |
| M-2 "Xóa dữ liệu của tôi" | Fixed | **Fixed** | `rules:55-56`; rules test `rules.test.ts:100-106`. |
| M-3 Arc resume | Fixed | **Partly**: worker fixed, UI broken (N-3), and masked by N-1 | `writeArc.ts:121-141, 158-174`. |
| M-4 Canon auto-apply | Fixed | **Fixed in logic, broken by N-1** | `review.ts:106-139` now stores a pending patch and no longer falls back to an unrelated entry; approval happens in `studio.ts:315-350`. |
| M-5 Chapter version lock | Fixed | **Fixed** | `writeArc.ts:17-40`, `studio.ts:215-231, 259-275`, `ChapterEditor.tsx:27`. |
| M-6 Bundle rolling | Fixed | **Fixed (Chrome-verified)** | Real `PlayerController` with real MP3 bundles in Chrome: bundles rolled 10→13 and 10→13→16, and stopped with "Chưa có audio – chương 18" at the end. iPhone background playback still untested. |
| M-7 Resume at second | Fixed | **Fixed (Chrome-verified)** | `StoryPage.tsx:94-97`, `PlayerController.ts:182-193`. |
| M-8 Cache never evicts | Fixed | **Fixed** | `cache.ts:79-93`, `main.tsx:86-97`. |
| M-9 Queue starvation | Fixed | **Fixed** | `data/jobs.ts:117-159` pages through the queue. |
| M-10 `tts_range` overwrite | Fixed | **Fixed** | `data/jobs.ts:53-88`, `tts.ts:181-192`. |
| M-11 Logger leak | Fixed | **Fixed** | `log.ts:41-69`, `queue.ts:125, 156`. |
| M-12 Adapters for your sites | Open | **Open** | Waits for sample HTML/URLs from you. |
| M-13 No git commits | Open | **Open** | GitHub repo still empty; nothing committed locally either. |
| M-14 Thinking tokens | Fixed | **Fixed** | `gateway.ts:57-61, 85-87`. |
| M-15 iOS play() gesture | Code change | **Needs iPhone test** (+ risk N-6) | `PlayerController.ts:83-101`, `main.tsx:139`. |
| m-1 Log folder | Fixed | **Fixed** | `log.ts:8-10`; `logs/` is in `.gitignore`. |
| m-2 Lease reclaim timer | Fixed | **Fixed** | `queue.ts:126-128`. |
| m-3 currentJobId | Fixed | **Fixed** | `queue.ts:41, 93, 139-141`. |
| m-4 Quota on cache hit | Fixed | **Fixed, new gap N-4** | `tts.ts:87-104`. |
| m-5 Keep WAV checkpoint | Fixed | **Fixed** | `tts.ts:120-172`. |
| m-6 Voice mixing | Fixed | **Partly** (N-5) | `synthesize.ts:61-70`. |
| m-7 Captcha regex | Fixed | **Fixed** | `politeFetch.ts:28-29`. |
| m-8 | Not done | **Accepted** | — |
| m-9 D-05 doc | Fixed | **Fixed** | `docs/PRODUCT_DECISIONS.md:38-42`. |
| m-10 Catalog rebuild | Fixed | **Fixed** (per diff of `audio.ts`) | — |
| m-11 `rewritten`→`fixed_chapter` | Fixed | **Fixed** | Schema and UI agree. |
| m-12 Bundle size | Fixed | **Fixed (rebuilt here)** | Largest chunk: `vendor-firestore` 446 KB; `index` 154 KB. |
| m-13 SECURITY §12 | Fixed | **Fixed**, but should now mention N-2 | `docs/SECURITY_REQUIREMENTS.md:134+`. |

---

## 6. Missing Requirements (still open)
- Source adapters for faloo, coucdoctruyen, bientruyen, audiotruyenfull and truyendichfull (M-12).
- A first git commit and push (M-13).
- iPhone Safari test: lock screen, switch apps, 60 minutes (S1 / M-15).
- Spike results S1, S3 and S4 are still unrecorded.

---

## 7. Test Results (run here, 2026-11-28 20:15)

| Command | Result |
|---|---|
| `pnpm -r typecheck` | PASS |
| `pnpm lint` | PASS |
| `vitest run eslint.config.test.ts` | 7/7 PASS |
| `@novelverse/shared` tests | 16/16 PASS |
| `@novelverse/web` tests | 34/34 PASS |
| Worker unit tests that need no emulator (synthesize, sources, vieneu, drive, sites) | 17/17 PASS |
| Worker tests that need the Firestore emulator | Not runnable here: the emulator download is blocked (HTTP 403) |
| `pnpm test:rules` | Not runnable here, for the same reason |
| `pnpm --filter @novelverse/web build` + `check:bundle` | PASS; GIS script present in `dist/index.html` |
| Real-browser checks (headless Chrome, real `PlayerController`, real MP3) | Bundle rolling ✓; resume at second ✓; silent-WAV race reproduced only at a 0 ms gap (N-6) |
| Schema checks with `tsx` | N-1 reproduced for both fields |

**Antigravity's emulator results:** Antigravity reports worker 49/49 and rules 7/7 on the emulator. `firestore-debug.log` on the laptop shows the emulator ran at 20:03 with the expected rule denials, which is consistent with that claim. I could not re-run it here. None of those tests covers N-1, N-2 or N-3.

---

## 8. Recommended Fixes (in order, all small)
1. **N-1:** change `pendingCanonPatch` and `pendingRewrite` to `.nullish()` in `packages/shared/src/schemas/studio.ts`, and add parse tests with `null`. About 2 lines plus a test.
2. **N-2:** in the worker's `isOwnerUid`, get the email from Firebase Admin Auth instead of `profiles`. Optionally also lock `profiles.email` in the rules, with a rules test.
3. **N-3:** in `ArcBoard.writeArc`, call `resumeJob(id)` whenever the job is waiting (`needs_input` or `paused_quota`).
4. **N-4:** charge the Reader quota based on the checkpoint, not `attempts === 0`.
5. Commit and push (M-13); run `pnpm test` and `pnpm test:rules` on the laptop; test on the iPhone (M-15).
6. Optional: N-5 (save the provider in the checkpoint) and N-6 (ignore `ended` from the silent WAV).

---

## 9. Final Verdict

**FAIL, close to PASS WITH ISSUES.** 24 of the 30 original findings are fixed and verified in code, 4 are still open or need the device, and 2 are only partly fixed. Fixing N-1 and N-2 (both small) would, in my assessment, move the build to **PASS WITH ISSUES**, leaving only the items that need your input or your iPhone (M-12, M-13, M-15).

No changes were made. I'll wait for your approval before fixing anything.
