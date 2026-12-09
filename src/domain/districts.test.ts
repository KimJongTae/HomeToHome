import { describe, expect, it } from 'vitest';
import { SEOUL_DISTRICTS, isSeoulDistrict } from './districts';

describe('districts', () => {
  it('has 25 unique districts', () => {
    expect(SEOUL_DISTRICTS.length).toBe(25);
    expect(new Set(SEOUL_DISTRICTS.map((d) => d.code)).size).toBe(25);
  });
  it('validates codes', () => {
    expect(isSeoulDistrict('Mapo-gu')).toBe(true);
    expect(isSeoulDistrict('Mapo')).toBe(false);
    expect(isSeoulDistrict('Busan')).toBe(false);
  });
});
