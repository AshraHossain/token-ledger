import { describe, expect, it } from 'vitest';
import {
  MAX_CHAT_MESSAGES,
  parseChatMessages,
  resolveUsage,
} from '../../src/app/api/chat/usage-guard';

describe('resolveUsage', () => {
  it('returns both counts when the provider reports them', () => {
    expect(resolveUsage({ inputTokens: 10, outputTokens: 20 })).toEqual({
      inputTokens: 10,
      outputTokens: 20,
    });
  });

  it('returns null when input tokens are missing', () => {
    expect(resolveUsage({ inputTokens: undefined, outputTokens: 20 })).toBeNull();
  });

  it('returns null when output tokens are missing', () => {
    expect(resolveUsage({ inputTokens: 10, outputTokens: undefined })).toBeNull();
  });

  it('returns null when usage is absent entirely', () => {
    expect(resolveUsage(undefined)).toBeNull();
  });

  it('accepts zero as a real count rather than treating it as missing', () => {
    expect(resolveUsage({ inputTokens: 0, outputTokens: 0 })).toEqual({
      inputTokens: 0,
      outputTokens: 0,
    });
  });
});

describe('parseChatMessages', () => {
  const validMessage = { id: 'm1', role: 'user', parts: [{ type: 'text', text: 'hi' }] };

  it('accepts a non-empty array of valid UI messages', () => {
    const parsed = parseChatMessages({ messages: [validMessage] });
    expect(parsed).toEqual([validMessage]);
  });

  it('rejects an empty messages array', () => {
    expect(parseChatMessages({ messages: [] })).toBeNull();
  });

  it('rejects non-object or missing messages payloads', () => {
    expect(parseChatMessages(null)).toBeNull();
    expect(parseChatMessages({})).toBeNull();
    expect(parseChatMessages({ messages: 'hello' })).toBeNull();
  });

  it('rejects messages with an invalid or client-supplied system role', () => {
    expect(parseChatMessages({ messages: [{ id: 'm1', role: 'admin', parts: [] }] })).toBeNull();
    expect(parseChatMessages({ messages: [{ id: 'm1', role: 'system', parts: [] }] })).toBeNull();
  });

  it('rejects payloads exceeding MAX_CHAT_MESSAGES', () => {
    const oversized = Array.from({ length: MAX_CHAT_MESSAGES + 1 }, (_, i) => ({
      ...validMessage,
      id: `m${i}`,
    }));
    expect(parseChatMessages({ messages: oversized })).toBeNull();
  });
});
