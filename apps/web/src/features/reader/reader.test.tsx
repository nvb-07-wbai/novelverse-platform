import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ReaderView } from './ReaderPage.js';
import { ProfilePanel } from '../profile/ProfilePage.js';

afterEach(() => {
  cleanup();
});

describe('Reader, Progress & Profile (T1.8)', () => {
  it('renders <script>alert(1)</script> literally as plain text without executing (AC-03.3)', () => {
    render(
      <ReaderView
        storyTitle="Truyện Test"
        chapterNo={1}
        chapterTitle="Chương 1"
        text={'Đoạn đầu\n<script>alert(1)</script>\nĐoạn cuối'}
        hasPrev={false}
        hasNext={true}
        initialScrollRatio={0}
        onNavigateChapter={vi.fn()}
        onBackToStory={vi.fn()}
        onSaveProgress={vi.fn(async () => undefined)}
      />,
    );

    expect(screen.getByText(/<script>alert\(1\)<\/script>/)).toBeInTheDocument();
    expect(document.querySelector('script')).toBeNull();
  });

  it('debounces progress saves by 5 seconds and saves on unmount (AC-03.2)', async () => {
    vi.useFakeTimers();
    const onSave = vi.fn(async () => undefined);

    const { unmount } = render(
      <ReaderView
        storyTitle="Truyện Test"
        chapterNo={3}
        chapterTitle="Chương 3"
        text="Nội dung chương"
        hasPrev={true}
        hasNext={true}
        initialScrollRatio={0.6}
        onNavigateChapter={vi.fn()}
        onBackToStory={vi.fn()}
        onSaveProgress={onSave}
      />,
    );

    window.dispatchEvent(new Event('scroll'));
    expect(onSave).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(5000);
    expect(onSave).toHaveBeenCalledTimes(1);

    unmount();
    expect(onSave).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  it('calls deleteMyData when user confirms account data deletion (SEC-61)', () => {
    const onDelete = vi.fn(async () => undefined);
    render(
      <ProfilePanel
        email="reader@example.com"
        role="reader"
        onDeleteMyData={onDelete}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Xóa dữ liệu của tôi' }));
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận xóa toàn bộ dữ liệu cá nhân' }));
    expect(onDelete).toHaveBeenCalledTimes(1);
  });
});
