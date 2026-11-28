import { lazy, StrictMode, Suspense, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Chapter } from '@novelverse/shared';
import { AppShell } from './app/AppShell.js';
import { RequireRole } from './app/guards.js';
import { navigate, usePathname } from './app/router.js';
import { signIn, signOut, watchAuthState, type AuthState, type Session } from './data/auth.js';
import { enqueue } from './data/jobs.js';
import { saveProgress } from './data/progress.js';
import { getAudioAsset, getSettingsApp, getSettingsTts } from './data/settings.js';
import { getAsset, getChapter, listChapters } from './data/stories.js';
import { LibraryPage } from './features/library/LibraryPage.js';
import { ShelfPage } from './features/library/ShelfPage.js';
import { StoryPage } from './features/library/StoryPage.js';
import { UsageWidget } from './features/owner/UsageWidget.js';
import { LiveWorkerBadge } from './features/owner/WorkerBadge.js';
import { PlayerBar } from './features/player/PlayerBar.js';
import { PlayerController } from './features/player/PlayerController.js';
import { enqueuePrefetch, planPrefetch } from './features/player/prefetch.js';
import { ProfilePage } from './features/profile/ProfilePage.js';
import { ReaderPage } from './features/reader/ReaderPage.js';
import { getAudio, pinOnlyAudioAssets, putAudio } from './storage/cache.js';
import { downloadBlob, warmDriveToken } from './storage/drive.js';
import './styles/app.css';

const GlossaryPage = lazy(() => import('./features/owner/GlossaryPage.js').then((m) => ({ default: m.GlossaryPage })));
const ImportPage = lazy(() => import('./features/owner/ImportPage.js').then((m) => ({ default: m.ImportPage })));
const InboxImportPage = lazy(() =>
  import('./features/owner/InboxImportPage.js').then((m) => ({ default: m.InboxImportPage })),
);
const JobsPage = lazy(() => import('./features/owner/JobsPage.js').then((m) => ({ default: m.JobsPage })));
const MembersPage = lazy(() => import('./features/owner/MembersPage.js').then((m) => ({ default: m.MembersPage })));
const MonitorPage = lazy(() => import('./features/owner/MonitorPage.js').then((m) => ({ default: m.MonitorPage })));
const SettingsPage = lazy(() => import('./features/owner/SettingsPage.js').then((m) => ({ default: m.SettingsPage })));
const SkillsPage = lazy(() => import('./features/owner/SkillsPage.js').then((m) => ({ default: m.SkillsPage })));
const StoryAdminPage = lazy(() =>
  import('./features/owner/StoryAdminPage.js').then((m) => ({ default: m.StoryAdminPage })),
);
const NewProjectPage = lazy(() =>
  import('./features/studio/NewProjectPage.js').then((m) => ({ default: m.NewProjectPage })),
);
const ProjectListPage = lazy(() =>
  import('./features/studio/ProjectListPage.js').then((m) => ({ default: m.ProjectListPage })),
);
const StudioWorkspacePage = lazy(() =>
  import('./features/studio/StudioWorkspacePage.js').then((m) => ({ default: m.StudioWorkspacePage })),
);

let activePlayerStoryId = '';
let activePlayerSession: Session | null = null;
let activeChapters: Chapter[] = [];
let activeBundleSize = 2;
let cachedMaxBytes = 500 * 1024 * 1024;
const loadedChapterAssetIds = new Map<number, string>();
let sharedController: PlayerController | undefined;

