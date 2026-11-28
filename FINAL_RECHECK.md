# FINAL_RECHECK — NovelVerse (independent re-review after `RECHECK_FIXES.md`)

- **Reviewer:** Claude (independent, read-only)
- **Date:** 2026-11-28, 21:55–22:30 (UTC+7)
- **Code reviewed:** current `D:\Projects\NovelVerse`, re-staged 21:54. Changed since the last recheck:
  - 19 files under `apps/`;
  - `firebase/firestore.rules` and `firebase/tests/rules.test.ts`;
  - in `packages/shared`: `schemas/studio.ts`, `schemas/schemas.test.ts` and `sources.ts`;
  - two new source adapters, `faloo.ts` and `bientruyen.ts`.
- **GitHub repo:** still has no commits.
- **Inputs:** `CLAUDE_CODE_RECHECK.md`, `RECHECK_FIXES.md`, the specs in `docs/`, and the source.
- **Rules followed:**
  - No source, config, schema or dependency changed.
  - Nothing committed, pushed or deployed.
  - Secret files (`.env`, `.env.local`, `.secrets/`) not read.
  - Antigravity's claims were checked against the code; none was accepted without checking.

---

## 1. Overall Verdict: **PASS WITH ISSUES**

All six findings N-1..N-6 are fixed in the code, and I verified each one. No critical or security defect is left open.

One **major functional defect** was found in this pass (F-1). It also existed in both earlier reviews, and I missed it then:
- After a job with a fixed ID has finished or failed, the Owner cannot queue it again.
- The Firestore rules reject the overwrite.
- This breaks three things:
  - sharing the library again with a Reader you removed;
  - writing an arc again after its job failed;
  - requesting audio again after a TTS job failed.
- It lasts until maintenance deletes the old job (30 days for done jobs, 90 for failed ones).

It is not a security hole and nothing is lost. But it should be fixed before day-to-day use, so the verdict is not a clean PASS.

---

## 2. N-1 … N-6 verification

