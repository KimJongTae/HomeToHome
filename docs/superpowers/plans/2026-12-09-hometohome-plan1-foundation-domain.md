# hometohome Plan 1: 기반과 핵심 규칙 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Next.js 프로젝트 골격, DB 스키마(이중 예약 방지 제약 포함), 그리고 돈과 예약에 관한 핵심 규칙(가격 계산, 예약 상태, 환불액, 정산 일정)을 테스트로 고정한다.

**Architecture:** 하나의 Next.js(App Router) 프로젝트로 만든다. 핵심 규칙은 `src/domain/` 아래의 순수 함수로 둔다. 이 함수들은 프레임워크와 DB를 모르고, 이후 Plan들의 서버 코드가 이 함수만 호출한다. DB는 Prisma로 관리하고, 이중 예약 방지는 Postgres exclusion constraint로 강제한다.

**Tech Stack:** Node 22 LTS, pnpm, Next.js(App Router, 최신 안정판), TypeScript strict, Tailwind, Prisma + PostgreSQL 16+, Vitest, next-intl, Docker Compose(로컬 DB).

**Spec:** `docs/superpowers/specs/2026-12-09-hometohome-mvp-design.md`

**전체 로드맵 (이 문서는 Plan 1):**
1. 기반과 핵심 규칙 ← 이 문서
2. 로그인, 호스트 등록, 집·방 등록, 관리자 숙소 검수, 검색(목록과 지도)
3. 예약 흐름(신청, 승인, 만료), PayPal 결제와 웹훅, 이메일, Cron
4. 취소·환불, 정산 장부, 관리자 화면 마무리, 법적 페이지, 배포

## Global Constraints

- 금액은 모두 **KRW 정수**(`number`, 소수 없음)다. USD는 결제 기록에만 쓴다(Plan 3).
- 날짜(입주일, 퇴실일, 기간 경계)는 `LocalDate` = `'YYYY-MM-DD'` 문자열이고, 서울 기준 달력 날짜다. 이 값을 `Date` 객체로 바꾸지 않는다. 시각(기한)은 UTC `Date`다.
- 기간은 반열린 구간 `[checkIn, checkOut)`이다. 퇴실일 당일은 숙박에 포함하지 않는다.
- k번째 달의 경계 = `addMonthsClamped(checkIn, k)`. 항상 입주일 기준으로 계산하고, 그 달에 같은 날짜가 없으면 말일로 맞춘다.
- 일할 금액 = `Math.floor(monthlyRentKrw * nights / 30)`.
- 최소 1개월(`checkOut >= addMonthsClamped(checkIn, 1)`), 최대 6개월(`checkOut <= addMonthsClamped(checkIn, 6)`).
- 호스트 응답 기한과 결제 기한은 각각 상태 진입 시각 + **24시간**이다.
- 예약 상태 이름: `REQUESTED`, `AWAITING_PAYMENT`, `CONFIRMED`, `DECLINED`, `EXPIRED_NO_RESPONSE`, `EXPIRED_UNPAID`, `CANCELLED`, `COMPLETED`. 일정을 막는 상태는 `AWAITING_PAYMENT`와 `CONFIRMED`뿐이다.
- 취소 기준일수 기본값은 30일, 수수료율 기본값은 정책 설정값이다(코드 기본값 0.10). 수수료는 숙박료에만 붙고 보증금에는 붙지 않으며, `Math.floor`로 계산한다.
- 언어는 `en`(기본)과 `ko`이고, URL 경로 앞에 언어 코드를 붙인다.

## Review Focus

1. **경계가 맞닿은 예약:** 앞 예약의 퇴실일 = 뒤 예약의 입주일이면 겹치지 않는 것으로 허용해야 한다. 테스트는 Task 6에 있다.
2. **월말 입주(1/31, 윤년 2/29):** 경계가 말일로 맞춰지되 다음 달에 다시 31일로 돌아와야 한다. 앞 경계를 이어서 계산하면 안 된다. 테스트는 Task 2에 있다.
3. **동시 승인:** 같은 방, 겹치는 기간에 대한 두 건이 동시에 `AWAITING_PAYMENT`로 바뀌면 하나는 DB에서 거절되어야 한다. 테스트는 Task 6에 있다.
4. **장부 합계:** 정산 일정의 `지급액 + 수수료` 합계가 숙박료 + 보증금과 1원도 달라지면 안 된다. 금액이 30으로 나누어떨어지지 않는 월세에서도 마찬가지다. 테스트는 Task 5에 있다.
5. **기한 정각:** 기한 시각과 정확히 같은 순간을 만료로 볼지 정해야 한다. 이 계획은 `now >= deadline`이면 만료로 본다. 테스트는 Task 3에 있다.

