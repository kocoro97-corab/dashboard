# MY INVEST V2 — 수시 브리핑 V2 통합 후보 (GPT 제출)

- 브랜치: `fix/claude-briefing-v2-integration-20261211` (기준 81a1f0d)
- 범위: 후보 개발과 합성 시험만 했습니다. **Worker 배포·설정 활성화·운영 변경·main 병합은 하지 않았습니다.**
- 후보 위치: `relay/worker/private-original-v2-candidate/` (README_KO.md, CANDIDATE_SHA256SUMS)

## 1. 구성

| 모듈 | sha256 | 출처 |
|---|---|---|
| worker.mjs | `928cc70fcded6ff03616f088776c3aaa7a657fe6a27bad6a91b77b59a54031c4` | 12/10 배포본 `5811fe1c…` + V2 선택 통합(+19/−8) |
| worker-multi-binding.mjs | `adbc25e4f5068219d8b0aa2027a658470e95ac5a8d805d927906d49a6c6272d0` | 81a1f0d 그대로 |
| sheets-multi-reader.mjs | `963b1e2bf4f4e9149ccaf63ec0506208c30241077368a38ae65d21035f1114d5` | 81a1f0d 그대로 |
| configured-archive-reader / drive-archive / sheets-archive-contract / sheets-archive-reader | `e50dfd7d…` / `08f38d35…` / `58834283…` / `3eac346a…` | 배포본 그대로 |

## 2. 요구사항별 결과 (합성 시험)

| 요구사항 | 결과 |
|---|---|
| V2 비활성(현재 배포 설정)에서 V1 회귀 | 통과. 소유자·점검계정 V1 원문 정상, appVersion은 V1만 표시, V2 요청은 400 |
| 기존 점검계정 시험 4건, 소유자 로그인 시험 6건 | 후보에 그대로 실행해 모두 통과 |
| V2 활성(sheetId 20261210, 181×21): 소유자 인증·목록·원문 | 통과. 목록(정기+수시, 본문 미포함, `cacheable:false`), latest = 수시 원문, `regular:날짜` = 정기 원문 |
| 점검계정 V2 권한 확대 금지 | 통과. 점검계정과 일반회원의 V2 요청은 `PRIVATE_BRIEFING_AUTH_REQUIRED`. 서비스계정 토큰 발급 0회, Google 호출 0회. 점검계정의 V1 읽기는 그대로 |
| 로그아웃·세션 폐기 후 V2 | 거부(`AUTH_REQUIRED`) |
| 빈 수시 저장소 | 통과. V2 목록·latest가 정기 원문을 반환하고 V1도 정상. 둘 다 비면 `records:[]`, `report:null`로 성공 응답(오류 아님) |
| 잘못된 V2 설정이 V1을 멈추지 않음 | 통과. 7가지 잘못된 조합과 정기 Sheets 없이 V2만 켠 경우 모두 V2만 꺼지고 V1 정상 |
| 실제 탭이 20261210 / 181×21과 다를 때 | sheetId·행수·열수 불일치 3종 모두 V2 실패(닫힘), V1 정상 |
| V2 요청 형식 | 정의되지 않은 키, 잘못된 id, `schemaVersion:3`, `mode:'date'`는 Google 호출 전에 400 |

- 시험 파일:
  - `tests/private-briefing-v2-candidate.test.mjs`: 8건. 기존 점검계정·소유자 로그인 시험을 후보에 그대로 돌리는 시험 1건을 포함합니다.
  - `tests/private-briefing-v2-candidate.test.cjs`: CI용 실행 파일. CI는 `.test.cjs`만 실행하므로, V2 관련 `.mjs` 시험 4종을 이 파일에서 실행합니다.
  - 워크플로 파일은 수정하지 않았습니다.
- 전체 시험: CI와 같은 방식의 Node 전체, Python unittest, JS/GS 구문 모두 통과했습니다. 원격 CI 결과는 아래에 적습니다.

## 3. 발견 사항 — 화면 연동 주의 (수정하지 않음, GPT 담당 영역)

- 화면은 빌드 설정 `multiBriefingPreview`가 켜져 있고 Worker가 V2를 표시하면 **모든 사용자에게 V2 화면**을 씁니다(`js/dev_connect.js`, `js/briefing-host-v2.js`).
- 이 경우 점검계정은 V2 권한이 없어서 메인 브리핑 영역에 `AUTH_REQUIRED` 오류가 보입니다. 정기 원문은 아래 "기존 날짜별 원문 보관함"(V1)에서 계속 읽을 수 있습니다.
- 권고: V2 활성화 전에 화면이 다음 중 하나를 하도록 수정해야 합니다.
  - V2 `AUTH_REQUIRED`·`FORBIDDEN`을 받은 로그인 사용자는 V1 화면으로 돌아가기
  - 또는 소유자에게만 V2 화면 쓰기
- 이렇게 하면 Worker 쪽 권한은 그대로 두고도 점검계정 화면을 보존할 수 있습니다.

## 4. 활성화 시 필요한 것 (승인 대상, 이번에는 하지 않음)

1. Worker 배포: 후보 모듈 7개(정기 모듈 4개는 변경 없음)
2. 설정 2개: `MYINVEST_NEWS_MULTI_ENABLED=true`, `MYINVEST_NEWS_EXTRA_SHEET_ID=20261210`
3. 3장의 화면 보완
4. 실환경 확인
   - 소유자 로그인으로 V2 `list`·`latest`·`id` 실조회 — 서비스계정의 ArchiveExtra 실제 읽기도 이때 처음 확인됩니다.
   - 점검계정 V1 회귀
   - 빈 수시 저장소 상태에서 정기 브리핑 표시

## 5. 원격 CI

- 후보 `112043ecb9c422e98a92ab3960974fb1f63f0935`: Push CI `48660541398` **success**
  - 단계별 결과: 체크아웃 확인, Node·GAS 구문, Python, 합성 브라우저 모두 success
- CI 로그에서 V2 관련 `.mjs` 시험 4종이 실행되고 통과한 것을 확인했습니다.
  - 후보 통합, 점검계정, V2 판독기, V2 바인딩
- PR은 만들지 않았습니다.
