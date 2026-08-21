import { beforeEach, describe, expect, it } from 'vitest';
import { findOrCreateUser, getUserById } from '../../src/lib/user';
import { truncateAll } from '../helpers/db';

describe('findOrCreateUser', () => {
  beforeEach(truncateAll);

  it('creates a user on first sight, defaulting to the free plan', async () => {
    const user = await findOrCreateUser('new@example.com');
    expect(user.email).toBe('new@example.com');
    expect(user.plan).toBe('free');
    expect(user.createdAt).toBeInstanceOf(Date);
  });

  it('returns the same user on repeat calls', async () => {
    const first = await findOrCreateUser('same@example.com');
    const second = await findOrCreateUser('same@example.com');
    expect(second.id).toBe(first.id);
    expect(second.createdAt.toISOString()).toBe(first.createdAt.toISOString());
  });

  it('does not race itself into duplicate rows', async () => {
    const results = await Promise.all([
      findOrCreateUser('race@example.com'),
      findOrCreateUser('race@example.com'),
      findOrCreateUser('race@example.com'),
    ]);
    const ids = new Set(results.map((u) => u.id));
    expect(ids.size).toBe(1);
  });
});

describe('getUserById', () => {
  beforeEach(truncateAll);

  it('returns null for an unknown id', async () => {
    expect(await getUserById('00000000-0000-0000-0000-000000000000')).toBeNull();
  });

  it('returns the stored user', async () => {
    const created = await findOrCreateUser('lookup@example.com');
    const found = await getUserById(created.id);
    expect(found?.email).toBe('lookup@example.com');
    expect(found?.plan).toBe('free');
  });
});