---

### Task 1: 프로젝트 골격

**Files:**
- Create: 프로젝트 루트(create-next-app 결과), `docker-compose.yml`, `.env.example`, `vitest.config.ts`, `src/domain/smoke.test.ts`, `.gitignore`

**Interfaces:**
- Produces: `pnpm test`(Vitest, `src/**/*.test.ts`), `pnpm test:db`(Vitest, `tests/db/**/*.test.ts`, DB 필요), 로컬 Postgres `postgresql://h2h:h2h@localhost:5433/h2h`

- [ ] **Step 1:** `git init`를 실행한다. 그다음 `pnpm create next-app@latest . --ts --tailwind --eslint --app --src-dir --import-alias "@/*" --use-pnpm`을 실행한다. 이미 있는 `docs/`는 그대로 둔다.
- [ ] **Step 2:** `tsconfig.json`에 `"strict": true`, `"noUncheckedIndexedAccess": true`를 설정한다.
- [ ] **Step 3:** `docker-compose.yml`을 만든다. 서비스 `db`는 `postgres:16`이고, 포트는 `5433:5432`, user·password·db는 모두 `h2h`다. 테스트용으로 `h2h_test` DB를 하나 더 만든다(`docker-entrypoint-initdb.d` 스크립트 사용). `.env.example`에는 `DATABASE_URL`과 `TEST_DATABASE_URL`을 넣는다.
- [ ] **Step 4:** Vitest를 설치하고 `package.json` 스크립트를 추가한다.
  - `test`: `vitest run --dir src`
  - `test:db`: `vitest run --dir tests/db`

  `src/domain/smoke.test.ts`에는 `expect(1 + 1).toBe(2)` 하나만 둔다.
- [ ] **Step 5:** `pnpm test`를 실행해 1 passed가 나오는지 확인한다. `pnpm build`도 성공해야 한다.
- [ ] **Step 6:** 커밋한다: `chore: scaffold Next.js project with Vitest and local Postgres`

---

### Task 2: 날짜 유틸과 가격 계산

**Files:**
- Create: `src/domain/local-date.ts`, `src/domain/pricing.ts`
- Test: `src/domain/local-date.test.ts`, `src/domain/pricing.test.ts`
- Delete: `src/domain/smoke.test.ts`

**Interfaces:**
- Produces (`local-date.ts`):
  - `type LocalDate = string`
  - `parseLocalDate(s: string): LocalDate`: 형식이 틀리거나 존재하지 않는 날짜면 throw
  - `addMonthsClamped(d: LocalDate, months: number): LocalDate`
  - `addDays(d: LocalDate, days: number): LocalDate`
  - `diffDays(from: LocalDate, to: LocalDate): number`
  - `compareLocalDate(a, b): -1 | 0 | 1`
  - `todayInSeoul(now: Date): LocalDate`
  - `seoulMidnightUtc(d: LocalDate): Date`: 서울 기준 그 날짜 00:00에 해당하는 UTC 시각
- Produces (`pricing.ts`):
  - `type StayPeriod = { start: LocalDate; end: LocalDate; kind: 'MONTH' | 'NIGHTS'; nights: number; rentKrw: number }`
  - `type PriceBreakdown = { months: number; extraNights: number; periods: StayPeriod[]; rentKrw: number; depositKrw: number; totalKrw: number }`
  - `class StayRuleError extends Error { code: 'INVALID_RANGE' | 'STAY_TOO_SHORT' | 'STAY_TOO_LONG' }`
  - `calculateStay(input: { checkIn: LocalDate; checkOut: LocalDate; monthlyRentKrw: number; depositKrw: number }): PriceBreakdown`

- [ ] **Step 1: 실패하는 테스트를 쓴다.**

