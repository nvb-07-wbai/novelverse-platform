export interface StoryMeta {
  title: string;
  author: string;
  description: string;
  coverUrl?: string;
  sourceTags: string[];
  status: 'ongoing' | 'completed' | 'unknown';
  language: string;
}

export interface ChapterRef {
  no: number;
  title: string;
  url: string;
  locked: boolean;
}

export interface SourceAdapter {
  readonly site: string;
  readonly domains: readonly string[];
  readonly minDelayMs: number;
  fetchStory(url: string): Promise<StoryMeta>;
  listChapters(url: string): Promise<ChapterRef[]>;
  fetchChapter(ref: ChapterRef): Promise<string>;
}
