import { describe, expect, it } from 'vitest';
import { currentPeriod } from '../../src/billing/period';

const utc = (iso: string) => new Date(iso);

describe('currentPeriod', () => {
  it('returns the period containing now for a mid-month anchor', () => {
    const { start, end } = currentPeriod(utc('2026-01-15T10:00:00Z'), utc('2026-01-20T00:00:00Z'));
    expect(start.toISOString()).toBe('2026-01-15T10:00:00.000Z');
    expect(end.toISOString()).toBe('2026-02-15T10:00:00.000Z');
  });

  it('rolls into the next period once the anchor day passes', () => {
    const { start, end } = currentPeriod(utc('2026-01-15T10:00:00Z'), utc('2026-02-20T00:00:00Z'));
    expect(start.toISOString()).toBe('2026-02-15T10:00:00.000Z');
    expect(end.toISOString()).toBe('2026-03-15T10:00:00.000Z');
  });

  it('clamps a 31st anchor to the last day of a short month', () => {
    const { start, end } = currentPeriod(utc('2026-01-31T00:00:00Z'), utc('2026-03-01T00:00:00Z'));
    expect(start.toISOString()).toBe('2026-02-28T00:00:00.000Z');
    expect(end.toISOString()).toBe('2026-03-31T00:00:00.000Z');
  });

  it('treats the clamped boundary day as the start of the new period', () => {
    const { start } = currentPeriod(utc('2026-01-31T00:00:00Z'), utc('2026-02-28T00:00:00Z'));
    expect(start.toISOString()).toBe('2026-02-28T00:00:00.000Z');
  });

  it('stays in the prior period the day before a clamped boundary', () => {
    const { start, end } = currentPeriod(utc('2026-01-31T00:00:00Z'), utc('2026-02-27T00:00:00Z'));
    expect(start.toISOString()).toBe('2026-01-31T00:00:00.000Z');
    expect(end.toISOString()).toBe('2026-02-28T00:00:00.000Z');
  });

  it('does not lose a 31st anchor after passing through a short month', () => {
    const { start, end } = currentPeriod(utc('2026-01-31T00:00:00Z'), utc('2026-04-15T00:00:00Z'));
    expect(start.toISOString()).toBe('2026-03-31T00:00:00.000Z');
    expect(end.toISOString()).toBe('2026-04-30T00:00:00.000Z');
  });

  it('handles a leap-year February', () => {
    const { start } = currentPeriod(utc('2024-01-31T00:00:00Z'), utc('2024-02-29T12:00:00Z'));
    expect(start.toISOString()).toBe('2024-02-29T00:00:00.000Z');
  });

  it('returns the first period when now equals the anchor', () => {
    const { start, end } = currentPeriod(utc('2026-01-15T10:00:00Z'), utc('2026-01-15T10:00:00Z'));
    expect(start.toISOString()).toBe('2026-01-15T10:00:00.000Z');
    expect(end.toISOString()).toBe('2026-02-15T10:00:00.000Z');
  });

  it('rejects a now that precedes the anchor', () => {
    expect(() =>
      currentPeriod(utc('2026-01-15T00:00:00Z'), utc('2026-01-14T00:00:00Z')),
    ).toThrow(/precedes/);
  });
});