async function triggerContinuousPrefetch(session: Session, storyId: string, chapterNo: number): Promise<void> {
  const settings = await getSettingsTts();
  const n = session.role === 'owner' ? settings.prefetchOwner : settings.prefetchReader;
  if (!activeChapters.some((c) => c.no >= chapterNo + n)) {
    const fetched = await listChapters(storyId, { from: chapterNo, size: Math.max(n + 2, 10) }).catch(() => []);
    if (fetched.length > 0) {
      const byNo = new Map(activeChapters.map((c) => [c.no, c]));
      for (const ch of fetched) byNo.set(ch.no, ch);
      activeChapters = [...byNo.values()].sort((a, b) => a.no - b.no);
    }
  }
  const jobs = planPrefetch({
    storyId,
    chapters: activeChapters,
    from: chapterNo,
    n,
    voiceProfileId: settings.voiceProfileId,
  });
  await enqueuePrefetch(jobs, (type, payload, opts) =>
    enqueue(type, payload, { ...opts, isOwner: session.role === 'owner' }),
  );
}

function getPlayerController(): PlayerController {
  if (!sharedController) {
    const audioEl = typeof document !== 'undefined' ? document.createElement('audio') : ({} as HTMLAudioElement);
    sharedController = new PlayerController({
      audioEl,
      saveProgress: (chapterNo, positionSec) =>
        activePlayerStoryId
          ? saveProgress({ storyId: activePlayerStoryId, chapterNo, mode: 'listen', scrollRatio: 0, positionSec })
          : Promise.resolve(),
      onChapterChange: (chapterNo) => {
        const keepIds: string[] = [];
        for (const [no, assetId] of loadedChapterAssetIds.entries()) {
          if (no >= chapterNo - 1 && no <= chapterNo + activeBundleSize + 1) {
            keepIds.push(assetId);
          }
        }
        if (keepIds.length > 0) {
          void pinOnlyAudioAssets(keepIds, cachedMaxBytes).catch(() => undefined);
        }
        if (activePlayerSession && activePlayerStoryId) {
          void triggerContinuousPrefetch(activePlayerSession, activePlayerStoryId, chapterNo).catch((err) => {
            console.warn('[prefetch]', err);
          });
        }
      },
      fetchChapterBlob: async (no) => {
        if (!activePlayerStoryId) return null;
        const ch = await getChapter(activePlayerStoryId, no);
        if (!ch || ch.audio.status !== 'ready' || !ch.audio.audioKey) return null;
        const audioMeta = await getAudioAsset(ch.audio.audioKey);
        if (!audioMeta) return null;
        loadedChapterAssetIds.set(no, audioMeta.assetId);
        let blob = await getAudio(audioMeta.assetId).catch(() => null);
        if (!blob) {
          const asset = await getAsset(audioMeta.assetId);
          if (!asset) return null;
          blob = await downloadBlob(asset.driveFileId, 'audio/mpeg');
          await putAudio(audioMeta.assetId, blob, true, cachedMaxBytes).catch(() => undefined);
        }
        return { blob, durationSec: audioMeta.durationSec };
      },
    });
  }
  return sharedController;
}

async function startListening(
  session: Session,
  storyId: string,
  storyTitle: string,
  chapterNo: number,
  chapters: Chapter[],
  atSec = 0,
) {
  activePlayerStoryId = storyId;
  activePlayerSession = session;
  activeChapters = chapters;
  loadedChapterAssetIds.clear();
  const ctrl = getPlayerController();
  ctrl.unlockPlaybackGesture();
  void warmDriveToken();

  const [settings, settingsApp] = await Promise.all([getSettingsTts(), getSettingsApp().catch(() => null)]);
  activeBundleSize = settings.bundleSize;
  cachedMaxBytes = (settingsApp?.clientAudioCacheMB ?? 500) * 1024 * 1024;
  void triggerContinuousPrefetch(session, storyId, chapterNo).catch((err) => {
    console.warn('[prefetch]', err);
  });
  await ctrl.loadAndPlay({
    storyId,
    storyTitle,
    startChapterNo: chapterNo,
    bundleSize: settings.bundleSize,
    atSec,
  });
}

