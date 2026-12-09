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
    const u = { angleU: 0.123, distU: 0.456 };
    expect(approximateLocation(exact, u)).toEqual(approximateLocation(exact, { ...u }));
  });
  it('differs for different uniforms', () => {
    expect(approximateLocation(exact, { angleU: 0.1, distU: 0.5 })).not.toEqual(
      approximateLocation(exact, { angleU: 0.6, distU: 0.5 }),
    );
  });
  it('maps distU to 100-250m', () => {
    // 5-decimal rounding moves the point by at most ~1m.
    expect(Math.abs(haversineM(exact, approximateLocation(exact, { angleU: 0, distU: 0 })) - 100)).toBeLessThan(1.5);
    expect(Math.abs(haversineM(exact, approximateLocation(exact, { angleU: 0.25, distU: 0.999999 })) - 250)).toBeLessThan(1.5);
  });
  it('stays within 99-251m and the radius for 200 random uniform pairs', () => {
    for (let i = 0; i < 200; i++) {
      const p = approximateLocation(exact, { angleU: Math.random(), distU: Math.random() });
      const d = haversineM(exact, p);
      expect(d).toBeGreaterThanOrEqual(99);
      expect(d).toBeLessThanOrEqual(251);
      expect(d).toBeLessThanOrEqual(APPROX_RADIUS_M);
    }
  });
  it('rounds to 5 decimals', () => {
    const p = approximateLocation(exact, { angleU: 0.3333, distU: 0.7777 });
    expect(Number(p.lat.toFixed(5))).toBe(p.lat);
    expect(Number(p.lng.toFixed(5))).toBe(p.lng);
  });
});