```ts
// local-date.test.ts
expect(addMonthsClamped('2027-01-31', 1)).toBe('2027-02-28');
expect(addMonthsClamped('2027-01-31', 2)).toBe('2027-03-31');
expect(addMonthsClamped('2028-01-31', 1)).toBe('2028-02-29');
expect(addMonthsClamped('2027-03-15', 6)).toBe('2027-09-15');
expect(diffDays('2027-05-15', '2027-05-24')).toBe(9);
expect(todayInSeoul(new Date('2027-03-14T15:30:00Z'))).toBe('2027-03-15');
expect(seoulMidnightUtc('2027-03-15').toISOString()).toBe('2027-03-14T15:00:00.000Z');
expect(() => parseLocalDate('2027-02-30')).toThrow();

// pricing.test.ts
test('spec example: 3/15 → 5/24 at 600,000', () => {
  const r = calculateStay({ checkIn: '2027-03-15', checkOut: '2027-05-24', monthlyRentKrw: 600_000, depositKrw: 1_000_000 });
  expect(r).toMatchObject({ months: 2, extraNights: 9, rentKrw: 1_380_000, depositKrw: 1_000_000, totalKrw: 2_380_000 });
  expect(r.periods.map(p => [p.start, p.end, p.kind, p.rentKrw])).toEqual([
    ['2027-03-15', '2027-04-15', 'MONTH', 600_000],
    ['2027-04-15', '2027-05-15', 'MONTH', 600_000],
    ['2027-05-15', '2027-05-24', 'NIGHTS', 180_000],
  ]);
});
test('exactly one month from 1/31 ends 2/28', () => {
  expect(calculateStay({ checkIn: '2027-01-31', checkOut: '2027-02-28', monthlyRentKrw: 500_000, depositKrw: 0 }))
    .toMatchObject({ months: 1, extraNights: 0, rentKrw: 500_000 });
});
test('nightly amount floors once over the total', () => {
  // 550,000 × 7 / 30 = 128,333.33…
  expect(calculateStay({ checkIn: '2027-03-01', checkOut: '2027-04-08', monthlyRentKrw: 550_000, depositKrw: 0 }).rentKrw)
    .toBe(550_000 + 128_333);
});
test('min and max stay', () => {
  const base = { monthlyRentKrw: 1, depositKrw: 0 };
  expect(() => calculateStay({ ...base, checkIn: '2027-03-15', checkOut: '2027-04-14' })).toThrow(expect.objectContaining({ code: 'STAY_TOO_SHORT' }));
  expect(calculateStay({ ...base, checkIn: '2027-03-15', checkOut: '2027-09-15' }).months).toBe(6);
  expect(() => calculateStay({ ...base, checkIn: '2027-03-15', checkOut: '2027-09-16' })).toThrow(expect.objectContaining({ code: 'STAY_TOO_LONG' }));
  expect(() => calculateStay({ ...base, checkIn: '2027-03-15', checkOut: '2027-03-15' })).toThrow(expect.objectContaining({ code: 'INVALID_RANGE' }));
});
```

- [ ] **Step 2:** `pnpm test`를 실행한다. 모듈이 없어서 FAIL이 나야 한다.
- [ ] **Step 3:** 구현한다. 날짜 계산은 UTC 기준 `Date.UTC`로만 하고, 서울 시차(+9h, 서머타임 없음)는 `todayInSeoul`과 `seoulMidnightUtc`에서만 다룬다. 외부 날짜 라이브러리는 쓰지 않는다. 경계는 `addMonthsClamped(checkIn, k)`를 k = 1, 2, …로 매번 입주일에서 새로 계산한다.
- [ ] **Step 4:** `pnpm test`를 실행해 모두 PASS인지 확인한다.
- [ ] **Step 5:** 커밋한다: `feat(domain): local dates and stay pricing`

---

### Task 3: 예약 상태 전이

**Files:**
- Create: `src/domain/booking-state.ts`
- Test: `src/domain/booking-state.test.ts`

