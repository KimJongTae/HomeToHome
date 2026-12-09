import { afterEach, describe, expect, it, vi } from 'vitest';
import { approxOffset } from './approx-offset';

afterEach(() => {
  vi.unstubAllEnvs();
});

function inUnit(u: { angleU: number; distU: number }) {
  expect(u.angleU).toBeGreaterThanOrEqual(0);
  expect(u.angleU).toBeLessThan(1);
  expect(u.distU).toBeGreaterThanOrEqual(0);
  expect(u.distU).toBeLessThan(1);
}

describe('approxOffset', () => {
  it('is deterministic for the same secret and id', () => {
    const a = approxOffset('prop_1', 'secret-abc');
    inUnit(a);
    expect(approxOffset('prop_1', 'secret-abc')).toEqual(a);
  });
  it('differs by property id', () => {
    expect(approxOffset('prop_1', 'secret-abc')).not.toEqual(approxOffset('prop_2', 'secret-abc'));
  });
  it('changes when only the last character of the secret changes', () => {
    expect(approxOffset('prop_1', 'secret-abc')).not.toEqual(approxOffset('prop_1', 'secret-abd'));
  });
  it('differs for secrets sharing a long common prefix', () => {
    const prefix = 'x'.repeat(200);
    expect(approxOffset('prop_1', `${prefix}A`)).not.toEqual(approxOffset('prop_1', `${prefix}B`));
  });
  it('reads BETTER_AUTH_SECRET by default and throws when it is missing', () => {
    vi.stubEnv('BETTER_AUTH_SECRET', 'env-secret');
    expect(approxOffset('prop_1')).toEqual(approxOffset('prop_1', 'env-secret'));
    vi.stubEnv('BETTER_AUTH_SECRET', '');
    expect(() => approxOffset('prop_1')).toThrow(/BETTER_AUTH_SECRET/);
  });
});
