import type { Arc, BibleEntry, StudioProject, Violation } from '@novelverse/shared';
import type { WritingContext } from '../../jobs/studio/context.js';

export function buildWriteChapterPrompt(ctx: WritingContext) {
  const skillBlock = ctx.skills.map((s) => `### Skill: ${s.name}\n${s.content}`).join('\n\n');
  return {
    system: [
      'Bạn là tiểu thuyết gia tiếng Việt chuyên nghiệp. Viết một chương hoàn chỉnh bám sát World Bible, hard rules, Ledger nhân vật/thế giới và dàn ý chương.',
      skillBlock,
      'Trả về JSON: { "title": "Tên chương", "text": "Nội dung chương Markdown..." }.',
    ]
      .filter(Boolean)
      .join('\n\n'),
    content: JSON.stringify({
      projectTitle: ctx.project.title,
      synopsis: ctx.project.synopsis ?? '',
      arc: { title: ctx.arc.title, goal: ctx.arc.goal, ending: ctx.arc.ending },
      chapterNo: ctx.chapterNo,
      chapterOutline: ctx.chapterOutline,
      pinnedBible: ctx.pinnedBible.map((b) => ({ kind: b.kind, title: b.title, body: b.body })),
      matchedBible: ctx.matchedBible.map((b) => ({ kind: b.kind, title: b.title, body: b.body })),
      ledger: { characters: ctx.ledger.characters, world: ctx.ledger.world },
      recentSummaries: ctx.recentSummaries,
      prevTail: ctx.prevTail,
    }),
  };
}

export function buildCheckChapterPrompt(
  ctx: WritingContext,
  chapterText: string,
  imagePromptsEnabled: boolean,
) {
  return {
    system: [
      'Bạn là biên tập viên kiểm tra tính nhất quán (continuity & hard-rule checker).',
      'Kiểm tra xem chương mới có vi phạm hard_rule, mâu thuẫn Ledger hiện tại, hay lệch outline Arc không.',
      'Nếu lệch outline gây ảnh hưởng đến kết thúc Arc (affects_arc_ending=true) hoặc vi phạm hard_rule/mâu thuẫn ledger nặng -> severity="critical".',
      'Chỉ sinh trường ledger_diff với op thuộc "add" | "replace" | "remove" và path bắt đầu bằng "/characters/" hoặc "/world/".',
      'Trả về đúng JSON schema: { "violations": [{ "severity": "critical"|"minor", "rule_title": string, "quote": string, "explanation": string, "suggestion": string }], "outline_deviation": { "deviates": boolean, "affects_arc_ending": boolean, "explanation": string }, "summary": string, "ledger_diff": [{ "op": "add"|"replace"|"remove", "path": string, "value"?: any }] }.',
      imagePromptsEnabled
        ? 'Tạo tối đa 3 image_prompts tiếng Anh mô tả cảnh đắt giá.'
        : 'Không tạo hoặc bỏ trống image_prompts vì dự án đang tắt sinh prompt ảnh.',
    ].join('\n'),
    content: JSON.stringify({
      arcGoal: ctx.arc.goal,
      arcEnding: ctx.arc.ending,
      chapterNo: ctx.chapterNo,
      chapterOutline: ctx.chapterOutline,
      pinnedBible: ctx.pinnedBible.map((b) => ({ kind: b.kind, title: b.title, body: b.body })),
      matchedBible: ctx.matchedBible.map((b) => ({ kind: b.kind, title: b.title, body: b.body })),
      ledger: { characters: ctx.ledger.characters, world: ctx.ledger.world },
      chapterText,
    }),
  };
}

export function buildRewritePrompt(
  chapterText: string,
  instructions: string,
  violations: Violation[],
  bible: BibleEntry[],
) {
  return {
    system:
      'Viết lại chương truyện bằng tiếng Việt để khắc phục toàn bộ các vi phạm đã chỉ ra theo chỉ dẫn của tác giả. Trả về JSON { "text": "...", "rationale": "..." }.',
    content: JSON.stringify({
      instructions,
      violations: violations.map((v) => ({
        severity: v.severity,
        ruleTitle: v.ruleTitle,
        quote: v.quote,
        explanation: v.explanation,
        suggestion: v.suggestion,
      })),
      hardRules: bible.filter((b) => b.kind === 'hard_rule').map((b) => `${b.title}: ${b.body}`),
      chapterText,
    }),
  };
}

export function buildCanonUpdatePrompt(
  violation: Violation,
  matchingEntry: BibleEntry | null,
  project: StudioProject,
  arcs: Arc[],
) {
  return {
    system:
      'Tác giả quyết định chấp nhận tình tiết mới làm Canon chính thức. Hãy cập nhật lại mục World Bible (và nếu cần, gợi ý synopsis_patch hoặc arc_patches) để giải quyết mâu thuẫn. Trả về JSON.',
    content: JSON.stringify({
      violation,
      matchingEntry,
      synopsis: project.synopsis ?? '',
      arcs: arcs.map((a) => ({ id: a.id, title: a.title, goal: a.goal, ending: a.ending })),
    }),
  };
}
