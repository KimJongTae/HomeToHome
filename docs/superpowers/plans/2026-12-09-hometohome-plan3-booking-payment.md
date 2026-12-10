# hometohome Plan 3: 예약 신청·승인·결제·확정 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 이 계획이 끝나면 다음 흐름이 처음부터 끝까지 동작한다.
1. 게스트가 숙소 상세에서 기간을 골라 신청한다.
2. 호스트가 신청함에서 승인하거나 거절한다.
3. 게스트가 PayPal(USD)로 결제한다.
4. 서버가 결제를 검증해 예약을 확정하고 지급 예정 항목(Payout)을 만든다.
5. 확정된 게스트에게 정확한 주소가 공개된다.

그 밖에 만료, 결제 기한 임박 알림, 퇴실 후 완료 처리, 이메일 알림, 늦게 들어온 결제의 자동 환불도 함께 동작한다.

**Architecture:** Plan 1·2와 같은 구조를 따른다.
- **순수 규칙:** `src/domain/`
- **DB 서비스:** `src/server/<영역>/`. 첫 인자는 `db`이고, 외부 의존(이메일 알림, 결제사, 환율)은 마지막 인자 `deps`로 받는다. 그래서 `tests/db`에서는 가짜 구현을 끼워 시험한다.
- **결제사:** `PaymentProvider` 인터페이스 뒤에 둔다. 구현은 두 가지다.
  - **PayPal 구현:** 실제 결제에 쓴다.
  - **가짜 구현:** 키가 없을 때 개발·E2E용으로 쓴다.
- **스케줄러:** `runScheduledTick` 한 함수가 만료, 임박 알림, 완료 처리, 지급 기한 표시를 처리한다. `/api/cron/tick`이 이 함수를 부른다.

**Tech Stack:** Plan 2 스택에 다음을 추가한다.
- PayPal Orders v2 REST(서버에서 `fetch`로 호출)
- `@paypal/react-paypal-js`(결제 버튼)
- `server-only`

**Spec:** `docs/superpowers/specs/2026-12-09-hometohome-mvp-design.md`

**이전 계획:** Plan 1과 Plan 2 끝의 "다음 Plan으로 넘기는 사항"을 반영했다.

**범위:**
- 확정된 예약의 취소·환불 처리는 Plan 4가 맡는다(Plan 1 carry-over: `settleCancellation`). 관리자 예약 조회, 정산 장부, 정책 설정 화면, 호스트 정산 내역도 Plan 4다.
- 이 계획에 들어가는 환불은 두 가지뿐이다.
  - 결제 전 게스트가 신청을 철회하는 것. 돈이 오가지 않는다.
  - 늦게 들어온 결제를 자동으로 전액 환불하는 것(spec 5.3).

> **⚠️ spec과 다른 점 (대표 확인 필요):** spec 5.6은 PayPal 샌드박스로 E2E를 돌리라고 한다.
> - 샌드박스 계정과 키가 아직 없으므로, 자동 E2E는 가짜 결제사로 전체 흐름을 돈다.
> - 샌드박스 확인은 Task 10의 수동 점검표로 대신한다. 키가 생기면 Plan 4에서 자동화한다.

## Global Constraints

Plan 1·2의 Global Constraints를 모두 따른다. 그중 다음은 다시 적는다.
- **금액·날짜:** 금액은 KRW 정수다. 날짜는 `LocalDate`이고, `@db.Date` 컬럼은 `toDbDate`/`fromDbDate`로만 읽고 쓴다. 테스트 시드도 마찬가지다. 기간은 `[checkIn, checkOut)`이다.
- **겹침 판정:** `src/server/bookings/overlap.ts`의 `liveBookingOverlapWhere`만 쓴다. 새로 만들지 않는다.
- **행 잠금 순서:** 항상 Property → Room → Booking 순서로 잠근다(Plan 2 최종 검토).
- **화면 문자열:** 모두 `messages/en.json`과 `messages/ko.json`에 넣는다. 키 규칙은 `<화면>.<요소>`다.
- **보호해야 할 데이터:** 공개 DTO에 정확한 주소와 좌표를 넣지 않는다.

이번에 새로 정하는 것:
- **예약 상태와 기한:** `src/domain/booking-state.ts`를 그대로 쓴다.
  - 호스트 응답 기한과 결제 기한은 각 24시간이다.
  - 결제 기한 **2시간 전**에 임박 알림을 한 번 보낸다.
- **신청 조건:**
  - **기간:** `calculateStay`로 1–6개월을 검사한다.
  - **입주일:** `todayInSeoul(now)`보다 **뒤**(내일 이후)여야 한다.
  - **인원:** `1 ≤ occupants ≤ room.maxOccupants`
  - **숙소·방 상태:** 방은 ACTIVE, 숙소는 PUBLISHED여야 한다. 입주 가능일(`availableFrom`)은 입주일과 같거나 그 전이어야 한다.
  - **일정:** 막은 기간과 진행 중인 예약이 겹치지 않아야 한다.
  - **자기 숙소 금지:** 신청자가 그 숙소의 호스트가 아니어야 한다.
  - **동의:** 약관·보증금 고지에 동의해야 한다.
- **승인 조건:** 신청 조건 중 일정, 숙소·방 상태, 입주 가능일을 다시 확인한다. 입주일이 `todayInSeoul(now)`보다 앞이면 거부한다.
- **가격 스냅샷:**
  - 신청 시점에 서버가 계산한 `PriceBreakdown` 전체를 `Booking.priceSnapshot`에 저장한다.
  - 수수료율은 `HostProfile.commissionRate ?? PolicySetting.defaultCommissionRate`를 신청 시점에 `Booking.commissionRate`로 고정한다.
  - 이후 결제·지급은 모두 이 스냅샷을 쓴다.
- **USD 금액:** `usdCents = Math.round(totalKrw * 100 / krwPerUsd)`로 구한다.
  - 결제사에는 `(usdCents / 100).toFixed(2)` 문자열로 보낸다.
  - `Payment`에는 `amountKrw`, `amountUsd`, `fxRate`(KRW per USD)를 기록한다.
  - 환율은 1시간 캐시한다.
- **확정 조건 (spec 5.3):** 다음 둘 중 하나일 때만 CONFIRMED로 바꾼다. 클라이언트가 보낸 완료 신호는 믿지 않는다.
  - 서버가 CAPTURE를 호출했고, 응답의 capture 상태가 `COMPLETED`이며 통화 USD와 금액이 `Payment`와 정확히 일치한다.
  - 서명 검증에 통과한 `PAYMENT.CAPTURE.COMPLETED` 웹훅을 받았다.
- **멱등성:**
  - `WebhookEvent(provider, eventId)` unique 제약을 건다.
  - `Payment.providerCaptureId` unique 제약을 건다.
  - `Payment.providerOrderId`에 unique 제약을 새로 건다.
  - PayPal 호출에는 `PayPal-Request-Id` 헤더를 붙인다.
- **늦은 결제:** capture는 됐는데 예약이 확정될 수 없는 경우를 말한다.
  - 해당 경우:
    - 예약이 AWAITING_PAYMENT가 아니다.
    - 결제 기한이 지났다.
    - 확정하려는데 DB 겹침 제약에 걸린다.
  - 처리: 결제사에서 전액 환불하고 `Refund`(method `PG`)를 기록한다. `ADMIN_EMAILS` 전원과 게스트에게 메일을 보낸다.
- **Payment.status 값:** `CREATED` → `CAPTURED` → (`REFUNDED`). 실패하면 `FAILED`다.
- **Payout:** 확정 트랜잭션 안에서 `buildPayoutSchedule({ breakdown: priceSnapshot, commissionRateBps })`로 만든다. `commissionRateBps = Math.round(Number(booking.commissionRate) * 10000)`이다.
- **정확한 주소 공개:** 다음 두 경우에만 보여준다. 공개 DTO는 넓히지 않고, 전용 조회를 따로 만든다.
  - 예약 상태가 CONFIRMED 또는 COMPLETED이고, 보는 사람이 그 예약의 게스트일 때
  - 보는 사람이 그 방의 호스트일 때