function renderRoute(session: Session, path: string) {
  if (path === '/shelf') {
    return <ShelfPage onOpenStory={(id) => navigate(`/story/${id}`)} />;
  }
  if (path === '/profile') {
    return <ProfilePage email={session.email} role={session.role} />;
  }
  if (path.startsWith('/story/')) {
    const storyId = decodeURIComponent(path.slice('/story/'.length));
    return (
      <StoryPage
        storyId={storyId}
        isOwner={session.role === 'owner'}
        onReadChapter={(id, no) => navigate(`/read/${id}/${no}`)}
        onListenChapter={(id, title, no, chs, atSec) => void startListening(session, id, title, no, chs, atSec)}
        onGenerateAudioRange={async (id, from, to) => {
          await enqueue('tts_range', { storyId: id, from, to }, { isOwner: true });
        }}
        onBack={() => navigate('/')}
      />
    );
  }
  if (path.startsWith('/read/')) {
    const parts = path.slice('/read/'.length).split('/');
    const storyId = decodeURIComponent(parts[0] ?? '');
    const chapterNo = Number(parts[1] ?? 1) || 1;
    return (
      <ReaderPage
        storyId={storyId}
        chapterNo={chapterNo}
        onNavigateChapter={(no) => navigate(`/read/${storyId}/${no}`)}
        onBackToStory={() => navigate(`/story/${storyId}`)}
      />
    );
  }
  if (path === '/studio' || path.startsWith('/studio/')) {
    return (
      <RequireRole session={session} role="owner">
        <Suspense fallback={<p className="nv-muted">Đang tải Studio...</p>}>
          {path === '/studio' && (
            <ProjectListPage
              onOpenProject={(id) => navigate(`/studio/${id}`)}
              onNewProject={() => navigate('/studio/new')}
              onOpenSkills={() => navigate('/owner/skills')}
            />
          )}
          {path === '/studio/new' && (
            <NewProjectPage
              onCreated={(id) => navigate(`/studio/${id}`)}
              onCancel={() => navigate('/studio')}
            />
          )}
          {path !== '/studio' && path !== '/studio/new' && (
            <StudioWorkspacePage
              projectId={decodeURIComponent(path.slice('/studio/'.length))}
              onBack={() => navigate('/studio')}
            />
          )}
        </Suspense>
      </RequireRole>
    );
  }
  if (path.startsWith('/owner')) {
    return (
      <RequireRole session={session} role="owner">
        <Suspense fallback={<p className="nv-muted">Đang tải trang quản trị...</p>}>
          {path === '/owner/skills' && <SkillsPage />}
          {path === '/owner/members' && <MembersPage />}
          {path === '/owner/inbox' && <InboxImportPage />}
          {path === '/owner/import' && <ImportPage />}
          {path === '/owner/stories' && (
            <StoryAdminPage onOpenGlossary={(id) => navigate(`/owner/glossary/${id}`)} />
          )}
          {path.startsWith('/owner/glossary/') && (
            <GlossaryPage storyId={decodeURIComponent(path.slice('/owner/glossary/'.length))} />
          )}
          {path === '/owner/jobs' && <JobsPage />}
          {path === '/owner/monitor' && <MonitorPage />}
          {path === '/owner/settings' && <SettingsPage />}
        </Suspense>
      </RequireRole>
    );
  }
  return (
    <LibraryPage
      isOwner={session.role === 'owner'}
      onOpenStory={(id) => navigate(`/story/${id}`)}
    />
  );
}

export function App() {
  const [authState, setAuthState] = useState<AuthState>({ status: 'loading' });
  const currentPath = usePathname();

  useEffect(() => watchAuthState(setAuthState), []);

  const headerStatus =
    authState.status === 'authenticated' && authState.session.role === 'owner' ? (
      <>
        <UsageWidget />
        <LiveWorkerBadge />
      </>
    ) : undefined;

  return (
    <>
      <AppShell
        authState={authState}
        currentPath={currentPath}
        onSignIn={() => void signIn()}
        onSignOut={() => void signOut()}
        onNavigate={navigate}
        headerStatus={headerStatus}
        renderContent={renderRoute}
      />
      {authState.status === 'authenticated' && <PlayerBar controller={getPlayerController()} />}
    </>
  );
}

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
