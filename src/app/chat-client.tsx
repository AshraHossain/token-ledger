'use client';

import { useChat } from '@ai-sdk/react';
import { useState } from 'react';
import { describeError, isQuotaError } from '../lib/errors';

export interface Usage {
  used: number;
  limit: number;
  periodEnd: string;
}

export function ChatClient({ initialUsage }: { initialUsage: Usage }) {
  const [input, setInput] = useState('');
  const [usage, setUsage] = useState<Usage>(initialUsage);
  const [chatError, setChatError] = useState<string | null>(null);
  const [quotaBlocked, setQuotaBlocked] = useState(false);

  async function refreshUsage() {
    try {
      const res = await fetch('/api/usage');
      if (res.ok) setUsage((await res.json()) as Usage);
    } catch {
      // Usage display stays at its last known value until the next turn.
    }
  }

  const { messages, sendMessage, status } = useChat({
    onError: (error) => {
      const hitQuota = isQuotaError(error.message);
      setQuotaBlocked(hitQuota);
      setChatError(describeError(error.message));
      if (hitQuota) void refreshUsage();
    },
    onFinish: () => {
      setQuotaBlocked(false);
      void refreshUsage();
    },
  });

  const atLimit = usage.used >= usage.limit;
  const showUpgrade = atLimit || quotaBlocked;

  return (
    <main className="mx-auto flex h-screen max-w-2xl flex-col gap-4 p-6">
      <header className="flex items-baseline justify-between border-b pb-3">
        <h1 className="text-lg font-semibold">Chat</h1>
        <span className={atLimit ? 'text-sm text-amber-600' : 'text-sm text-neutral-500'}>
          {usage.used.toLocaleString()} / {usage.limit.toLocaleString()} tokens
        </span>
      </header>

      <div className="flex-1 space-y-4 overflow-y-auto">
        {messages.map((message) => (
          <div key={message.id}>
            <div className="text-xs uppercase text-neutral-400">{message.role}</div>
            {message.parts.map((part, i) =>
              part.type === 'text' ? <p key={i}>{part.text}</p> : null,
            )}
          </div>
        ))}
      </div>

      {chatError && (
        <div className="rounded bg-amber-100 px-3 py-2 text-sm text-amber-900">
          <p>{chatError}</p>
          {showUpgrade && (
            <a href="/upgrade" className="mt-1 inline-block font-medium underline">
              Upgrade to Pro
            </a>
          )}
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!input.trim()) return;
          setChatError(null);
          void sendMessage({ text: input });
          setInput('');
        }}
        className="flex gap-2 border-t pt-3"
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask something"
          className="flex-1 rounded border border-neutral-300 px-3 py-2"
        />
        <button
          type="submit"
          disabled={status === 'streaming'}
          className="rounded bg-black px-4 py-2 text-white disabled:opacity-40"
        >
          Send
        </button>
      </form>
    </main>
  );
}
