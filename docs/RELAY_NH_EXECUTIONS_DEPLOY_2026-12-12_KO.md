# 개발 중계 NH 체결 조회 허용 배포 기록 (2026-12-12)

- 대상: Cloudflare Worker `myinvest-v2-dev-relay`(개발 전용). 운영 GAS·main·운영 사이트는 건드리지 않았습니다.
- 승인: 사용자 결정 카드 "둘 다 진행"(12/12 19:47 KST).
- 소스: 브랜치 `claude/relay-nh-executions-20261212` 0dafc27 (eaa038d 위 1모듈 변경).

## 배포 전 점검
- 라이브 버전 9a07751f, ETag `e88eb688…` — 기대값과 일치.
- 라이브 27개 모듈을 내려받아 eaa038d와 바이트 비교: 모두 일치(차이 0).
- 시험: `tests/dev-relay-logout-revoke`, `dev-relay-public-batch`, `dev-relay-trade-ledger` 모두 통과.

## 변경 내용 (`active-worker-1fd5de3a.mjs` 한 모듈)
- 계좌 읽기 허용 목록에 `nhTradeExecutions` 추가.
- 요청 본문은 `from`, `to`(YYYY-MM-DD, from ≤ to)만 허용. 그 밖의 키·형식은 400.
- 주문 경로·권한 추가 없음(조회 전용).

## 결과
- 업로드 성공, 새 버전 **b605330c**(100%), ETag `82f2e8de…`, 배포 시각 10:47:11Z.
- 바인딩 21개 이름 그대로, cron `*/5 * * * *` 그대로, 비밀값 변경 없음.
- 롤백 대상: **9a07751f** (Cloudflare 대시보드 Deployments에서 이전 버전 되돌리기 또는 eaa038d로 `deploy_content.py` 재업로드).
- 참고: 개발 중계는 TEST GAS(nh-staging)로만 요청을 보냅니다. 화면의 체결 조회가 실제로 동작하려면 TEST GAS에 `NhTradeExecutionsV2` 등이 반영돼야 합니다(별도 기록).
