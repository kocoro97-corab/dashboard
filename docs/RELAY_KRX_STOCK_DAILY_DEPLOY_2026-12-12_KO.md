# 개발 중계 KRX 전 종목 일별 시세(krxStockDaily) 배포 기록 (2026-12-12)

- 대상: Cloudflare Worker `myinvest-v2-dev-relay`(개발 전용). 운영 GAS·main·운영 사이트는 건드리지 않았습니다.
- 승인: 사용자 결정 카드 "커밋·게시 + 중계 배포"(메뉴별 화면 재설계 스레드, 12/12 20:28 KST).
- 소스: 브랜치 `claude/relay-krx-stock-daily-20261212` ef2052b (5122845 위).

## 배포 전 점검
- 라이브 버전 b605330c, ETag `82f2e8de…` — 기대값과 일치.
- 검토 중 발견: KRX 401/403(이용 신청 안 된 API 등)이 세션 거부(AUTH_REQUIRED)로 바뀌어 화면이 로그아웃될 수 있었음 → ef2052b에서 `KRX_KEY_DENIED`(layer krx)로 분리 후 배포.
- 시험: `node --test tests/dev-relay-*.test.cjs tests/krx-*.test.cjs tests/krx-stock-daily-read.test.mjs` 72건 통과.

## 변경 내용
- 새 모듈 `myinvest-index-close-worker-local/worker/krx-stock-daily-read.mjs` → 28모듈.
- 새 액션 `krxStockDaily`(세션 확인 후, `MYINVEST_KRX_DISPLAY_ENABLED=true`일 때만). 요청 키는 tradingDay·top·codes·sort만 허용.
- 기존 `KRX_API_KEY`·`MARKET_D1` 바인딩 사용. D1 테이블 `krx_stock_daily_v1`, `krx_stock_daily_meter_v1`은 첫 요청 때 CREATE IF NOT EXISTS. KRX 호출은 하루 최대 24회.

## 결과
- 업로드 성공, 새 버전 **b8bb5d6d**(100%), ETag `facffb83…`, 11:31:04Z.
- 바인딩 21개·cron `*/5 * * * *` 그대로, 비밀값 변경 없음.
- 롤백 대상: **b605330c**.
- 실호출: 이 작업 환경에는 로그인 세션이 없어 `{action:'krxStockDaily',top:5}` 확인은 못 했습니다(직접 호출은 DEV_PAGE_REQUIRED로 막힘). 개발 화면에서 TOP20 'KRX 전 종목(전 영업일)'로 확인 필요.

## 추가 배포: 다음(Daum) 종목 현재가 주소 허용 (12/12 20:48 KST)
- 승인: 사용자 결정 카드 "개발 중계 재배포"(증권사 체결 조회 개발 서버 반영 스레드).
- 소스: 97ffbcf — publicFetch 허용에 `finance.daum.net/api/quotes/A코드`(쿼리 없음) 1줄 추가. 시험 73건 통과.
- 결과: 새 버전 **43cff5b0**(100%), ETag `eb2b8e3c…`, 바인딩 21개·cron 그대로. 롤백 대상: **b8bb5d6d**.
- 응답 필드 실확인은 이 환경에서 DEV_PAGE_REQUIRED로 막혀 화면에서 확인 필요.
