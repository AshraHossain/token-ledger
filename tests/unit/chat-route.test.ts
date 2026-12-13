import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  getUserById: vi.fn(),
  periodTokens: vi.fn(),
  recordUsage: vi.fn(),
  nara: vi.fn(() => 'mock-model'),
  convertToModelMessages: vi.fn(async (messages: unknown) => messages),
  streamText: vi.fn(),
}));

vi.mock('../../src/auth', () => ({ auth: mocks.auth }));
vi.mock('../../src/lib/user', () => ({ getUserById: mocks.getUserById }));
vi.mock('../../src/billing/usage', () => ({
  periodTokens: mocks.periodTokens,
  recordUsage: mocks.recordUsage,
}));
vi.mock('../../src/lib/nara', () => ({
  CHAT_MODEL: 'qwen-3.8-max-free',
  MAX_OUTPUT_TOKENS: 2_048,
  CHAT_TIMEOUT_MS: 60_000,
  nara: mocks.nara,
}));
vi.mock('ai', () => ({
  convertToModelMessages: mocks.convertToModelMessages,
  streamText: mocks.streamText,
}));

import { POST } from '../../src/app/api/chat/route';

const sampleUser = {
  id: 'user-1',
  email: 'a@example.com',
  plan: 'free' as const,
  createdAt: new Date('2026-01-01T00:00:00Z'),
};

function chatRequest(body: string): Request {
  return new Request('http://localhost/api/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body,
  });
}

describe('POST /api/chat', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.auth.mockResolvedValue({ user: { id: sampleUser.id } });
    mocks.getUserById.mockResolvedValue(sampleUser);
    mocks.periodTokens.mockResolvedValue(0);
    mocks.streamText.mockReturnValue({
      toUIMessageStreamResponse: () => new Response('stream-ok', { status: 200 }),
    });
  });

  it('returns 401 when unauthenticated', async () => {
    mocks.auth.mockResolvedValue(null);
    const res = await POST(chatRequest('{}'));
    expect(res.status).toBe(401);
    expect(mocks.streamText).not.toHaveBeenCalled();
  });

  it('returns 400 for malformed JSON without calling the provider', async () => {
    const res = await POST(chatRequest('{bad json'));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'invalid_json' });
    expect(mocks.streamText).not.toHaveBeenCalled();
  });

  it('returns 400 when messages are missing or empty', async () => {
    const res = await POST(chatRequest(JSON.stringify({ messages: [] })));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'invalid_request' });
    expect(mocks.streamText).not.toHaveBeenCalled();
  });

  it('returns 402 before calling the provider when a free user is over quota', async () => {
    mocks.periodTokens.mockResolvedValue(100_000);
    const res = await POST(
      chatRequest(JSON.stringify({ messages: [{ id: '1', role: 'user', parts: [] }] })),
    );
    expect(res.status).toBe(402);
    expect(await res.json()).toMatchObject({ error: 'quota_exceeded', used: 100_000 });
    expect(mocks.streamText).not.toHaveBeenCalled();
  });

  it('returns 400 when convertToModelMessages rejects malformed message parts', async () => {
    mocks.convertToModelMessages.mockRejectedValueOnce(new Error('invalid parts'));
    const res = await POST(
      chatRequest(JSON.stringify({ messages: [{ id: '1', role: 'user', parts: 'bad' }] })),
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'invalid_request' });
    expect(mocks.streamText).not.toHaveBeenCalled();
  });

  it('streams with an abort signal and records exact usage on completion', async () => {
    const res = await POST(
      chatRequest(
        JSON.stringify({
          messages: [{ id: '1', role: 'user', parts: [{ type: 'text', text: 'hi' }] }],
        }),
      ),
    );
    expect(res.status).toBe(200);
    expect(mocks.streamText).toHaveBeenCalledOnce();

    const [{ onEnd, abortSignal }] = mocks.streamText.mock.calls[0];
    expect(abortSignal).toBeInstanceOf(AbortSignal);
    await onEnd({ totalUsage: { inputTokens: 100, outputTokens: 50 } });
    expect(mocks.recordUsage).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: sampleUser.id,
        model: 'qwen-3.8-max-free',
        promptTokens: 100,
        completionTokens: 50,
        costNanos: 100 * 100 + 50 * 300,
      }),
    );
  });
});
