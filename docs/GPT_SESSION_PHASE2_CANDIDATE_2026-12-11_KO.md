# MY INVEST V2 — 2단계 세션 검증 경량화 후보 (GPT 검토용, 보완판)

- 작성: Claude, 2026-12-11 KST
- 후보 브랜치: `fix/claude-gas-session-phase2-20261211`
- 기준: PR #65 `c4f3196830b7800c30ce9439d509e146b3c0589a`. 1단계 승인본 위에서 작업.
- 1차 후보 `134267d` → 보완 후보는 이 문서를 포함한 커밋(브랜치 최신). 보완 내역은 맨 아래 **8. GPT 보완 지시 반영**.
- 상태: **후보만 있음. TEST GAS 미적용.** GPT 검토 후 적용합니다. 운영 GAS·Worker·운영 사이트는 변경하지 않았습니다.

## 1. 원인 (TEST GAS v14 소스로 확인)

한 요청에서 같은 검증이 여러 번 반복됩니다.

| 요청 | 세션 검증 | Users 시트 읽기 | 스프레드시트 열기 | 세션 속성 쓰기 |
|---|---|---|---|---|
| nhQuotes | 2 | 2 | 4 | 2 |
| sessionInfo | 2 | 3 | 4 | 2 |
| nhAccounts | 3 | 4 | 6 | 3 |
| externalHoldings | 2 | 2 | 3 | 2 |
| devNewsRss | 1 | 1 | 2 | 1 |
| privateMorningBriefing | 2 | 3 | 4 | 2 |

반복이 생기는 경로는 다음과 같습니다.

- `doPost`가 세션을 한 번 확인합니다. 이어서 업무 함수(`handleNhQuotes` 등)가 `sessionUser_`로 다시 확인하고, `verifyAdmin`이 세 번째로 확인합니다.
- 세션 확인 때마다 유휴정책 확인이 `stagingSheet_()`를 거쳐 `SpreadsheetApp.openById`를 호출합니다.
- 세션 확인 때마다 Users 시트 전체를 다시 읽습니다(`getDataRange().getValues()`).
- 세션 확인 때마다 세션 속성(접속시각)을 다시 씁니다.
- `securityEnvironmentGuard_`도 스프레드시트를 따로 엽니다.

12/11 실측에서 GAS 고정비용이 약 2.2~2.5초였고, 뉴스 캐시가 적중해도 GAS 시간이 2.8초에서 2.73초로 2.5%만 줄었습니다. 이 반복 비용이 원인입니다.

## 2. 변경 내용

### 2-1. `gas/Security.gs` — 한 요청 안에서만 쓰는 검증 범위(scope)

- `doPost`가 요청마다 새 범위를 열고, `finally`에서 반드시 닫습니다. 예외가 나도 닫힙니다.
  - 기존 본문은 `securityDoPost_`로 이름만 바꿨고 동작은 그대로입니다.
- 범위 안에서는 같은 토큰의 세션 확인 결과, Users 시트 행, 유휴정책 값을 다시 씁니다. 그 결과 세션 확인은 요청당 1회입니다.
  - 그 1회는 기존 `securitySession_`과 똑같이 동작합니다. 토큰 형식 확인, 속성 조회, 유휴·절대 만료, 사용자 상태(approved), 비밀번호 버전 확인, 실패 시 세션 삭제, 접속시각 갱신을 모두 수행합니다.
- 범위는 모듈 변수 하나이고 요청이 끝나면 `null`이 됩니다. **요청 사이에는 아무것도 재사용하지 않습니다.**
  - CacheService와 속성에도 인증 결과를 저장하지 않습니다.
  - 따라서 요청 간 인증 캐시는 활성화하지 않았습니다(승인 조건 그대로).
- 범위 밖(편집기 함수, 트리거)에서는 기억 기능이 꺼져 기존처럼 매번 확인합니다.
- 같은 요청 안에서 값이 바뀌면 기억한 값을 즉시 버립니다.
  - 로그아웃: `deleteSession_` 다음에 `securitySessionsChanged_()`
  - 비밀번호 변경: Users 기록 다음에 `securityUsersChanged_()`, 기존 세션 삭제 다음에 `securitySessionsChanged_()`
  - 로그인·가입: Users를 새로 읽고(`fresh`), 기록한 다음 무효화합니다.
