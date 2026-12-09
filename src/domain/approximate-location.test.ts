import { describe, expect, it } from 'vitest';
import { APPROX_RADIUS_M, approximateLocation } from './approximate-location';

const exact = { lat: 37.5563, lng: 126.922 };

function haversineM(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6_371_000;
  const rad = (x: number) => (x * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

describe('approximateLocation', () => {
  it('is deterministic', () => {
    expect(approximateLocation(exact, 'test-secret:prop_1')).toEqual(approximateLocation(exact, 'test-secret:prop_1'));
  });
  it('moves 50-300m', () => {
    const d = haversineM(exact, approximateLocation(exact, 'test-secret:prop_1'));
    expect(d).toBeGreaterThanOrEqual(50);
    expect(d).toBeLessThanOrEqual(300);
  });
  it('differs by seed', () => {
    expect(approximateLocation(exact, 'test-secret:prop_1')).not.toEqual(approximateLocation(exact, 'test-secret:prop_2'));
  });
  it('stays within radius for 200 seeds', () => {
    for (let i = 0; i < 200; i++) {
      const p = approximateLocation(exact, `seed-${i}-${i * 7919}`);
      const d = haversineM(exact, p);
      expect(d).toBeGreaterThanOrEqual(99);
      expect(d).toBeLessThanOrEqual(251);
      expect(d).toBeLessThanOrEqual(APPROX_RADIUS_M);
    }
  });
  it('rounds to 5 decimals', () => {
    const p = approximateLocation(exact, 'x');
    expect(Number(p.lat.toFixed(5))).toBe(p.lat);
    expect(Number(p.lng.toFixed(5))).toBe(p.lng);
  });
});
