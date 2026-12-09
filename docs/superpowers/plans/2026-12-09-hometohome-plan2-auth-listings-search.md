# hometohome Plan 2: 로그인, 숙소 등록·검수, 검색과 지도 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 이 계획이 끝나면 네 가지가 동작한다.
- 게스트와 호스트가 로그인한다.
- 호스트가 정산 계좌를 등록하고, 집·방·사진·막은 기간을 관리한다.
- 운영자가 숙소를 검수해 공개한다.
- 게스트가 기간·조건으로 빈 방을 목록과 지도에서 찾고, 숙소 상세에서 가격을 미리 본다.

**Architecture:** Plan 1과 같은 구조를 따른다.
- **순수 규칙:** `src/domain/`에 둔다.
- **DB를 쓰는 서비스 함수:** `src/server/<영역>/`에 둔다. 모든 서비스 함수는 첫 인자로 `db: PrismaClient`를 받는다. 그래서 `tests/db`에서 테스트 DB로 바로 시험할 수 있다.
- **Server Action과 Route Handler:** 얇게 만든다. 하는 일은 세 가지뿐이다: 권한 검사(`src/server/auth/guards.ts`), 입력 검증(zod), 서비스 호출.
- **외부 서비스:** 이메일, 사진 저장, 지오코딩은 인터페이스 뒤에 둔다. 개발·테스트 환경에서는 로컬 구현을 쓰므로 API 키 없이도 전부 동작한다.

**Tech Stack:**
- Plan 1 스택: Next.js 16.5, React 19, Prisma 7 + adapter-pg, next-intl 4, Vitest 5
- 이번에 추가: **Better Auth**(magic link 플러그인 + Google), zod, shadcn/ui, `@vis.gl/react-google-maps`, Resend, `@vercel/blob`, Playwright

**Spec:** `docs/superpowers/specs/2026-12-09-hometohome-mvp-design.md`
**이전 계획:** `docs/superpowers/plans/2026-12-09-hometohome-plan1-foundation-domain.md`. 끝의 "다음 Plan으로 넘기는 사항"을 이 계획에 반영했다.

> **⚠️ 설계 변경 (대표 승인 필요):** spec 5.2는 로그인에 Auth.js를 지정했다. 하지만 Auth.js는 2025년 Better Auth 프로젝트에 합류해 지금은 유지보수만 하는 상태다. 이 계획은 **Better Auth**를 쓴다. 기능(이메일 magic link, Google 로그인, Prisma 저장)은 같다. 계획을 승인하면 spec 5.2의 해당 줄도 함께 고친다.

## Global Constraints

Plan 1의 Global Constraints를 모두 그대로 따른다. 그중 다음은 다시 적는다.
- 금액은 KRW 정수다.
- 날짜는 `LocalDate`(`'YYYY-MM-DD'`)다. `@db.Date` 컬럼은 `toDbDate` / `fromDbDate`로만 읽고 쓴다.
- 기간은 `[checkIn, checkOut)`이다.
- 일정을 막는 예약 상태는 `AWAITING_PAYMENT`와 `CONFIRMED`다. 단, `paymentDeadline <= now`인 `AWAITING_PAYMENT`는 막지 않는 것으로 본다(Plan 1 carry-over).

이번 계획에서 새로 정하는 것:
- **화면 문자열:** 모두 `messages/en.json`과 `messages/ko.json`에 넣는다. 키 규칙은 `<화면>.<요소>`이고, 기존 parity 테스트가 두 파일의 키가 같은지 지킨다.
- **페이지 경로:** `/[locale]/...` 아래에 둔다.
  - 공개: `/`, `/search`, `/properties/[id]`, `/sign-in`, `/account`
  - 호스트: `/host/register`, `/host/properties`, `/host/properties/new`, `/host/properties/[id]`, `/host/properties/[id]/rooms/[roomId]`
  - 관리자: `/admin/reviews`, `/admin/reviews/[id]`
- **API 경로:** `/api/auth/[...all]`(Better Auth), `/api/uploads`(사진 업로드). 둘 다 locale 접두사가 붙지 않는다.
- **권한:** 로그인 안 된 사용자는 `/[locale]/sign-in?next=<원래 경로>`로 보낸다. 권한이 없으면 403 화면을 보여준다. 호스트 화면은 `isHost`, 관리자 화면은 `isAdmin`이 필요하다.
- **관리자 지정:** 환경변수 `ADMIN_EMAILS`(쉼표로 구분, 대소문자 무시)에 있는 이메일은 가입하거나 로그인할 때 `isAdmin = true`가 된다.
- **계좌번호:** AES-256-GCM으로 암호화해 `accountNumberEnc`에 저장한다. 형식은 `v1:<iv b64>:<tag b64>:<ciphertext b64>`이고, 키는 `ACCOUNT_ENC_KEY`(base64로 인코딩한 32바이트)다. 평문은 DB와 로그 어디에도 남기지 않는다. 호스트 화면에는 뒤 4자리만 보여준다.
- **위치 공개:** 공개 화면과 공개 데이터(DTO)에는 정확한 `address`, `lat`, `lng`를 절대 넣지 않는다. 대신 `approximateLocation`으로 만든 근사 좌표와 반경 300m 원을 보여준다.
- **서울 구 목록:** `SEOUL_DISTRICTS`(Task 4)의 25개 코드만 허용한다.
- **입력 범위:**
  - 월세: 100,000–20,000,000
  - 보증금: 0–100,000,000
  - 정원: 1–10
  - 사진: jpeg/png/webp만, 장당 5MB 이하. 집 하나에 최대 10장, 방 하나에 최대 5장.
- **좌표 범위(서울):** 위도 37.40–37.75, 경도 126.70–127.25
- **검색 결과:** 한 페이지 20개, 기본 정렬은 월세 오름차순, 같으면 방 id 순이다.
- **환경변수:** `.env.example`에 추가하고, 키가 없을 때 대체 동작을 정한다.

| 변수 | 없을 때 |
|---|---|
| `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL` | 필수 |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google 버튼을 숨긴다 |
| `RESEND_API_KEY`, `EMAIL_FROM` | 콘솔 발송기를 쓴다 |
| `ADMIN_EMAILS` | 관리자 없음 |
| `ACCOUNT_ENC_KEY` | 필수 |
| `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` | 지도 대신 안내 상자를 보여준다 |
| `GOOGLE_MAPS_SERVER_KEY` | 지오코딩이 `null`을 돌려주고, 호스트가 핀을 직접 찍는다 |
| `BLOB_READ_WRITE_TOKEN` | `public/uploads/`에 로컬로 저장한다(git-ignore) |

