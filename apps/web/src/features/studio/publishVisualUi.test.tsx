import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { StudioChapter, StudioProject } from '@novelverse/shared';
import { ImagePromptsTab } from './ImagePromptsTab.js';
import { PublishDialog } from './PublishDialog.js';

const mockEnqueue = vi.hoisted(() => vi.fn(async () => 'job-pub'));

vi.mock('../../data/jobs.js', () => ({
  enqueue: mockEnqueue,
}));

const fanficProject: StudioProject = {
  id: 'p1',
  title: 'Đồng Nhân Lục',
  mode: 'fanfic',
  genres: ['Tiên Hiệp'],
  targetChapters: 10,
  status: 'writing',
  language: 'vi',
  skillIds: [],
  imagePromptsEnabled: true,
  visualStyle: {
    medium: 'digital ink',
    line: 'fine line',
    palette: 'jade',
    lighting: 'moonlight',
    mood: 'epic',
    style_prompt: 'wuxia digital painting',
    negative_prompt: 'blurry',
  },
  characterCards: [
    {
      character_id: 'mc',
      appearance: 'dark hair',
      outfit: 'azure robe',
      signature: 'sword',
      prompt_fragment: 'young cultivator in azure robe',
    },
  ],
  coverPrompts: [],
  createdAt: '2026-11-27T00:00:00.000Z',
  updatedAt: '2026-11-27T00:00:00.000Z',
};

describe('PublishDialog & ImagePromptsTab (M5)', () => {
  it('requires derived confirmation before sharing fanfic to Reader (AC-09.9)', async () => {
    render(<PublishDialog project={fanficProject} />);
    fireEvent.click(screen.getByLabelText(/Chia sẻ với Reader/i));
    fireEvent.click(screen.getByRole('button', { name: 'Xuất bản ngay' }));
    expect(await screen.findByText(/cần xác nhận trước khi chia sẻ/i)).toBeTruthy();
    expect(mockEnqueue).not.toHaveBeenCalled();

    fireEvent.click(screen.getByLabelText(/Xác nhận truyện đồng nhân/i));
    fireEvent.click(screen.getByRole('button', { name: 'Xuất bản ngay' }));
    await waitFor(() =>
      expect(mockEnqueue).toHaveBeenCalledWith('studio_publish', {
        projectId: 'p1',
        visibility: 'shared',
        confirmDerived: true,
      }),
    );
  });

  it('renders composed image prompts from Visual Style + character cards', () => {
    const ch: StudioChapter = {
      no: 1,
      arcId: 'arc-01',
      title: 'C1',
      text: 'Text',
      textHash: 'h',
      wordCount: 1,
      status: 'checked',
      needsRecheck: false,
      version: 1,
      imagePrompts: [{ scene: 'Hero standing under moonlit pine', characterIds: ['mc'], aspect: '16:9' }],
      illustrationAssetIds: [],
      updatedAt: '2026-11-27T00:00:00.000Z',
    };
    render(<ImagePromptsTab project={fanficProject} chapters={[ch]} />);
    expect(screen.getByText(/Hero standing under moonlit pine/)).toBeTruthy();
    expect(screen.getByText(/young cultivator in azure robe/)).toBeTruthy();
    expect(screen.getByText(/--ar 16:9/)).toBeTruthy();
  });
});
