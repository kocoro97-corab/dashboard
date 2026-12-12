# 개발 중계 거래 원장 허용 배포 기록 (2026-12-12)

- 스크립트: myinvest-v2-dev-relay, 브랜치 claude/relay-ledger-on-logout-20261212
- 배포 전 라이브: 버전 66bf252e (2026-12-11 03:36 UTC 업로드), ETag 1fd0bf39…
  - active-worker 해시 a07f0ba9 = fix/claude-relay-logout-revoke-20261211(3036730)과 동일 → 로그아웃 즉시 폐기는 이미 배포돼 있었음(기존 문서의 "미배포"는 낡은 기록).
- 변경: active-worker-1fd5de3a.mjs에 tradeLedgerState/Read/All 조회, tradeLedgerSave/Undo 쓰기 허용 (relay-ledger 4b6f8d2의 28줄 변경을 로그아웃 버전 위에 재적용).
- 배포: 2026-12-12 09:37:59 UTC, 새 버전 9a07751f (100%), 새 ETag e88eb688c21caf4d…
- 확인: 27모듈 중 active-worker 1개만 변경(새 해시 3d5d97b1), 바인딩·비밀값 목록 동일, cron */5 그대로.
- 시험: node --test tests/dev-relay-*.test.cjs tests/krx-retry-backoff.test.cjs tests/worker-relay.test.cjs → 56개 통과.
- 롤백 대상: 버전 66bf252e-d6f5-47a5-8d33-75bc02d0ebf4 (ETag 1fd0bf39…). 그보다 앞은 fd18d790.
- 참고: krx-deployed-snapshot/DEPLOYED_SHA256SUMS의 3개 항목(d1-candidate, krx-close-relay-entry, krx-close-due-loader)은 라이브·로컬 파일과 해시가 다름(파일은 라이브와 일치, 목록만 낡음).