## Review Focus

1. **정확한 위치 유출:** 검색 결과 객체와 숙소 상세 HTML에 주소 문자열이나 원래 좌표가 들어가면 안 된다. 테스트는 Task 8(서비스 반환 키 검사)과 Task 9(E2E에서 HTML에 주소가 없는지)에 있다.
2. **기한이 지난 결제 대기 예약:** `paymentDeadline`이 지난 `AWAITING_PAYMENT` 예약은 검색에서 그 방을 가리지 않아야 한다. 테스트는 Task 8에 있다.
3. **남의 숙소 수정:** 다른 호스트의 집·방·막은 기간을 고치려 하면 `FORBIDDEN`이 나야 한다. 테스트는 Task 5에 있다.
4. **계좌번호:** DB 컬럼에 평문이 들어가면 안 되고, 암호문이 조작되면 복호화가 throw해야 한다. 테스트는 Task 3에 있다.
5. **잘못된 검색 기간:** 1개월 미만, 6개월 초과, 퇴실일이 입주일보다 빠른 경우에는 화면이 깨지지 않고 오류 코드와 함께 날짜 조건 없는 결과를 보여줘야 한다. 테스트는 Task 8에 있다.

---

### Task 1: 화면 골격과 다국어 metadata

**Files:**
- Create: `components.json`(shadcn), `src/components/ui/*`(button, input, label, select, textarea, card, dialog, badge, checkbox를 shadcn으로 추가), `src/components/site-header.tsx`, `src/components/locale-switcher.tsx`, `src/app/[locale]/forbidden.tsx`
- Modify: `src/app/[locale]/layout.tsx`(헤더, `generateMetadata`), `src/app/[locale]/page.tsx`(홈에서 검색으로 가는 진입 폼), `messages/*.json`
- Test: `src/i18n/messages.test.ts`(기존 테스트가 그대로 통과해야 함)

**Interfaces:**
- Produces:
  - `SiteHeader`: 로고, 검색 링크, 언어 전환, 로그인/계정 자리. 로그인 상태 표시는 Task 2에서 연결한다.
  - `LocaleSwitcher`: 현재 경로를 유지한 채 locale만 바꾼다.
  - 홈 폼: `/[locale]/search`로 GET 제출한다. 파라미터는 `checkIn`, `checkOut`, `district`다.

- [ ] **Step 1:** shadcn/ui를 Tailwind 4와 Next 16에 맞는 공식 방식으로 초기화하고, 위 컴포넌트를 추가한다.
- [ ] **Step 2:** `generateMetadata`로 title과 description을 `meta.title`, `meta.description` 키에서 locale별로 만든다. 값은 다음과 같다.
  - en: "hometohome — Rooms in Seoul for monthly stays"
  - ko: "hometohome — 서울 한 달 살기 방 찾기"
- [ ] **Step 3:** 헤더, 언어 전환, 홈 진입 폼을 만든다. 홈 폼의 구 선택지는 Task 4의 `SEOUL_DISTRICTS`를 써야 하므로, 이 단계에서는 날짜 입력 두 개만 둔다. 구 선택은 Task 9에서 붙인다.
- [ ] **Step 4:** 다음을 확인한다.
  - `npm test`가 PASS다(parity 포함).
  - `npm run build`가 성공한다.
  - `npm run start -p 3107`로 띄운 뒤 `curl -s localhost:3107/ko`에 "서울 한 달 살기 방 찾기"가 포함된다. 확인 후 서버를 끈다.
- [ ] **Step 5:** 커밋한다: `feat(ui): app shell, shadcn base, localized metadata`

---

### Task 2: 로그인 (Better Auth)

**Files:**
- Create:
  - `src/server/auth/auth.ts`
  - `src/server/auth/admin.ts`
  - `src/server/auth/guards.ts`
  - `src/server/auth/session.ts`
  - `src/server/email/sender.ts`
  - `src/server/email/console-sender.ts`
  - `src/server/email/resend-sender.ts`
  - `src/lib/auth-client.ts`
  - `src/app/api/auth/[...all]/route.ts`
  - `src/app/[locale]/sign-in/page.tsx`
  - `src/app/[locale]/account/page.tsx`
  - `prisma/migrations/<ts>_auth/migration.sql`
- Modify: `prisma/schema.prisma`, `src/components/site-header.tsx`, `.env.example`, `messages/*.json`
- Test: `src/server/auth/admin.test.ts`, `src/server/auth/guards.test.ts`, `tests/db/auth-magic-link.test.ts`

**Interfaces:**
- Produces:
  - `type SessionUser = { id: string; email: string; name: string | null; locale: string; isHost: boolean; isAdmin: boolean }`
  - `isAdminEmail(email: string, adminEmailsEnv: string | undefined): boolean` (`admin.ts`)
  - `class AuthzError extends Error { code: 'UNAUTHENTICATED' | 'FORBIDDEN' }`
  - `authorize(user: SessionUser | null, need: 'user' | 'host' | 'admin'): SessionUser`: 순수 함수다. 조건에 안 맞으면 `AuthzError`를 throw한다. (`guards.ts`)
  - `getSessionUser(): Promise<SessionUser | null>`: 요청 헤더에서 세션을 읽는다. (`session.ts`)
  - `requireUser()`, `requireHost()`, `requireAdmin()`: 모두 `Promise<SessionUser>`를 돌려준다. `UNAUTHENTICATED`면 `/[locale]/sign-in?next=`로 redirect하고, `FORBIDDEN`이면 `forbidden()`을 호출한다. (`session.ts`)
  - `interface EmailSender { send(msg: { to: string; subject: string; html: string; text: string; kind: string; userId?: string; bookingId?: string }): Promise<void> }`
  - `getEmailSender(db: PrismaClient): EmailSender`: `RESEND_API_KEY`가 있으면 Resend 발송기, 없으면 콘솔 발송기를 쓴다. 어느 쪽이든 결과를 `EmailLog`에 기록한다.
  - `createAuth(db: PrismaClient, deps: { emailSender: EmailSender }): ReturnType<typeof betterAuth>`: 테스트에서 테스트 DB와 가짜 발송기를 주입할 수 있다. `auth.ts`는 `export const auth = createAuth(prisma, { emailSender: getEmailSender(prisma) })`로 내보낸다.

