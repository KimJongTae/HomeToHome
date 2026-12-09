# DB 설계 문서

PostgreSQL 16 + Prisma 7. 스키마 원본은 `prisma/schema.prisma`이고, 스키마를 바꾸는 Plan은 이 문서도 함께 갱신한다.

## 클라이언트 생성

Prisma 7은 설치 때 클라이언트를 만들지 않는다. 생성물(`src/generated/prisma`)은 git에 없으므로 `npm install`의 `postinstall`이 `prisma generate`를 실행한다. 스키마를 바꾼 뒤에는 `npx prisma generate`를 다시 실행한다. DB 테스트(`npm run test:db`)는 `docker compose up -d` 후 실행하며, 시작할 때 `prisma migrate deploy`로 마이그레이션을 적용한다.

## ERD

```mermaid
erDiagram
  User ||--o| HostProfile : "호스트 등록"
  User ||--o{ Booking : "게스트"
  User ||--o{ EmailLog : ""
  HostProfile ||--o{ Property : ""
  HostProfile ||--o{ Payout : ""
  Property ||--o{ Room : ""
  Room ||--o{ RoomBlock : ""
  Room ||--o{ Booking : ""
  Booking ||--o{ Payment : ""
  Booking ||--o{ Payout : ""
  Booking ||--o{ EmailLog : ""
  Payment ||--o{ Refund : ""
```

`WebhookEvent`와 `PolicySetting`은 다른 테이블과 관계가 없다.

## 테이블

- `User`: 계정. 이메일 유일, 언어(`en`/`ko`), 호스트/관리자 플래그.
- `HostProfile`: 호스트 연락처, 정산 계좌(계좌번호는 앱에서 암호화해 저장), 호스트별 수수료율(null이면 기본값).
- `Property`: 호스트의 집. 주소, 구, 좌표, 성별 제한, 사진, 공용시설·규칙, 승인 상태.
- `Room`: 집 안의 방. 유형, 월세·보증금(KRW), 입주 가능 시작일, 정원.
- `RoomBlock`: 호스트가 직접 막은 기간.
- `Booking`: 예약 신청 한 건. 입주·퇴실일(`@db.Date`), 상태, 가격 스냅샷(JSON), 수수료율 스냅샷, 응답·결제 기한.
- `Payment`: 결제 기록. 외부 주문·capture ID(`providerCaptureId` 유일), KRW·USD 금액, 환율, 원본 응답.
- `Refund`: 결제에 대한 환불(PG 환불 또는 수동 처리).
- `Payout`: 호스트에게 줄 지급 예정 항목. 기간, 숙박료분, 보증금분, 수수료, 지급액, 상태.
- `WebhookEvent`: 수신한 웹훅 원본. `(provider, eventId)` 유일이라 같은 이벤트를 두 번 처리하지 않는다.
- `PolicySetting`: 기본 수수료율(`Decimal(5,4)`), 전액 환불 기준일수 등 단일 행 정책.
- `EmailLog`: 발송한 이메일의 수신자, 종류, 관련 예약, 결과.

금액은 KRW `Int`, USD `Decimal(12,2)`, 환율 `Decimal(14,6)`, 수수료율 `Decimal(5,4)`다.

## Enum

- `BookingStatus`: REQUESTED, AWAITING_PAYMENT, CONFIRMED, DECLINED, EXPIRED_NO_RESPONSE, EXPIRED_UNPAID, CANCELLED, COMPLETED (`src/domain/booking-state.ts`와 같은 값)
- `PropertyStatus`: DRAFT, PENDING_REVIEW, PUBLISHED, REJECTED, HIDDEN
- `RoomType`: PRIVATE, SHARED, STUDIO
- `GenderPolicy`: FEMALE_ONLY, MALE_ONLY, ANY
- `PayoutStatus`: SCHEDULED, DUE, PAID, CANCELLED

## 이중 예약 방지: exclusion constraint

같은 방에 일정을 막는 예약(`AWAITING_PAYMENT`, `CONFIRMED`)이 겹치면 안 된다. 앱에서 "겹치는 예약이 있나?" 확인한 뒤 저장하면, 두 호스트 승인 요청이 동시에 들어올 때 둘 다 확인을 통과해 둘 다 저장된다(경쟁 상태). 그래서 확인을 DB에 맡긴다.

```sql
EXCLUDE USING gist ("roomId" WITH =, daterange("checkIn", "checkOut", '[)') WITH &&)
WHERE (status IN ('AWAITING_PAYMENT', 'CONFIRMED'))
```

- 같은 `roomId`이고 기간이 겹치는 행 쌍을 DB가 거부한다(SQLSTATE `23P01`). 동시에 승인해도 정확히 하나만 성공한다.
- 기간은 반열린 구간 `[checkIn, checkOut)`이라 퇴실일과 다음 입주일이 같은 연속 예약은 허용된다.
- `WHERE` 조건 덕분에 `REQUESTED` 신청은 몇 건이든 겹칠 수 있고, 취소·거절·만료된 예약은 일정을 막지 않는다.
- `booking_range_valid` CHECK가 `checkOut > checkIn`을 보장한다.
- 앱은 `23P01`을 잡아 "이미 다른 예약이 확정되었습니다"로 변환한다.
- 이 제약은 Prisma 스키마로 표현할 수 없어 `migration.sql`에 직접 적었다. `prisma migrate dev`가 만든 새 마이그레이션이 이 제약을 지우지 않는지 확인한다.
