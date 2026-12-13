import type { UIMessage } from 'ai';
import { z } from 'zod';

export const MAX_CHAT_MESSAGES = 200;

const chatRequestSchema = z.object({
  messages: z
    .array(
      z
        .object({
          // Reject client-supplied system roles to prevent prompt injection.
          role: z.enum(['user', 'assistant']),
        })
        .passthrough(),
    )
    .min(1)
    .max(MAX_CHAT_MESSAGES),
});

/** Validates the untrusted chat payload before quota or provider work. */
export function parseChatMessages(body: unknown): UIMessage[] | null {
  const parsed = chatRequestSchema.safeParse(body);
  return parsed.success ? (parsed.data.messages as unknown as UIMessage[]) : null;
}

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