- [ ] **Step 1: 스키마**
  - Better Auth 공식 Prisma 어댑터 문서(설치된 버전 기준)를 따라 `Session`, `Account`, `Verification` 모델을 추가한다.
  - 기존 `User`에는 `emailVerified Boolean @default(false)`와 `image String?`를 추가한다.
  - `locale`, `isHost`, `isAdmin`은 Better Auth의 `user.additionalFields`로 선언한다. `isHost`와 `isAdmin`은 `input: false`로 둬서 클라이언트가 직접 바꾸지 못하게 한다.
  - `npx prisma migrate dev --name auth --create-only`로 마이그레이션을 만든 뒤 내용을 확인하고 적용한다.
  - `tests/db/setup.ts`의 TRUNCATE 목록에 새 테이블을 추가한다.
- [ ] **Step 2: 실패하는 테스트를 쓴다.**

```ts
// admin.test.ts
expect(isAdminEmail('Boss@Example.com', 'a@x.com, boss@example.com')).toBe(true);
expect(isAdminEmail('a@x.com', undefined)).toBe(false);
expect(isAdminEmail('a@x.com', '')).toBe(false);
// guards.test.ts
const u = { id: '1', email: 'e', name: null, locale: 'en', isHost: false, isAdmin: false };
expect(() => authorize(null, 'user')).toThrow(expect.objectContaining({ code: 'UNAUTHENTICATED' }));
expect(authorize(u, 'user')).toBe(u);
expect(() => authorize(u, 'host')).toThrow(expect.objectContaining({ code: 'FORBIDDEN' }));
expect(() => authorize({ ...u, isHost: true }, 'admin')).toThrow(expect.objectContaining({ code: 'FORBIDDEN' }));
expect(authorize({ ...u, isAdmin: true }, 'admin').isAdmin).toBe(true);
```

  `tests/db/auth-magic-link.test.ts`는 `createAuth(db, { emailSender: captureSender })`를 쓴다. `captureSender`는 보낸 메일을 배열에 담는 가짜 발송기다. 시나리오는 이렇다.
  1. `ADMIN_EMAILS='boss@example.com'`로 설정하고 `auth.api.signInMagicLink({ body: { email: 'boss@example.com', callbackURL: '/en' }, headers })`를 호출한다. 메일이 1통 발송되고, html에 `/api/auth/magic-link/verify?token=`이 포함되어야 한다.
  2. 그 토큰으로 `auth.api.magicLinkVerify(...)`를 호출하면 User가 생성되고 `isAdmin === true`여야 한다. Session도 1개 생겨야 한다.
  3. 같은 흐름을 `guest@example.com`으로 하면 `isAdmin === false`여야 한다.
  4. 이미 있는 사용자가 나중에 `ADMIN_EMAILS`에 추가되면, 다음 로그인 때 `isAdmin`이 `true`로 갱신되어야 한다. Better Auth의 `databaseHooks`에서 user.create와 session.create 때 반영한다.
- [ ] **Step 3:** `npm test`와 `npm run test:db`를 실행해 FAIL인지 확인한다.
- [ ] **Step 4:** 구현한다.
  - magic link 유효시간은 15분이다.
  - 메일 제목은 en "Sign in to hometohome", ko "hometohome 로그인"이다. 사용자 locale에 맞춰 보낸다. 가입 전이라 locale을 모르면 요청 경로의 locale을 쓴다.
  - Google 로그인은 `GOOGLE_CLIENT_ID`가 있을 때만 활성화한다.
  - 로그인 페이지에는 이메일 입력과 Google 버튼(조건부)을 두고, `next` 파라미터로 원래 페이지로 돌아간다.
  - 계정 페이지에서는 이름과 선호 언어를 바꾸고 로그아웃할 수 있다.
  - 헤더에는 로그인하면 계정 링크, 호스트면 "호스트 관리", 관리자면 "검수"를 보여준다.
- [ ] **Step 5:** `npm test`와 `npm run test:db`가 PASS이고 `npm run build`가 성공하는지 확인한다.
- [ ] **Step 6:** 커밋한다: `feat(auth): Better Auth with magic link, Google and role guards`

---

### Task 3: 호스트 등록과 계좌번호 암호화

**Files:**
- Create: `src/server/crypto/account-number.ts`, `src/server/host/register-host.ts`, `src/app/[locale]/host/register/page.tsx`(+ server action)
- Modify: `.env.example`, `messages/*.json`
- Test: `src/server/crypto/account-number.test.ts`, `tests/db/register-host.test.ts`

**Interfaces:**
- Consumes: `requireUser()`(Task 2)
- Produces:
  - `encryptAccountNumber(plain: string, keyB64: string): string`
  - `decryptAccountNumber(enc: string, keyB64: string): string`
  - `maskAccountNumber(plain: string): string`: 뒤 4자리만 보인다. 예: `'****5678'`
  - `type HostRegistrationInput = { phone: string; bankName: string; accountNumber: string; accountHolder: string }`. zod 스키마는 `hostRegistrationSchema`이고 규칙은 다음과 같다.
    - phone: 7–20자, 숫자·`+`·`-`·공백만 허용
    - bankName: 1–50자
    - accountNumber: 숫자와 `-`만, 하이픈을 빼면 숫자 8–20자. 저장할 때는 하이픈을 뺀다.
    - accountHolder: 1–50자
  - `registerHost(db: PrismaClient, userId: string, input: HostRegistrationInput, keyB64: string): Promise<{ hostProfileId: string }>`: `User.isHost = true`로 바꾸고 HostProfile을 생성하거나 갱신한다(upsert). 두 작업은 하나의 트랜잭션으로 묶는다.
  - `getHostProfileId(db: PrismaClient, userId: string): Promise<string | null>`: Task 6과 Task 7의 server action이 `requireHost()` 다음에 호출해 서비스에 넘길 `hostProfileId`를 얻는다.

- [ ] **Step 1: 실패하는 테스트를 쓴다.**
  - 암호화한 뒤 복호화하면 원래 값이 나와야 한다.
  - 같은 평문을 두 번 암호화하면 결과가 달라야 한다(IV가 매번 다름).
  - 결과가 `/^v1:[^:]+:[^:]+:[^:]+$/` 형식이어야 한다.
  - 암호문 한 글자를 바꾸거나 다른 키로 복호화하면 throw해야 한다.
  - 키가 32바이트가 아니면 throw해야 한다.
  - `maskAccountNumber('110123455678') === '****5678'`
  - DB 테스트:
    - `registerHost` 후 `accountNumberEnc`에 평문 `'110123455678'`이 들어 있지 않아야 하고, 복호화하면 평문과 같아야 하고, `isHost`가 `true`여야 한다.
    - 두 번 호출하면 HostProfile은 1개로 유지되고 값만 갱신되어야 한다.
    - 잘못된 입력은 zod 오류가 나야 한다.