**Interfaces:**
- Consumes: 없음
- Produces:
  - `type BookingStatus = 'REQUESTED' | 'AWAITING_PAYMENT' | 'CONFIRMED' | 'DECLINED' | 'EXPIRED_NO_RESPONSE' | 'EXPIRED_UNPAID' | 'CANCELLED' | 'COMPLETED'`
  - `const BLOCKING_STATUSES: readonly BookingStatus[]` (`['AWAITING_PAYMENT', 'CONFIRMED']`)
  - `const RESPONSE_WINDOW_MS = 24 * 3600_000`, `const PAYMENT_WINDOW_MS = 24 * 3600_000`
  - `type BookingClock = { status: BookingStatus; hostResponseDeadline: Date | null; paymentDeadline: Date | null; checkOut: LocalDate }`
  - `type BookingEvent = 'APPROVE' | 'DECLINE' | 'PAYMENT_CAPTURED' | 'CANCEL'`
  - `class TransitionError extends Error { code: 'INVALID_TRANSITION' | 'DEADLINE_PASSED' }`
  - `newRequest(now: Date): Pick<BookingClock, 'status' | 'hostResponseDeadline' | 'paymentDeadline'>`
  - `applyEvent(b: BookingClock, e: BookingEvent, now: Date): Pick<BookingClock, 'status' | 'hostResponseDeadline' | 'paymentDeadline'>`
  - `effectiveStatus(b: BookingClock, now: Date): BookingStatus`: 기한이 지난 REQUESTED는 `EXPIRED_NO_RESPONSE`, 기한이 지난 AWAITING_PAYMENT는 `EXPIRED_UNPAID`, 퇴실일이 지난 CONFIRMED(`todayInSeoul(now) >= checkOut`)는 `COMPLETED`로 본다.

- [ ] **Step 1: 실패하는 테스트를 쓴다.**

```ts
const t0 = new Date('2027-03-01T00:00:00Z');
const h = (n: number) => new Date(t0.getTime() + n * 3600_000);
test('request → approve sets 24h payment deadline', () => {
  const r = { ...newRequest(t0), checkOut: '2027-05-01' };
  expect(r.hostResponseDeadline).toEqual(h(24));
  const a = applyEvent(r, 'APPROVE', h(10));
  expect(a).toEqual({ status: 'AWAITING_PAYMENT', hostResponseDeadline: h(24), paymentDeadline: h(34) });
});
test('deadline instant counts as expired', () => {
  const r = { ...newRequest(t0), checkOut: '2027-05-01' };
  expect(effectiveStatus(r, h(24))).toBe('EXPIRED_NO_RESPONSE');
  expect(() => applyEvent(r, 'APPROVE', h(24))).toThrow(expect.objectContaining({ code: 'DEADLINE_PASSED' }));
});
test('payment after deadline is rejected', () => {
  const a = { status: 'AWAITING_PAYMENT' as const, hostResponseDeadline: h(24), paymentDeadline: h(34), checkOut: '2027-05-01' };
  expect(applyEvent(a, 'PAYMENT_CAPTURED', h(33)).status).toBe('CONFIRMED');
  expect(() => applyEvent(a, 'PAYMENT_CAPTURED', h(34))).toThrow(expect.objectContaining({ code: 'DEADLINE_PASSED' }));
});
test('invalid transitions', () => {
  const c = { status: 'DECLINED' as const, hostResponseDeadline: h(24), paymentDeadline: null, checkOut: '2027-05-01' };
  for (const e of ['APPROVE', 'DECLINE', 'PAYMENT_CAPTURED', 'CANCEL'] as const)
    expect(() => applyEvent(c, e, h(1))).toThrow(expect.objectContaining({ code: 'INVALID_TRANSITION' }));
});
test('confirmed becomes COMPLETED on checkout day (Seoul)', () => {
  const c = { status: 'CONFIRMED' as const, hostResponseDeadline: null, paymentDeadline: null, checkOut: '2027-05-01' };
  expect(effectiveStatus(c, new Date('2027-04-30T14:59:59Z'))).toBe('CONFIRMED');
  expect(effectiveStatus(c, new Date('2027-04-30T15:00:00Z'))).toBe('COMPLETED');
});
```

  허용되는 전이는 다음과 같다. 이 표에 없는 조합은 모두 `INVALID_TRANSITION`이다.
  - REQUESTED: APPROVE → AWAITING_PAYMENT, DECLINE → DECLINED, CANCEL → CANCELLED
  - AWAITING_PAYMENT: PAYMENT_CAPTURED → CONFIRMED, CANCEL → CANCELLED
  - CONFIRMED: CANCEL → CANCELLED

  기한 검사는 APPROVE, DECLINE, PAYMENT_CAPTURED에만 한다. 이 표의 각 칸마다 테스트를 하나씩 추가한다.
- [ ] **Step 2:** `pnpm test`를 실행해 FAIL인지 확인한다.
- [ ] **Step 3:** 구현한다. 함수는 순수 함수로 만들고, 현재 시각은 항상 인자로 받는다.
- [ ] **Step 4:** `pnpm test`를 실행해 PASS인지 확인한다.
- [ ] **Step 5:** 커밋한다: `feat(domain): booking state transitions with lazy expiry`

