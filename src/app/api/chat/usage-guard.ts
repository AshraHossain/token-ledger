export interface ReportedUsage {
  inputTokens: number | undefined;
  outputTokens: number | undefined;
}

/**
 * Narrows provider-reported usage to concrete counts.
 *
 * Returns null when either count is absent. A missing count is never
 * substituted with an estimate: an unbilled request is visible in
 * reconciliation, whereas a fabricated one is not.
 */
export function resolveUsage(
  usage: ReportedUsage | undefined,
): { inputTokens: number; outputTokens: number } | null {
  if (!usage) return null;
  const { inputTokens, outputTokens } = usage;
  if (inputTokens === undefined || outputTokens === undefined) return null;
  return { inputTokens, outputTokens };
}