- 토큰이 다르면 결과도 따로 기억합니다. 다른 토큰의 결과를 빌려 쓰지 않습니다.
- 운영 번들에는 계측 저장 기능이 없습니다. `securityEnvironmentPerfRecord_`는 TEST 전용 StagingBridge에만 있습니다.

### 2-2. `tests/staging/StagingBridge.gs` (TEST GAS 전용)

- `stagingSheet_()`가 요청 범위 안에서 스프레드시트를 한 번만 엽니다. 원래 함수 이름은 `stagingSheetOpen_`으로 바꿨습니다.
- 계측을 분리했습니다. 요청이 끝날 때 다음 값을 CacheService에 남깁니다(시간대별 최근 60건, 6시간 보관).
  - `action`, 전체 ms
  - 세션 확인 횟수와 ms, 재사용 횟수
  - Users 읽기 횟수와 ms, 재사용 횟수
  - 시트 열기 횟수와 ms, 재사용 횟수
  - 토큰, 사용자명, 시트 ID는 기록하지 않습니다.
- 편집기 함수 `stagingPerfStats()`가 요청별 p50·p95와 요청당 평균 횟수·ms를 출력합니다.
- GAS 기동 시간은 relay Server-Timing의 `src;desc=gas`에서 GAS 내부 `totalMs`를 빼서 구합니다.

### 2-3. `gas/Nhplug.gs` — 코스피200 선물(A01) `NH_CONTRACT_NAME`

- 종목명 검사는 **완화하지 않았습니다.** 검사 조건은 `/코스피200|KOSPI200/`로 그대로입니다.
- 월물 일치 검증을 추가했습니다(더 엄격해짐). 만기일(`last_tr_date`)의 연도 끝자리와 월이 코드의 4번째(연도)·5번째(월, 1~9/A/B/C) 문자와 같아야 합니다. 다르면 `NH_CONTRACT_EXPIRY`로 처리합니다.
- 민감정보가 없는 진단값을 남깁니다.
  - 키: `nhq_diag_v1_<코드>`, 6시간 보관
  - 값: 요청코드, 응답코드, 코드 일치, 종목명 일치, 월물 일치, 만기일, 종목명(한글·영문·숫자만, 32자 이내)
  - 계좌, 토큰, 사용자 정보는 포함하지 않습니다.
- 편집기 함수 `nhFutDiag()`로 A01·A06 진단값을 확인합니다.
- 적용 후 이 진단값으로 NH가 실제로 돌려주는 A01 종목명을 확인합니다. 원인이 확정되면 별도 승인을 받아 수정합니다. 예를 들어 `KOSPI200` 대신 `K200`·`코스피 200` 같은 표기라면 그 표기만 정확히 추가합니다.

### 2-4. 검토 후 보류한 항목

| 항목 | 판단 |
|---|---|
| 세션 접속시각 갱신 주기 늘리기(속성 쓰기 감소) | 보류. 유휴 만료가 사실상 길어져 "유효기간 변경 금지"에 걸립니다. 지금은 요청당 1회로 줄이기만 했습니다. |
| 요청 간 인증 캐시 | 비활성. 즉시 폐기를 보장하는 설계와 GPT 별도 승인이 필요합니다. |
| 공개자료 일괄처리(뉴스 2개 질의를 GAS 1회로) | 효과가 있을 것으로 봅니다. 다만 relay(Worker) 변경이 필요해 이번 범위(Worker 변경 금지)에서 제외하고 권고로만 남깁니다. GAS 쪽 일괄 라우트는 Worker 승인 시 함께 제출합니다. |
| Users 시트 읽기 범위 축소(행 검색) | 같은 요청 안에서 1회로 줄였습니다. `TextFinder`로 한 행만 읽는 방식은 시트 형식 의존성이 커서, 실측 후 필요할 때 제안합니다. |

## 3. 검증 결과 (합성 GAS, 네트워크 없음)

시험 파일 `tests/session-scope-phase2.test.cjs` 13건은 모두 통과했습니다. 기준 소스(c4f3196)와 후보를 같은 요청으로 비교했습니다.

