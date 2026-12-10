# private-original-preview 배포본 스냅샷 (2026-12-10)

- 실서비스 `myinvest-v2-private-original-preview` 모듈 5개를 바이트 그대로 받은 사본. 원본 해시는 `DEPLOYED_SHA256SUMS`.
- 저장소 `relay/private-original/`(다중 브리핑 포함)보다 이전 버전이 실제 배포되어 있어, 배포본 기준으로 최소 변경.
- 변경: `worker.mjs`만. 선택 설정 `MYINVEST_NEWS_INSPECTOR_USER`(미설정=기존과 동일)에 지정된 **비관리자 1명**이
  로그인하면 별도 바인딩(`private-news-inspector-bindings-v1`)에 등록되어 브리핑 원문 **읽기만** 가능.
  소유자 규칙·바인딩·다른 회원 거절은 그대로. 로그아웃·세션 만료·비번 재설정·canReadPrivateBriefing=false 시 즉시 차단.
- 시험: `tests/private-inspector-reader.test.mjs`(4), 기존 `private-owner-login` 6건을 이 스냅샷에 적용해 통과.
- 배포: `python3 deploy_content.py --account <id>` 확인 → `--deploy` (승인 후). 바인딩/시크릿/DO는 유지.
  점검자 지정은 단일 secret_text 바인딩 추가(`PUT .../secrets`)로 다른 바인딩을 건드리지 않음.
