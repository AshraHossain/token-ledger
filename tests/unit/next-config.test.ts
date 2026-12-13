import { describe, expect, it } from 'vitest';
import nextConfig from '../../next.config';

describe('nextConfig', () => {
  it('defines baseline security response headers on all routes', async () => {
    expect(nextConfig.headers).toBeDefined();
    const rules = await nextConfig.headers!();
    const catchAll = rules.find((r) => r.source === '/:path*');
    expect(catchAll).toBeDefined();

    const headerKeys = catchAll!.headers.map((h) => h.key);
    expect(headerKeys).toEqual(
      expect.arrayContaining([
        'Strict-Transport-Security',
        'X-Content-Type-Options',
        'X-Frame-Options',
        'Referrer-Policy',
        'Permissions-Policy',
      ]),
    );
  });
});