- **이메일:** `BookingNotifier`로만 보낸다. 받는 사람의 `User.locale`(en/ko)로 쓴다. 트랜잭션이 커밋된 뒤에 보내고, 발송 실패가 예약 처리를 되돌리지 않는다.

  | kind | 받는 사람 | 시점 |
  |---|---|---|
  | `BOOKING_REQUESTED` | 호스트 | 신청 |
  | `BOOKING_APPROVED` | 게스트 | 승인 |
  | `BOOKING_DECLINED` | 게스트 | 거절(자동 거절 포함) |
  | `PAYMENT_REMINDER` | 게스트 | 결제 기한 2시간 전, 예약당 1회 |
  | `BOOKING_CONFIRMED` | 게스트·호스트 | 확정 |
  | `BOOKING_EXPIRED` | 게스트·호스트 | 응답 없음 만료 또는 미결제 만료 |
  | `LATE_PAYMENT_REFUNDED` | 게스트·관리자 | 늦은 결제 자동 환불 |

- **페이지 경로:**
  - 게스트: `/[locale]/bookings`, `/[locale]/bookings/[id]`
  - 호스트: `/[locale]/host/requests`, `/[locale]/host/tenants`
  - 공통: `/[locale]/legal/terms`, `/[locale]/legal/privacy`, `/[locale]/legal/refund-policy`. 본문은 대표가 채울 자리표시다.
- **API 경로:** `/api/payments/paypal/webhook`, `/api/cron/tick`
- **환경변수:** `.env.example`에 추가한다.

| 변수 | 없을 때 |
|---|---|
| `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`, `NEXT_PUBLIC_PAYPAL_CLIENT_ID` | 개발·테스트에서는 가짜 결제사를 쓴다. 운영(`NODE_ENV=production`)에서는 결제 시작 시 오류를 낸다. |
| `PAYPAL_ENV` | `sandbox`(기본) 또는 `live` |
| `PAYPAL_WEBHOOK_ID` | 웹훅이 400을 돌려준다(검증 불가). 서버 capture 경로는 동작한다. |
| `FX_KRW_PER_USD` | 개발·테스트에서는 이 고정 환율을 쓴다(기본 1400). 운영에서는 무시하고 API를 쓴다. |
| `CRON_SECRET` | 운영에서는 `/api/cron/tick`이 503을 돌려준다. 개발에서는 인증 없이 허용한다. |

## Review Focus

1. **겹치는 두 신청을 동시에 승인:** 같은 방에서 기간이 겹치는 두 신청을 동시에 승인하면, 정확히 하나만 AWAITING_PAYMENT가 된다. 다른 하나는 `BOOKING_CONFLICT`를 받는다. 테스트는 Task 3에 있다(`Promise.all`).
2. **기한이 지난 뒤나 방이 다른 사람에게 간 뒤의 결제:** 예약은 확정되지 않는다. 전액 환불되고, 운영자와 게스트가 메일을 받는다. 테스트는 Task 5에 있다.
3. **같은 결제가 두 번 들어옴:** 같은 웹훅이 두 번 오거나, 클라이언트 capture와 웹훅이 둘 다 도착하는 경우다. 확정은 한 번만 되고, Payout 묶음도 하나만 생긴다. 테스트는 Task 5에 있다.
4. **남의 예약이나 조작된 값으로 결제:** 다른 사람의 예약으로 주문을 만들거나, 다른 예약의 orderId로 capture를 요청하는 경우다. 둘 다 거부한다. 금액은 항상 서버의 스냅샷에서 가져온다. 테스트는 Task 5에 있다.
5. **기한이 지났는데 아직 DB 상태가 바뀌지 않은 예약:** 호스트의 승인, 게스트의 결제 시작, 화면 표시가 모두 만료로 취급되어야 한다(lazy expiry). 테스트는 Task 3(승인 → `DEADLINE_PASSED`), Task 5(주문 생성 → `DEADLINE_PASSED`), Task 8(내 예약에 "만료" 표시)에 있다.

---

## File Structure

```
prisma/migrations/<ts>_bookings/migration.sql
src/server/policy/policy.ts              # 정책 값, 수수료율 결정
src/server/bookings/
  errors.ts                              # BookingError
  bookable.ts                            # 신청·승인 공통 가능 여부 검사
  request-booking.ts                     # 신청, 결제 전 철회
  host-decision.ts                       # 승인, 거절
  queries.ts                             # 게스트·호스트 화면용 조회
src/server/notifications/
  notifier.ts                            # BookingNotifier 인터페이스, 이메일 구현
  templates.ts                           # 종류별 제목·본문(en/ko)
src/server/payments/
  provider.ts                            # PaymentProvider 인터페이스, getPaymentProvider()
  paypal-provider.ts
  fake-provider.ts
  fx.ts                                  # 환율
  payment-service.ts                     # 주문 생성, capture 처리, 확정·자동 환불
src/server/scheduler/tick.ts             # runScheduledTick
src/app/api/payments/paypal/webhook/route.ts
src/app/api/cron/tick/route.ts
vercel.json
src/app/[locale]/bookings/…, host/requests/…, host/tenants/…, legal/…
src/components/booking/…
```

---

### Task 1: 스키마, 정책, 이월 정리

**Files:**
- Create: `prisma/migrations/<ts>_bookings/migration.sql`, `src/server/policy/policy.ts`
- Modify:
  - `prisma/schema.prisma`, `package.json`
  - `src/server/**`에서 서버 전용인 모듈에 `import "server-only"`를 추가한다
  - `src/components/host/block-list.tsx`
- Test: `tests/db/policy.test.ts`, `tests/db/auth-role-fields.test.ts`

**Interfaces:**
- Produces:
  - 스키마 변경:
    - `Booking.termsAcceptedAt DateTime?`
    - `Payment.providerOrderId`를 `@unique`로 바꾼다
    - 인덱스: `Booking @@index([status, hostResponseDeadline])`, `@@index([status, paymentDeadline])`, `EmailLog @@index([bookingId, kind])`
  - `getPolicy(db): Promise<{ defaultCommissionRateBps: number; fullRefundDaysBeforeCheckIn: number }>`: id=1 행이 없으면 기본값(1000, 30)으로 만든다.
  - `resolveCommissionRate(db, hostProfileId): Promise<Prisma.Decimal>`: 호스트 값이 있으면 그 값, 없으면 정책 기본값이다.

- [ ] **Step 1:** `npm i server-only`로 패키지를 설치한다. 스키마를 바꾸고 `migrate dev --name bookings --create-only`로 마이그레이션을 만든 뒤 적용한다. AI 실행이 거부되면 우회하지 않는다. 대신 `migrate diff`로 SQL을 만들고 `migrate deploy`로 적용한다. 기존 마이그레이션은 수정하지 않는다.
- [ ] **Step 2: 실패하는 테스트를 쓴다.**
  - `getPolicy`: 빈 DB에서 `{1000, 30}`을 돌려주고 행이 1개 생긴다. 두 번 불러도 행은 1개다.
  - `resolveCommissionRate`:
    - 호스트 값이 0.0800이면 0.0800을 돌려준다.
    - 호스트 값이 null이고 정책이 0.1200이면 0.1200을 돌려준다.
  - `auth-role-fields` (Plan 2 이월): Better Auth `signUpEmail`/`updateUser` API에 `isHost: true`, `isAdmin: true`를 넣어 호출해도 DB 값이 false로 남는다.
- [ ] **Step 3:** `npm run test:db`로 FAIL을 확인한다.
- [ ] **Step 4:** 구현한다.
  - `import "server-only"`를 다음 모듈 맨 위에 넣는다:
    - `src/server/db.ts`
    - `src/server/auth/auth.ts`
    - `src/server/crypto/*`
    - `src/server/geo/*`
    - `src/server/search/*`
    - `src/server/listings/*`
    - `src/server/admin/*`
  - Vitest가 `server-only`를 못 읽으면 `vitest.config.ts`와 `vitest.db.config.ts`의 `resolve.alias`에서 빈 모듈로 바꾼다.
  - `block-list.tsx`: 막은 기간 목록의 끝 날짜 옆에 "(이날 제외)"를 표시한다. 키는 `host.blocks.endExclusive`다.