| 요청 | 세션 검증 | Users 읽기 | 시트 열기 | 세션 쓰기 |
|---|---|---|---|---|
| nhQuotes | 2 → **1** | 2 → **1** | 4 → **1** | 2 → **1** |
| sessionInfo | 2 → **1** | 3 → **1** | 4 → **1** | 2 → **1** |
| nhAccounts | 3 → **1** | 4 → **1** | 6 → **1** | 3 → **1** |
| externalHoldings | 2 → **1** | 2 → **1** | 3 → **1** | 2 → **1** |
| devNewsRss | 1 → 1 | 1 → 1 | 2 → **1** | 1 → 1 |
| privateMorningBriefing | 2 → **1** | 3 → **1** | 4 → **1** | 2 → **1** |

모든 요청의 응답 결과는 기준과 같습니다.

보안 회귀 시험은 모두 통과했습니다.

- 요청 간 재사용 없음: 3회 요청하면 세션 확인 3회, Users 읽기 3회가 일어나고, 요청 후 범위는 `null`입니다.
- 로그아웃 직후 요청은 거부됩니다.
- 승인 취소(approved→pending)는 다음 요청에서 거부되고 세션이 삭제됩니다.
- 관리자 권한 해제는 다음 요청에 바로 반영됩니다. nhAccounts 거부, 브리핑 `PRIVATE_BRIEFING_FORBIDDEN`, sessionInfo `isAdmin:false`가 나옵니다. 권한을 복구하면 즉시 다시 허용됩니다.
- 비공개 브리핑은 소유자이면서 관리자일 때만, 계좌 조회는 관리자만 할 수 있습니다.
- 비밀번호를 바꾸면 해당 사용자의 기존 세션이 모두 폐기되고 새 토큰만 유효합니다.
- 유휴 만료, 절대 만료, 형식 오류, 없는 토큰은 계속 거부됩니다.
- 업무 함수에서 예외가 나도 범위가 정리되고, 다음 요청은 다시 전체 검증을 합니다.
- 편집기·트리거처럼 `doPost` 밖에서 실행하면 기억 없이 매번 확인합니다.
- 토큰이 다르면 결과가 섞이지 않습니다.
- 계측값에 토큰, 사용자명, 시트 ID가 없습니다.

A01 시험 `tests/nh-futures-a01-diag.test.cjs` 6건은 모두 통과했습니다.

- 일치하는 2027년 3월물(A0173000, 20270311)은 통과합니다.
- 인식할 수 없는 종목명 4종은 모두 `NH_CONTRACT_NAME`이고, 진단값에 그 사유가 남습니다.
- 만기 연·월 불일치 3종은 `NH_CONTRACT_EXPIRY`, 응답코드 불일치는 `NH_CONTRACT_CODE`입니다.
- 진단값은 공개 계약 필드만 담고, 정제와 길이 제한을 거칩니다.

전체 시험: `node --test tests/*.test.cjs`는 2706건 중 2706건 통과, `test_security_patch.py`는 4건 통과했습니다.

## 4. 변경 소스

| 파일 | 기준 sha256(앞 12) | 후보 sha256(앞 12) |
|---|---|---|
| gas/Security.gs | 47f37bb55263 | 236ab9e852cd |
| gas/Nhplug.gs | 0cc9bda66279 | 9a36c7a789b3 |
| tests/staging/StagingBridge.gs | 1cb242342f0b | 7174d975bafb |

새로 추가한 시험은 `tests/session-scope-phase2.test.cjs`와 `tests/nh-futures-a01-diag.test.cjs`입니다.

## 5. TEST GAS 적용 절차 (GPT 승인 후)

주의: TEST GAS의 `Security`는 저장소 소스와 다릅니다. 저장소보다 옛 판이며, sessionInfo 확장과 privateMorningBriefing 라우트가 없습니다. 저장소 판으로 통째로 바꾸면 2단계 밖의 변경이 함께 들어갑니다.

권장 방식은 **2단계 변경분만 TEST GAS 현재 Security에 이식**하는 것입니다.