---

### Task 4: 취소 환불액 계산

**Files:**
- Create: `src/domain/refund.ts`
- Test: `src/domain/refund.test.ts`

**Interfaces:**
- Consumes: `PriceBreakdown`, `StayPeriod`(Task 2), `diffDays`, `todayInSeoul`(Task 2)
- Produces:
  - `type CancellationPolicy = { fullRefundDaysBeforeCheckIn: number }` (기본값 30)
  - `type RefundQuote = { refundRentKrw: number; refundDepositKrw: number; refundTotalKrw: number; hostRentKrw: number; rule: 'FULL' | 'MINUS_FIRST_MONTH' | 'AFTER_MOVE_IN' }`
  - `quoteCancellation(input: { breakdown: PriceBreakdown; checkIn: LocalDate; cancelDate: LocalDate; policy: CancellationPolicy }): RefundQuote`

  규칙은 이렇다.
  - `diffDays(cancelDate, checkIn) >= 30`이면 FULL이다. 전액 환불하고 `hostRentKrw`는 0이다.
  - `0 < diffDays < 30`이면 MINUS_FIRST_MONTH다. 첫 기간(`periods[0]`)의 rent는 호스트 몫이고, 나머지 숙박료와 보증금은 환불한다.
  - `cancelDate >= checkIn`이면 AFTER_MOVE_IN이다. `start > cancelDate`인 기간의 rent만 환불하고, 나머지 rent는 호스트 몫이다. 보증금은 이미 호스트에게 넘어간 것으로 보고 환불하지 않는다(spec 4.4).
  - 항상 `refundRentKrw + hostRentKrw === breakdown.rentKrw`가 성립해야 한다.

- [ ] **Step 1: 실패하는 테스트를 쓴다.** 앞의 spec 예시(3/15 입주, 5/24 퇴실, 보증금 1,000,000)를 쓴다.
  - 2/13 취소(입주 30일 전) → FULL, refundTotalKrw 2,380,000
  - 2/14 취소(입주 29일 전) → MINUS_FIRST_MONTH, refundRentKrw 780,000, refundDepositKrw 1,000,000, hostRentKrw 600,000
  - 3/15 당일 취소 → AFTER_MOVE_IN, 환불 대상 기간은 4/15 시작분과 5/15 시작분, refundRentKrw 780,000, refundDepositKrw 0
  - 4/20 취소 → AFTER_MOVE_IN, 환불 대상은 5/15 시작분, refundRentKrw 180,000, hostRentKrw 1,200,000
  - 5/15 취소 → 환불 0(진행 중인 기간은 환불하지 않음), hostRentKrw 1,380,000
- [ ] **Step 2:** `pnpm test`를 실행해 FAIL인지 확인한다.
- [ ] **Step 3:** 구현한다.
- [ ] **Step 4:** `pnpm test`를 실행해 PASS인지 확인한다.
- [ ] **Step 5:** 커밋한다: `feat(domain): cancellation refund quote`

---

### Task 5: 정산 일정

**Files:**
- Create: `src/domain/payout-schedule.ts`
- Test: `src/domain/payout-schedule.test.ts`

**Interfaces:**
- Consumes: `PriceBreakdown`(Task 2), `seoulMidnightUtc`(Task 2)
- Produces:
  - `type PayoutLine = { dueAt: Date; periodStart: LocalDate; periodEnd: LocalDate; rentKrw: number; depositKrw: number; commissionKrw: number; amountKrw: number }`
  - `buildPayoutSchedule(input: { breakdown: PriceBreakdown; commissionRate: number }): PayoutLine[]`

  규칙은 이렇다.
  - 기간마다 한 줄을 만든다.
  - 첫 줄의 `dueAt`은 `seoulMidnightUtc(periods[0].start) + 24h`이고, 보증금 전액을 첫 줄에 넣는다.
  - 나머지 줄의 `dueAt`은 `seoulMidnightUtc(period.start)`다.
  - `commissionKrw = Math.floor(rentKrw * commissionRate)`이고, `amountKrw = rentKrw - commissionKrw + depositKrw`다.

- [ ] **Step 1: 실패하는 테스트를 쓴다.**
  - spec 예시(수수료율 0.1): 세 줄이 나온다. amountKrw는 각각 540,000 + 1,000,000, 540,000, 162,000이다. 첫 줄의 dueAt은 `2027-03-15T15:00:00Z`다.
  - **장부 합계**: 월세 557,777, 3/1 → 7/20, 보증금 333,333, 수수료율 0.13일 때 `Σ(amountKrw + commissionKrw) === breakdown.totalKrw`가 성립해야 한다.
  - 수수료율 0이면 commission은 모두 0이다.
