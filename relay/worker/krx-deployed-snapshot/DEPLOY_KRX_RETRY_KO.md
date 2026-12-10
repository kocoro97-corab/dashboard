# KRX 재시도 수정 배포 절차 (코덱스, 개발 Worker 전용)

사용자 승인: 2026-12-10 (KRX 재시도 수정 개발 Worker 배포 후보). 운영 Worker·GAS·Pages 변경 없음.

## 변경 (배포본 대비 3파일, `tests/krx-retry-backoff.test.cjs`가 검증)
1. `worker/krx-close-relay-entry.mjs`: KRX 응답 헤더 대기 5초 → 12초 (reader 상한 15초 이내)
2. `index-close-d1-candidate.mjs`: 최대 시도 3 → 6, 실패 후 재시도 5·10·20·40·80분 지수 백오프
3. `krx-close-due-loader.mjs`: 제외 조건 `attempt>=3` → `attempt>=6` (원장 한도와 일치)
- 지수당 하루 최대 6회, KRX 일일 한도 10,000 / 무료 범위. 수집 대상 유효창 24시간 이내(누적 대기 약 2.6시간).

## 배포 (스크립트 내용만 교체 — 바인딩·비밀값·cron 그대로)
`PUT /workers/scripts/myinvest-v2-dev-relay/content` 로 27개 모듈을 현재와 같은 경로·진입점으로 올린다. wrangler는 쓰지 않는다(dry-run 결과 상위 폴더 모듈 누락·진입 파일 경로 변경 위험 확인).
```sh
cd relay/worker/krx-deployed-snapshot
python3 deploy_content.py --account <ACCOUNT_ID>            # 점검만: 현재 ETag 일치 확인, 업로드 없음
CLOUDFLARE_API_TOKEN=<Workers Scripts Edit 토큰> python3 deploy_content.py --account <ACCOUNT_ID> --deploy
```
- 스크립트가 현재 ETag `3184c0e2…`와 다르면 `LIVE_SCRIPT_CHANGED`로 중단한다. 그때는 Claude가 배포본을 다시 읽어 비교한다.
- 2026-12-10 Claude 점검 실행: ETag 일치, CHECK_ONLY.

## 배포 후 확인 (Claude가 읽기 전용으로 수행 가능)
- 새 ETag의 content에서 위 3파일만 변경됐는지.
- 12/9 작업(attempt 3, failed)이 24시간 창(약 12/11 08:20 KST까지) 안에서 재시도되는지: `ic5_jobs`의 attempt/state, `ic6_state` collectionEvidence, `ic5_heads` revision.
- 12/10 종가: 12/11 08:20~ KST 수집 결과.
- 롤백: 이 폴더를 커밋 `5e42cd0`(배포본 원본) 상태로 되돌려 같은 명령으로 재배포.

## 배포 기록
- 2026-12-10 06:02 UTC (15:02 KST), Claude가 사용자 지시로 실행(코덱스는 Cloudflare 인증 미연결로 차단). 업로드 HTTP 200.
- 새 ETag `52915dad4ccfc91ee1214c6ccdad4752ed80eeb8096c4b59723b5f898825d813`. 재다운로드 검증: 27개 모듈 = 저장소 후보, 이전 배포 대비 변경 3파일, 진입점·cron `*/5`·바인딩 21개·호환성 동일.
- 롤백 시 `EXPECTED_ETAG`는 이 값 기준.
