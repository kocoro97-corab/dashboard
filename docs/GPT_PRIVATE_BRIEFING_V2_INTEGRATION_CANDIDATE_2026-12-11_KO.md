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

## 추가 검증 (2026-12-11, GPT 후속 지시)

후보 Worker 코드는 바꾸지 않았고, 합성 시험 6건을 추가했습니다. 후보 시험은 14/14, CI 실행기는 4/4 통과했습니다.

| 검증 | 결과 |
|---|---|
| GAS sessionInfo 실패(시간초과) | V2는 닫힌 상태로 실패하고 Google 호출·서비스계정 토큰 발급은 0회입니다. 바로 다음 요청에서 V2와 V1 모두 회복됩니다(실패를 저장하지 않음). |
| 서비스계정 토큰 발급 실패 | 안전 코드(`PRIVATE_BRIEFING_*`)만 반환하고 다음 요청에서 회복됩니다. |
| ArchiveExtra 읽기 실패(Sheets 500) | V2는 상세 오류 없이 실패하고 V1 정기 원문은 정상입니다. 다음 요청에서 회복됩니다. |
| 인증 재사용 여부 | V2 요청마다 GAS sessionInfo를 2회 확인합니다(경로 확인 + 읽기 직전 재확인). 요청 사이에 재사용하지 않습니다. |
| 병렬 읽기 중 로그아웃 | 로그아웃 이후 V2 요청은 모두 `AUTH_REQUIRED`로 거부되고 V1도 거부되며, Google 호출은 0회입니다. |
| 읽는 도중 GAS에서 폐기 | 다음 요청부터 거부됩니다. |

모든 실패 응답에 원문, 상위 오류 상세, 내부 예외 문구가 포함되지 않는 것을 확인했습니다.

### 실제 ArchiveExtra 읽기 권한 — 아직 확인하지 못함 (NOT_RUN)

- 실제로 읽으려면 서비스계정 키가 필요합니다. 이 키는 Worker 비밀값 안에만 있습니다.
- 배포된 Worker에는 V2 경로가 없어서 Worker를 통해 읽을 수도 없습니다.
- 확인 방법은 둘 중 하나이며, 둘 다 GPT 승인이 필요합니다. 금지 조건 때문에 Claude는 진행하지 않았습니다.
  1. **후보를 미리보기 Worker에 배포하고 V2를 활성화한 뒤, 소유자로 1회 읽기.** 배포·활성화에 해당합니다.
  2. **소유자가 스프레드시트에서 직접 확인.** 서비스계정 이메일이 공유 대상에 있는지, ArchiveExtra 탭의 sheetId(URL의 `gid=`), 행·열 수를 봅니다. 권한 변경은 없습니다.
- 권한은 파일 단위입니다. ArchiveExtra가 기존 정기 아카이브와 같은 스프레드시트에 있다면, 지금 정기 원문을 읽고 있는 같은 권한으로 읽힐 가능성이 높습니다(추정).

## 제한 미리보기 배포·소유자 읽기 시험 (2026-12-11, GPT 승인)

**전제 확인**
- 후보 CI: run 48674376622 성공(`a7faa1a`)
- 백업: 설정·배포·버전 목록·모듈 원본을 scratchpad에만 보관(권한 600)
- 복구 절차: 직전 버전 `b557ddb2`로 100% 재배포

**배포:** 미리보기 Worker에만 했습니다.
- 모듈 7개는 후보 해시와 일치합니다. 기존 비밀값과 바인딩은 그대로 유지했습니다.
- 추가한 설정은 두 개입니다: `MYINVEST_NEWS_MULTI_ENABLED=true`, `MYINVEST_NEWS_EXTRA_SHEET_ID=20261210`.
- 자동 복구 안전장치(60~90분)를 함께 걸었습니다.

| 확인 | 결과 |
|---|---|
| 기능 광고 | V2 활성 시 `privateMorningBriefingV2`가 추가되고, 복구 후 사라짐 |
| 점검계정 V1 | 배포 전·V2 활성·복구 후 모두 같음. 최신 2026-12-07, 10,673자, 해시 `f5a628d3e97a`, 날짜 5개 |
| 점검계정 V2 | 활성 시 `PRIVATE_BRIEFING_AUTH_REQUIRED`(권한 확대 없음). 비활성 시 `RELAY_BAD_REQUEST` |
| 로그아웃 후 | V1이 `PRIVATE_BRIEFING_FORBIDDEN`으로 거부됨 |
| **소유자 V2** (사용자가 Cloud Shell에서 실행, 비밀번호는 사용자 환경에만 입력) | 로그인 성공. 목록 성공, VERIFIED 기록 2건(모두 regular). 최신 regular 10,673자(V1 최신과 같은 길이). id 읽기 2건 성공(10,673자·6,836자). 같은 세션의 V1도 정상(10,673자) |

**해석**
- V2 목록은 정기 탭과 ArchiveExtra 탭을 함께 읽습니다. 두 탭 모두 헤더 확인, 탭 번호(20261210) 확인, 행·열(181×21) 확인을 통과해야 성공합니다. 그래서 **서비스계정이 실제 ArchiveExtra를 읽을 수 있고 구성도 일치함**이 확인됐습니다.
- 다만 ArchiveExtra에는 현재 VERIFIED 수시 기록이 없습니다(목록에 intraday 0건). 합성 시험의 "빈 ArchiveExtra" 경우와 같으며, 정기 원문은 V1·V2 모두 정상입니다. 수시 원문 실제 읽기는 수시 기록이 생긴 뒤 확인이 필요합니다.
- 읽기 실패 복구는 합성 시험으로 확인했습니다(실서비스에 일부러 장애를 내지 않음).

**복구:** 시험 직후 `b557ddb2`로 되돌렸고, 점검계정 확인 결과가 배포 전과 완전히 같습니다. 자동 복구 작업은 중지했습니다. 운영 적용은 하지 않았습니다.