- [ ] **Step 2:** `pnpm test`를 실행해 FAIL인지 확인한다.
- [ ] **Step 3:** 구현한다.
- [ ] **Step 4:** `pnpm test`를 실행해 PASS인지 확인한다.
- [ ] **Step 5:** 커밋한다: `feat(domain): host payout schedule`

---

### Task 6: DB 스키마와 이중 예약 방지 제약

**Files:**
- Create: `prisma/schema.prisma`, `prisma/migrations/<timestamp>_init/migration.sql`(생성 후 raw SQL 추가), `src/server/db.ts`, `tests/db/setup.ts`, `tests/db/booking-overlap.test.ts`, `tests/db/uniques.test.ts`, `docs/database.md`

**Interfaces:**
- Consumes: `BookingStatus` 값 목록(Task 3)
- Produces:
  - `prisma` 싱글턴(`src/server/db.ts`)
  - Prisma 모델: spec 5.4의 `User`, `HostProfile`, `Property`, `Room`, `RoomBlock`, `Booking`, `Payment`, `Refund`, `Payout`, `WebhookEvent`, `PolicySetting`, `EmailLog`
  - enum: `BookingStatus`(Task 3과 같은 값), `PropertyStatus`(DRAFT, PENDING_REVIEW, PUBLISHED, REJECTED, HIDDEN), `RoomType`(PRIVATE, SHARED, STUDIO), `GenderPolicy`(FEMALE_ONLY, MALE_ONLY, ANY), `PayoutStatus`(SCHEDULED, DUE, PAID, CANCELLED)
  - `Booking.checkIn`과 `checkOut`은 `@db.Date`다. 금액은 KRW `Int`, USD는 `Decimal(12,2)`, 환율은 `Decimal(14,6)`이다.
  - 가격 스냅샷은 `Booking.priceSnapshot Json`(PriceBreakdown)과 `Booking.commissionRate Decimal(5,4)`다.
  - 정원은 `Room.maxOccupants Int`, 입주 인원은 `Booking.occupants Int`다.

- [ ] **Step 1:** 스키마를 작성하고 `pnpm prisma migrate dev --name init --create-only`를 실행한다.
- [ ] **Step 2:** 생성된 migration.sql 끝에 다음을 추가한다.

```sql
CREATE EXTENSION IF NOT EXISTS btree_gist;
ALTER TABLE "Booking" ADD CONSTRAINT booking_no_overlap
  EXCLUDE USING gist ("roomId" WITH =, daterange("checkIn", "checkOut", '[)') WITH &&)
  WHERE (status IN ('AWAITING_PAYMENT', 'CONFIRMED'));
ALTER TABLE "Booking" ADD CONSTRAINT booking_range_valid CHECK ("checkOut" > "checkIn");
```

  `WebhookEvent(provider, eventId)`와 `Payment.providerCaptureId`에는 Prisma `@@unique`나 `@unique`를 건다.
- [ ] **Step 3: 실패하는 DB 테스트를 쓴다.** `tests/db/setup.ts`는 `TEST_DATABASE_URL`에 `prisma migrate reset --force`를 적용하고, 테스트마다 테이블을 비운다.
  - 같은 방에 겹치는 `CONFIRMED` 두 건을 넣으면 두 번째에서 Postgres 에러 코드 `23P01`이 나야 한다.
  - 같은 기간에 `REQUESTED` 세 건은 모두 성공해야 한다.
  - 경계가 맞닿은 두 건(3/15–4/15와 4/15–5/15)이 모두 `CONFIRMED`여도 성공해야 한다.
  - **동시 승인**: 겹치는 REQUESTED 두 건을 `Promise.allSettled`로 동시에 `AWAITING_PAYMENT`로 update하면, 정확히 하나만 fulfilled여야 한다.
  - 같은 방이라도 하나가 `CANCELLED`면 겹쳐도 성공해야 한다.
  - `WebhookEvent`를 같은 `(provider, eventId)`로 두 번 넣으면 `P2002` 에러가 나야 한다.