- [ ] **Step 2:** 테스트를 실행해 FAIL인지 확인한다.
- [ ] **Step 3:** 구현한다. 암호화는 `node:crypto`의 aes-256-gcm을 쓰고 IV는 12바이트다. 등록 페이지는 `requireUser()`로 보호하고, 이미 호스트면 기존 값을 채워서 보여준다. 계좌번호 칸에는 마스킹된 값만 보여주고, 새로 입력하면 교체한다.
- [ ] **Step 4:** 테스트가 PASS인지, `npm run build`가 성공하는지 확인한다.
- [ ] **Step 5:** 커밋한다: `feat(host): host registration with encrypted payout account`

---

### Task 4: 숙소 등록 규칙 (순수 함수)

**Files:**
- Create: `src/domain/districts.ts`, `src/domain/listing-rules.ts`, `src/domain/approximate-location.ts`
- Test: `src/domain/districts.test.ts`, `src/domain/listing-rules.test.ts`, `src/domain/approximate-location.test.ts`

**Interfaces:**
- Produces:
  - `SEOUL_DISTRICTS: readonly { code: string; en: string; ko: string }[]`: 25개, 아래 순서와 값 그대로다(code = en).

    ```
    Jongno-gu 종로구, Jung-gu 중구, Yongsan-gu 용산구, Seongdong-gu 성동구, Gwangjin-gu 광진구,
    Dongdaemun-gu 동대문구, Jungnang-gu 중랑구, Seongbuk-gu 성북구, Gangbuk-gu 강북구,
    Dobong-gu 도봉구, Nowon-gu 노원구, Eunpyeong-gu 은평구, Seodaemun-gu 서대문구,
    Mapo-gu 마포구, Yangcheon-gu 양천구, Gangseo-gu 강서구, Guro-gu 구로구,
    Geumcheon-gu 금천구, Yeongdeungpo-gu 영등포구, Dongjak-gu 동작구, Gwanak-gu 관악구,
    Seocho-gu 서초구, Gangnam-gu 강남구, Songpa-gu 송파구, Gangdong-gu 강동구
    ```

  - `isSeoulDistrict(code: string): boolean`
  - `type PropertyAction = 'SUBMIT' | 'APPROVE' | 'REJECT' | 'HIDE' | 'UNHIDE' | 'EDIT'`
  - `class PropertyRuleError extends Error { code: 'INVALID_TRANSITION' | 'NOT_READY' }`
  - `nextPropertyStatus(current: PropertyStatus, action: PropertyAction, ctx?: { locationChanged?: boolean; readiness?: { hasLocation: boolean; activeRoomCount: number; photoCount: number } }): PropertyStatus`. 전이는 이 표가 전부이고, 그 밖의 조합은 `INVALID_TRANSITION`이다.

    | 현재 | 동작 | 결과 |
    |---|---|---|
    | DRAFT, REJECTED | SUBMIT | PENDING_REVIEW. readiness가 모두 충족되어야 하고(좌표 있음, 활성 방 1개 이상, 사진 1장 이상), 아니면 `NOT_READY` |
    | PENDING_REVIEW | APPROVE | PUBLISHED |
    | PENDING_REVIEW | REJECT | REJECTED |
    | PUBLISHED | HIDE | HIDDEN |
    | HIDDEN | UNHIDE | PUBLISHED |
    | 모든 상태 | EDIT | PUBLISHED와 HIDDEN이면서 `locationChanged`면 PENDING_REVIEW, 그 외에는 현재 상태 유지 |

  - zod 스키마 `propertyInputSchema`, `roomInputSchema`, `roomBlockInputSchema`. 범위는 Global Constraints를 따른다. 그 밖의 규칙은 이렇다.
    - 제목 1–100자, 설명 1–5000자, 주소 1–200자
    - amenities는 문자열 최대 30개, 각 1–50자. rules는 최대 2000자.
    - 방 이름 1–50자
    - `availableFrom`과 막은 기간의 시작·끝은 LocalDate다. 막은 기간은 `endDate > startDate`여야 한다.
    - 월세와 보증금은 정수여야 한다.
  - `type LatLng = { lat: number; lng: number }`
  - `approximateLocation(exact: LatLng, seed: string): LatLng`: 결정적(같은 입력이면 같은 출력)이다. seed를 해시해 방향과 거리(100–250m)를 정하고 그만큼 이동한다. 결과는 소수점 5자리로 반올림한다.
  - `APPROX_RADIUS_M = 300`: 화면에 그리는 원의 반경이다. 실제 위치는 반드시 이 원 안에 있다.

- [ ] **Step 1: 실패하는 테스트를 쓴다.**
  - `SEOUL_DISTRICTS.length === 25`, 코드가 중복되지 않는다.
  - `isSeoulDistrict('Mapo-gu')`는 true, `'Mapo'`는 false다.
  - 전이 표의 모든 칸에 대해 허용 3개 이상, 거부 3개 이상을 테스트한다. 포함할 경우는 다음과 같다.
    - SUBMIT에서 사진이 0장이면 `NOT_READY`
    - PUBLISHED 상태에서 위치를 바꾼 EDIT는 PENDING_REVIEW
    - PUBLISHED 상태에서 위치를 안 바꾼 EDIT는 PUBLISHED
  - zod 스키마:
    - 월세 99,999는 거부, 100,000은 허용, 600000.5는 거부
    - 위도 37.39는 거부
    - 구 코드 `'Busan'`은 거부
    - 막은 기간의 끝이 시작보다 빠르면 거부
  - `approximateLocation({lat: 37.5563, lng: 126.9220}, 'prop_1')`에 대해 다음을 확인한다.
    - 같은 seed로 두 번 호출하면 결과가 같다.
    - 하버사인 거리가 50m 이상 300m 이하다.
    - seed가 다르면 결과도 다르다.
    - 무작위 seed 200개에 대해 항상 거리 ≤ 300m다.
- [ ] **Step 2:** `npm test`로 FAIL을 확인한다.
- [ ] **Step 3:** 구현한다.
- [ ] **Step 4:** `npm test`가 PASS인지 확인한다.
- [ ] **Step 5:** 커밋한다: `feat(domain): districts, listing rules and approximate location`

---

### Task 5: 숙소 서비스, 사진 저장, 지오코딩

**Files:**
- Create:
  - `src/server/listings/property-service.ts`
  - `src/server/listings/room-service.ts`
  - `src/server/listings/errors.ts`
  - `src/server/storage/photo-storage.ts`(인터페이스, `getPhotoStorage()`)
  - `src/server/storage/local-photo-storage.ts`
  - `src/server/storage/blob-photo-storage.ts`
  - `src/server/geo/geocoder.ts`(인터페이스, Google 구현, null 구현)
  - `src/app/api/uploads/route.ts`
  - `prisma/migrations/<ts>_listings/migration.sql`