- 7개 변경 단위 중 6개는 그대로 적용되고, 1개(doPost의 action 기록·로그아웃 무효화 2줄)는 문맥만 달라 수동으로 맞췄습니다.
- (1차) 이식본 sha256 앞 12자리는 `9436a6115396`였습니다. **보완판은 8-4의 `e19e3166…`이 최종입니다.** 이식본과 저장소 후보의 차이는 TEST GAS에 원래 있던 차이뿐입니다.
- 같은 시험을 이식본으로 돌리면 브리핑 라우트가 없어서 생기는 3건(기존과 동일)을 빼고 모두 통과합니다. 호출 횟수는 모든 요청에서 1/1/1/1입니다.

적용 순서는 다음과 같습니다.

1. 현재 내용과 배포 설정을 백업합니다(v14, 권한 600, 작업공간에만 보관).
2. `Security`(이식본), `StagingBridge`(TEST 자리표시자 치환본), `Nhplug` 3개 파일만 교체합니다. 나머지 11개 파일은 바이트 단위로 같은지 확인합니다.
3. 새 버전을 만들고, 기존 웹앱 배포 ID를 그대로 유지한 채 그 버전으로 갱신합니다. 접근 권한과 실행 주체도 바꾸지 않습니다.
4. 기능 점검을 합니다: login, appVersion(`developmentNewsRss:1` 포함), sessionInfo, publicFetch, 뉴스, A06/A01 선물, externalAccounts·externalHoldings, nhAccounts(비관리자 거부 확인), 로그아웃 후 거부.
5. 같은 조건에서 전후를 측정합니다.
   - 같은 시간대에 relay를 경유해 요청별로 12회 이상 측정합니다. 대상은 nhQuotes(A06), sessionInfo, externalHoldings, 뉴스입니다.
   - Server-Timing `src;desc=gas`의 중앙값과 P95를 v14 측정값과 비교합니다.
   - 편집기에서 `stagingPerfStats()`를 실행해 요청당 세션 확인·Users 읽기·시트 열기 횟수와 ms를 확인하고, GAS 내부 시간과 기동 시간을 분리합니다.
   - 동시 요청 3쌍도 측정합니다.
6. 편집기에서 `nhFutDiag()`를 실행해 A01 원인을 확인합니다.

## 6. 복구 기준

다음 중 하나라도 해당하면 즉시 v14로 되돌립니다. 기존 배포 ID를 v14로 다시 지정하면 되고, 1분 안에 끝납니다.

- 로그인, 세션, 권한 회귀가 하나라도 생긴 경우
  - 로그아웃 뒤에도 접근됨
  - 권한 해제가 반영되지 않음
  - 비관리자가 계좌를 조회함
  - 정상 세션이 거부됨
- 기능 점검 항목 중 하나라도 v14와 결과가 다른 경우(A01의 기존 오류는 제외)
- GAS 시간 중앙값이나 P95가 v14보다 나빠진 경우(같은 시간대 비교)
- `stagingPerfStats` 결과 요청당 세션 확인이 1회를 넘는 경우

## 7. 예상 효과와 한계

- 기대 효과: 요청당 `openById` 3~5회, Users 시트 읽기 1~3회, 세션 속성 쓰기 1~2회가 줄어듭니다. 실제 ms는 TEST GAS에 적용한 뒤 실측으로 확인하며, 숫자를 미리 주장하지 않습니다.
- 줄지 않는 비용: GAS 기동 시간, 남은 1회의 세션 확인(속성 조회와 쓰기), 업무 처리 시간입니다.

## 8. GPT 보완 지시 반영 (12/11)

### 8-1. 원격 CI 실패 원인과 수정

- 원인: CI는 `fetch-depth: 1`로 해당 커밋 1개만 받아옵니다. 그래서 시험이 `git show c4f3196:...`로 기준 소스를 읽지 못했습니다(실행 48643368240).
- 수정: 기준 소스를 시험용 고정 사본으로 저장소에 넣고, 시험이 매번 해시를 확인하게 했습니다. git 기록이 없어도 같은 시험이 돌아갑니다.

