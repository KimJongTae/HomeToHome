# hometohome

외국인 장기 체류자를 위한 방(룸) 임대 중개 MVP입니다. Next.js 16 + Prisma 7 + PostgreSQL 기반이며, 모든 금액은 정수 KRW, 날짜는 서울 기준 `YYYY-MM-DD` 문자열(LocalDate)로 다룹니다.

## 사전 준비

- Node.js 22 이상
- Docker (로컬 PostgreSQL 용)

## 설정

```bash
npm install                 # postinstall에서 prisma generate 실행
cp .env.example .env
docker compose up -d        # 필요 시: DOCKER_CONTEXT=default docker compose up -d
npx prisma migrate deploy
```

## 스크립트

- `npm run dev` — 개발 서버
- `npm test` — 도메인 단위 테스트 (`src/**/*.test.ts`)
- `npm run test:db` — DB 통합 테스트 (Docker DB 필요)
- `npm run build` — 프로덕션 빌드

## 문서

- [데이터베이스](docs/database.md)
- [설계 스펙](docs/superpowers/specs/2026-12-09-hometohome-mvp-design.md)
- [Plan 1: 기반 및 도메인](docs/superpowers/plans/2026-12-09-hometohome-plan1-foundation-domain.md)