- Modify: `prisma/schema.prisma`, `.gitignore`(`public/uploads/`)
- Test: `tests/db/property-service.test.ts`, `tests/db/room-service.test.ts`, `src/server/storage/photo-validation.test.ts`

**Interfaces:**
- Consumes: `nextPropertyStatus`, 각 zod 스키마(Task 4), `toDbDate`, `fromDbDate`, `BLOCKING_STATUSES`(Plan 1)
- Produces:
  - 스키마 변경:
    - `Property.reviewNote String?`, `Property.reviewedAt DateTime?`, `Property.reviewedBy String?`
    - FK 인덱스 `@@index([hostId])`(Property), `@@index([propertyId])`(Room), `@@index([hostId])`(Payout). Plan 1 carry-over다.
  - `class ListingError extends Error { code: 'NOT_FOUND' | 'FORBIDDEN' | 'BLOCK_CONFLICTS_BOOKING' | 'PHOTO_LIMIT' }`
  - 서비스 함수. 모두 `db`를 첫 인자로 받는다. `hostProfileId`가 소유자가 아니면 `FORBIDDEN`을 낸다.
    - `createProperty(db, hostProfileId, input): Promise<{ id: string }>`: 상태는 DRAFT로 시작한다.
    - `updateProperty(db, hostProfileId, propertyId, input): Promise<void>`: `nextPropertyStatus(…, 'EDIT', { locationChanged })`를 적용한다. `locationChanged`는 address, lat, lng 중 하나라도 바뀌었는지다.
    - `submitProperty(db, hostProfileId, propertyId): Promise<void>`
    - `setPropertyHidden(db, hostProfileId, propertyId, hidden: boolean): Promise<void>`
    - `listHostProperties(db, hostProfileId): Promise<HostPropertyListItem[]>`
    - `getHostProperty(db, hostProfileId, propertyId): Promise<HostPropertyDetail>`: 방과 막은 기간을 포함한다. 날짜는 LocalDate로 돌려준다.
    - `createRoom(db, hostProfileId, propertyId, input): Promise<{ id: string }>`
    - `updateRoom(db, hostProfileId, roomId, input): Promise<void>`
    - `setRoomActive(db, hostProfileId, roomId, active: boolean): Promise<void>`: `Room.status`를 `'ACTIVE'` 또는 `'INACTIVE'`로 바꾼다.
    - `addRoomBlock(db, hostProfileId, roomId, input: { startDate: LocalDate; endDate: LocalDate; reason?: string }, now: Date): Promise<{ id: string }>`: 같은 방의 `CONFIRMED` 예약, 또는 `paymentDeadline > now`인 `AWAITING_PAYMENT` 예약과 기간이 겹치면 `BLOCK_CONFLICTS_BOOKING`을 낸다.
    - `removeRoomBlock(db, hostProfileId, blockId): Promise<void>`
    - `setPhotos(db, hostProfileId, target: { propertyId: string } | { roomId: string }, urls: string[]): Promise<void>`: 사진 순서를 지정한다. 개수가 한도(집 10, 방 5)를 넘으면 `PHOTO_LIMIT`을 낸다.
  - 사진 저장:
    - `interface PhotoStorage { put(file: { bytes: Uint8Array; contentType: string; ownerUserId: string }): Promise<{ url: string }> }`
    - `validatePhoto(file: { size: number; contentType: string }): 'OK' | 'TOO_LARGE' | 'BAD_TYPE'`
  - 지오코딩: `interface Geocoder { geocode(address: string): Promise<LatLng | null> }`
  - `POST /api/uploads`: 호스트만 쓸 수 있다. multipart 파일 1개를 받아 `{ url }`을 돌려준다. 검증에 실패하면 400과 `{ error: 'TOO_LARGE' | 'BAD_TYPE' }`을 돌려준다.

- [ ] **Step 1:** 스키마를 바꾸고 `migrate dev --name listings --create-only`로 마이그레이션을 만든 뒤 적용한다. 기존 init 마이그레이션은 수정하지 않는다.
- [ ] **Step 2: 실패하는 테스트를 쓴다.** `tests/db/setup.ts`의 `seedRoom`을 확장하거나 새 시드 도우미를 쓴다.
  - 호스트 A가 만든 집을 호스트 B가 수정, 방 추가, 막은 기간 추가, 사진 지정을 하려 하면 모두 `FORBIDDEN`이어야 한다(Review Focus 3).
  - 사진이 없는 상태에서 submit하면 `NOT_READY`가 나야 한다. 좌표, 활성 방, 사진을 갖춘 뒤 submit하면 PENDING_REVIEW가 되어야 한다.
  - PUBLISHED 집의 주소를 바꾸면 PENDING_REVIEW가 되고, 설명만 바꾸면 PUBLISHED가 유지되어야 한다.
  - `addRoomBlock` 경우:
    - CONFIRMED 예약 3/15–4/15와 겹치는 4/10–4/20은 `BLOCK_CONFLICTS_BOOKING`
    - 경계가 맞닿은 4/15–4/20은 허용
    - `paymentDeadline`이 이미 지난 AWAITING_PAYMENT 예약과 겹치는 경우는 허용
    - `paymentDeadline`이 아직 안 지난 경우는 거부
  - `getHostProperty`가 돌려주는 `availableFrom`과 막은 기간 날짜가 저장한 LocalDate와 같아야 한다.
  - `validatePhoto`: 5MB(5×1024×1024)는 OK, 1바이트 넘으면 TOO_LARGE, `image/gif`는 BAD_TYPE
  - `setPhotos`에 11장을 지정하면 `PHOTO_LIMIT`이어야 한다.
- [ ] **Step 3:** `npm test`와 `npm run test:db`로 FAIL을 확인한다.
- [ ] **Step 4:** 구현한다.
  - `getPhotoStorage()`: `BLOB_READ_WRITE_TOKEN`이 있으면 Vercel Blob(`@vercel/blob`의 `put`, access `public`)을 쓰고, 없으면 `public/uploads/<uuid>.<ext>`에 저장해 `/uploads/<uuid>.<ext>`를 돌려준다.
  - Google 지오코더: Geocoding API를 `region=kr`, `language=en`으로 호출하고, 결과가 없거나 오류면 `null`을 돌려준다. 키가 없으면 null 구현을 쓴다.
- [ ] **Step 5:** `npm test`, `npm run test:db`가 PASS이고 build가 성공하는지 확인한다.
- [ ] **Step 6:** 커밋한다: `feat(listings): property and room services, photo storage, geocoding`

