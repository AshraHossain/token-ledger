import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'token-ledger',
  description:
    'Usage-based billing for AI chat: append-only token ledger, idempotent Stripe meter sync, and drift reconciliation.',
};

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col font-sans">{children}</body>
    </html>
  );
}
