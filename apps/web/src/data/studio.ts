import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  runTransaction,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  ArcSchema,
  BibleEntrySchema,
  LedgerDiffSchema,
  LedgerSchema,
  ResearchReportSchema,
  SkillSchema,
  StudioChapterSchema,
  StudioProjectSchema,
  ViolationSchema,
  estimateSkillTokens,
  sha256Hex,
  slugify,
  type Arc,
  type BibleEntry,
  type Ledger,
  type LedgerDiff,
  type ResearchReport,
  type Skill,
  type StudioChapter,
  type StudioProject,
  type Violation,
} from '@novelverse/shared';
import { getFirestoreDb } from './firebase.js';

function pad4(no: number): string {
  return String(no).padStart(4, '0');
}

export async function listSkills(): Promise<Skill[]> {
  const snap = await getDocs(query(collection(getFirestoreDb(), 'skills'), orderBy('updatedAt', 'desc')));
  return snap.docs.map((d) => SkillSchema.parse({ ...d.data(), id: d.id }));
}

export async function saveSkill(input: {
  id?: string;
  name: string;
  description: string;
  content: string;
  fileName: string;
}): Promise<Skill> {
  const now = new Date().toISOString();
  const id = input.id || slugify(input.name) || `skill-${Date.now()}`;
  const db = getFirestoreDb();
  const prev = input.id ? await getDoc(doc(db, 'skills', id)) : null;
  const skill = SkillSchema.parse({
    id,
    name: input.name.trim(),
    description: input.description.trim(),
    content: input.content,
    estTokens: estimateSkillTokens(input.content),
    fileName: input.fileName,
    createdAt: (prev?.data()?.createdAt as string | undefined) ?? now,
    updatedAt: now,
  });
  await setDoc(doc(db, 'skills', id), skill);
  return skill;
}

export async function deleteSkill(id: string): Promise<void> {
  await deleteDoc(doc(getFirestoreDb(), 'skills', id));
}

export async function listStudioProjects(): Promise<StudioProject[]> {
  const snap = await getDocs(
    query(collection(getFirestoreDb(), 'studioProjects'), orderBy('updatedAt', 'desc')),
  );
  return snap.docs.map((d) => StudioProjectSchema.parse({ ...d.data(), id: d.id }));
}

export async function getStudioProject(projectId: string): Promise<StudioProject | null> {
  const snap = await getDoc(doc(getFirestoreDb(), 'studioProjects', projectId));
  if (!snap.exists()) return null;
  return StudioProjectSchema.parse({ ...snap.data(), id: snap.id });
}

export async function createStudioProject(input: {
  title: string;
  mode: 'original' | 'fanfic';
  genres: string[];
  targetChapters: number;
  sourceStoryId?: string;
  skillIds?: string[];
}): Promise<StudioProject> {
  const now = new Date().toISOString();
  const id = `${slugify(input.title) || 'project'}-${Date.now().toString(36)}`;
  const project = StudioProjectSchema.parse({
    id,
    title: input.title.trim(),
    mode: input.mode,
    genres: input.genres,
    targetChapters: input.targetChapters,
    sourceStoryId: input.sourceStoryId,
    skillIds: input.skillIds ?? [],
    status: 'draft',
    language: 'vi',
    imagePromptsEnabled: false,
    createdAt: now,
    updatedAt: now,
  });
  await setDoc(doc(getFirestoreDb(), 'studioProjects', id), project);
  return project;
}

export async function updateStudioProject(
  projectId: string,
  patch: Partial<
    Pick<
      StudioProject,
      | 'title'
      | 'genres'
      | 'targetChapters'
      | 'synopsis'
      | 'skillIds'
      | 'imagePromptsEnabled'
      | 'status'
      | 'visualStyle'
      | 'characterCards'
    >
  >,
): Promise<void> {
  await updateDoc(doc(getFirestoreDb(), 'studioProjects', projectId), {
    ...patch,
    updatedAt: new Date().toISOString(),
  });
}