---

### Task 6: 호스트 화면과 E2E 기반

**Files:**
- Create:
  - `src/app/[locale]/host/properties/page.tsx`
  - `src/app/[locale]/host/properties/new/page.tsx`
  - `src/app/[locale]/host/properties/[id]/page.tsx`
  - `src/app/[locale]/host/properties/[id]/rooms/[roomId]/page.tsx`
  - `src/app/[locale]/host/actions.ts`(server actions)
  - `src/components/host/property-form.tsx`, `room-form.tsx`, `block-list.tsx`, `photo-uploader.tsx`, `pin-picker-map.tsx`
  - `playwright.config.ts`, `e2e/helpers/login.ts`, `e2e/host-listing.spec.ts`
- Modify: `package.json`(`e2e` 스크립트), `messages/*.json`
- Test: `e2e/host-listing.spec.ts`

**Interfaces:**
- Consumes: Task 2의 `requireHost()`, Task 3의 등록 페이지(호스트가 아니면 여기로 보냄), Task 4의 스키마·`SEOUL_DISTRICTS`, Task 5의 서비스·`/api/uploads`·Geocoder
- Produces:
  - `loginAs(page, email): Promise<void>`(`e2e/helpers/login.ts`): 로그인 페이지에서 이메일을 제출한다. 그다음 테스트 DB의 `Verification` 테이블에서 해당 토큰을 읽어 verify URL로 이동한다.
  - `npm run e2e`: Playwright다. webServer는 `next dev -p 3100`이고, `DATABASE_URL`을 `TEST_DATABASE_URL`로 덮어쓴다. 실행 전에 `prisma migrate deploy`로 테스트 DB를 준비하고, 테스트마다 사용할 데이터를 직접 만든다.

- [ ] **Step 1: 실패하는 E2E를 쓴다.** `host-listing.spec.ts`의 시나리오는 이렇다.
  1. `loginAs(page, 'host-e2e@example.com')`로 로그인하고 `/en/host/properties`로 간다. 호스트가 아니므로 `/en/host/register`로 이동해야 한다.
  2. 호스트 등록을 제출하면 `/en/host/properties`로 가야 한다.
  3. "New property"를 누르고 제목, 설명, 주소, 구(Mapo-gu), 성별 제한을 입력한다. 지오코더 키가 없으므로 핀을 직접 찍어야 하는데, 테스트에서는 좌표 입력칸에 37.5563, 126.9220을 넣는다. 사진 1장(`e2e/fixtures/room.jpg`, 작은 jpeg)을 올리고 저장한다.
  4. 방 추가: 이름 "Room A", PRIVATE, 월세 600000, 보증금 1000000, 입주 가능일 2027-03-01, 정원 1
  5. "Submit for review"를 누르면 상태 배지가 "In review"가 되어야 한다.
  6. 막은 기간 2027-05-01–2027-05-10을 추가하면 목록에 보여야 한다.
- [ ] **Step 2:** `npm run e2e`로 FAIL을 확인한다(페이지가 없음).
- [ ] **Step 3:** 화면을 구현한다.
  - 지도 키가 있으면 `pin-picker-map`은 클릭으로 핀을 찍고 드래그할 수 있다. 키가 없으면 위도·경도 입력칸만 보여준다.
  - 주소 입력칸 옆 "Find on map" 버튼은 서버 액션으로 지오코딩을 호출한다. 결과가 null이면 "직접 핀을 찍어 주세요"라는 안내를 보여준다.
  - 서비스 오류 코드는 번역된 메시지로 보여준다. 키는 `host.errors.<CODE>`다.
  - 계좌번호 수정은 Task 3의 등록 페이지로 연결한다.
- [ ] **Step 4:** `npm run e2e`가 PASS이고, `npm test`, `npm run test:db`, build가 모두 성공하는지 확인한다.
- [ ] **Step 5:** 커밋한다: `feat(host): host listing screens and Playwright e2e`

---

### Task 7: 관리자 숙소 검수

**Files:**
- Create: `src/server/admin/review-service.ts`, `src/app/[locale]/admin/reviews/page.tsx`, `src/app/[locale]/admin/reviews/[id]/page.tsx`(+ server action)
- Modify: `messages/*.json`
- Test: `tests/db/review-service.test.ts`, `e2e/admin-review.spec.ts`

**Interfaces:**
- Consumes: `requireAdmin()`(Task 2), `nextPropertyStatus`(Task 4), `loginAs`(Task 6)
- Produces:
  - `listPendingReviews(db): Promise<{ id; title; district; hostEmail; submittedAt }[]>`: `updatedAt` 오래된 순이다.
  - `getReviewDetail(db, propertyId)`: 관리자에게는 정확한 주소와 좌표, 방, 사진을 모두 보여준다.
  - `reviewProperty(db, adminUserId, propertyId, decision: 'APPROVE' | 'REJECT', note?: string): Promise<void>`: REJECT일 때는 note(1–1000자)가 필수다. `reviewNote`, `reviewedAt`, `reviewedBy`를 기록한다.

- [ ] **Step 1: 실패하는 테스트를 쓴다.**
  - PENDING_REVIEW에서 APPROVE하면 PUBLISHED가 되고 `reviewedBy`가 기록되어야 한다.
  - note 없이 REJECT하면 검증 오류가 나야 한다.
  - note와 함께 REJECT하면 REJECTED가 되고 `reviewNote`가 저장되어야 한다.
  - DRAFT를 APPROVE하려 하면 `INVALID_TRANSITION`이어야 한다.
  - E2E:
    - `ADMIN_EMAILS`에 있는 `admin-e2e@example.com`으로 로그인해 대기 목록에서 숙소를 승인하면 목록에서 사라져야 한다.
    - 일반 사용자가 `/en/admin/reviews`에 들어가면 403 화면이 나와야 한다.
    - 반려된 숙소의 호스트 화면에는 반려 사유가 보여야 한다.
- [ ] **Step 2:** FAIL을 확인한다.
- [ ] **Step 3:** 구현한다.
- [ ] **Step 4:** `npm run test:db`와 `npm run e2e`가 PASS인지 확인한다.
- [ ] **Step 5:** 커밋한다: `feat(admin): property review queue`

---

### Task 8: 검색 서비스

**Files:**
- Create: `src/domain/search-query.ts`, `src/server/search/search-rooms.ts`, `src/server/search/public-property.ts`
- Test: `src/domain/search-query.test.ts`, `tests/db/search-rooms.test.ts`

