# MY INVEST V2 — Claude 작업 체크포인트 (재개 시 이 파일부터)

- 기준: 코로 최신 누적 후보 `9258942` (Tree `7492c62`, bundle 검증 일치) ← `e2277dc` ← 게시 소스 `96677e8`(PR #49)
- 작업 브랜치: `claude/google-scripts-connection-ldqa1y` (dashboard). 9258942 위로 재배치. PR·배포 없음.
- 환경 제약: dev Worker/Pages/script.google.com 네트워크 차단, Cloudflare 인증 없음 → 실D1·실원천·실기기 NOT_RUN.

## 완료 (9258942 이후 Claude 추가분)
1. 메뉴 이동 뒤 도착한 공용 relay 응답 15초 메모리 재사용 (`js/transport.js`). 9258942의 Yahoo 동일 URL 합치기와 별개(그쪽은 진행 중 요청 공유, 이쪽은 이탈 후 도착 응답). 원래 수신시각 유지(`js/market.js` receiptAt). 진단 `salvageStores/salvageReuses`.
2. 일반 뉴스 실패 시 relay 코드·HTTP·계층을 피드 상태와 개발 진단에 기록.
3. **사용자 승인(12/10)**: 고정 지수 확정 종가 IndexedDB 저장·복원.
   - 저장: 기존 DB/스토어에 `index-close:v1:<symbol>` 1건/지수(^KS11 ^KQ11 ^GSPC ^IXIC ^DJI ^SOX ^VIX ^RUT ^NDX). 평일 현지 정규장 마감 이후 관측값만(조기폐장일은 저장 안 함), 관측시각 단조 증가, 인증 VERIFIED 때만.
   - 복원: 홈/글로벌 진입 즉시 읽기, "저장 종가 YYYY-MM-DD · 실시간 아님", 4일 표시 한도, 현재 시세·KRX 공식값 우선, 9258942 일봉 참고값과 비교해 더 최신 관측 사용.
   - 진단: `savedCloseRestore {hit/requested/readMs}`.
- 시험: Node 전체 0 실패(신규 index-close-restore 5, transport-route-salvage 6 포함), Python 전체 OK, JS/GS 구문 OK. 실제 Chromium IndexedDB 저장→새로고침→복원 6ms(읽기 1ms). Python Playwright 브라우저 시험은 로컬 미설치로 NOT_RUN(CI에서 실행).

## 차단 / 미해결
- B(KRX): 실제 수집 Worker 원본 27모듈 미보유, 실D1 SQL NOT_RUN(Cloudflare 읽기 인증 필요). 12/9 missing 원인 미확정.
- C: 뉴스 502 실제 원인은 다음 실측 진단의 relay 코드로 확정 필요. 브리핑 생성 실패는 GPT 정기 실행 문제.
- D: `ORDINARY_HOST_NOT_LINKED` 유지(계정 사용량·예산·영수증 포트 부재).

## 다음
- 개발 Pages 배포(코덱스 보호 경로, 사용자 승인) 후 PC/Fold6 진단: savedCloseRestore 적중, 첫 저장값/첫 현재값 표시 ms, salvageReuses, 최대 큐 대기, 뉴스 실패 코드.
- 코덱스: 기존 인증으로 `tools/diagnostics/krx-close-dec09-readonly.sql` 및 최신 거래일 SELECT 실행 결과 회신.

## 승인 필요
1. 이 브랜치 HEAD의 개발 Pages 배포.
2. 실D1 읽기 방법(토큰 제공 또는 코덱스 실행), KRX 수집기 원본 인계.