| ID | Original problem | Fix in code (verified) | Regression tests | Verdict |
|---|---|---|---|---|
| **N-1** Critical | `null` written into `.optional()` fields made Studio unloadable | Schema: `packages/shared/src/schemas/studio.ts:135` `pendingRewrite: …nullish()` and `:187` `pendingCanonPatch: …nullish()`. Writes: `apps/web/src/data/studio.ts:274, 291, 341, 355, 362` now use `deleteField()`, every one inside `tx.update` / `batch.update` / `updateDoc` (valid use). Existing docs that already contain `null` now parse too. | `schemas.test.ts` (missing / `null` / valid); `apps/web/src/data/studio.test.ts` (approve → reject → dismiss → accept → cancel) | **FIXED** |
| **N-2** Security | Reader could set `profiles.email` to the Owner's email; worker trusted it | Worker: `apps/worker/src/data/members.ts:4-21` takes the email from Firebase Admin Auth `getUser(uid)` and requires `emailVerified && !disabled`. `profiles` is no longer read for authorization, and the `members.uid` fallback is gone. Rules: `firebase/firestore.rules:46-55` — create requires `uid == auth.uid` and `email == token.email` (lowercased); update cannot change `uid` or `email`. The web client's profile write (`apps/web/src/data/auth.ts:52-63`) sends exactly `uid` + lowercased `email`, so normal login still passes. | `rules.test.ts:92-93` (Reader cannot set the Owner's email or uid); worker tests with mocked `getUser` | **FIXED** (see F-2: errors are swallowed) |
| **N-3** Major | "Viết Arc" did nothing when the job was waiting in `needs_input` | `apps/web/src/data/jobs.ts:55-99` adds `enqueueOrResume`, which resumes `needs_input`/`paused_quota` jobs with `tx.update({status, runAfter})` (allowed by the rules) and leaves `queued`/`running` alone. `ArcBoard.tsx:32-42` uses it for every arc status and shows the right message for each outcome. | `jobs.test.ts` (state matrix); `studioUi.test.tsx` | **FIXED**, but its "create" branch hits F-1 |
| **N-4** Minor | Reader quota skipped on a retry if attempt 0 failed before charging | `apps/worker/src/jobs/tts.ts:93-108` charges whenever `!owner && !ckpt.quotaCharged` and checkpoints `quotaCharged: true` right after. Later chunk checkpoints keep it (`:121-123`). A cache hit still returns before charging (m-4 kept). | `tts.test.ts` (retry without flag charges once; with flag doesn't) | **FIXED** |
| **N-5** Minor | GPU and CPU voices could mix across retries | `apps/worker/src/tts/synthesize.ts:44-51` throws away saved chunks when the checkpoint's provider ≠ the current provider (old checkpoints without a provider are also thrown away, which is the safe choice). `:71-86` deletes old WAVs on a mid-run failover and checkpoints straight away. `tts.ts:121-123` saves `providerId`. I traced the edge case where failover happens on chunk 0 (`:87-88`): the provider index is updated, so chunks stay consistent. | `synthesize.test.ts` (same provider keeps chunks; different provider resets) — 20/20 pass here | **FIXED** |
| **N-6** Potential | `ended` from the silent unlock WAV could start the wrong chapter | `PlayerController.ts:293-298`: `handleEnded` ignores the event while `src` is the silent WAV, and also when `audioEl.ended === false` (a late stale event). | `player.test.tsx`; **and in real headless Chrome** (real `PlayerController`): at a 0 ms gap, which reproduced the bug last time, chapter 10 now stays on 10 (`loads:[10]`). Rolling from one bundle to the next still works (10→13), and so does resume-at-second. | **FIXED** (iPhone timing still untested) |

---

## 3. Newly discovered defects

### F-1 (MAJOR, pre-existing, confirmed from code; not run here): the Owner cannot re-queue a finished or failed job that has a fixed ID
- **Evidence:**
  - `apps/web/src/data/jobs.ts:146` (`enqueue`, Owner path) and `:86` (`enqueueOrResume`, "create" branch) call `tx.set(ref, fullDoc)` when the existing job is `done`, `failed` or `cancelled`.
  - On a document that already exists, Firestore evaluates that `set` as an **update**.
  - `firebase/firestore.rules:127-128` lets the Owner update only `['status','payload','attempts','runAfter']`.
  - Overwriting changes `createdAt` and removes the fields the worker added (`finishedAt`, `error`, `checkpoint`, `workerId`, `leaseUntil`, `result` — `apps/worker/src/data/jobs.ts:215-267`). `diff().affectedKeys()` counts both changed and removed keys, so the write is **denied** (`permission-denied`).
- **Where it bites:**
  - `MembersPage.tsx:116/122` uses fixed IDs `share_library:<email>` and `unshare_library:<email>`. Share → unshare → share again fails.
  - `ArcBoard.tsx:33` uses `studio_write_arc:<project>:<arc>`. Re-running an arc whose job failed (for example because a critical violation is still open) fails.
  - The Owner re-requesting a `tts:<story>:<no>:<voice>` job that failed (for example `TTS_UNAVAILABLE` after 3 attempts) fails.
- **Duration:** until `maintenance.ts:42-43` deletes the old job (30 days for done/cancelled, 90 for failed).
- **Why the tests pass:** the web data layer is mocked, and no rules test covers the Owner overwriting a finished job.
- **Confidence:** high, from Firestore rules semantics. I could not run it because the emulator is unavailable here. One rules test (below) would settle it.

### F-2 (MINOR, new, confirmed from code): any Auth lookup error makes the Owner "not Owner"
- `apps/worker/src/data/members.ts:15-17` turns every `getUser` error into `false`, without logging it.
- `apps/worker/src/runner/queue.ts:45-49` then fails the job with `FORBIDDEN`. That code is **permanent** (`packages/shared/src/jobs.ts:32-35`), so a single Wi-Fi drop or Auth API hiccup permanently fails an Owner job (import, translate, Studio, backup) with a misleading message.
- For the Owner's own `tts` jobs, it applies Reader limits instead.
- Not a security problem (it fails closed).

### F-3 (RISK): the new faloo/bientruyen adapters were only tested on hand-written HTML
- `apps/worker/src/sources/sites/faloo.ts` and `bientruyen.ts`, with tests in `sites.test.ts`.
- GBK decoding goes through `politeFetch.ts:39-61` (fine). Paid VIP chapters are marked locked or fail with `SOURCE_BLOCKED`; they are never bypassed.
- No real page from either site has been checked, so the selectors may not match. coucdoctruyen, audiotruyenfull and truyendichfull are still missing (M-12, partial).

No other regressions found in:
- Firestore rules;
- worker authorization;
- Studio loading and writing;
- arc resume and duplicate jobs (`queued`/`running` stay untouched);
- Reader quota;
- TTS provider consistency;
- playback transitions.

---

## 4. Security assessment

| Check | Result |
|---|---|
| Reader → Owner escalation via `profiles` (N-2) | **Closed** in both the worker and the rules. Owner identity now comes only from Firebase Auth plus `members/{email}`. |
| Reader can create only shared-story `tts` jobs, with a fixed key shape and ID | Unchanged and correct (`firestore.rules:107-124`). |
| Reader can read or list only their own jobs | Unchanged. `get` on a non-existent ID reveals only whether a job ID exists (negligible). |
| Profile: Reader can delete own data, cannot change `uid`/`email` | Correct (`:46-55`). |
| Secrets in the web bundle | `check:bundle` passes. The GIS script and its CSP allowance are present in `dist/index.html`. |
| Dependencies | `pnpm audit --prod --audit-level=high`: no known vulnerabilities. |
| Remaining security-relevant weakness | F-2 fails closed (availability only). No open security defect. |

---

## 5. Test results (run here, 2026-11-28 ~22:20)

| Command | Result |
|---|---|
| `pnpm -r typecheck` (shared, web, worker) | **PASS** |
| `pnpm lint` | **PASS** |
| `vitest run eslint.config.test.ts` | **7/7 PASS** |
| `pnpm --filter @novelverse/shared test` | **17/17 PASS** (7 files) |
| `pnpm --filter @novelverse/web test` | **38/38 PASS** (15 files) |
| Worker tests that need no emulator (synthesize, sources, sites incl. faloo/bientruyen, vieneu, drive) | **20/20 PASS** (5 files) |
| Worker tests that need the Firestore emulator | **NOT RUN.** The emulator download returns HTTP 403 in this environment (rechecked at 22:2x). |
| `pnpm test:rules` | **NOT RUN** (same reason) |
| `pnpm --filter @novelverse/web build` | **PASS**. Largest chunk `vendor-firestore` 447 KB. |
| `check:bundle` | **PASS** |
| `pnpm audit --prod --audit-level=high` | **PASS** (no known vulnerabilities) |
| Headless Chrome, real `PlayerController` | Race at 0/5/20/50/150/300 ms: always plays the requested chapter. MP3 bundle rolling 10→13 ✓. Resume-at-second ✓. |

**Antigravity's emulator results:**
- **What it reports:** worker 51/51 and rules 7/7.
- **Supporting evidence:** the laptop's `firestore-debug.log` (updated 21:46, "Dev App Server is now running") shows an emulator run, which fits that claim.
- **Not independently confirmed:** I could not reproduce the run here.
- **Mock limit:** the worker tests mock `getUser`, so the real Admin Auth call has not been exercised against Firebase.

---

## 6. Remaining blockers and risks

| # | Item | Type | Blocks acceptance? |
|---|---|---|---|
| 1 | F-1: Owner cannot re-queue finished or failed fixed-ID jobs | Major defect | **Yes**, should be fixed first |
| 2 | M-13: nothing committed to git or pushed to GitHub | Process | **Yes**: the milestone has no recoverable baseline |
| 3 | Emulator suites (worker + rules) not independently run | Verification gap | Needs one run on the laptop after F-1 |
| 4 | M-15 / S1: iPhone Safari background, lock screen and app-switch listening | Device test | Yes for the listening milestone; cannot be done from here |
| 5 | F-2: Auth errors turn into permanent FORBIDDEN | Minor | No |
| 6 | F-3 / M-12: adapters unverified against live pages; 3 of your 5 sites still missing | Risk / partial | No (Import from the Inbox still works) |
| 7 | Deploy the new `firestore.rules` and web build | Ops | Needed before the N-2 rules part protects production |

---

## 7. Exact recommended fixes

1. **F-1:** re-queue a finished job by **updating only allowed fields** instead of overwriting the document.
   - In `apps/web/src/data/jobs.ts` (`enqueue` at `:140-147`, and the "create" branch of `enqueueOrResume` at `:85-97`): when `snap.exists()`, call `tx.update(ref, { status: 'queued', payload, attempts: 0, runAfter: now })`. Keep `tx.set(ref, fullDoc)` only for `!snap.exists()`.
   - Make the worker clear stale `error`/`checkpoint`/`result` on claim, or ignore them when `attempts === 0`. The rules stay unchanged.
   - Test: add to `firebase/tests/rules.test.ts` that the Owner can re-queue a `done` job with that update, and that a full `set` is denied (documents the behavior).
2. **F-2:** in `apps/worker/src/data/members.ts:15-17`:
   - return `false` only for `auth/user-not-found`;
   - for any other error, throw `new JobError('TRANSIENT', …)` so the queue retries, and log the error.
   - Optional: cache the uid→owner result for 5–10 minutes.
3. **M-13:** make the first commit (with the pre-commit secret hook from SEC-15) and push.
4. On the laptop:
   - run `pnpm test` (with the emulator) and `pnpm test:rules`;
   - deploy the rules and hosting;
   - run the iPhone test (S1).
5. **F-3:** give me (or Antigravity) one real story page and one chapter page from faloo and bientruyen to turn into fixtures, plus sample URLs for the three missing sites.

---

## 8. Milestone acceptance recommendation

**Conditional acceptance: do not sign off yet.**

| Acceptance criterion | Met? |
|---|---|
| No unresolved critical or security defects | ✅ Yes |
| All major fixes verified | ✅ N-1..N-6 verified in code (N-6 also in Chrome) |
| Relevant tests passing | ⚠️ Partly. Everything runnable here passes. The emulator suites are verified only by Antigravity's report and the laptop log. |

**Sign off once:**
1. F-1 is fixed with its rules test;
2. the code is committed and pushed;
3. `pnpm test` + `pnpm test:rules` pass on the laptop;
4. the iPhone listening test is recorded.

F-2 and F-3 can follow in the next milestone.

No changes were made during this review.