**Interfaces:**
- Consumes: `calculateStay`, `StayRuleError`, `toDbDate`, `fromDbDate`(Plan 1), `isSeoulDistrict`, `approximateLocation`(Task 4)
- Produces:
  - `type SearchQuery = { checkIn?: LocalDate; checkOut?: LocalDate; district?: string; minRent?: number; maxRent?: number; gender?: 'female' | 'male'; roomType?: RoomType; occupants?: number; page: number }`
  - `type SearchQueryIssue = 'INVALID_DATE' | 'INVALID_RANGE' | 'STAY_TOO_SHORT' | 'STAY_TOO_LONG' | 'UNKNOWN_DISTRICT'`
  - `parseSearchQuery(params: Record<string, string | string[] | undefined>): { query: SearchQuery; issues: SearchQueryIssue[] }`. 동작은 이렇다.
    - 잘못된 값은 버리고 issue에 기록한다.
    - 날짜 쌍 중 하나만 있거나, 날짜 규칙(1–6개월)을 어기면 두 날짜를 모두 버린다.
    - `page`는 1 이상의 정수이고 기본값은 1이다.
    - `occupants`는 1–10이다.
    - `gender='female'`은 FEMALE_ONLY와 ANY를 뜻하고, `'male'`은 MALE_ONLY와 ANY를 뜻한다.
  - `type PublicRoomResult = { roomId; roomName; roomType; monthlyRentKrw; depositKrw; maxOccupants; photo: string | null; property: PublicPropertySummary; stayTotalKrw: number | null }`
  - `type PublicPropertySummary = { id; title; district; genderPolicy; approx: LatLng | null; photo: string | null }`: `address`, `lat`, `lng` 키가 아예 없다.
  - `toPublicPropertySummary(p: Property): PublicPropertySummary`
  - `searchRooms(db, query: SearchQuery, now: Date): Promise<{ results: PublicRoomResult[]; total: number; page: number; pageSize: 20 }>`. 포함 조건은 다음과 같다.
    - property가 PUBLISHED이고 room이 ACTIVE다.
    - district, 월세 범위, gender, roomType, `maxOccupants >= occupants` 조건을 만족한다.
    - 날짜가 있으면 추가로 다음을 모두 만족해야 한다.
      - `availableFrom <= checkIn`
      - 겹치는 RoomBlock이 없다.
      - 겹치는 예약이 없다. 겹치는 예약이란 `CONFIRMED`이거나, `AWAITING_PAYMENT`이면서 `paymentDeadline > now`인 것이다.

    `stayTotalKrw`는 날짜가 있을 때 `calculateStay(...).totalKrw`이고, 없으면 null이다. 정렬과 페이지 크기는 Global Constraints를 따른다.

- [ ] **Step 1: 실패하는 테스트를 쓴다.**
  - `parseSearchQuery`:
    - `{checkIn:'2027-03-15', checkOut:'2027-04-14'}`는 날짜를 버리고 issues에 `STAY_TOO_SHORT`를 넣는다.
    - `{checkIn:'2027-02-30', checkOut:'2027-05-01'}`은 `INVALID_DATE`
    - `{district:'Busan'}`은 `UNKNOWN_DISTRICT`
    - `{page:'-2'}`는 page 1이 된다.
    - `{gender:'female'}`은 그대로 유지된다.
  - `searchRooms` DB 테스트. 시드는 방 8개다.
    1. 기준 방: 마포, 월세 600k, 입주 가능일 2027-03-01
    2. 같은 조건이지만 property가 DRAFT
    3. 같은 조건이지만 room이 INACTIVE
    4. 3/20–4/20 CONFIRMED 예약이 있음
    5. 3/20–4/20 AWAITING_PAYMENT 예약이 있고 `paymentDeadline`이 이미 지남
    6. 4/01–4/05 RoomBlock이 있음
    7. 입주 가능일이 2027-04-01
    8. 강남, 월세 1,200k, MALE_ONLY

    검사는 이렇다.
    - 3/15–5/24로 검색하면 1, 5, 8이 나와야 한다(5는 Review Focus 2).
    - 결과 1의 `stayTotalKrw`는 1,380,000 + 보증금이어야 한다.
    - `district='Mapo-gu'`를 추가하면 1과 5만 나와야 한다.
    - `gender='female'`을 추가하면 8이 빠져야 한다.
    - `maxRent=1,000,000`이면 8이 빠져야 한다.
    - 날짜 없이 검색하면 1, 4, 5, 6, 7, 8이 나오고 `stayTotalKrw`는 null이어야 한다.
    - 모든 결과의 `property` 객체에 `address`, `lat`, `lng` 키가 없어야 한다(`Object.keys` 검사, Review Focus 1).
    - 25개를 시드해 page 2를 요청하면 5개가 나오고 total은 25여야 한다.
- [ ] **Step 2:** FAIL을 확인한다.
- [ ] **Step 3:** 구현한다. 겹침 조건은 Prisma의 `none` 관계 필터로 쓴다. 성능이 부족하면 `$queryRaw`로 바꿔도 되지만 같은 테스트를 통과해야 한다.
- [ ] **Step 4:** `npm test`와 `npm run test:db`가 PASS인지 확인한다.
- [ ] **Step 5:** 커밋한다: `feat(search): room availability search with public DTOs`

---

### Task 9: 검색 화면, 지도, 숙소 상세

**Files:**
- Create:
  - `src/app/[locale]/search/page.tsx`
  - `src/components/search/search-filters.tsx`, `result-list.tsx`, `results-map.tsx`
  - `src/app/[locale]/properties/[id]/page.tsx`
  - `src/components/property/price-preview.tsx`, `approx-map.tsx`
  - `src/server/search/get-public-property.ts`
  - `e2e/search.spec.ts`
- Modify: `src/app/[locale]/page.tsx`(홈 폼에 구 선택 추가), `messages/*.json`
- Test: `tests/db/get-public-property.test.ts`, `e2e/search.spec.ts`

**Interfaces:**
- Consumes: `parseSearchQuery`, `searchRooms`, `toPublicPropertySummary`(Task 8), `calculateStay`(Plan 1), `APPROX_RADIUS_M`(Task 4)
- Produces:
  - `getPublicProperty(db, propertyId): Promise<{ property: PublicPropertySummary & { description; amenities; rules; photos }; rooms: { id; name; type; monthlyRentKrw; depositKrw; maxOccupants; availableFrom: LocalDate; photos }[] } | null>`: PUBLISHED가 아니면 null이다. 활성 방만 포함한다. 주소와 원래 좌표는 포함하지 않는다.
  - `PricePreview`(client 컴포넌트): 입주일과 퇴실일을 고르면 `calculateStay`로 개월 수, 남은 일수, 숙박료, 보증금, 합계를 보여준다. `StayRuleError`면 번역된 오류(`property.errors.<code>`)를 보여준다. "신청하기" 버튼은 비활성 상태로 두고 "곧 열립니다" 안내를 붙인다. 신청 기능은 Plan 3에서 연결한다.