- [ ] **Step 5:** `npm test`, `npm run test:db`, `npm run build`가 PASS인지 확인한다.
- [ ] **Step 6:** 커밋한다: `feat(bookings): booking schema additions, policy service, server-only`

---

### Task 2: 예약 알림 (BookingNotifier와 이메일 템플릿)

**Files:**
- Create: `src/server/notifications/notifier.ts`, `src/server/notifications/templates.ts`
- Test: `src/server/notifications/templates.test.ts`, `tests/db/notifier.test.ts`

**Interfaces:**
- Consumes: `EmailSender`, `EmailMessage`(`src/server/email/sender.ts`), `isAdminEmail`·`ADMIN_EMAILS` 파싱(`src/server/auth/admin.ts`)
- Produces:
  - `type BookingNotificationKind = 'BOOKING_REQUESTED' | 'BOOKING_APPROVED' | 'BOOKING_DECLINED' | 'PAYMENT_REMINDER' | 'BOOKING_CONFIRMED' | 'BOOKING_EXPIRED' | 'LATE_PAYMENT_REFUNDED'`
  - `interface BookingNotifier { notify(kind: BookingNotificationKind, bookingId: string): Promise<void> }`
  - `createEmailNotifier(db, sender: EmailSender, opts: { appUrl: string; adminEmails: string[] }): BookingNotifier`. 다음 일을 한다.
    - 예약, 방, 숙소, 게스트, 호스트 사용자를 읽는다.
    - Global Constraints 표대로 받는 사람을 정한다.
    - 각자의 locale로 렌더링해 보낸다.
    - `EmailMessage.kind`는 kind 그대로, `bookingId`를 채운다.
    - 한 사람에게 보내다 실패해도 나머지에게는 계속 보낸다. 예외를 밖으로 던지지 않는다.
  - `renderBookingEmail(kind, locale: 'en'|'ko', ctx: { recipient: 'guest'|'host'|'admin'; propertyTitle; roomName; checkIn; checkOut; totalKrw; deadline?: Date; bookingUrl }): { subject; html; text }`
  - `createRecordingNotifier(): BookingNotifier & { calls: { kind; bookingId }[] }`: 테스트용이다. 같은 파일에 두고 export한다.

- [ ] **Step 1: 실패하는 테스트를 쓴다.**
  - `renderBookingEmail`:
    - 7개 kind × 2 locale 모두 subject와 text가 비어 있지 않다.
    - ko 제목에는 한글이 들어간다.
    - text에 `bookingUrl`이 들어간다.
    - `totalKrw` 1380000은 두 locale 모두 `Intl.NumberFormat(locale, {style:'currency', currency:'KRW'})` 결과인 "₩1,380,000"으로 나온다.
    - html에서 숙소 제목의 `<script>`가 이스케이프된다.
  - `createEmailNotifier`:
    - 가짜 sender로 `BOOKING_CONFIRMED`를 보내면 게스트와 호스트에게 1통씩, 각자 locale로 간다.
    - `LATE_PAYMENT_REFUNDED`는 adminEmails 2개와 게스트에게 간다.
    - 첫 수신자에서 sender가 throw해도 두 번째 수신자에게 보내지고, `notify`는 resolve한다.
- [ ] **Step 2:** FAIL을 확인한다.
- [ ] **Step 3:** 구현한다. 문구는 빌더가 정한다(spec 7). 템플릿은 TS 객체로 두고 messages 파일에는 넣지 않는다. 이메일은 화면 문자열이 아니기 때문이다. 이 결정은 파일 머리 주석에 적는다.
- [ ] **Step 4:** PASS를 확인한다.
- [ ] **Step 5:** 커밋한다: `feat(notifications): booking email notifier with en/ko templates`

---

### Task 3: 예약 신청과 호스트 승인·거절

**Files:**
- Create:
  - `src/server/bookings/errors.ts`
  - `src/server/bookings/bookable.ts`
  - `src/server/bookings/request-booking.ts`
  - `src/server/bookings/host-decision.ts`
- Test: `tests/db/request-booking.test.ts`, `tests/db/host-decision.test.ts`

**Interfaces:**
- Consumes:
  - `calculateStay`, `StayRuleError`
  - `newRequest`, `applyEvent`, `effectiveStatus`, `TransitionError`
  - `todayInSeoul`, `toDbDate`, `fromDbDate`
  - `liveBookingOverlapWhere`, `lockProperty`(`src/server/listings/readiness.ts`)
  - `resolveCommissionRate`(Task 1), `BookingNotifier`(Task 2)
- Produces:
  - `class BookingError extends Error { code: 'NOT_FOUND' | 'FORBIDDEN' | 'NOT_BOOKABLE' | 'ROOM_UNAVAILABLE' | 'TOO_MANY_OCCUPANTS' | 'CHECK_IN_TOO_SOON' | 'OWN_LISTING' | 'DUPLICATE_REQUEST' | 'TERMS_NOT_ACCEPTED' | 'BOOKING_CONFLICT' }`
  - `assertRoomBookable(tx, roomId, checkIn: LocalDate, checkOut: LocalDate, now: Date, opts: { excludeBookingId?: string }): Promise<{ room; property }>`. 상황별로 다음 오류를 낸다.
    - 숙소가 PUBLISHED가 아니거나 방이 ACTIVE가 아니면 `NOT_BOOKABLE`
    - `availableFrom`이 입주일보다 뒤이거나, 막은 기간이나 진행 중인 예약과 겹치면 `ROOM_UNAVAILABLE`
  - `requestBooking(db, guestUserId, input: { roomId; checkIn; checkOut; occupants; termsAccepted: boolean }, now, deps: { notifier }): Promise<{ id: string }>`. 하는 일은 다음과 같다.
    - Global Constraints의 신청 조건을 검사한다.
    - 같은 게스트가 같은 방, 겹치는 기간에 REQUESTED 또는 AWAITING_PAYMENT(만료 전) 예약을 이미 갖고 있으면 `DUPLICATE_REQUEST`를 낸다.
    - 저장하는 값: `newRequest(now)`, `priceSnapshot`, `commissionRate`, `termsAcceptedAt = now`
    - 저장 후 `BOOKING_REQUESTED`를 보낸다.
    - 기간 규칙을 어기면 `StayRuleError`가 그대로 나간다.
  - `withdrawBooking(db, guestUserId, bookingId, now, deps): Promise<void>`: REQUESTED나 AWAITING_PAYMENT 상태의 본인 예약을 CANCELLED로 바꾼다. 다른 상태면 `TransitionError('INVALID_TRANSITION')`이다. 결제 전이므로 환불은 없다.
  - `approveBooking(db, hostUserId, bookingId, now, deps): Promise<void>`: 한 트랜잭션에서 다음 순서로 처리한다.
    1. Property 행을 잠근다(`lockProperty`).
    2. Room 행을 잠근다(`SELECT … FOR UPDATE`).
    3. 같은 방에서 결제 기한이 지난 AWAITING_PAYMENT를 모두 `EXPIRED_UNPAID`로 저장한다(Plan 1 carry-over).
    4. 예약에 `applyEvent(…, 'APPROVE')`를 적용한다. 기한이 지났으면 `DEADLINE_PASSED`가 나고, 그 예약을 `EXPIRED_NO_RESPONSE`로 저장한 뒤 다시 던진다.
    5. `assertRoomBookable`를 호출하고 입주일을 확인한다(입주일이 오늘보다 앞이면 `CHECK_IN_TOO_SOON`).
    6. AWAITING_PAYMENT로 저장한다. Postgres 오류 23P01(exclusion)이 나면 `BOOKING_CONFLICT`로 바꿔 던진다.
    7. 같은 방에서 기간이 겹치는 다른 REQUESTED 예약을 DECLINED로 바꾼다.

    커밋 후 승인한 예약에 `BOOKING_APPROVED`를 보내고, 자동 거절된 예약마다 `BOOKING_DECLINED`를 보낸다. 호스트가 그 방의 주인이 아니면 `FORBIDDEN`이다.
  - `declineBooking(db, hostUserId, bookingId, now, deps): Promise<void>`

