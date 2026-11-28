import type { AiFeature, AiUsageDaily, SettingsAi } from '@novelverse/shared';

export function computeCostUsd(
  model: string,
  inputTokens: number,
  outputTokens: number,
  priceTable: SettingsAi['priceTable'],
): number {
  const price = priceTable[model];
  if (!price) return 0;
  return (inputTokens / 1_000_000) * price.inputPerM + (outputTokens / 1_000_000) * price.outputPerM;
}

export function checkDailyBudget(
  usage: AiUsageDaily | null,
  settings: SettingsAi,
  feature: AiFeature,
  estimatedTokens: number,
): { ok: true } | { ok: false; reason: string } {
  const totalUsed = usage?.totalTokens ?? 0;
  if (totalUsed + estimatedTokens > settings.dailyTokenBudget) {
    return {
      ok: false,
      reason: `Daily token budget exceeded (${totalUsed} + ${estimatedTokens} > ${settings.dailyTokenBudget})`,
    };
  }

  const featureLimit = settings.featureBudgets[feature];
  if (featureLimit !== undefined) {
    const featureUsed = usage?.byFeature[feature]?.tokens ?? 0;
    if (featureUsed + estimatedTokens > featureLimit) {
      return {
        ok: false,
        reason: `Feature ${feature} budget exceeded (${featureUsed} + ${estimatedTokens} > ${featureLimit})`,
      };
    }
  }
  return { ok: true };
}
