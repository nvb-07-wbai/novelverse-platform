import type { Arc, BibleEntry, ResearchReport, StudioProject } from '@novelverse/shared';

export function buildResearchPrompt(project: StudioProject, useWeb: boolean) {
  return {
    system: [
      'Bạn là biên tập viên tiểu thuyết mạng giàu kinh nghiệm. Hãy phân tích thể loại và đưa ra báo cáo nghiên cứu thị trường/motifs bằng tiếng Việt dưới dạng JSON.',
      useWeb ? 'Lưu ý: hiện đang dùng tri thức nền (grounding web sẽ mở ở bản sau).' : '',
    ]
      .filter(Boolean)
      .join('\n'),
    content: JSON.stringify({
      title: project.title,
      mode: project.mode,
      genres: project.genres,
      targetChapters: project.targetChapters,
    }),
  };
}

export function buildDraftBiblePrompt(
  project: StudioProject,
  research: ResearchReport,
  fanficContext?: { sourceTitle: string; glossaryText: string; sampleExcerpt: string },
) {
  return {
    system:
      'Bạn là kiến trúc sư thế giới truyện. Tạo World Bible gồm các mục: hard_rule (luật bất biến), character, power_system, world, faction, style. Trả về JSON.',
    content: JSON.stringify({
      project: {
        title: project.title,
        mode: project.mode,
        genres: project.genres,
        targetChapters: project.targetChapters,
      },
      research: research.report,
      fanficContext,
    }),
  };
}

export function buildSynopsisPrompt(project: StudioProject, bible: BibleEntry[]) {
  return {
    system:
      'Dựa trên World Bible, hãy viết 3 phương án cốt truyện tổng (options: tuple 3 chuỗi markdown ngắn gọn tiếng Việt) khác biệt rõ về hướng phát triển. Trả về JSON.',
    content: JSON.stringify({
      title: project.title,
      genres: project.genres,
      targetChapters: project.targetChapters,
      bible: bible.map((b) => ({ kind: b.kind, title: b.title, body: b.body })),
    }),
  };
}

export function buildStoryOutlinePrompt(project: StudioProject, bible: BibleEntry[]) {
  return {
    system:
      'Chia truyện thành các Arc mạch lạc sao cho tổng số chương xấp xỉ targetChapters. Mỗi arc cần title, goal, ending rõ ràng, chapters_estimate > 0. Trả về JSON.',
    content: JSON.stringify({
      title: project.title,
      synopsis: project.synopsis ?? '',
      targetChapters: project.targetChapters,
      bible: bible.map((b) => ({ kind: b.kind, title: b.title, body: b.body })),
    }),
  };
}

export function buildArcOutlinePrompt(project: StudioProject, arc: Arc, bible: BibleEntry[]) {
  return {
    system: `Lập dàn ý từng chương từ chương ${arc.startChapter} đến chương ${arc.endChapter} cho Arc "${arc.title}". Giữ đúng goal và ending của Arc. Trả về JSON.`,
    content: JSON.stringify({
      arc,
      synopsis: project.synopsis ?? '',
      bible: bible.map((b) => ({ kind: b.kind, title: b.title, body: b.body })),
    }),
  };
}