- [ ] **Step 1: 실패하는 테스트를 쓴다.** 시드에는 Plan 2의 시드 도우미를 쓴다. 날짜는 `toDbDate`를 쓴다. 시드 방: 월세 600000, 보증금 1000000, 입주 가능일 2027-03-01, 정원 2. `now`는 2027-02-01T00:00Z로 고정한다.
  - **신청 성공:** 2027-03-15–2027-05-24를 신청하면 다음과 같다.
    - status REQUESTED
    - `priceSnapshot.totalKrw === 2380000`
    - `hostResponseDeadline = now + 24h`
    - notifier 호출은 `[BOOKING_REQUESTED]`
  - **신청 거부:**
    - 정원 3 → `TOO_MANY_OCCUPANTS`
    - 입주일이 오늘(2027-02-01) → `CHECK_IN_TOO_SOON`
    - 호스트 본인 → `OWN_LISTING`
    - 동의 없음 → `TERMS_NOT_ACCEPTED`
    - 숙소 DRAFT → `NOT_BOOKABLE`
    - 막은 기간과 겹침 → `ROOM_UNAVAILABLE`
    - 같은 게스트가 같은 방·같은 기간을 다시 신청 → `DUPLICATE_REQUEST`
    - 3/15–4/10 → `StayRuleError` `STAY_TOO_SHORT`
  - **REQUESTED는 일정을 막지 않는다:** 다른 게스트 2명이 같은 기간을 신청하면 둘 다 성공한다.
  - **승인:** A를 승인하면 다음과 같다.
    - A는 AWAITING_PAYMENT, `paymentDeadline = now + 24h`
    - 겹치는 B는 DECLINED
    - 겹치지 않는 C(2027-06-01–07-01)는 REQUESTED로 남는다
    - notifier 호출은 `BOOKING_APPROVED(A)`, `BOOKING_DECLINED(B)`
  - **승인 거부:**
    - 다른 호스트가 승인 → `FORBIDDEN`
    - 응답 기한이 지난 예약 승인 → `DEADLINE_PASSED`이고, DB 상태는 `EXPIRED_NO_RESPONSE`
  - **Review Focus 1 (동시 승인):** 기간이 겹치는 REQUESTED 두 건 X, Y를 `Promise.all([approve(X), approve(Y)])`로 동시에 승인한다.
    - 결과는 정확히 하나만 fulfilled다.
    - 다른 하나는 rejected다. 사유는 `BOOKING_CONFLICT`이거나, 먼저 끝난 승인이 자동 거절해서 생긴 `TransitionError('INVALID_TRANSITION')`다.
    - 어느 경우든 DB에서 그 방의 AWAITING_PAYMENT는 정확히 1건이고, 나머지 하나는 DECLINED다.
  - **DB 제약 오류 변환:** 겹치는 AWAITING_PAYMENT 행을 테스트에서 `db.booking.create`로 직접 넣은 뒤 다른 신청을 승인한다. 이때 Room 잠금 전에 만료 정리가 그 행을 건드리지 않도록 결제 기한을 미래로 둔다.
    - 앱 검사(`assertRoomBookable`)에서 막히면 `ROOM_UNAVAILABLE`이다.
    - 앱 검사를 지나 DB 제약 23P01이 나면 `BOOKING_CONFLICT`다.
    - 둘 중 실제 경로가 내는 코드를 확인하고, 테스트 이름에 그 경로를 적는다.
  - **만료된 결제 대기 정리:** 결제 기한이 지난 AWAITING_PAYMENT Z가 같은 기간에 있어도 새 승인이 성공하고, Z는 `EXPIRED_UNPAID`로 저장된다.
  - **철회:** 본인 REQUESTED 철회 → CANCELLED. CONFIRMED 철회 → `INVALID_TRANSITION`.
- [ ] **Step 2:** FAIL을 확인한다.
- [ ] **Step 3:** 구현한다.
- [ ] **Step 4:** PASS를 확인한다.
- [ ] **Step 5:** 커밋한다: `feat(bookings): request, withdraw, host approve/decline with locking`

---

### Task 4: 결제사 인터페이스, PayPal·가짜 구현, 환율

**Files:**
- Create:
  - `src/server/payments/provider.ts`
  - `src/server/payments/paypal-provider.ts`
  - `src/server/payments/fake-provider.ts`
  - `src/server/payments/fx.ts`
- Test:
  - `src/server/payments/paypal-provider.test.ts`
  - `src/server/payments/fake-provider.test.ts`
  - `src/server/payments/fx.test.ts`

**Interfaces:**
- Produces:
  - 결제사 인터페이스:

    ```ts
    type CaptureResult = { status: 'COMPLETED' | 'PENDING' | 'DECLINED' | 'OTHER'; captureId: string | null; currency: string | null; value: string | null; raw: unknown };
    type WebhookCapture = { eventId: string; eventType: string; orderId: string | null; captureId: string | null; currency: string | null; value: string | null; raw: unknown };
    interface PaymentProvider {
      name: 'paypal' | 'fake';
      createOrder(input: { paymentId: string; bookingId: string; usdValue: string }): Promise<{ orderId: string }>;
      captureOrder(input: { orderId: string; paymentId: string }): Promise<CaptureResult>;
      refundCapture(input: { captureId: string; usdValue: string; refundKey: string }): Promise<{ refundId: string; status: string }>;
      verifyWebhook(headers: Headers, rawBody: string): Promise<WebhookCapture | null>; // 검증 실패 시 null
    }
    ```

  - `getPaymentProvider(): PaymentProvider`: `PAYPAL_CLIENT_ID`와 `PAYPAL_CLIENT_SECRET`이 있으면 PayPal 구현을 돌려준다. 없을 때는 개발·테스트에서 가짜 구현을 돌려주고, 운영에서는 throw한다.
  - `createPayPalProvider(env, fetchImpl = fetch)`. PayPal 호출 규칙:
    - **주소:** sandbox는 `https://api-m.sandbox.paypal.com`, live는 `https://api-m.paypal.com`이다.
    - **인증:** OAuth `client_credentials`로 받은 토큰을 만료 60초 전까지 재사용한다.
    - **주문 생성:** `intent: 'CAPTURE'`이다. `purchase_units[0]`에 `reference_id: bookingId`, `custom_id: paymentId`, `amount { currency_code: 'USD', value }`를 넣는다.
    - **capture와 환불:** 둘 다 `PayPal-Request-Id` 헤더를 붙인다. capture에는 paymentId를, 환불에는 refundKey를 쓴다.
    - **웹훅 검증:** `/v1/notifications/verify-webhook-signature`를 호출한다. `PAYPAL_WEBHOOK_ID`와 `paypal-transmission-*`, `paypal-cert-url`, `paypal-auth-algo` 헤더를 보낸다. 응답이 `verification_status === 'SUCCESS'`여야 통과다. 통과하면 `resource.id`를 captureId로, `resource.supplementary_data.related_ids.order_id`를 orderId로 뽑는다.
  - `createFakeProvider()`:
    - orderId는 `FAKE-<uuid>`다.
    - `captureOrder`는 생성 때 받은 value로 COMPLETED를 돌려준다. 주문 정보는 모듈 안 Map에 둔다.
    - 같은 orderId로 다시 capture하면 같은 captureId를 돌려준다.
    - `verifyWebhook`은 항상 null이다.
  - 환율:
    - `interface FxSource { krwPerUsd(): Promise<number> }`
    - `getFxSource(): FxSource`: 운영에서는 `https://open.er-api.com/v6/latest/USD`의 `rates.KRW`를 쓰고 1시간 메모리 캐시한다. 그 밖의 환경에서는 `FX_KRW_PER_USD`(기본 1400)를 쓴다.
    - `krwToUsdCents(krw: number, krwPerUsd: number): number`
    - `centsToUsdString(c: number): string`

