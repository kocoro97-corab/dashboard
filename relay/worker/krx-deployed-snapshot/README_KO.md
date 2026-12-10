# 개발 Worker `myinvest-v2-dev-relay` 배포본 스냅샷

- 출처: Cloudflare API `workers/scripts/myinvest-v2-dev-relay/content/v2` (읽기 전용 토큰, 2026-12-10 조회)
- 배포 수정시각: 2026-12-08 07:36:26 UTC, ETag `3184c0e2b33a147e3e31bc731f30cb3d…`
- 진입점: `myinvest-index-close-worker-local/worker/krx-pilot-entry-candidate.mjs`
- 호환성: `compatibility_date 2026-11-01`, `compatibility_flags ["nodejs_compat"]`, cron `*/5 * * * *`
- 바인딩(이름만): GATE(DO), MARKET_D1(D1 `myinvest-v2-dev-market`), 비밀값은 Cloudflare에만 있음
- 27개 모듈 원본 바이트 해시: `DEPLOYED_SHA256SUMS` (최초 스냅샷 기준선. 이후 수정 파일 4개는 시험이 목록으로 고정)
- 현재 배포본(2026-12-10 밤, 뉴스 GAS 경로 + 테마 목록 1~5페이지): ETag `cde80e9900733867…`, live 27개 모듈이 이 폴더 파일과 바이트 단위 일치 (KRX 재시도 + 세션 재사용 + 공유 Gate memo + Server-Timing)

이 폴더는 인계에서 빠졌던 KRX 수집기 원본을 보존하기 위한 것이다. 배포 도구가 아니다.
