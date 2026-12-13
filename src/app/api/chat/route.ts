import { convertToModelMessages, streamText } from 'ai';
import { auth } from '../../../auth';
import { currentPeriod } from '../../../billing/period';
import { isOverQuota, PLAN_LIMITS } from '../../../billing/quota';
import { costNanos } from '../../../billing/rates';
import { periodTokens, recordUsage } from '../../../billing/usage';
import { getUserById } from '../../../lib/user';
import { CHAT_MODEL, CHAT_TIMEOUT_MS, MAX_OUTPUT_TOKENS, nara } from '../../../lib/nara';
import { parseChatMessages, resolveUsage } from './usage-guard';

export async function POST(req: Request): Promise<Response> {
  const session = await auth();
  if (!session?.user?.id) {
    return Response.json({ error: 'unauthorized' }, { status: 401 });
  }

  const user = await getUserById(session.user.id);
  if (!user) {
    return Response.json({ error: 'unauthorized' }, { status: 401 });
  }

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return Response.json({ error: 'invalid_json' }, { status: 400 });
  }

  const messages = parseChatMessages(rawBody);
  if (!messages) {
    return Response.json({ error: 'invalid_request' }, { status: 400 });
  }

  // Pre-flight quota check. This runs before any provider call, so a user
  // over their limit costs nothing.
  const period = currentPeriod(user.createdAt, new Date());
  const used = await periodTokens(user.id, period.start, period.end);

  if (isOverQuota(user.plan, used)) {
    return Response.json(
      {
        error: 'quota_exceeded',
        used,
        limit: PLAN_LIMITS[user.plan],
        periodEnd: period.end.toISOString(),
      },
      { status: 402 },
    );
  }

  let modelMessages: Awaited<ReturnType<typeof convertToModelMessages>>;
  try {
    modelMessages = await convertToModelMessages(messages);
  } catch {
    return Response.json({ error: 'invalid_request' }, { status: 400 });
  }

  const requestId = crypto.randomUUID();

  const result = streamText({
    model: nara(CHAT_MODEL),
    messages: modelMessages,
    maxOutputTokens: MAX_OUTPUT_TOKENS,
    abortSignal: AbortSignal.any([req.signal, AbortSignal.timeout(CHAT_TIMEOUT_MS)]),
    onEnd: async ({ totalUsage }) => {
      const usage = resolveUsage(totalUsage);
      if (!usage) {
        console.error(
          `[usage] provider reported no token counts for request ${requestId}; nothing billed`,
        );
        return;
      }

      try {
        await recordUsage({
          userId: user.id,
          requestId,
          model: CHAT_MODEL,
          promptTokens: usage.inputTokens,
          completionTokens: usage.outputTokens,
          costNanos: costNanos(CHAT_MODEL, usage.inputTokens, usage.outputTokens),
        });
      } catch (error) {
        // The response has already been delivered; usage is lost in the
        // user's favour rather than billed on a failed write.
        console.error(`[usage] failed to record request ${requestId}`, error);
      }
    },
  });

  return result.toUIMessageStreamResponse();
}
