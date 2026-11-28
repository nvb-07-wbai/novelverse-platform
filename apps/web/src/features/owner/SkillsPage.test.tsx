import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SkillsPage } from './SkillsPage.js';

const mocks = vi.hoisted(() => ({
  listSkills: vi.fn(async () => []),
  saveSkill: vi.fn(async () => ({
    id: 'sk-1',
    name: 'Test Skill',
    description: '',
    content: 'ABC',
    estTokens: 1,
    fileName: 'sk.md',
    createdAt: '',
    updatedAt: '',
  })),
  deleteSkill: vi.fn(async () => undefined),
}));

vi.mock('../../data/studio.js', () => ({
  listSkills: mocks.listSkills,
  saveSkill: mocks.saveSkill,
  deleteSkill: mocks.deleteSkill,
}));

describe('SkillsPage (T4.1)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('rejects files over 50 KB and allows valid skill submission', async () => {
    const { container } = render(<SkillsPage />);
    await waitFor(() => expect(mocks.listSkills).toHaveBeenCalled());

    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const huge = new File([new Uint8Array(51 * 1024).fill(65)], 'big.md', { type: 'text/markdown' });
    fireEvent.change(input, { target: { files: [huge] } });
    expect(await screen.findByText(/vượt quá giới hạn 50 KB/)).toBeTruthy();

    fireEvent.change(screen.getByPlaceholderText(/Tên skill/i), { target: { value: 'Tiên Hiệp Chậm' } });
    fireEvent.change(screen.getByPlaceholderText(/Nội dung hướng dẫn/i), {
      target: { value: 'Giữ nhịp tu luyện chắc chắn' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu Skill' }));
    await waitFor(() => expect(mocks.saveSkill).toHaveBeenCalledWith(expect.objectContaining({ name: 'Tiên Hiệp Chậm' })));
  });
});