- [ ] **Step 1: 실패하는 테스트를 쓴다.** PayPal 테스트는 `fetchImpl` mock으로 쓴다.
  - **토큰 재사용:** 주문 생성을 두 번 하면 토큰 요청은 1번만 간다.
  - **주문 생성 요청 본문:** `amount.value === "1700.00"`, `currency_code === "USD"`, `custom_id`가 paymentId다.
  - **capture 성공:** 응답의 `purchase_units[0].payments.captures[0]`이 `{id:'CAP1', status:'COMPLETED', amount:{currency_code:'USD', value:'1700.00'}}`이면 `CaptureResult`가 `{status:'COMPLETED', captureId:'CAP1', currency:'USD', value:'1700.00'}`다.
  - **capture 헤더:** `PayPal-Request-Id`가 paymentId다.
  - **capture 오류 처리:**
    - capture 상태가 `PENDING`이면 결과도 `PENDING`이다.
    - HTTP 422 `ORDER_ALREADY_CAPTURED`이면 GET `/v2/checkout/orders/{id}`로 다시 조회해 결과를 돌려준다.
  - **웹훅 검증:**
    - `FAILURE`면 null이다.
    - `SUCCESS`면 `eventId`, `captureId`, `orderId`를 뽑는다.
    - `PAYPAL_WEBHOOK_ID`가 없으면 null이다.
  - **환불:** 요청 본문이 `{ amount: { currency_code:'USD', value } }`이고, `PayPal-Request-Id`가 refundKey다.
  - **환율 계산:**
    - `krwToUsdCents(2380000, 1400) === 170000`
    - `centsToUsdString(170000) === '1700.00'`
    - `krwToUsdCents(1000, 1386.5) === 72`
  - **가짜 결제사:** 주문 생성 후 capture하면 COMPLETED이고 value가 같다. 같은 주문을 다시 capture해도 captureId가 같다.
- [ ] **Step 2:** FAIL을 확인한다.
- [ ] **Step 3:** 구현한다. PayPal 응답 원본은 `raw`로 돌려준다. 로그에 토큰이나 secret을 남기지 않는다.
- [ ] **Step 4:** PASS를 확인한다.
- [ ] **Step 5:** 커밋한다: `feat(payments): PaymentProvider with PayPal and fake implementations, FX`

---

### Task 5: 결제 서비스 (주문 생성, 확정, 자동 환불, 웹훅)

**Files:**
- Create: `src/server/payments/payment-service.ts`, `src/app/api/payments/paypal/webhook/route.ts`
- Test: `tests/db/payment-service.test.ts`

**Interfaces:**
- Consumes:
  - Task 4의 `PaymentProvider`, `FxSource`, `krwToUsdCents`, `centsToUsdString`
  - `applyEvent`, `effectiveStatus`, `buildPayoutSchedule`
  - `BookingNotifier`, `BookingError`
- Produces:
  - `type PaymentDeps = { provider: PaymentProvider; fx: FxSource; notifier: BookingNotifier }`
  - `createPaymentOrder(db, guestUserId, bookingId, now, deps): Promise<{ orderId: string; usdValue: string; krwPerUsd: number }>`
    - **검사:**
      - 본인 예약이 아니면 `FORBIDDEN`
      - `effectiveStatus`가 AWAITING_PAYMENT가 아니면 `TransitionError('DEADLINE_PASSED')`(기한 경과) 또는 `INVALID_TRANSITION`(그 밖의 상태)
    - **같은 예약에 CREATED Payment가 이미 있을 때:** 그 Payment의 USD 금액이 지금 환율로 계산한 금액과 같으면 그 orderId를 다시 쓴다. 다르면 새로 만든다.
    - **새로 만들 때:** Payment를 `{ status:'CREATED', provider, amountKrw: snapshot.totalKrw, amountUsd, fxRate }`로 만든 뒤 `provider.createOrder`를 호출하고 orderId를 저장한다.
  - `capturePaymentOrder(db, guestUserId, orderId, now, deps): Promise<{ outcome: 'CONFIRMED' | 'ALREADY_CONFIRMED' | 'REFUNDED' | 'REJECTED' | 'NOT_COMPLETED' }>`. 순서는 다음과 같다.
    1. orderId로 Payment를 찾는다. 예약의 게스트가 아니면 `FORBIDDEN`이다(Review Focus 4).
    2. `provider.captureOrder`를 호출한다.
    3. 결과 상태가 `COMPLETED`가 아니면 DB를 바꾸지 않고 `NOT_COMPLETED`를 돌려준다. 이 경우는 웹훅이 나중에 확정할 수 있다.
    4. `COMPLETED`이면 `settleCapture`의 결과를 그대로 돌려준다.
  - `settleCapture(db, input: { orderId; captureId; currency; value; raw }, now, deps): Promise<'CONFIRMED' | 'ALREADY_CONFIRMED' | 'REFUNDED' | 'REJECTED'>`. 클라이언트 capture와 웹훅이 둘 다 이 함수를 지난다. 트랜잭션 안에서 다음을 처리한다.
    1. 잠금: Payment를 orderId로 찾고, Booking 행을 `FOR UPDATE`로 잠근다.
    2. **이미 처리된 결제:** 이 captureId로 이미 CAPTURED된 Payment면 `ALREADY_CONFIRMED`를 돌려준다(멱등).
    3. **금액 불일치:** currency가 USD가 아니거나 value가 `Payment.amountUsd`와 다르면 다음과 같이 처리한다.
       - Payment를 `FAILED`로 두고 `rawResponse`를 저장한 뒤 `REJECTED`를 돌려준다.
       - 예약은 확정하지 않는다.
       - 이메일은 보내지 않는다. `console.error`로 paymentId, 기대 금액, 받은 금액만 남긴다.
       - 환불 판단은 Plan 4의 운영자 화면에 맡긴다.
    4. **확정할 수 있는 경우:** 예약이 AWAITING_PAYMENT이고 `applyEvent(…, 'PAYMENT_CAPTURED', now)`가 성공한다. 이때 다음을 저장한다.
       - Booking은 CONFIRMED
       - Payment는 `CAPTURED`, `providerCaptureId`, `rawResponse`
       - `buildPayoutSchedule`로 만든 Payout들(hostId는 방 숙소의 HostProfile id)

       커밋 후 `BOOKING_CONFIRMED`를 보내고 `CONFIRMED`를 돌려준다.
    5. **확정할 수 없는 경우:** 그 밖의 상태이거나, 기한이 지났거나, 저장할 때 23P01이 나는 경우다. 다음 순서로 처리하고 `REFUNDED`를 돌려준다.
       1. Payment를 `CAPTURED`로 저장한다.
       2. 예약이 기한을 넘긴 AWAITING_PAYMENT라면 `EXPIRED_UNPAID`로 저장한다.
       3. 커밋 후 `provider.refundCapture({ captureId, usdValue: value, refundKey: 'auto-' + paymentId })`를 호출한다.
       4. `Refund { amountKrw: payment.amountKrw, amountUsd, reason: 'LATE_PAYMENT', method: 'PG', status }`를 만들고, Payment를 `REFUNDED`로 저장한다.
       5. `LATE_PAYMENT_REFUNDED`를 보낸다.
  - `handlePayPalWebhook(db, headers, rawBody, now, deps): Promise<{ status: number }>`. 순서는 다음과 같다.
    1. `verifyWebhook`이 null이면 400이다.
    2. `WebhookEvent`를 insert한다. unique 충돌이 나면 200을 돌려준다(이미 처리함).
    3. 이벤트가 `PAYMENT.CAPTURE.COMPLETED`이면 `settleCapture`를 호출한다.
    4. `processedAt`과 `result`를 기록하고 200을 돌려준다.

    처리 중 예외가 나면 500을 돌려준다. 그러면 PayPal이 다시 보낸다. 이때 `WebhookEvent` 행은 지워서, 재전송된 웹훅이 처음부터 다시 처리되게 한다.
  - 웹훅 Route: `POST /api/payments/paypal/webhook`. 요청 본문은 `await req.text()`로 원문 그대로 읽는다.