| 고정 사본 | sha256 | git blob |
|---|---|---|
| `tests/fixtures/session-phase2/base-c4f3196-Security.gs.txt` | `47f37bb55263e3b1554047290b0c58e1c49969aace79f607ad5e5cfb20cc8dd1` | `ae069753acc149d6d8d661c65cd9468894c78fbd` (= c4f3196 트리) |
| `tests/fixtures/session-phase2/base-c4f3196-StagingBridge.gs.txt` | `1cb242342f0b4c616e6052a9b241df87386c093ef3789e0cca2d1b9dfd7cd01e` | `33d423f6b2293f01f239ba68044bf7940dd84f3c` (= c4f3196 트리) |
| `tests/fixtures/session-phase2/test-gas-v14-Security.gs.txt` | `a9ab5c96d66b702aa6a2a39dd933cd9d30f68871bee3d8392eef7274033931f9` | TEST GAS v8~v14 백업 7개와 일치 |

- 기존 시험은 삭제·완화·건너뛰기 없이 그대로 둡니다. 1차 후보 시험 13건은 저장소 후보와 TEST 이식본 양쪽에 대해 확대했습니다.

### 8-2. 계측 보안

- action 기록 제한:
  - Security에서는 `^[A-Za-z]{1,40}$` 형식이 아닌 값을 빈 문자열로 바꿉니다.
  - StagingBridge의 기록기는 허용 업무명 15개(`STAGING_PERF_ACTIONS`)만 저장하고, 나머지는 `other`로 기록합니다.
  - 시험: `nhAccountsX<script>`, 32자 임의 문자열, 배열 action은 모두 `other`로 기록되고, 표본에는 숫자만 들어갑니다.
- 계측 자체 비용:
  - 요청마다 기록기의 캐시 읽기 ms를 표본 10번 칸에 남깁니다.
  - 쓰기 비용은 같은 요청 안에서 자기 자신을 기록할 수 없어서, 편집기 함수 `stagingPerfCacheCost()`로 따로 잽니다. 최대 크기(60표본) 자료로 쓰기·읽기를 10회씩 해서 p50/p95를 냅니다.
  - 요청 전체 시간(`totalMs`)에는 기록기 시간이 들어가지 않습니다.

### 8-3. 로그아웃·비밀번호 변경 동시 진행 경합 — 확인됨, 수정함

- **기존 소스(c4f3196, TEST v14)에 이미 있던 결함입니다.**
  - 요청 A가 세션을 읽은 뒤 접속시각을 쓰기 전에 로그아웃이 세션을 지우면, A의 쓰기가 세션을 되살립니다. 되살아난 토큰은 다음 요청에서도 통과합니다.
  - 비밀번호 변경도 같습니다.
  - 시험 `baseline race confirmed`로 두 기준 소스 모두에서 재현됩니다.
  - 2단계는 이 쓰기를 요청당 2~3회에서 1회로 줄였지만, 그것만으로는 경합이 사라지지 않습니다.
- **수정: 폐기 표식(`X_<token>`) 방식**
  - 폐기하는 쪽(로그아웃, 비밀번호 변경)은 `X_`를 먼저 쓰고, 그다음 `S_`를 지웁니다.
  - 접속시각을 쓰는 쪽은 `S_`를 쓴 **다음에** `X_`를 읽습니다. 표식이 있으면 자기가 쓴 `S_`를 지우고 요청을 거부합니다.
  - 두 요청이 어떤 순서로 실행돼도 폐기된 세션은 남지 않습니다. 삭제가 나중이면 삭제가 이기고, 접속시각 쓰기가 나중이면 표식을 보고 스스로 지웁니다.
  - 스크립트 잠금은 쓰지 않았습니다. 같은 잠금을 NH 토큰 발급(외부 HTTP)과 외부보유 저장이 쓰기 때문에, 요청마다 잠그면 그 뒤에 줄을 서게 됩니다.
  - 비용: 정상 요청마다 속성 읽기 1회가 늘어납니다(`revokeCheck`, 계측에 포함). 로그아웃과 비밀번호 변경 때는 오래된 표식을 정리하느라 `getProperties` 1회가 늘어납니다.
  - 표식에는 폐기 시각만 들어갑니다(새 인증정보 아님). 세션 최대 수명 8시간 + 1시간이 지나면 정리합니다. 그 뒤에는 되살아난 세션이 있어도 절대 만료로 거부됩니다.
  - 시험 결과:
    - 읽기와 쓰기 사이에 로그아웃이 끼면 진행 중이던 요청도 거부되고 세션이 다시 저장되지 않습니다.
    - 비밀번호 변경이 끼어도 같습니다. 새 토큰만 유효합니다.
    - 반대 순서도 확인했고, 표식 정리도 확인했습니다.
