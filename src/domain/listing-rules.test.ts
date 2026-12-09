import { describe, expect, it } from 'vitest';
import {
  PropertyRuleError,
  nextPropertyStatus,
  propertyInputSchema,
  roomBlockInputSchema,
  roomInputSchema,
  type PropertyStatus,
  type PropertyAction,
} from './listing-rules';

const ready = { hasLocation: true, activeRoomCount: 1, photoCount: 1 };

function code(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (e) {
    return e instanceof PropertyRuleError ? e.code : 'OTHER';
  }
  return undefined;
}

describe('nextPropertyStatus', () => {
  it.each<[PropertyStatus, PropertyAction, PropertyStatus]>([
    ['DRAFT', 'SUBMIT', 'PENDING_REVIEW'],
    ['REJECTED', 'SUBMIT', 'PENDING_REVIEW'],
    ['PENDING_REVIEW', 'APPROVE', 'PUBLISHED'],
    ['PENDING_REVIEW', 'REJECT', 'REJECTED'],
    ['PUBLISHED', 'HIDE', 'HIDDEN'],
    ['HIDDEN', 'UNHIDE', 'PUBLISHED'],
  ])('%s + %s -> %s', (from, action, to) => {
    expect(nextPropertyStatus(from, action, { readiness: ready })).toBe(to);
  });

  it.each<[PropertyStatus, PropertyAction]>([
    ['PUBLISHED', 'SUBMIT'],
    ['PENDING_REVIEW', 'SUBMIT'],
    ['DRAFT', 'APPROVE'],
    ['PUBLISHED', 'APPROVE'],
    ['DRAFT', 'REJECT'],
    ['DRAFT', 'HIDE'],
    ['HIDDEN', 'HIDE'],
    ['PENDING_REVIEW', 'HIDE'],
    ['PUBLISHED', 'UNHIDE'],
    ['DRAFT', 'UNHIDE'],
  ])('rejects %s + %s', (from, action) => {
    expect(code(() => nextPropertyStatus(from, action, { readiness: ready }))).toBe(
      'INVALID_TRANSITION',
    );
  });

  it('SUBMIT requires readiness', () => {
    expect(code(() => nextPropertyStatus('DRAFT', 'SUBMIT', { readiness: { ...ready, photoCount: 0 } }))).toBe('NOT_READY');
    expect(code(() => nextPropertyStatus('DRAFT', 'SUBMIT', { readiness: { ...ready, activeRoomCount: 0 } }))).toBe('NOT_READY');
    expect(code(() => nextPropertyStatus('REJECTED', 'SUBMIT', { readiness: { ...ready, hasLocation: false } }))).toBe('NOT_READY');
    expect(code(() => nextPropertyStatus('DRAFT', 'SUBMIT'))).toBe('NOT_READY');
  });

  it('rejects a runtime-invalid action', () => {
    expect(code(() => nextPropertyStatus('DRAFT', 'BOGUS' as PropertyAction))).toBe('INVALID_TRANSITION');
  });

  it('EDIT', () => {
    expect(nextPropertyStatus('PUBLISHED', 'EDIT', { locationChanged: true })).toBe('PENDING_REVIEW');
    expect(nextPropertyStatus('HIDDEN', 'EDIT', { locationChanged: true })).toBe('PENDING_REVIEW');
    expect(nextPropertyStatus('PUBLISHED', 'EDIT', { locationChanged: false })).toBe('PUBLISHED');
    expect(nextPropertyStatus('PUBLISHED', 'EDIT')).toBe('PUBLISHED');
    expect(nextPropertyStatus('DRAFT', 'EDIT', { locationChanged: true })).toBe('DRAFT');
    expect(nextPropertyStatus('REJECTED', 'EDIT', { locationChanged: true })).toBe('REJECTED');
    expect(nextPropertyStatus('PENDING_REVIEW', 'EDIT', { locationChanged: true })).toBe('PENDING_REVIEW');
  });
});

const baseProperty = {
  title: 'Sunny room',
  description: 'Nice place',
  address: '1 Hongdae-ro',
  district: 'Mapo-gu',
  lat: 37.5563,
  lng: 126.922,
  genderPolicy: 'ANY',
  amenities: ['wifi'],
  rules: '',
};

