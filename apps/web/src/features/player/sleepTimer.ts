export type SleepOption = 15 | 30 | 60 | 'chapter' | null;

export class SleepTimer {
  private timer: ReturnType<typeof setTimeout> | undefined;
  private mode: SleepOption = null;

  get currentMode(): SleepOption {
    return this.mode;
  }

  set(option: SleepOption, onExpire: () => void): void {
    this.clear();
    this.mode = option;
    if (typeof option === 'number') {
      this.timer = setTimeout(() => {
        this.mode = null;
        onExpire();
      }, option * 60 * 1000);
    }
  }

  onChapterBoundary(onExpire: () => void): boolean {
    if (this.mode !== 'chapter') return false;
    this.mode = null;
    onExpire();
    return true;
  }

  clear(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
    this.mode = null;
  }
}