- 요청 간 인증 캐시는 계속 비활성입니다.

### 8-4. TEST GAS 이식본

- 생성: `tools/port_security_phase2_to_test_gas.py`
  - 기준(c4f3196)과 후보 사이의 줄 단위 변경 13곳을 v14 원본에 적용합니다.
  - 각 변경 위치는 v14에서 정확히 한 곳이어야 하고, 아니면 중단합니다.
- 결과 파일: `tests/staging/Security.test-gas-v14-phase2.gs`
  - sha256 `e19e31668cb11379bdefc60d9e392701ec87474aaec0bbef37b77187b86cd94a`
- v14 대비 정확한 변경내역은 `docs/phase2/test-gas-v14-Security-to-candidate.diff`에 있습니다(추가·삭제 90줄).
- 다음 내용은 `tests/test_phase2_test_gas_port.py`가 CI에서 확인합니다.
  - 도구를 다시 돌리면 결과가 커밋된 파일과 바이트 단위로 같습니다.
  - v14→이식본 변경 줄 집합이 c4f3196→저장소 후보 변경 줄 집합과 같습니다.
  - 이식본과 저장소 후보의 차이는 v14와 c4f3196의 원래 차이와 같습니다.

**TEST GAS에 올릴 3개 파일**(나머지 11개는 v14 그대로):

| 파일 | v14 sha256 | 적용본 sha256 |
|---|---|---|
| Security | `a9ab5c96…3931f9` | `e19e3166…6cd94a` (이식본) |
| StagingBridge | `38ab9309…f44932` (= c4f3196 + TEST 값 치환, 일치 확인) | `f7a561e3…c9408bf` (= 저장소 후보 + 같은 치환. 치환값에 스크립트 ID가 있어 작업공간에만 보관) |
| Nhplug | `0cc9bda6…67a33c2` (= c4f3196) | `9a36c7a7…ffff35e6` |

저장소 후보 전체 sha256:
- `gas/Security.gs` `48d43ea25029313038f35cfbcd1642e22bd1fe4cffaf32a936766e9bbad96d16`
- `gas/Nhplug.gs` `9a36c7a789b373568b08dd9c3d2702186ce364ef34d387da682eeab9ffff35e6`
- `tests/staging/StagingBridge.gs` `2c7bfc13306aaff58dc841810dca4910c3ba9268c8b6c422abd41c0c2aa9fbe5`

### 8-5. 비공개 브리핑의 실제 인증·조회 경로 (확인 결과)

- 개발 relay와 미리보기 Worker의 appVersion 응답을 비교했습니다. 둘 다 같은 TEST GAS(scriptHash `fde9034a15ab…`, sheetHash `f64eee5cc71f…`, revision `052d6ada…`)에 연결돼 있습니다.
- 미리보기 Worker(`gas-login-owner-v1`, dedicated)는 `privateMorningBriefing`을 **GAS로 보내지 않습니다.**
  1. Worker가 GAS에 `sessionInfo`를 요청합니다.
  2. 다음 조건을 모두 확인합니다.
     - `success:true`, `isAdmin:true`, `mustChangePassword:false`
     - `canReadPrivateBriefing !== false`
     - Worker의 Durable Object에 저장된 소유자 로그인 바인딩
  3. 조건을 만족하면 Worker가 서비스계정으로 원문 보관소를 직접 읽습니다.
  - 점검계정은 별도의 inspector 바인딩 조건을 따릅니다.
- 따라서 TEST GAS에서 브리핑 권한을 정하는 것은 `sessionInfo`의 `isAdmin`(→ `verifyAdmin`)입니다.
  - v14 sessionInfo에는 `canReadPrivateBriefing` 필드가 없어서 Worker는 그 조건을 통과로 봅니다. 이 동작은 v14와 이식본이 같습니다.
- 이식본 시험 결과:
  - 관리자 권한을 해제하면 바로 다음 sessionInfo가 `isAdmin:false`를 돌려줘 브리핑이 거부되고, 권한을 복구하면 즉시 `true`가 됩니다.
  - sessionInfo 응답 필드 구성은 v14와 같습니다.