- [ ] **Step 4:** `docker compose up -d && pnpm test:db`를 실행한다. 마이그레이션을 적용하기 전이라 FAIL이어야 한다. 마이그레이션을 적용한 뒤 다시 실행하면 PASS여야 한다.
- [ ] **Step 5:** `docs/database.md`를 쓴다. 내용은 Mermaid ERD, 각 테이블의 역할 한 줄, 상태 enum, 그리고 exclusion constraint가 왜 필요한지 설명이다. 이 문서는 spec 결과물의 "DB 설계 문서"다. 이후 Plan에서 스키마를 바꾸면 함께 갱신한다.
- [ ] **Step 6:** 커밋한다: `feat(db): initial schema with booking overlap exclusion`

---

### Task 7: 다국어 골격

**Files:**
- Create: `src/i18n/routing.ts`, `src/i18n/request.ts`, `src/middleware.ts`, `messages/en.json`, `messages/ko.json`, `src/app/[locale]/layout.tsx`, `src/app/[locale]/page.tsx`
- Modify: `next.config.ts`(next-intl 플러그인), 기본 생성된 `src/app/layout.tsx`와 `page.tsx` 정리
- Test: `src/i18n/messages.test.ts`

**Interfaces:**
- Produces:
  - `locales = ['en', 'ko'] as const`, `defaultLocale = 'en'`
  - 이후 Plan들이 쓰는 번역 키 규칙: `<화면>.<요소>` (예: `home.title`)

- [ ] **Step 1: 실패하는 테스트를 쓴다.** `messages.test.ts`는 `en.json`과 `ko.json`의 키를 평탄화한 집합이 같은지, 그리고 값이 빈 문자열이 없는지 검사한다.
- [ ] **Step 2:** `pnpm test`를 실행해 FAIL인지 확인한다(파일이 없음).
- [ ] **Step 3:** next-intl을 App Router 공식 방식으로 설정한다. 홈 페이지는 `home.title` = "Find your room in Seoul" / "서울에서 내 방 찾기"를 표시하고, 언어 전환 링크를 둔다.
- [ ] **Step 4:** `pnpm test`가 PASS인지 확인한다. 그다음 `pnpm build && pnpm start`를 실행하고 다음을 확인한다.
  - `/`가 `/en`으로 리다이렉트된다.
  - `curl -s localhost:3000/ko`에 "서울에서 내 방 찾기"가 포함된다.
- [ ] **Step 5:** 커밋한다: `feat(i18n): en/ko routing skeleton`

---

## 실행 후 기록: 다음 Plan으로 넘기는 사항

Plan 1 최종 검토에서 나온 것으로, Plan 2~4를 작성할 때 반드시 반영한다.

- **Plan 2/3:** `RoomBlock`과 `Room.availableFrom`은 DB 제약(exclusion constraint)에 포함되지 않는다. 예약 신청·승인 시 애플리케이션 코드에서 겹침을 검사한다.
- **Plan 2:** FK 인덱스(`Property.hostId`, `Room.propertyId`, `Payout.hostId`)는 새 마이그레이션으로 추가한다. 페이지 metadata 다국어화도 이때 한다.
- **Plan 3:** 승인 트랜잭션은 먼저, 겹치는 예약 중 결제 기한이 지난 것을 `EXPIRED_UNPAID`로 저장한다. 만료는 조회 시점에만 계산되기 때문에, DB에 저장하지 않으면 그 예약이 계속 일정을 막는다.
- **Plan 3:** `@db.Date` 컬럼은 `toDbDate`/`fromDbDate`로만 읽고 쓴다. 수수료율은 DB의 Decimal(5,4) 값에 10000을 곱해 정수 bps로 넘긴다.
- **Plan 4:** 취소 정산 함수 `settleCancellation(lines, quote)`를 만든다. 수수료는 다시 계산하지 않는다. `periodStart <= cancelDate`인 줄은 유지하고, 보증금을 환불하면 첫 줄에서 보증금을 뺀다. 결제 = 환불 + 호스트 지급 + 수수료 항등식을 테스트한다.
- **Plan 4:** 취소 전에 `effectiveStatus`를 확인해, 이미 COMPLETED인 예약은 취소하지 못하게 한다. `cancelDate`는 게스트가 취소를 요청한 날짜로 정의한다. 정책 기준일수가 0 이하인 값은 막는다.
- **Plan 4:** 배포 환경에서 `postinstall`의 `prisma generate`가 동작하는지 확인한다(Vercel은 devDependencies를 설치한다).
