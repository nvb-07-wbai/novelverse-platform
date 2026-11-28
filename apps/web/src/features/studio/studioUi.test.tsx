import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ArcBoard } from './ArcBoard.js';
import { BibleEditor } from './BibleEditor.js';
import { ChapterEditor } from './ChapterEditor.js';
import { DiffView } from './DiffView.js';
import { ViolationsPanel } from './ViolationsPanel.js';

const studioMocks = vi.hoisted(() => ({
  saveBibleEntry: vi.fn(async () => undefined),
  acceptPendingRewrite: vi.fn(async () => undefined),
  cancelPendingRewrite: vi.fn(async () => undefined),
  approvePendingCanonPatch: vi.fn(async () => undefined),
  rejectPendingCanonPatch: vi.fn(async () => undefined),
  dismissViolation: vi.fn(async () => undefined),
  saveManualStudioChapter: vi.fn(async () => undefined),
  enqueue: vi.fn(async () => 'created' as const),
  enqueueOrResume: vi.fn(async () => 'created' as 'created' | 'resumed' | 'already_active'),
}));

vi.mock('../../data/studio.js', () => ({
  saveBibleEntry: studioMocks.saveBibleEntry,
  acceptPendingRewrite: studioMocks.acceptPendingRewrite,
  cancelPendingRewrite: studioMocks.cancelPendingRewrite,
  approvePendingCanonPatch: studioMocks.approvePendingCanonPatch,
  rejectPendingCanonPatch: studioMocks.rejectPendingCanonPatch,
  dismissViolation: studioMocks.dismissViolation,
  saveManualStudioChapter: studioMocks.saveManualStudioChapter,
}));

vi.mock('../../data/jobs.js', () => ({
  enqueue: studioMocks.enqueue,
  enqueueOrResume: studioMocks.enqueueOrResume,
}));

describe('Studio UI components (M4)', () => {
  it('renders DiffView with added and removed fragments', () => {
    const { container } = render(<DiffView oldText="Người chết sống lại." newText="Người chết chỉ là ảo ảnh." />);
    expect(container.querySelector('del')?.textContent).toBeTruthy();
    expect(container.querySelector('ins')?.textContent).toBeTruthy();
  });

  it('supports Keep/Edit/Drop actions in BibleEditor and warns when chapters exist', async () => {
    const refresh = vi.fn(async () => undefined);
    render(
      <BibleEditor
        projectId="p1"
        hasChapters={true}
        onRefresh={refresh}
        entries={[
          {
            id: 'e1',
            kind: 'hard_rule',
            title: 'Cấm hồi sinh',
            body: 'Luật cứng',
            keys: [],
            alwaysInclude: true,
            version: 1,
            suggestionState: 'pending',
            updatedAt: '2026-11-27T00:00:00.000Z',
          },
        ]}
      />,
    );
    expect(screen.getByText(/Project đã có chương được viết/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Giữ (Keep)' }));
    await waitFor(() =>
      expect(studioMocks.saveBibleEntry).toHaveBeenCalledWith(
        'p1',
        expect.objectContaining({ id: 'e1', suggestionState: 'kept' }),
      ),
    );
  });

  it('allows accepting pendingRewrite in ViolationsPanel and saving manual chapter edits', async () => {
    const refresh = vi.fn(async () => undefined);
    const ch = {
      no: 1,
      arcId: 'arc-01',
      title: 'C1',
      text: 'Bản cũ',
      textHash: 'h',
      wordCount: 2,
      version: 1,
      status: 'needs_review' as const,
      needsRecheck: true,
      pendingRewrite: {
        text: 'Bản mới sạch lỗi',
        rationale: 'Đã sửa',
        violationIds: ['v1'],
        createdAt: '2026-11-27T00:00:00.000Z',
      },
      imagePrompts: [],
      illustrationAssetIds: [],
      updatedAt: '2026-11-27T00:00:00.000Z',
    };

    render(<ViolationsPanel projectId="p1" chapters={[ch]} violations={[]} onRefresh={refresh} />);
    fireEvent.click(screen.getByRole('button', { name: 'Chấp nhận bản mới' }));
    await waitFor(() => expect(studioMocks.acceptPendingRewrite).toHaveBeenCalledWith('p1', ch));

    render(<ChapterEditor projectId="p1" chapters={[ch]} ledger={null} onRefresh={refresh} />);
    fireEvent.click(screen.getByRole('button', { name: 'Lưu chỉnh sửa thủ công' }));
    await waitFor(() => expect(studioMocks.saveManualStudioChapter).toHaveBeenCalledWith('p1', 1, 'Bản cũ', 1));
  });

  it('resumes needs_input job from ArcBoard even when arc status is approved (N-3)', async () => {
    studioMocks.enqueueOrResume.mockResolvedValueOnce('resumed').mockResolvedValueOnce('already_active');
    const refresh = vi.fn(async () => undefined);
    render(
      <ArcBoard
        projectId="p1"
        onRefresh={refresh}
        arcs={[
          {
            id: 'arc-01',
            no: 1,
            title: 'Khởi đầu',
            goal: 'Mục tiêu',
            ending: 'Kết thúc',
            startChapter: 1,
            endChapter: 3,
            status: 'approved',
            chapterOutlines: [],
          },
        ]}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Viết Arc' }));
    expect(await screen.findByText('Đã tiếp tục job viết arc-01.')).toBeTruthy();
    expect(studioMocks.enqueueOrResume).toHaveBeenCalledWith(
      'studio_write_arc',
      { projectId: 'p1', arcId: 'arc-01' },
      { id: 'studio_write_arc:p1:arc-01', isOwner: true },
    );

    fireEvent.click(screen.getByRole('button', { name: 'Viết Arc' }));
    expect(await screen.findByText('Job viết arc-01 đang chờ hoặc đang chạy.')).toBeTruthy();
  });
});