### 8-6. 기존 시험 3건 제외의 영향 범위

1차 보고에서 이식본에 대해 제외했던 3건은 GAS에 `privateMorningBriefing` 라우트가 있다고 가정한 시험이었습니다.
- 소유자 응답 성공
- 비소유자 `FORBIDDEN`
- sessionInfo `canReadPrivateBriefing`

TEST v14에는 이 라우트와 필드가 없고, GAS에 브리핑 요청이 오면 원래부터 `STAGING_UNSUPPORTED`를 돌려줍니다. 위 8-5처럼 실제 개발 경로는 이 라우트를 쓰지 않습니다.

이번 보완에서는 이 3건을 다음 시험으로 바꿔 넣었습니다.
- (a) 이식본의 브리핑 요청 응답이 v14와 완전히 같음(소유자·비소유자 모두)
- (b) sessionInfo 필드 구성이 v14와 같음
- (c) 관리자 권한 변경이 sessionInfo에 즉시 반영됨

라우트가 있는 저장소 후보에 대해서는 원래 시험(소유자 전용, 관리자 해제 즉시 거부)을 그대로 유지합니다.

### 8-7. 검증 결과 구분

요청 1건당 호출 횟수: 세션 확인 / Users 읽기 / 시트 열기 / 세션 쓰기 / 폐기표식 읽기

| 요청 | 저장소 후보 (c4f3196 → 후보) | TEST 이식본 (v14 → 이식본) |
|---|---|---|
| nhQuotes | 2/2/4/2/0 → 1/1/1/1/1 | 2/2/4/2/0 → 1/1/1/1/1 |
| sessionInfo | 2/3/4/2/0 → 1/1/1/1/1 | 2/3/4/2/0 → 1/1/1/1/1 |
| nhAccounts | 3/4/6/3/0 → 1/1/1/1/1 | 3/4/6/3/0 → 1/1/1/1/1 |
| externalHoldings | 2/2/3/2/0 → 1/1/1/1/1 | 2/2/3/2/0 → 1/1/1/1/1 |
| devNewsRss | 1/1/2/1/0 → 1/1/1/1/1 | 1/1/2/1/0 → 1/1/1/1/1 |
| privateMorningBriefing | 2/3/4/2/0 → 1/1/1/1/1 (성공) | 1/1/3/1/0 → 1/1/1/1/1 (`STAGING_UNSUPPORTED`, v14와 동일) |

- `tests/session-scope-phase2.test.cjs`: 36건 통과. 공통 시험 15종 × 2변형, 기준 해시, 저장소 전용 브리핑, 이식본 전용 브리핑 동등성, 기록기 2건, 기준 경합 재현이 들어 있습니다.
- `tests/test_phase2_test_gas_port.py`: 4건 통과.
- `tests/nh-futures-a01-diag.test.cjs`: 6건 통과.
- 전체: Node 2729건 통과, Python unittest 전체 OK, JS/GS 구문 OK.
- 원격 CI 결과는 아래 8-8에 적습니다.
- 모두 합성 시험입니다. 실제 GAS 실측(응답시간 중앙값·P95, `stagingPerfStats`, `stagingPerfCacheCost`, `nhFutDiag`)은 GPT 최종 승인 후 TEST GAS에 적용한 다음 진행합니다.

### 8-8. 원격 CI
- Push CI: 실행 `48645771979` (커밋 `747c93a`) **success**.
  - 단계별 결과: 정확한 체크아웃 확인, Node 회귀·GAS 구문, Python 회귀, 합성 브라우저 회귀 모두 success.
  - 1차 실패 실행 `48643368240`(`134267d`)의 원인은 8-1과 같습니다.
- 같은 조건 확인: `--depth 1` 복제본(커밋 1개)에서 `session-scope-phase2` 36/36, 이식 시험 4/4 통과.
- PR CI: 사용자 지시 없이 PR을 만들지 않는다는 규칙에 따라 PR을 만들지 않았습니다. PR CI는 같은 workflow의 `pull_request` 실행이고, 시험 내용은 위 Push CI와 같습니다.