- [ ] **Step 1: 실패하는 테스트를 쓴다.** 결제사는 가짜(capture 결과를 테스트마다 바꿀 수 있게 만든 것)를, 환율은 고정 1400을, 알림은 기록용 notifier를 쓴다. 승인된 예약(총액 2380000, USD "1700.00")을 시드로 둔다.
  - **주문 생성:**
    - orderId가 생기고, Payment는 CREATED, `amountUsd = 1700.00`, `fxRate = 1400`이다.
    - 다른 사용자가 주문을 만들면 `FORBIDDEN`이다.
    - 기한이 지난 AWAITING_PAYMENT에 주문을 만들면 `DEADLINE_PASSED`다(Review Focus 5).
  - **capture 성공:** capture하면 다음과 같다.
    - outcome은 CONFIRMED이고, 예약은 CONFIRMED다.
    - Payout은 3건이다: 2개월 + 9박 기간 구조. 첫 건이 보증금 1000000을 포함하고, 수수료는 10%다.
    - 항등식이 성립한다: `Σ payoutKrw + Σ commissionKrw === 2380000`
    - notifier 호출은 `BOOKING_CONFIRMED`다.
  - **Review Focus 3 (중복 처리):**
    - 같은 capture를 `settleCapture`에 두 번 넘기면 두 번째는 `ALREADY_CONFIRMED`이고, Payout은 여전히 3건이다.
    - 같은 eventId의 웹훅을 두 번 보내면 두 번째도 200이고, `WebhookEvent`는 1건이다.
  - **Review Focus 2 (늦은 결제):**
    - 결제 기한이 지난 뒤 capture가 COMPLETED로 오면 다음과 같다.
      - outcome은 REFUNDED다.
      - 예약은 `EXPIRED_UNPAID`이고, Payment는 `REFUNDED`다.
      - Refund 1건이 `amountKrw 2380000`, method `PG`다.
      - 가짜 결제사의 환불 호출은 1번이다.
      - notifier 호출은 `LATE_PAYMENT_REFUNDED`다.
    - 예약이 이미 CANCELLED(철회)된 뒤에 결제가 와도 REFUNDED다.
  - **금액 불일치:** value가 "1.00"이면 REJECTED이고, 예약은 AWAITING_PAYMENT로 남는다.
  - **Review Focus 4 (남의 주문):** 다른 예약의 orderId로 `capturePaymentOrder`를 호출하면, 그 예약의 게스트가 아니므로 `FORBIDDEN`이다.
  - **웹훅 검증 실패:** 400을 돌려주고 DB 변화가 없다.
- [ ] **Step 2:** FAIL을 확인한다.
- [ ] **Step 3:** 구현한다.
- [ ] **Step 4:** PASS를 확인한다.
- [ ] **Step 5:** 커밋한다: `feat(payments): order creation, capture settlement, late-payment auto refund, PayPal webhook`

---

### Task 6: 스케줄러

**Files:**
- Create: `src/server/scheduler/tick.ts`, `src/app/api/cron/tick/route.ts`, `vercel.json`
- Test: `tests/db/scheduler.test.ts`

**Interfaces:**
- Consumes: `BookingNotifier`, `todayInSeoul`, `toDbDate`
- Produces:
  - `runScheduledTick(db, now, deps: { notifier }): Promise<{ expiredRequests: number; expiredUnpaid: number; reminders: number; completed: number; payoutsDue: number }>`. 처리하는 일은 다음과 같다.
    - **응답 없음 만료:** REQUESTED이고 `hostResponseDeadline <= now`이면 `EXPIRED_NO_RESPONSE`로 바꾸고 `BOOKING_EXPIRED`를 보낸다.
    - **미결제 만료:** AWAITING_PAYMENT이고 `paymentDeadline <= now`이면 `EXPIRED_UNPAID`로 바꾸고 `BOOKING_EXPIRED`를 보낸다.
    - **결제 기한 임박 알림:** AWAITING_PAYMENT이고 `now < paymentDeadline <= now + 2h`이며, 그 예약에 `EmailLog(kind='PAYMENT_REMINDER')`가 없으면 `PAYMENT_REMINDER`를 보낸다.
    - **완료 처리:** CONFIRMED이고 `checkOut <= todayInSeoul(now)`이면 COMPLETED로 바꾼다. 이때 알림은 보내지 않는다.
    - **지급 기한 도래:** Payout이 SCHEDULED이고 `dueAt <= now`이면 DUE로 바꾼다.

    만료 처리는 행마다 `updateMany({ where: { id, status: 기존 상태 } })`로 조건부 변경한다. 변경된 건이 1일 때만 알림을 보낸다. 그래서 동시에 두 번 돌아도 알림은 한 번만 간다.
  - 크론 Route: `GET /api/cron/tick`
    - 운영에서는 `Authorization: Bearer ${CRON_SECRET}`가 아니면 401이다. `CRON_SECRET`이 설정되지 않았으면 503이다.
    - 개발에서는 인증 없이 허용한다.
    - 결과 JSON을 돌려준다.
  - `vercel.json`: `{ "crons": [{ "path": "/api/cron/tick", "schedule": "*/10 * * * *" }] }`. Vercel Hobby 요금제는 하루 1회만 허용하므로, 10분 주기는 Pro가 필요하다. 이 사실을 Plan 4 배포 점검으로 기록한다.

- [ ] **Step 1: 실패하는 테스트를 쓴다.**
  - **상태 정리:** 시각을 조정한 시드 5종을 만들고 한 번 실행한다.
    - 결과 카운트가 각 1이다.
    - 상태가 기대대로 바뀐다.
    - notifier 호출은 `BOOKING_EXPIRED` 2건과 `PAYMENT_REMINDER` 1건이다.
  - **알림 중복 방지:** 같은 `now`로 두 번째 실행하면 모든 카운트가 0이고 notifier 호출이 늘지 않는다.
  - **임박 알림 경계:**
    - 결제 기한이 3시간 남은 예약에는 알림을 보내지 않는다.
    - 1시간 59분 남은 예약에는 보낸다.
    - 이미 `PAYMENT_REMINDER` 로그가 있으면 보내지 않는다.
  - **완료 경계:** `checkOut = todayInSeoul(now)`인 CONFIRMED는 COMPLETED가 되고, 내일 퇴실이면 그대로다.
- [ ] **Step 2:** FAIL을 확인한다.
- [ ] **Step 3:** 구현한다.
- [ ] **Step 4:** PASS를 확인한다.
- [ ] **Step 5:** 커밋한다: `feat(scheduler): expiry, payment reminders, completion, payout due tick`

---

### Task 7: 예약 조회 (게스트·호스트 화면용)

**Files:**
- Create: `src/server/bookings/queries.ts`
- Test: `tests/db/booking-queries.test.ts`

**Interfaces:**
- Consumes: `effectiveStatus`, `fromDbDate`, `toPublicPropertySummary`
- Produces:
  - `listGuestBookings(db, guestUserId, now): Promise<GuestBookingListItem[]>`. 항목은 다음과 같다.
    - `{ id; status: BookingStatus /* effectiveStatus */; checkIn; checkOut; totalKrw; property: PublicPropertySummary; roomName; paymentDeadline: Date | null; hostResponseDeadline: Date | null }`
    - 정렬은 checkIn 내림차순이다.
  - `getGuestBooking(db, guestUserId, bookingId, now): Promise<GuestBookingDetail | null>`
    - 본인 예약이 아니면 null이다.
    - `GuestBookingDetail`은 목록 항목에 `priceSnapshot`, `depositKrw`, `exactAddress: string | null`을 더한 것이다.
    - `exactAddress`는 effectiveStatus가 CONFIRMED 또는 COMPLETED일 때만 채운다.
  - `listHostRequests(db, hostUserId, now): Promise<HostRequestItem[]>`. effectiveStatus가 REQUESTED인 것만 돌려준다.
    - 항목: `{ id; guestName; guestEmail; propertyTitle; roomName; checkIn; checkOut; occupants; totalKrw; hostResponseDeadline }`
    - 정렬은 응답 기한 오름차순이다.
  - `listHostTenants(db, hostUserId, now): Promise<{ current: HostTenantItem[]; upcoming: HostTenantItem[]; past: HostTenantItem[] }>`
    - 대상은 CONFIRMED와 COMPLETED다.
    - 분류 기준은 `todayInSeoul(now)`다:
      - **current:** checkIn ≤ 오늘 < checkOut
      - **upcoming:** checkIn > 오늘
      - **past:** 그 밖
    - 게스트 이메일은 호스트에게 보여도 된다. 게스트의 연락 수단이 이것뿐이기 때문이다.

