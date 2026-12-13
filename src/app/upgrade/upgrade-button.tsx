'use client';

import { useState } from 'react';

export function UpgradeButton() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function startCheckout() {
    setPending(true);
    setError(null);

    try {
      const res = await fetch('/api/stripe/checkout', { method: 'POST' });
      if (!res.ok) {
        setError('Could not start checkout. Try again in a moment.');
        setPending(false);
        return;
      }

      const { url } = (await res.json()) as { url: string };
      window.location.href = url;
    } catch {
      setError('Could not start checkout. Try again in a moment.');
      setPending(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <button
        onClick={() => void startCheckout()}
        disabled={pending}
        className="rounded bg-black px-4 py-2 text-white disabled:opacity-40"
      >
        {pending ? 'Starting checkout…' : 'Upgrade to Pro'}
      </button>
      {error && <p className="text-sm text-amber-700">{error}</p>}
    </div>
  );
}
