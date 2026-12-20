# 개발 중계: 주도주 기준 종목 저장 (2026-12-12)

사용자 결정(12/12 22:36, 22:48 KST): 전 종목 일봉 1년, 테마 거래대금·대장주 일별, 주도주 후보 장중 5분(20영업일), 매매일 흐름 1년 보관. 장중 기록은 서버 예약 수집.

## 바뀌는 것
- 새 모듈 2개: `worker/krx-stock-history.mjs`(일봉 보관·지표·테마 요약), `worker/krx-intraday-collect.mjs`(장중 5분 수집·관심 종목·매매일 고정). 배포 모듈 28 → 30.
- `krx-stock-daily-read.mjs`: 하루 KRX 호출 상한 24 → 44(과거 채우기 20 포함), 하루치 읽은 뒤 `onDay` 알림, `loadDay`.
- `active-worker`: 새 동작 `krxLeaders`, `krxStockSeries`, `krxIntraday`, `krxWatch`, `krxIntradayPin`, `krxThemeSave`, `krxThemes`(모두 MYINVEST_KRX_DISPLAY_ENABLED + 공개 세션 확인). 처리기에 `ctx` 전달(waitUntil).
- `krx-pilot-entry-candidate.mjs`: 기존 `*/5 * * * *` 예약 실행에 `runStockStore`를 나란히 붙임(지수 종가 수집과 서로 기다리지 않음). 장중엔 5분 기록, 장외엔 과거 일봉 하루치.
- cron·바인딩·비밀값 변경 없음. D1 표는 처음 쓸 때 만든다(`CREATE TABLE IF NOT EXISTS`).

## 무료 한도 보호
- 막대 저장은 D1 안에서 `json_each`로 처리(Worker CPU 거의 없음). 지표는 하루치가 들어올 때 SQL 한 번으로 계산.
- 쓰기: 하루치 일봉 약 5,400행, 과거 채우기 하루 10일 한도(약 5.4만 행), 장중 약 1.2만 행/일 → 10만 행/일 안.
- 읽기: 지표 계산 1회 약 16만 행/일.

## 확인 방법(배포 후)
- 장외: 5분 뒤 `SELECT COUNT(*) FROM krx_bar_day_v1` 증가(하루 10일까지).
- 장중: `SELECT day,ticks FROM krx_tick_day_v1` 증가.
- 화면: 시장주도 TOP20 상태 줄 "신고가 판정: KRX 일봉 N일 보관".

## 롤백
- 이전 버전 43cff5b0으로 되돌리면 새 동작·예약 작업이 빠진다. 새 D1 표는 남아도 기존 동작에 영향 없음.

## 배포 결과 (12/12 23:06 KST)
- 승인: 사용자 결정 카드 "전부 반영"(메뉴별 화면 재설계 스레드, 14:04 UTC).
- 소스 4e65474, 시험 94건 통과(krx-stock-history, krx-intraday-collect, dev-relay-*, krx-*). 배포 전 라이브 ETag eb2b8e3c 일치.
- 새 버전 **36674429**(100%), ETag `b1c7ab5a…`, 30모듈. 바인딩 21개·cron `*/5 * * * *` 그대로. 롤백 대상 **43cff5b0**.
- 쓰기 한도 재계산(검토): 과거 채우기는 하루 10일 × 약 2,750행 × (표+보조 색인) ≈ 5.5만, 지표 재계산은 최신일만 ≈ 0.55만, 장중 ≈ 1.2만, 종목명 첫날 ≈ 0.3만 → 약 7.5~8만/일. 10만 안이지만 여유가 크지 않음. 배포 전 D1 사용량은 하루 쓰기 0~136행.
- 첫 예약 실행(14:10 UTC, 장외): D1 표 생성, 과거 채우기 1회·KRX 호출 1회 기록, 그러나 `krx_stock_daily_v1`·`krx_bar_v1`에 저장 없음 → KRX 일별매매정보 응답이 실패한 것으로 보임(키 이용 신청 미완료 가능성). 실패해도 하루 10회(과거 채우기)·44회(KRX) 상한에서 멈춤.
