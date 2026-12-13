import { describe, expect, it, vi } from 'vitest';
import {
  isDevAuthEnabled,
  providerIdsFor,
  syncGitHubUser,
} from '../../src/auth-providers';

describe('providerIdsFor', () => {
  it('offers GitHub in production', () => {
    expect(providerIdsFor('production')).toEqual(['github']);
  });

  it('never offers the development provider in production', () => {
    expect(providerIdsFor('production')).not.toContain('dev');
  });

  it('offers both GitHub and dev in development', () => {
    expect(providerIdsFor('development')).toEqual(['github', 'dev']);
  });

  it('treats unknown, staging, test, or unset NODE_ENV as production (fails closed)', () => {
    expect(providerIdsFor('staging')).toEqual(['github']);
    expect(providerIdsFor('test')).toEqual(['github']);
    expect(providerIdsFor('')).toEqual(['github']);
    expect(providerIdsFor(undefined)).toEqual(['github']);
  });
});

describe('isDevAuthEnabled', () => {
  it('enables password-free dev sign-in only in explicit development', () => {
    expect(isDevAuthEnabled('development')).toBe(true);
  });

  it('fails closed in production and unknown environments', () => {
    expect(isDevAuthEnabled('production')).toBe(false);
    expect(isDevAuthEnabled('staging')).toBe(false);
    expect(isDevAuthEnabled('test')).toBe(false);
    expect(isDevAuthEnabled('')).toBe(false);
    expect(isDevAuthEnabled(undefined)).toBe(false);
  });
});

describe('syncGitHubUser', () => {
  it('passes through non-GitHub sign-ins without touching the user store', async () => {
    const findOrCreate = vi.fn();
    const user: { id?: string; email?: string | null } = { id: 'u1', email: 'a@example.com' };

    const allowed = await syncGitHubUser(user, 'dev', findOrCreate);
    expect(allowed).toBe(true);
    expect(findOrCreate).not.toHaveBeenCalled();
  });

  it('rejects a GitHub account without an email so an unbillable user is never created', async () => {
    const findOrCreate = vi.fn();
    const user: { id?: string; email?: string | null } = { email: null };

    const allowed = await syncGitHubUser(user, 'github', findOrCreate);
    expect(allowed).toBe(false);
    expect(findOrCreate).not.toHaveBeenCalled();
  });

  it('creates or finds the app user by email and maps user.id for billing period anchoring', async () => {
    const findOrCreate = vi.fn(async () => ({ id: 'app-user-123' }));
    const user: { id?: string; email?: string | null } = {
      id: 'gh-provider-id',
      email: 'octocat@github.com',
    };

    const allowed = await syncGitHubUser(user, 'github', findOrCreate);
    expect(allowed).toBe(true);
    expect(findOrCreate).toHaveBeenCalledWith('octocat@github.com');
    expect(user.id).toBe('app-user-123');
  });
});
