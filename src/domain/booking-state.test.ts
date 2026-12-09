import { describe, expect, test } from 'vitest';
import {
  BLOCKING_STATUSES,
  PAYMENT_WINDOW_MS,
  RESPONSE_WINDOW_MS,
  applyEvent,
  effectiveStatus,
  newRequest,
  type BookingClock,
  type BookingEvent,
  type BookingStatus,
} from './booking-state';

const t0 = new Date('2027-03-01T00:00:00Z');
const h = (n: number) => new Date(t0.getTime() + n * 3600_000);
const CO = '2027-05-01';

const mk = (status: BookingStatus): BookingClock => ({
  status,
  hostResponseDeadline: status === 'REQUESTED' || status === 'AWAITING_PAYMENT' ? h(24) : h(24),
  paymentDeadline: status === 'AWAITING_PAYMENT' ? h(34) : null,
  checkOut: CO,
});

test('constants', () => {
  expect(RESPONSE_WINDOW_MS).toBe(24 * 3600_000);
  expect(PAYMENT_WINDOW_MS).toBe(24 * 3600_000);
  expect(BLOCKING_STATUSES).toEqual(['AWAITING_PAYMENT', 'CONFIRMED']);
});

test('request → approve sets 24h payment deadline', () => {
  const r = { ...newRequest(t0), checkOut: CO };
  expect(r.status).toBe('REQUESTED');
  expect(r.hostResponseDeadline).toEqual(h(24));
  expect(r.paymentDeadline).toBeNull();
  const a = applyEvent(r, 'APPROVE', h(10));
  expect(a).toEqual({ status: 'AWAITING_PAYMENT', hostResponseDeadline: h(24), paymentDeadline: h(34) });
});

test('deadline instant counts as expired', () => {
  const r = { ...newRequest(t0), checkOut: CO };
  expect(effectiveStatus(r, h(24))).toBe('EXPIRED_NO_RESPONSE');
  expect(() => applyEvent(r, 'APPROVE', h(24))).toThrow(expect.objectContaining({ code: 'DEADLINE_PASSED' }));
});

test('payment after deadline is rejected', () => {
  const a = mk('AWAITING_PAYMENT');
  expect(applyEvent(a, 'PAYMENT_CAPTURED', h(33)).status).toBe('CONFIRMED');
  expect(() => applyEvent(a, 'PAYMENT_CAPTURED', h(34))).toThrow(expect.objectContaining({ code: 'DEADLINE_PASSED' }));
});

test('invalid transitions (terminal DECLINED)', () => {
  const c = { status: 'DECLINED' as const, hostResponseDeadline: h(24), paymentDeadline: null, checkOut: CO };
  for (const e of ['APPROVE', 'DECLINE', 'PAYMENT_CAPTURED', 'CANCEL'] as const)
    expect(() => applyEvent(c, e, h(1))).toThrow(expect.objectContaining({ code: 'INVALID_TRANSITION' }));
});

test('confirmed becomes COMPLETED on checkout day (Seoul)', () => {
  const c = { status: 'CONFIRMED' as const, hostResponseDeadline: null, paymentDeadline: null, checkOut: CO };
  expect(effectiveStatus(c, new Date('2027-04-30T14:59:59Z'))).toBe('CONFIRMED');
  expect(effectiveStatus(c, new Date('2027-04-30T15:00:00Z'))).toBe('COMPLETED');
});

const ALL_STATUSES: BookingStatus[] = [
  'REQUESTED', 'AWAITING_PAYMENT', 'CONFIRMED', 'DECLINED',
  'EXPIRED_NO_RESPONSE', 'EXPIRED_UNPAID', 'CANCELLED', 'COMPLETED',
];
const ALL_EVENTS: BookingEvent[] = ['APPROVE', 'DECLINE', 'PAYMENT_CAPTURED', 'CANCEL'];
const ALLOWED: Record<string, BookingStatus> = {
  'REQUESTED:APPROVE': 'AWAITING_PAYMENT',
  'REQUESTED:DECLINE': 'DECLINED',
  'REQUESTED:CANCEL': 'CANCELLED',
  'AWAITING_PAYMENT:PAYMENT_CAPTURED': 'CONFIRMED',
  'AWAITING_PAYMENT:CANCEL': 'CANCELLED',
  'CONFIRMED:CANCEL': 'CANCELLED',
};

describe('transition table (every cell)', () => {
  for (const s of ALL_STATUSES) {
    for (const e of ALL_EVENTS) {
      const key = `${s}:${e}`;
      const to = ALLOWED[key];
      if (to) {
        test(`${key} → ${to}`, () => {
          expect(applyEvent(mk(s), e, h(1)).status).toBe(to);
        });
      } else {
        test(`${key} is INVALID_TRANSITION`, () => {
          expect(() => applyEvent(mk(s), e, h(1))).toThrow(expect.objectContaining({ code: 'INVALID_TRANSITION' }));
        });
      }
    }
  }
});

describe('deadline checks', () => {
  test('DECLINE after response deadline is DEADLINE_PASSED', () => {
    expect(() => applyEvent(mk('REQUESTED'), 'DECLINE', h(24))).toThrow(expect.objectContaining({ code: 'DEADLINE_PASSED' }));
  });
  test('CANCEL is not deadline-checked', () => {
    expect(applyEvent(mk('REQUESTED'), 'CANCEL', h(100)).status).toBe('CANCELLED');
    expect(applyEvent(mk('AWAITING_PAYMENT'), 'CANCEL', h(100)).status).toBe('CANCELLED');
  });
  test('cancel keeps deadlines', () => {
    expect(applyEvent(mk('AWAITING_PAYMENT'), 'CANCEL', h(1))).toEqual({
      status: 'CANCELLED', hostResponseDeadline: h(24), paymentDeadline: h(34),
    });
  });
});

describe('effectiveStatus', () => {
  test('REQUESTED before deadline stays', () => {
    expect(effectiveStatus(mk('REQUESTED'), h(23))).toBe('REQUESTED');
  });
  test('AWAITING_PAYMENT expires at deadline instant', () => {
    expect(effectiveStatus(mk('AWAITING_PAYMENT'), h(33))).toBe('AWAITING_PAYMENT');
    expect(effectiveStatus(mk('AWAITING_PAYMENT'), h(34))).toBe('EXPIRED_UNPAID');
  });
  test('terminal statuses unchanged', () => {
    expect(effectiveStatus(mk('CANCELLED'), h(1000))).toBe('CANCELLED');
    expect(effectiveStatus(mk('DECLINED'), h(1000))).toBe('DECLINED');
  });
});
