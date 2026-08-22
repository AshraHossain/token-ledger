import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ensureCustomer } from '../../src/billing/customer';

const linked = new Map<string, string>();

vi.mock('../../src/billing/subscription', () => ({
  getCustomerId: async (userId: string) => linked.get(userId) ?? null,
  linkCustomer: async (userId: string, customerId: string) => {
    linked.set(userId, customerId);
  },
}));

function fakeStripe(id = 'cus_new') {
  const create = vi.fn(
    async (_params: { email: string }, _options: { idempotencyKey: string }) => ({ id }),
  );
  return { client: { customers: { create } }, create };
}

describe('ensureCustomer', () => {
  beforeEach(() => linked.clear());

  it('creates a Stripe customer the first time', async () => {
    const { client, create } = fakeStripe();
    const id = await ensureCustomer('user-1', 'a@example.com', client as never);
    expect(id).toBe('cus_new');
    expect(create).toHaveBeenCalledOnce();
  });

  it('reuses the stored customer instead of creating a second one', async () => {
    const first = fakeStripe('cus_first');
    await ensureCustomer('user-1', 'a@example.com', first.client as never);

    const second = fakeStripe('cus_second');
    const id = await ensureCustomer('user-1', 'a@example.com', second.client as never);

    expect(id).toBe('cus_first');
    expect(second.create).not.toHaveBeenCalled();
  });

  it('passes an idempotency key so a retried create cannot duplicate', async () => {
    const { client, create } = fakeStripe();
    await ensureCustomer('user-1', 'a@example.com', client as never);
    expect(create.mock.calls[0][1]).toMatchObject({ idempotencyKey: 'customer:user-1' });
  });
});
