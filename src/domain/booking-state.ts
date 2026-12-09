import { todayInSeoul, type LocalDate } from './local-date';

export type BookingStatus =
  | 'REQUESTED'
  | 'AWAITING_PAYMENT'
  | 'CONFIRMED'
  | 'DECLINED'
  | 'EXPIRED_NO_RESPONSE'
  | 'EXPIRED_UNPAID'
  | 'CANCELLED'
  | 'COMPLETED';

/** Statuses that block the room's calendar. */
export const BLOCKING_STATUSES: readonly BookingStatus[] = ['AWAITING_PAYMENT', 'CONFIRMED'];

export const RESPONSE_WINDOW_MS = 24 * 3600_000;
export const PAYMENT_WINDOW_MS = 24 * 3600_000;

export type BookingClock = {
  status: BookingStatus;
  hostResponseDeadline: Date | null;
  paymentDeadline: Date | null;
  checkOut: LocalDate;
};

export type BookingEvent = 'APPROVE' | 'DECLINE' | 'PAYMENT_CAPTURED' | 'CANCEL';

export class TransitionError extends Error {
  code: 'INVALID_TRANSITION' | 'DEADLINE_PASSED';
  constructor(code: 'INVALID_TRANSITION' | 'DEADLINE_PASSED', message?: string) {
    super(message ?? code);
    this.name = 'TransitionError';
    this.code = code;
  }
}

type ClockFields = Pick<BookingClock, 'status' | 'hostResponseDeadline' | 'paymentDeadline'>;

export function newRequest(now: Date): ClockFields {
  return {
    status: 'REQUESTED',
    hostResponseDeadline: new Date(now.getTime() + RESPONSE_WINDOW_MS),
    paymentDeadline: null,
  };
}

const passed = (deadline: Date | null, now: Date) =>
  deadline !== null && now.getTime() >= deadline.getTime();

export function applyEvent(b: BookingClock, e: BookingEvent, now: Date): ClockFields {
  const keep = { hostResponseDeadline: b.hostResponseDeadline, paymentDeadline: b.paymentDeadline };

  if (b.status === 'REQUESTED') {
    if (e === 'CANCEL') return { ...keep, status: 'CANCELLED' };
    if (e === 'APPROVE' || e === 'DECLINE') {
      if (passed(b.hostResponseDeadline, now)) throw new TransitionError('DEADLINE_PASSED');
      if (e === 'DECLINE') return { ...keep, status: 'DECLINED' };
      return {
        status: 'AWAITING_PAYMENT',
        hostResponseDeadline: b.hostResponseDeadline,
        paymentDeadline: new Date(now.getTime() + PAYMENT_WINDOW_MS),
      };
    }
  } else if (b.status === 'AWAITING_PAYMENT') {
    if (e === 'CANCEL') return { ...keep, status: 'CANCELLED' };
    if (e === 'PAYMENT_CAPTURED') {
      if (passed(b.paymentDeadline, now)) throw new TransitionError('DEADLINE_PASSED');
      return { ...keep, status: 'CONFIRMED' };
    }
  } else if (b.status === 'CONFIRMED') {
    if (e === 'CANCEL') return { ...keep, status: 'CANCELLED' };
  }
  throw new TransitionError('INVALID_TRANSITION', `${e} not allowed from ${b.status}`);
}

export function effectiveStatus(b: BookingClock, now: Date): BookingStatus {
  if (b.status === 'REQUESTED' && passed(b.hostResponseDeadline, now)) return 'EXPIRED_NO_RESPONSE';
  if (b.status === 'AWAITING_PAYMENT' && passed(b.paymentDeadline, now)) return 'EXPIRED_UNPAID';
  if (b.status === 'CONFIRMED' && todayInSeoul(now) >= b.checkOut) return 'COMPLETED';
  return b.status;
}