describe('propertyInputSchema', () => {
  it('accepts valid input', () => {
    expect(propertyInputSchema.safeParse(baseProperty).success).toBe(true);
  });
  it('accepts no coordinates', () => {
    const rest: Record<string, unknown> = { ...baseProperty };
    delete rest.lat;
    delete rest.lng;
    expect(propertyInputSchema.safeParse(rest).success).toBe(true);
  });
  it('rejects out-of-range lat/lng', () => {
    expect(propertyInputSchema.safeParse({ ...baseProperty, lat: 37.39 }).success).toBe(false);
    expect(propertyInputSchema.safeParse({ ...baseProperty, lat: 37.76 }).success).toBe(false);
    expect(propertyInputSchema.safeParse({ ...baseProperty, lng: 126.69 }).success).toBe(false);
    expect(propertyInputSchema.safeParse({ ...baseProperty, lng: 127.26 }).success).toBe(false);
  });
  it('requires both or neither of lat/lng', () => {
    const onlyLat: Record<string, unknown> = { ...baseProperty };
    delete onlyLat.lng;
    expect(propertyInputSchema.safeParse(onlyLat).success).toBe(false);
  });
  it('rejects non-Seoul district', () => {
    expect(propertyInputSchema.safeParse({ ...baseProperty, district: 'Busan' }).success).toBe(false);
  });
  it('rejects bad lengths and gender policy', () => {
    expect(propertyInputSchema.safeParse({ ...baseProperty, title: '' }).success).toBe(false);
    expect(propertyInputSchema.safeParse({ ...baseProperty, title: 'a'.repeat(101) }).success).toBe(false);
    expect(propertyInputSchema.safeParse({ ...baseProperty, rules: 'a'.repeat(2001) }).success).toBe(false);
    expect(propertyInputSchema.safeParse({ ...baseProperty, amenities: Array(31).fill('x') }).success).toBe(false);
    expect(propertyInputSchema.safeParse({ ...baseProperty, genderPolicy: 'ALL' }).success).toBe(false);
  });
});

const baseRoom = {
  name: 'Room A',
  type: 'PRIVATE',
  monthlyRentKrw: 600_000,
  depositKrw: 1_000_000,
  availableFrom: '2027-03-01',
  maxOccupants: 2,
};

describe('roomInputSchema', () => {
  it('accepts valid', () => {
    expect(roomInputSchema.safeParse(baseRoom).success).toBe(true);
  });
  it('rent bounds', () => {
    expect(roomInputSchema.safeParse({ ...baseRoom, monthlyRentKrw: 99_999 }).success).toBe(false);
    expect(roomInputSchema.safeParse({ ...baseRoom, monthlyRentKrw: 100_000 }).success).toBe(true);
    expect(roomInputSchema.safeParse({ ...baseRoom, monthlyRentKrw: 20_000_000 }).success).toBe(true);
    expect(roomInputSchema.safeParse({ ...baseRoom, monthlyRentKrw: 20_000_001 }).success).toBe(false);
    expect(roomInputSchema.safeParse({ ...baseRoom, monthlyRentKrw: 600000.5 }).success).toBe(false);
  });
  it('deposit bounds', () => {
    expect(roomInputSchema.safeParse({ ...baseRoom, depositKrw: 0 }).success).toBe(true);
    expect(roomInputSchema.safeParse({ ...baseRoom, depositKrw: -1 }).success).toBe(false);
    expect(roomInputSchema.safeParse({ ...baseRoom, depositKrw: 100_000_001 }).success).toBe(false);
  });
  it('occupants, date, type', () => {
    expect(roomInputSchema.safeParse({ ...baseRoom, maxOccupants: 0 }).success).toBe(false);
    expect(roomInputSchema.safeParse({ ...baseRoom, maxOccupants: 11 }).success).toBe(false);
    expect(roomInputSchema.safeParse({ ...baseRoom, availableFrom: '2027-02-30' }).success).toBe(false);
    expect(roomInputSchema.safeParse({ ...baseRoom, type: 'VILLA' }).success).toBe(false);
  });
});

describe('roomBlockInputSchema', () => {
  it('accepts end after start', () => {
    expect(roomBlockInputSchema.safeParse({ startDate: '2027-03-01', endDate: '2027-03-10' }).success).toBe(true);
  });
  it('rejects end <= start', () => {
    expect(roomBlockInputSchema.safeParse({ startDate: '2027-03-10', endDate: '2027-03-01' }).success).toBe(false);
    expect(roomBlockInputSchema.safeParse({ startDate: '2027-03-10', endDate: '2027-03-10' }).success).toBe(false);
  });
  it('limits reason', () => {
    expect(roomBlockInputSchema.safeParse({ startDate: '2027-03-01', endDate: '2027-03-10', reason: 'a'.repeat(201) }).success).toBe(false);
  });
});
