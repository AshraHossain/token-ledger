import { beforeEach, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { db } from '../../src/db';
import { claimWebhookEvent } from '../../src/billing/webhook-log';
import { truncateAll } from '../helpers/db';

describe('claimWebhookEvent', () => {
  beforeEach(truncateAll);

  it('runs the work on first delivery', async () => {
    let ran = 0;
    const claimed = await claimWebhookEvent('evt_1', async () => {
      ran += 1;
    });
    expect(claimed).toBe(true);
    expect(ran).toBe(1);
  });

  it('skips the work on a repeat delivery', async () => {
    let ran = 0;
    await claimWebhookEvent('evt_1', async () => {
      ran += 1;
    });
    const second = await claimWebhookEvent('evt_1', async () => {
      ran += 1;
    });
    expect(second).toBe(false);
    expect(ran).toBe(1);
  });

  it('performs the work exactly once under concurrent delivery', async () => {
    let ran = 0;
    const results = await Promise.all([
      claimWebhookEvent('evt_race', async () => {
        ran += 1;
      }),
      claimWebhookEvent('evt_race', async () => {
        ran += 1;
      }),
      claimWebhookEvent('evt_race', async () => {
        ran += 1;
      }),
    ]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(ran).toBe(1);
  });

  it('records nothing when the work throws, so a retry can succeed', async () => {
    await expect(
      claimWebhookEvent('evt_boom', async () => {
        throw new Error('handler exploded');
      }),
    ).rejects.toThrow(/exploded/);

    const rows = await db.execute(
      sql`select count(*)::int as n from processed_webhooks where stripe_event_id = 'evt_boom'`,
    );
    expect(rows[0].n).toBe(0);

    let ran = 0;
    const retry = await claimWebhookEvent('evt_boom', async () => {
      ran += 1;
    });
    expect(retry).toBe(true);
    expect(ran).toBe(1);
  });
});