- [ ] **Step 1: 실패하는 테스트를 쓴다.**
  - **lazy expiry:** DB 상태가 아직 AWAITING_PAYMENT여도 기한이 지났으면 목록 상태가 `EXPIRED_UNPAID`다(Review Focus 5).
  - **목록의 위치 보호:** 게스트 목록의 `property`에 `address`, `lat`, `lng` 키가 없다.
  - **정확한 주소 공개:**
    - AWAITING_PAYMENT 예약이면 `exactAddress === null`
    - CONFIRMED 예약이면 시드한 주소 문자열과 같다
    - 다른 게스트가 조회하면 null을 받는다
  - **호스트 신청함:** 다른 호스트의 신청이 섞이지 않는다. 응답 기한이 지난 REQUESTED는 빠진다.
  - **입주자 분류:** 세 그룹이 경계 날짜에서 정확히 나뉜다.
- [ ] **Step 2:** FAIL을 확인한다.
- [ ] **Step 3:** 구현한다.
- [ ] **Step 4:** PASS를 확인한다.
- [ ] **Step 5:** 커밋한다: `feat(bookings): guest and host booking queries with lazy status and gated address`

---

### Task 8: 게스트 화면 (신청, 내 예약, 결제, 약관 페이지)

**Files:**
- Create:
  - `src/app/[locale]/bookings/page.tsx`
  - `src/app/[locale]/bookings/[id]/page.tsx`
  - `src/app/[locale]/bookings/actions.ts`
  - `src/server/bookings/deps.ts`
  - `src/components/booking/request-form.tsx`, `pay-panel.tsx`, `status-badge.tsx`, `deadline-countdown.tsx`
  - `src/app/[locale]/legal/[slug]/page.tsx`
- Modify: `src/components/property/price-preview.tsx`, `src/components/site-header.tsx`, `messages/*.json`, `package.json`(`@paypal/react-paypal-js`)
- Test: `e2e/booking-guest.spec.ts`

**Interfaces:**
- Consumes: Task 3 `requestBooking`·`withdrawBooking`, Task 5 `createPaymentOrder`·`capturePaymentOrder`, Task 7 조회, `getPaymentProvider`, `getFxSource`, `createEmailNotifier`
- Produces:
  - **server actions:** `requestBookingAction`, `withdrawBookingAction`, `createOrderAction(bookingId)`, `captureOrderAction(orderId)`
    - 모두 `getSessionUser()`로 사용자를 확인하고 fail closed로 동작한다.
    - 오류는 `booking.errors.<CODE>`로 번역해 보여준다. 대상 코드: BookingError, StayRuleError, TransitionError(`DEADLINE_PASSED`, `INVALID_TRANSITION`)
    - 성공하면 `refresh()`를 호출한다. 신청이 성공하면 `/[locale]/bookings/<id>`로 보낸다.
  - **deps 조립:** `src/server/bookings/deps.ts`의 `getBookingDeps(): { notifier; provider; fx }`가 실제 구현을 한곳에서 만든다. `appUrl`은 `BETTER_AUTH_URL`이다.

- [ ] **Step 1: 실패하는 E2E를 쓴다** (`booking-guest.spec.ts`). 시드는 Plan 2 e2e 시드 도우미 방식을 따르고, 게스트 이메일은 고유하게 만든다.
  1. **로그인 유도:** 로그인하지 않고 숙소 상세에서 "Request to book"을 누르면 `/en/sign-in?next=…`로 간다.
  2. **신청:** 게스트로 로그인해 2027-03-15–2027-05-24, 인원 1을 고른다. 약관 동의 없이 제출하면 동의 오류가 보인다. 동의하고 제출하면 `/en/bookings/<id>`로 가고 상태 배지가 "Waiting for host"다.
  3. **내 예약 목록:** `/en/bookings`에 그 예약이 보인다.
  4. **결제와 확정:** 테스트가 DB에서 예약을 AWAITING_PAYMENT로 바꾼다. 서비스 `approveBooking`을 직접 부르거나 호스트 화면을 쓴다(Task 9). 그러면 상세에 결제 패널이 보인다.
     - 결제 패널에는 "₩2,380,000"과 "≈ US$1,700.00"이 보인다.
     - 키가 없으므로 가짜 결제 버튼 "Pay (test mode)"가 있다.
     - 버튼을 누르면 상태가 "Confirmed"가 되고, 정확한 주소 "123 Secret-ro"가 보인다.
  5. **확정 전 주소 보호:** 확정 전 상세 HTML에는 그 주소 문자열이 없다.
  6. **철회:** 다른 REQUESTED 예약에서 "Withdraw request"를 누르면 "Cancelled"가 된다.
  7. **만료 표시:** 기한이 지난 AWAITING_PAYMENT 예약은 결제 버튼 없이 "Expired"로 표시된다(Review Focus 5).
- [ ] **Step 2:** `npm run e2e`로 FAIL을 확인한다.
- [ ] **Step 3:** 구현한다.
  - **PricePreview:**
    - "Request to book"을 활성화하고, 인원 선택, 약관·보증금 동의 체크박스, 정책 페이지 링크를 넣는다.
    - 체크박스 문구: "I understand the deposit is returned by the host, and I agree to the Terms and Refund policy."
    - 로그인 안 됐으면 sign-in으로 보낸다.
  - **결제 패널:**
    - `getPaymentProvider().name === 'paypal'`이면 `PayPalScriptProvider` + `PayPalButtons`를 쓴다(`currency: 'USD'`, `intent: 'capture'`). `createOrder`는 `createOrderAction`을, `onApprove`는 `captureOrderAction`을 호출한다.
    - fake이면 버튼 하나가 두 action을 차례로 호출한다.
    - 결제 화면에도 보증금 고지를 다시 보여준다(spec 4.4).
  - **상세 화면:** 남은 시간을 카운트다운으로 보여준다(클라이언트 컴포넌트, 서버가 준 기한 사용).
  - **legal 페이지:** `terms`, `privacy`, `refund-policy` 세 slug만 허용하고, 나머지는 `notFound`다. 본문은 "대표가 작성할 자리" 안내와 환불 규칙 요약(spec 4.5)을 messages에서 가져온다.
  - **헤더:** 로그인 사용자에게 "My bookings" 링크를 보여준다.
- [ ] **Step 4:** `npm run e2e`, `npm test`, `npm run test:db`(e2e와 동시에 돌리지 않는다), build가 PASS인지 확인한다.
- [ ] **Step 5:** 커밋한다: `feat(booking): guest request, my bookings, payment panel, legal pages`

---

### Task 9: 호스트 화면 (신청함, 입주자)

**Files:**
- Create:
  - `src/app/[locale]/host/requests/page.tsx`
  - `src/app/[locale]/host/tenants/page.tsx`
  - `src/app/[locale]/host/requests/actions.ts`
  - `src/components/host/request-card.tsx`
- Modify: `src/components/site-header.tsx`, `src/app/[locale]/host/properties/page.tsx`(신청함·입주자 링크), `messages/*.json`
- Test: `e2e/booking-host.spec.ts`

**Interfaces:**
- Consumes: Task 3 `approveBooking`·`declineBooking`, Task 7 `listHostRequests`·`listHostTenants`, `requireHostPage`(Plan 2)
- Produces: `approveBookingAction(bookingId)`, `declineBookingAction(bookingId)`. 둘 다 `getSessionUser`로 호스트인지 확인하고 fail closed로 동작한다. 오류는 `host.requests.errors.<CODE>`로 보여준다.

