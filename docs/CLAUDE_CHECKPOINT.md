# MY INVEST V2 — Claude 작업 체크포인트 (재개 시 이 파일부터)

- 기준: 누적 후보 `e2277dc` (Tree `649e7ff`, bundle 검증·fetch 일치) ← 게시 소스 `96677e8`(PR #49)
- 작업 브랜치: `claude/google-scripts-connection-ldqa1y` (dashboard). 원격 push만, PR·배포 없음.
- 환경 제약: 이 세션은 dev Worker/Pages/script.google.com 네트워크 차단, Cloudflare 인증 없음 → 실D1·실원천·실기기 NOT_RUN.

## 완료
1. [A-대기/중복] 메뉴 이동 뒤 도착한 공용 relay 응답 재사용 (`js/transport.js`)
   - 원인: route_change 취소 후에도 물리 요청은 슬롯을 점유하며 끝까지 진행되지만 응답을 폐기함 → 복귀 시 동일 URL 재요청 + 큐 대기(PR49 진단: 공용 취소 10건 route_change, 최대 큐 대기 20.5초).
   - 변경: 성공한 publicFetch 본문을 메모리에 15초 보관(동일 토큰·설정·scope·VERIFIED·화면 표시 중). scope 무효화/pagehide/숨김/로그아웃 시 즉시 삭제. dailyForce·force 요청은 재사용 안 함.
   - `js/market.js`: 재사용 시 원래 수신시각(`receivedAt`)을 QT에 기록 → 신선도 기간이 늘어나지 않음.
   - `js/page-diagnostics.js`: 진단에 `salvageStores/salvageReuses` 표시(객관 측정용).
   - 시험: 신규 `tests/transport-route-salvage.test.cjs` 5/5. Node 전체 파일 0 실패, Python 608 OK.

2. [C-뉴스] 일반 뉴스 실패 시 relay 코드·HTTP·계층을 피드 상태와 개발 진단에 기록 (`js/market.js` fetchNews/getTxt onReadError). 시험 6/6(신규 포함), Node 전체 0 실패.
   - Worker는 원천 비200(`RELAY_PUBLIC_FAILED`)·리다이렉트(`RELAY_REDIRECT_DENIED`)·네트워크/20초 초과(`RELAY_UPSTREAM_NETWORK`)를 모두 HTTP 502로 반환 → 다음 실측 진단에서 코드로 구간 확정 필요. 배포된 /api는 고정 KRX 번들이 처리하므로 저장소 `relay/worker/worker.mjs`가 실제 배포본인지 미확인 → Worker 수정 보류.
   - 비공개 브리핑: 리더에 lastVerifiedAt/latest 판정 이미 존재. 12/10 실패 원인은 GPT 정기 생성(NOT_RUN 검색) → GPT 담당. 대시보드 수정 없음.
- push: `git push` 403 (Claude GitHub App 권한 없음) → 커밋 로컬에만 존재(7edf24d, 238eaab). 사용자 조치 필요.

## 확인된 사실 / 차단
- 저장 권한: `data-freshness-policy-v1` storage()는 공개·확정(finalDaily/finalAnalysis)만 영속 허용. 실시간 시세 영속 금지.
- 승인 IndexedDB(`myinvest-v2-public-final-series-v1`)에 있는 지수는 산업·테마 cohort의 `^KS11` 벤치마크뿐(`^KQ11`·미국지수 없음). 전체 지수 영속 복원 = 새 저장 범위 → **사용자 승인 필요**.
- B(KRX): Worker의 실제 KRX 수집기 27개 모듈(`krx-approved/...`, 매니페스트 d0bc6c0e…)이 저장소·인계 ZIP에 없음. 실D1 SQL(`tools/diagnostics/krx-close-dec09-readonly.sql`)은 Cloudflare 읽기 인증 필요 → NOT_RUN.

## 다음
- 배포 후 PC/Fold6 진단으로 salvageReuses, 최대 큐 대기, 뉴스 실패 코드 실측.
- A: 승인 시 확정 종가 영속 복원 확장. 승인 전에는 현재 KOSPI 참고값 유지.
- D: `ORDINARY_HOST_NOT_LINKED` 보류 유지(포트·예산·영수증 미존재).

## 승인 필요
1. 홈/글로벌 고정 지수 확정 종가의 IndexedDB 영속 저장 범위 확대 여부.
2. 실D1 읽기: Cloudflare 읽기 전용 토큰 제공 또는 코덱스가 SQL 실행.
3. KRX 수집기 원본(27 모듈) 인계 경로.
