# 원문 브리핑 통합 회귀 방지 — 2026-11-29

기존 원격 개발 소스 `9d1aab8cc0cdbf768dd883ac296928ab41ce5740`와 로컬 후보를 비교하면서 `gas/Security.gs`의 원문 브리핑 dispatch와 sessionInfo 권한 표시가 누락된 것을 확인했다. 해당 파일은 기존 원격 소스와 동일하게 복원했다. 새 인증 정책을 도입하거나 실제 GAS·Properties를 변경한 작업이 아니다.

통합 시 원문 reader 파일의 존재만 확인해서는 부족하다. 실제 doPost 진입점에서 설정된 소유자이면서 관리자이고 비밀번호 변경이 필요 없는 세션만 허용해야 한다. 소유자 미설정, 다른 관리자, 일반 회원, 만료·취소된 세션은 거부되어야 하며 legacy 처리로 넘어가서는 안 된다. `tests/security.test.cjs`의 새 2개 테스트가 이 연결 경계를 직접 실행한다. `js/auth.js`의 기존 타이머·이벤트 정리 변경은 보존했다.

로컬 합성 검증:

- `node --test tests/security.test.cjs tests/server-session-policy.test.cjs tests/private-original-briefing.test.cjs tests/private-original-browser.test.cjs`: 34 PASS.
- `python -m unittest tests.test_security_patch tests.test_private_gas_audit tests.test_private_briefing_build_integration`: 17 PASS.
- `PLAYWRIGHT_BROWSERS_PATH=/workspace/.cache/myinvest-playwright /workspace/staging-digest-repair/.venv-ci-https/bin/python tests/browser_private_original.py`: 10 시나리오 PASS, 1440/690/344px 에뮬레이션. 실기기·실계정 검증이 아니다.

원격 PR 사전 점검에서 원격 `pr-tests.yml`에 `nh-staging-live`와 `--allow-staging-write` 경로가 확인됐다. 같은 저장소의 PR이며 제외된 브랜치가 아니고 `NH_STAGING_ENABLED`가 true이면 실행 가능하다. 변수·비밀값·환경 승인 설정은 확인하지 않았으므로 실제 실행 여부를 단정하지 않는다. 사용자 지시에 따라 새 PR을 생성하지 않는다. 로컬 후보 workflow는 합성 검사 전용이며 기존 게시 가드의 승인 해시를 변경하지 않았다.

원격 push·PR·게시·실제 API 호출·운영 변경 없음. 현재 소스에 대한 GitHub CI와 실제 서비스 반영은 미검증이다. 과거 전체 회귀·장시간 시험 증거는 당시 소스에 대한 기록으로 유지하며 이번 변경 후 전체 재실행을 주장하지 않는다.