- [ ] **Step 1: 실패하는 E2E를 쓴다** (`booking-host.spec.ts`). 시드: 호스트 숙소 하나에 기간이 겹치는 신청 2건(A, B)과 겹치지 않는 신청 1건(C).
  1. **신청함 목록:** 호스트로 로그인해 `/en/host/requests`에 가면 3건이 응답 기한 순으로 보이고, 각 카드에 남은 시간이 보인다.
  2. **승인:** A를 승인하면 A와 B가 목록에서 사라진다(B는 자동 거절). C는 남는다.
  3. **거절:** C를 거절하면 목록이 비고 "No pending requests"가 보인다.
  4. **입주자:** A를 DB에서 CONFIRMED로 바꾸면 `/en/host/tenants`의 "Upcoming"에 A의 게스트 이메일과 기간이 보인다.
  5. **권한:** 다른 호스트가 `/en/host/requests`에 가면 이 신청들이 보이지 않는다.
- [ ] **Step 2:** FAIL을 확인한다.
- [ ] **Step 3:** 구현한다. 헤더에는 호스트에게 "Requests" 링크와 대기 건수 배지를 보여준다.
- [ ] **Step 4:** `npm run e2e`와 build가 PASS인지 확인한다.
- [ ] **Step 5:** 커밋한다: `feat(host): booking request inbox and tenants`

---

### Task 10: 전체 흐름 E2E와 샌드박스 점검표

**Files:**
- Create: `e2e/booking-flow.spec.ts`, `docs/operations/paypal-sandbox-checklist.md`
- Modify: `.env.example`

**Interfaces:**
- Consumes: Tasks 8·9 화면, `/api/cron/tick`

- [ ] **Step 1: 실패하는 E2E를 쓴다** (`booking-flow.spec.ts`). 한 테스트 안에서 브라우저 컨텍스트 두 개(게스트, 호스트)로 진행한다.
  1. 게스트가 신청한다.
  2. 호스트가 신청함에서 승인한다.
  3. 게스트가 "Pay (test mode)"로 결제한다.
  4. 게스트 상세가 "Confirmed"이고 주소가 보인다.
  5. 호스트 입주자 화면 "Upcoming"에 보인다.
  6. 테스트 DB에 Payout 3건이 있고 `Σ payoutKrw + Σ commissionKrw === 2380000`이다.
  7. `EmailLog`에 다음 kind가 기록되어 있다: `BOOKING_REQUESTED`, `BOOKING_APPROVED`, `BOOKING_CONFIRMED`. CONFIRMED 메일은 2통이다.
  8. `GET /api/cron/tick`(개발 모드)이 200 JSON을 돌려준다.
- [ ] **Step 2:** FAIL을 확인한 뒤 필요한 연결을 고친다. 새 기능을 만들지 않고, 앞 Task들의 연결 문제만 고친다.
- [ ] **Step 3:** `.env.example`에 Global Constraints 표의 변수를 모두 추가하고, 없을 때의 동작을 한 줄씩 주석으로 적는다.
- [ ] **Step 4:** `docs/operations/paypal-sandbox-checklist.md`를 쓴다. 대표가 샌드박스 키를 넣은 뒤 손으로 확인하는 순서다.
  1. 개발자 대시보드에서 앱을 만들어 키를 받는다.
  2. 웹훅 URL을 등록한다. 이벤트는 `PAYMENT.CAPTURE.COMPLETED`이고, 등록 후 `PAYPAL_WEBHOOK_ID`를 넣는다.
  3. 샌드박스 개인 계정으로 결제한다.
  4. 카드(게스트 체크아웃)로 결제한다(spec 6의 확인 항목).
  5. 결제 기한이 지난 예약에 결제해서 자동 환불을 확인한다.
  6. 웹훅을 재전송해 중복 처리를 확인한다.
- [ ] **Step 5:** 다음을 모두 돌려 PASS를 확인한다: `npm test`, `npm run test:db`, `npm run e2e`(따로), `npx tsc --noEmit`, `npm run lint`, `npm run build`
- [ ] **Step 6:** 커밋한다: `test(e2e): full booking flow; docs: PayPal sandbox checklist`

---

## 다음 Plan으로 넘기는 사항

실행 중에 생기는 것은 여기에 적는다. 미리 알고 있는 것은 다음과 같다.
- **Plan 4:** 확정된 예약의 취소·환불을 만든다(Plan 1 carry-over, `settleCancellation`).
  - 게스트 "취소 요청"과 운영자 처리 대기 목록
  - 환불액은 KRW로 계산하고, 원래 결제의 `fxRate`로 USD로 바꾼다.
  - 자동 환불에 쓴 `refundCapture`를 재사용한다.
- **Plan 4:** 관리자 예약 조회, 정산 장부(DUE 목록, 지급 완료 표시), 정책 설정 화면, 호스트 정산 내역
- **Plan 4:** 금액 불일치(`REJECTED`) 결제를 처리하는 운영자 화면
- **Plan 4:** 배포
  - Vercel Pro(10분 크론)
  - `CRON_SECRET`, PayPal live 키, 웹훅 등록
  - 샌드박스 E2E 자동화

### 실행 후 기록: 다음 Plan으로 넘기는 사항

**실행 중 내린 결정 (계획서와 다르게 한 것)**
- 결제 기한 임박 알림의 중복 방지는 `EmailLog` 조회 대신 `Booking.paymentReminderSentAt` 칸을 원자적으로 선점해 처리한다.
- `BookingError`에 `INVALID_OCCUPANTS`를 추가했다(인원이 1 이상의 정수가 아님).
- 늦게 들어온 결제
  - 방이 이미 다른 예약에 잡혔으면 환불하고 `LATE_PAYMENT_REFUNDED`를 보낸다. 예약 상태는 기한이 지났을 때만 `EXPIRED_UNPAID`로 바꾸고, 그때는 `BOOKING_EXPIRED`도 보낸다(게스트는 메일 2통).
  - 환불 호출이 실패하면 Refund를 `FAILED`로 기록하고 예외를 다시 던진다(웹훅 500 → PayPal 재전송, 멱등).
  - PayPal 환불 응답이 `PENDING`이면 접수된 것으로 보고 Payment를 `REFUNDED`로 기록한다.
- 브라우저 결제 확정(`capturePaymentOrder`)은 먼저 지연 만료를 확인하고, 기한이 지났으면 결제하지 않고 `EXPIRED`를 돌려준다.
- `processedAt`이 비어 있고 5분 넘게 지난 `WebhookEvent`는 재전송이 오면 다시 처리한다.
- 운영 환경에서 `PAYPAL_WEBHOOK_ID`는 필수다.

**Plan 4로 넘기는 것**
- 관리자 대상 이메일 링크가 게스트 경로(`/en/bookings/:id`)를 가리킨다. 관리자 예약 화면이 생기면 바꾼다.
- 게스트가 신청을 철회해도 호스트에게 메일이 가지 않는다.
- 금액 불일치로 `FAILED` 처리된 결제는 자동 환불되지 않고 운영자 알림도 없다.
- 결제가 거절(declined)된 뒤 PayPal 결제 흐름을 다시 시작하지 않는다.
- 기한 지난 예약을 철회하면 `DEADLINE_PASSED`를 돌려주지만 화면을 새로 고치지 않아 이전 상태가 남아 보인다(`withdrawBookingAction`에 `refresh()` 추가).
- 테스트 보강: PayPal provider 단위 테스트, 크론 인증 분기, 크론 E2E의 약한 단언, 키 없는 운영 환경의 예약 상세 화면(I3).
- 알 수 없는 법률 문서 slug가 200(noindex)으로 응답한다. 404로 바꾼다.
- 헤더의 받은 신청 배지가 개수만 필요한데 행 전체를 읽는다.
- 운영 환경에서 PayPal 키가 없으면 웹훅이 500으로 응답한다(문서에 적어 둠).
- 샌드박스에서 확인할 것: 웹훅 서명 검증이 본문 재직렬화에 영향받지 않는지, `docs/operations/paypal-sandbox-checklist.md`의 각 단계.
