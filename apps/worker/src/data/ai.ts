import {
  AiCallSchema,
  AiUsageDailySchema,
  SettingsAiSchema,
  type AiCall,
  type AiUsageDaily,
  type SettingsAi,
} from '@novelverse/shared';
import { getAdminDb } from './firestore.js';

export async function getSettingsAi(): Promise<SettingsAi> {
  const snap = await getAdminDb().doc('settings/ai').get();
  if (!snap.exists) {
    return SettingsAiSchema.parse({
      models: {
        translate: ['gemini-2.5-flash'],
        suggest_tags: ['gemini-2.5-flash'],
        research: ['gemini-2.5-flash'],
        draft_bible: ['gemini-2.5-flash'],
        synopsis: ['gemini-2.5-flash'],
        outline: ['gemini-2.5-flash'],
        write_chapter: ['gemini-2.5-flash'],
        check_chapter: ['gemini-2.5-flash'],
        rewrite: ['gemini-2.5-flash'],
        canon_update: ['gemini-2.5-flash'],
        visual_bible: ['gemini-2.5-flash'],
        cover_prompts: ['gemini-2.5-flash'],
      },
      dailyTokenBudget: 250_000,
    });
  }
  return SettingsAiSchema.parse(snap.data());
}

export async function getAiUsageDaily(date: string): Promise<AiUsageDaily | null> {
  const snap = await getAdminDb().doc(`aiUsageDaily/${date}`).get();
  if (!snap.exists) return null;
  return AiUsageDailySchema.parse(snap.data());
}

export async function recordAiCallAndUsage(
  call: Omit<AiCall, 'id'>,
  date: string,
): Promise<void> {
  const db = getAdminDb();
  const callRef = db.collection('aiCalls').doc();
  const usageRef = db.doc(`aiUsageDaily/${date}`);
  const validCall = AiCallSchema.parse({ ...call, id: callRef.id });

  await db.runTransaction(async (tx) => {
    const snap = await tx.get(usageRef);
    const prev = snap.exists
      ? AiUsageDailySchema.parse(snap.data())
      : AiUsageDailySchema.parse({ date });

    const totalDelta = validCall.inputTokens + validCall.outputTokens;
    const prevModel = prev.byModel[validCall.model] ?? { tokens: 0, costUsd: 0 };
    const prevFeature = prev.byFeature[validCall.feature] ?? { tokens: 0, costUsd: 0 };

    const nextUsage: AiUsageDaily = {
      date,
      totalTokens: prev.totalTokens + totalDelta,
      totalCostUsd: Number((prev.totalCostUsd + validCall.costUsd).toFixed(8)),
      byModel: {
        ...prev.byModel,
        [validCall.model]: {
          tokens: prevModel.tokens + totalDelta,
          costUsd: Number((prevModel.costUsd + validCall.costUsd).toFixed(8)),
        },
      },
      byFeature: {
        ...prev.byFeature,
        [validCall.feature]: {
          tokens: prevFeature.tokens + totalDelta,
          costUsd: Number((prevFeature.costUsd + validCall.costUsd).toFixed(8)),
        },
      },
    };

    tx.set(callRef, validCall);
    tx.set(usageRef, nextUsage);
  });
}