export async function listResearchReports(projectId: string): Promise<ResearchReport[]> {
  const snap = await getDocs(collection(getFirestoreDb(), `studioProjects/${projectId}/research`));
  return snap.docs
    .map((d) => ResearchReportSchema.parse({ ...d.data(), id: d.id }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function listBibleEntries(projectId: string): Promise<BibleEntry[]> {
  const snap = await getDocs(collection(getFirestoreDb(), `studioProjects/${projectId}/bible`));
  return snap.docs.map((d) => BibleEntrySchema.parse({ ...d.data(), id: d.id }));
}

export async function saveBibleEntry(
  projectId: string,
  entry: Omit<BibleEntry, 'updatedAt' | 'version'> & { version?: number },
): Promise<BibleEntry> {
  const next = BibleEntrySchema.parse({
    ...entry,
    version: (entry.version ?? 0) + 1,
    updatedAt: new Date().toISOString(),
  });
  await setDoc(doc(getFirestoreDb(), `studioProjects/${projectId}/bible/${next.id}`), next);
  return next;
}

export async function listArcs(projectId: string): Promise<Arc[]> {
  const snap = await getDocs(
    query(collection(getFirestoreDb(), `studioProjects/${projectId}/arcs`), orderBy('no', 'asc')),
  );
  return snap.docs.map((d) => ArcSchema.parse({ ...d.data(), id: d.id }));
}

export async function saveArc(projectId: string, arc: Arc): Promise<void> {
  const valid = ArcSchema.parse(arc);
  await setDoc(doc(getFirestoreDb(), `studioProjects/${projectId}/arcs/${valid.id}`), valid);
}

export async function listStudioChapters(projectId: string): Promise<StudioChapter[]> {
  const snap = await getDocs(
    query(collection(getFirestoreDb(), `studioProjects/${projectId}/chapters`), orderBy('no', 'asc')),
  );
  return snap.docs.map((d) => StudioChapterSchema.parse(d.data()));
}

async function reopenResolvedNeedsReviewArc(projectId: string, chapterNo: number): Promise<void> {
  const [arcs, violations] = await Promise.all([listArcs(projectId), listViolations(projectId)]);
  const targetArc = arcs.find((a) => chapterNo >= a.startChapter && chapterNo <= a.endChapter);
  if (!targetArc || targetArc.status !== 'needs_review') return;
  const stillOpenCritical = violations.some(
    (v) =>
      v.status === 'open' &&
      v.severity === 'critical' &&
      v.chapterNo >= targetArc.startChapter &&
      v.chapterNo <= targetArc.endChapter,
  );
  if (!stillOpenCritical) {
    await updateDoc(doc(getFirestoreDb(), `studioProjects/${projectId}/arcs/${targetArc.id}`), {
      status: 'approved',
    });
  }
}

export async function saveManualStudioChapter(
  projectId: string,
  chapterNo: number,
  text: string,
  expectedVersion?: number,
): Promise<void> {
  const db = getFirestoreDb();
  const now = new Date().toISOString();
  const clean = text.trim();
  const textHash = await sha256Hex(clean);
  const wordCount = clean ? clean.split(/\s+/).length : 0;

  const chRef = doc(db, `studioProjects/${projectId}/chapters/${pad4(chapterNo)}`);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(chRef);
    const curVer = Number(snap.data()?.version ?? 1);
    if (expectedVersion !== undefined && snap.exists() && curVer !== expectedVersion) {
      throw new Error(`Xung đột phiên bản chương ${chapterNo} (kỳ vọng v${expectedVersion}, hiện tại v${curVer}).`);
    }
    tx.update(chRef, {
      text: clean,
      textHash,
      wordCount,
      version: curVer + 1,
      status: 'edited',
      needsRecheck: true,
      updatedAt: now,
    });
  });

  const all = await listStudioChapters(projectId);
  const batch = writeBatch(db);
  for (const ch of all) {
    if (ch.no > chapterNo) {
      batch.update(doc(db, `studioProjects/${projectId}/chapters/${pad4(ch.no)}`), {
        needsRecheck: true,
        updatedAt: now,
      });
    }
  }
  const ledgerRef = doc(db, `studioProjects/${projectId}/ledgers/current`);
  const ledgerSnap = await getDoc(ledgerRef);
  if (ledgerSnap.exists()) {
    batch.update(ledgerRef, { stale: true, updatedAt: now });
  }
  await batch.commit();
}

export async function acceptPendingRewrite(projectId: string, chapter: StudioChapter): Promise<void> {
  if (!chapter.pendingRewrite) return;
  const db = getFirestoreDb();
  const now = new Date().toISOString();
  const clean = chapter.pendingRewrite.text.trim();
  const textHash = await sha256Hex(clean);
  const wordCount = clean ? clean.split(/\s+/).length : 0;

  const chRef = doc(db, `studioProjects/${projectId}/chapters/${pad4(chapter.no)}`);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(chRef);
    const curVer = Number(snap.data()?.version ?? 1);
    if (snap.exists() && curVer !== chapter.version) {
      throw new Error(`Chương ${chapter.no} vừa được sửa bởi phiên bản mới (v${curVer}).`);
    }
    tx.update(chRef, {
      text: clean,
      textHash,
      wordCount,
      version: curVer + 1,
      status: 'edited',
      needsRecheck: true,
      pendingRewrite: deleteField(),
      updatedAt: now,
    });
  });

  const batch = writeBatch(db);
  for (const vid of chapter.pendingRewrite.violationIds) {
    batch.update(doc(db, `studioProjects/${projectId}/violations/${vid}`), {
      status: 'fixed_chapter',
    });
  }
  await batch.commit();
  await reopenResolvedNeedsReviewArc(projectId, chapter.no);
}

