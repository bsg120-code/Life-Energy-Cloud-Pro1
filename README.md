# Life Energy Cloud Pro (회원가입 + 토스페이먼츠 원화 결제)

기존 Life Energy Cloud v2.4 웹 앱에 **회원가입·로그인(SQLite + scrypt)** 과 **토스페이먼츠 원화(KRW) 결제창**을 추가한 배포용 풀스택 버전입니다.

## 추천 가격 구성 (회원가입비 10,000원 기준)

| 요금제 | 금액 (KRW) | 구성 설명 |
|---|---|---|
| **회원가입 기본 멤버십** | **10,000원** (최초 1회) | 필수 입회비 1만원 · 기본 7종 타이머, 듀얼 파형, 백그라운드 유지 활성화 |
| **Pro 첫 달 스타터 패키지** *(추천)* | **29,000원** | 가입비 10,000원 + Pro 월간 19,000원 (AI 코치 + 양자 수신 + 상세 리포트) |
| **Master 연간 이용권** | **149,000원** (연 1회) | **가입비 1만원 면제** · 월 약 12,400원 상당 (35% 절감) |

## 환경 변수 설정 (`.env`)

`.env.example`을 복사해 `.env`를 만든 뒤 **테스트 키**를 입력하세요.

```env
GEMINI_API_KEY=""
TOSS_CLIENT_KEY="test_ck_..."
TOSS_SECRET_KEY="test_sk_..."
DB_PATH="./data/life-energy.db"
```

> **주의**: 테스트 모드 전용입니다. `live_ck_` / `live_sk_` 실결제 키가 들어가면 서버가 시작을 거부합니다. 키를 비워두면 내장 모의 테스트 결제창으로 전체 흐름을 테스트할 수 있습니다.

## 로컬 실행 및 배포

```bash
npm install --legacy-peer-deps
npm run dev
```

프로덕션 빌드 및 실행:

```bash
npm run build
NODE_ENV=production npx tsx server.ts
```

포함된 `Dockerfile`을 이용해 Render, Railway, Cloud Run, Fly.io 등에 바로 배포할 수 있습니다.