- [ ] **Step 1: 실패하는 테스트를 쓴다.**
  - DB 테스트:
    - DRAFT 숙소는 null이어야 한다.
    - INACTIVE 방은 빠져야 한다.
    - 반환 객체를 직렬화한 JSON에 시드한 주소 문자열 `'123 Secret-ro'`와 원래 위도 `37.5563`이 없어야 한다.
  - E2E `search.spec.ts`. 테스트 DB에 PUBLISHED 숙소 1개(마포, 방 월세 600000, 보증금 1000000, 입주 가능일 2027-03-01)를 시드한다.
    1. `/en/search?checkIn=2027-03-15&checkOut=2027-05-24&district=Mapo-gu`에 결과 카드 1개가 있고, "₩600,000 / month"와 합계 "₩2,380,000"이 보여야 한다.
    2. 카드를 누르면 `/en/properties/<id>`로 이동한다. 그 HTML에 `'123 Secret-ro'`가 없어야 한다(Review Focus 1).
    3. 상세에서 같은 날짜를 고르면 미리보기에 "2 months + 9 nights"와 "₩1,380,000"이 보여야 한다.
    4. `checkOut=2027-04-10`으로 검색하면 "Minimum stay is 1 month" 안내가 보이고 결과는 날짜 조건 없이 나와야 한다(Review Focus 5).
    5. `/ko/search`에서 필터 라벨이 한국어로 나와야 한다.
- [ ] **Step 2:** FAIL을 확인한다.
- [ ] **Step 3:** 화면을 구현한다.
  - 검색 페이지는 서버 컴포넌트에서 `parseSearchQuery`와 `searchRooms`를 호출한다.
  - 필터는 URL 쿼리로 동작한다(GET 폼).
  - 데스크톱은 목록과 지도를 좌우로, 모바일은 목록/지도 탭으로 보여준다.
  - 지도는 `@vis.gl/react-google-maps`를 쓰고, 핀은 숙소별 근사 좌표에 찍는다. 숙소 상세 지도는 근사 좌표를 중심으로 `APPROX_RADIUS_M` 원을 그린다. 지도 키가 없으면 안내 상자를 보여준다.
  - 금액 표시는 `Intl.NumberFormat(locale, { style: 'currency', currency: 'KRW' })`로 한다.
- [ ] **Step 4:** `npm test`, `npm run test:db`, `npm run e2e`가 모두 PASS이고 build가 성공하는지 확인한다.
- [ ] **Step 5:** 커밋한다: `feat(search): search page with map and property detail with price preview`

---

## 다음 Plan으로 넘기는 사항

실행 중에 생기는 것은 여기에 적는다. 미리 알고 있는 것은 다음과 같다.
- **Plan 3:** 숙소 상세의 "신청하기" 버튼을 활성화한다.
- **Plan 3:** 예약이 CONFIRMED가 되면 정확한 주소를 공개하는 화면을 만든다. Plan 2의 공개 DTO에는 주소가 없으므로, 예약 상세 전용 조회를 따로 만든다.
- **Plan 3:** 이메일 발송은 Task 2의 `EmailSender`를 재사용한다.

### 실행 후 기록: 다음 Plan으로 넘기는 사항

**Plan 3 (예약·결제) — 먼저 할 것**
- 승인(approve) 트랜잭션 순서: Room 행을 `FOR UPDATE`로 잠근다(`addRoomBlock`과 같은 잠금, 잠금 순서는 Property → Room). 기한 지난 AWAITING_PAYMENT를 `EXPIRED_UNPAID`로 먼저 기록한다. 그다음 RoomBlock, `availableFrom`, 방 ACTIVE, 숙소 PUBLISHED를 확인한다. 이 네 가지는 DB 제약이 막지 않는다.
- 겹침 판정은 `src/server/bookings/overlap.ts`의 `liveBookingOverlapWhere`를 재사용한다(검색·막은 기간과 같은 규칙).
- 신청 시 검증: 과거 입주일 거부(`todayInSeoul`), 가격은 서버에서 다시 계산(PricePreview 값을 믿지 않음), `maxOccupants` 재확인.
- 정확한 주소 공개는 예약 전용 조회로 따로 만든다. 공개 DTO는 넓히지 않는다.
- 진행 중 예약이 있는 방의 비활성화, `availableFrom` 변경, 숙소 숨김을 어떻게 처리할지 정한다.
- `src/server/**`에 `import "server-only"`를 추가한다(패키지 설치).
- 회원가입·정보 수정에서 `isHost`/`isAdmin` 입력이 거부되는지 회귀 테스트를 추가한다.
- 테스트의 `@db.Date` 시드는 `toDbDate`로 쓴다.
- 막은 기간 목록에 끝 날짜가 포함되지 않는다는 표시를 붙인다. 호스트 화면의 하드코딩 문자열을 마저 정리한다.

**Plan 4 (정산·배포·운영)**
- Vercel 요청 본문 한도(약 4.5MB)와 사진 5MB 규칙 충돌: `@vercel/blob/client` 직접 업로드로 바꾸거나 한도를 4MB로 낮춘다.
- 운영 환경변수 `BLOB_PUBLIC_HOSTNAME`(이 프로젝트 Blob 저장소의 정확한 호스트명)이 필수다.
- `ADMIN_EMAILS`에서 빠진 사람의 관리자 권한을 회수한다(관리자에게 환불 권한이 생기기 전에).
- Better Auth 요청 제한을 공유 저장소로 바꾼다(magic-link 메일 폭탄 방지). `findOnMapAction`에도 요청 제한을 둔다.
- magic-link 토큰 해시 저장, Google OAuth 토큰 암호화(`storeToken: "hashed"`, `encryptOAuthTokens`). 해시를 켜면 e2e `loginAs`를 고쳐야 한다.
- 정산 계좌 변경 시 호스트에게 알림 메일을 보낸다. 계좌번호 복호화 실패 처리, 마스킹 값 유지 규칙을 더 엄격히 한다.
- 지도 `mapId`를 환경변수로 바꾼다. 업로드 고아 파일을 정리한다. e2e는 CI에서 `next build && next start`로 돌린다.
- 한국어 문구를 원어민이 검토한다. 운영 메일 설정 오류를 시작 시점에 알린다. Google은 ID와 secret이 둘 다 있을 때만 켠다.
