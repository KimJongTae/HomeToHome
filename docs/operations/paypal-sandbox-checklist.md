# PayPal 샌드박스 점검표

샌드박스 키를 넣은 뒤, 실제 결제 흐름이 맞게 동작하는지 손으로 확인하는 순서입니다. 모든 단계는 샌드박스(가짜 돈)에서만 진행합니다. 라이브 키는 쓰지 않습니다.

## 0. 준비

- 서버 환경변수 `PAYPAL_ENV`는 `sandbox`로 둡니다. (비워 두어도 sandbox입니다.)
- 키를 하나라도 비우면 개발 환경에서는 가짜 결제("Pay (test mode)" 버튼)가 나옵니다. 아래 확인은 키를 모두 넣은 상태에서 해야 합니다.

## 1. 개발자 대시보드에서 앱 만들기

1. https://developer.paypal.com 에 로그인하고 Apps & Credentials에서 **Sandbox**를 선택합니다.
2. Create App으로 앱을 만들고 Client ID와 Secret을 복사합니다.
3. 환경변수에 넣습니다.
   - `PAYPAL_CLIENT_ID` = Client ID
   - `PAYPAL_CLIENT_SECRET` = Secret
   - `NEXT_PUBLIC_PAYPAL_CLIENT_ID` = Client ID (브라우저 결제 버튼용)
4. 서버를 다시 시작합니다.
5. 확인: 승인된 예약의 결제 화면에 "Pay (test mode)" 대신 PayPal 버튼이 보입니다.

## 2. 웹훅 등록

1. 앱 설정의 Webhooks에서 Add Webhook을 누릅니다.
2. URL: `https://<사이트 주소>/api/payments/paypal/webhook`
   (로컬 확인 시에는 터널 주소를 사용합니다. PayPal은 https 주소만 받습니다.)
3. 이벤트: `PAYMENT.CAPTURE.COMPLETED` 하나만 선택합니다.
4. 저장하면 나오는 Webhook ID를 `PAYPAL_WEBHOOK_ID`에 넣고 서버를 다시 시작합니다.
5. 확인: `PAYPAL_WEBHOOK_ID`가 비어 있으면 웹훅은 400을 돌려줍니다.
   - **운영 환경에서는 `PAYPAL_WEBHOOK_ID`가 꼭 필요합니다.** 브라우저의 결제 완료 처리(capture)가 중간에 끊긴 결제를 확정하고, 기한이 지난 뒤 완료된 결제를 자동 환불하는 것은 웹훅뿐입니다.
   - 처리 도중 서버가 멈춰 처리되지 않은 웹훅 기록은, 5분이 지난 뒤 PayPal이 다시 보내면 다시 처리됩니다.

## 3. 샌드박스 개인 계정으로 결제

1. 대시보드의 Sandbox > Accounts에서 Personal(구매자) 계정을 확인합니다.
2. 게스트 계정으로 방을 신청하고, 호스트 계정으로 승인합니다.
3. 게스트가 결제 화면에서 PayPal 버튼을 누르고 샌드박스 개인 계정으로 로그인해 결제합니다.
4. 확인:
   - 예약 상태가 "Confirmed"가 되고 정확한 주소가 보입니다.
   - 호스트의 입주자 화면 "Upcoming"에 나타납니다.
   - 게스트와 호스트에게 확정 메일이 1통씩 갑니다.

## 4. 카드(게스트 체크아웃)로 결제

1. 새 예약을 하나 더 만들어 승인합니다.
2. 결제 화면에서 PayPal 로그인 없이 "Debit or Credit Card"로 결제합니다. (샌드박스의 테스트 카드 번호를 사용합니다. 대시보드의 Credit Card Generator로 만들 수 있습니다.)
3. 확인: 3번과 같이 예약이 확정됩니다.

## 5. 결제 기한이 지난 예약에 결제해 자동 환불 확인

기한이 지난 예약은 서버가 결제를 받지 않습니다(capture 전에 막고 "더 이상 결제할 수 없습니다" 안내를 보여 줍니다). 그래도 PayPal 쪽에서 결제가 완료되는 경우(예: 서버의 capture 응답이 끊겼는데 PayPal에서는 완료됨)에는 웹훅이 자동 환불합니다. 이 단계에는 2번의 웹훅 등록이 필요합니다.

1. 승인된(결제 대기) 예약을 하나 만들고 PayPal 버튼을 눌러 주문을 만듭니다. (주문은 기한 전에 만들어야 합니다.)
2. 결제 창에서 승인하기 전에, 테스트 DB에서 해당 예약의 `paymentDeadline`을 과거로 바꿉니다.
3. 결제 창에서 승인합니다.
4. 확인 (capture 차단):
   - 화면에 "This booking can no longer be paid … You were not charged." 안내가 나옵니다.
   - 예약은 확정되지 않습니다. PayPal 샌드박스 계정 활동에 결제가 기록되지 않습니다.
5. 웹훅 자동 환불: 샌드박스에서 "PayPal에서는 완료됐지만 서버 capture는 받지 않은" 상황을 손으로 만들기 어려우므로, 이 경로는 자동 테스트(`tests/db/payment-service.test.ts`의 "handlePayPalWebhook" 늦은 결제 테스트)로 검증합니다. 실제로 발생하면 예약은 만료 상태가 되고, Refund(LATE_PAYMENT)가 기록되며, PayPal 계정 활동에 결제와 전액 환불이 함께 보입니다.

## 6. 웹훅 재전송으로 중복 처리 확인

1. 대시보드 Webhooks > Events(Webhooks Events Sample)에서 3번 결제의 `PAYMENT.CAPTURE.COMPLETED` 이벤트를 찾아 Resend를 누릅니다.
2. 확인:
   - 웹훅이 200으로 응답합니다.
   - 예약 상태는 그대로이고, 정산(Payout)과 확정 메일이 추가로 생기지 않습니다.

## 참고: 자동 처리(크론)

- `/api/cron/tick`이 10분마다 호스트 응답 기한, 결제 기한 만료, 결제 알림을 처리합니다.
- 10분 간격 크론은 Vercel Pro 요금제에서만 쓸 수 있습니다. (무료 Hobby는 하루 1회로 제한됩니다.)
- 운영 환경에서는 `CRON_SECRET`이 꼭 필요합니다. 없으면 이 주소는 503을 돌려줍니다.