export async function cancelPendingRewrite(projectId: string, chapterNo: number): Promise<void> {
  await updateDoc(doc(getFirestoreDb(), `studioProjects/${projectId}/chapters/${pad4(chapterNo)}`), {
    pendingRewrite: deleteField(),
    updatedAt: new Date().toISOString(),
  });
}

export async function getCurrentLedger(projectId: string): Promise<Ledger | null> {
  const snap = await getDoc(doc(getFirestoreDb(), `studioProjects/${projectId}/ledgers/current`));
  if (!snap.exists()) return null;
  return LedgerSchema.parse({ ...snap.data(), id: 'current' });
}

export async function listLedgerDiffs(projectId: string): Promise<LedgerDiff[]> {
  const snap = await getDocs(collection(getFirestoreDb(), `studioProjects/${projectId}/ledgerDiffs`));
  return snap.docs
    .map((d) => LedgerDiffSchema.parse({ ...d.data(), id: d.id }))
    .sort((a, b) => a.chapterNo - b.chapterNo);
}

export async function listViolations(projectId: string): Promise<Violation[]> {
  const snap = await getDocs(collection(getFirestoreDb(), `studioProjects/${projectId}/violations`));
  return snap.docs
    .map((d) => ViolationSchema.parse({ ...d.data(), id: d.id }))
    .sort((a, b) => a.chapterNo - b.chapterNo);
}

export async function approvePendingCanonPatch(projectId: string, violation: Violation): Promise<void> {
  const patch = violation.pendingCanonPatch;
  if (!patch) return;
  const db = getFirestoreDb();
  const now = new Date().toISOString();
  const entryRef = doc(db, `studioProjects/${projectId}/bible/${patch.entryId}`);
  const prevSnap = await getDoc(entryRef);
  const prevVer = prevSnap.exists() ? Number(prevSnap.data()?.version ?? 0) : 0;

  const entry = BibleEntrySchema.parse({
    id: patch.entryId,
    kind: patch.kind,
    title: patch.title,
    body: patch.body,
    keys: (prevSnap.data()?.keys as string[] | undefined) ?? [],
    alwaysInclude: Boolean(prevSnap.data()?.alwaysInclude),
    version: prevVer + 1,
    suggestionState: 'edited',
    updatedAt: now,
  });

  const batch = writeBatch(db);
  batch.set(entryRef, entry);
  batch.update(doc(db, `studioProjects/${projectId}/violations/${violation.id}`), {
    status: 'accepted_canon',
    pendingCanonPatch: deleteField(),
  });
  if (patch.synopsisPatch) {
    batch.update(doc(db, `studioProjects/${projectId}`), {
      synopsis: patch.synopsisPatch,
      updatedAt: now,
    });
  }
  await batch.commit();
  await reopenResolvedNeedsReviewArc(projectId, violation.chapterNo);
}

export async function rejectPendingCanonPatch(projectId: string, violationId: string): Promise<void> {
  await updateDoc(doc(getFirestoreDb(), `studioProjects/${projectId}/violations/${violationId}`), {
    pendingCanonPatch: deleteField(),
  });
}

export async function dismissViolation(projectId: string, violationId: string, chapterNo?: number): Promise<void> {
  await updateDoc(doc(getFirestoreDb(), `studioProjects/${projectId}/violations/${violationId}`), {
    status: 'dismissed',
    pendingCanonPatch: deleteField(),
  });
  if (chapterNo !== undefined) {
    await reopenResolvedNeedsReviewArc(projectId, chapterNo);
  }
}
