# MY INVEST V2 — 수시 브리핑(V2) 서버 연동 확인 (GPT 제출)

- 작성: Claude, 2026-12-11 KST
- 범위: 확인만 했습니다. 신규 인증정보 발급, 권한 확대, 설정 변경, 배포는 하지 않았습니다.
- 사용한 수단:
  - 기존 Cloudflare 읽기 권한으로 Worker 설정 이름과 배포 모듈을 내려받기
  - 공개 action인 `appVersion` 1회 호출

## 1. 결론

| 항목 | 결과 |
|---|---|
| 비공개 Worker의 `privateMorningBriefingV2` 지원 | **미지원** |
| 적용된 Worker 버전 | `myinvest-v2-private-original-preview`, ETag `1e695326…ab545c2`, 수정 2026-12-10 07:50 UTC(12/10 점검자 읽기 배포본), 모듈 5개 |
| 기준 소스(81a1f0d) V2 코드 배포 여부 | **배포 안 됨**(V2 모듈 2개 없음) |
| 서비스계정의 ArchiveExtra 읽기 | **NOT_RUN** (아래 4장) |
| 소유자 인증 경로 | 코드로 확인함. 실호출은 소유자 로그인이 필요해 NOT_RUN |
| 기존 정기 브리핑 영향 | 현재 **없음**(V2 미배포) |

## 2. appVersion 응답 (미리보기 Worker, 2026-12-11)

- `privateBriefingRelayFeatures: ['privateMorningBriefing']`이고 `privateMorningBriefingV2`는 없습니다.
- `developmentPrivateBriefings: true`, `developmentPrivateSheetsBriefings: true`
- `developmentPrivateBriefingAuthority: 'gas-login-owner-v1'`
- `developmentPrivateBriefingRevision: 'cf323141fd5b604530cb6e43f1aa545a'`(= 설정값 `MYINVEST_NEWS_DEPLOYMENT_MARKER`)
- 연결된 GAS는 TEST GAS입니다(scriptHash `fde9034a15ab…`, 개발 relay와 같음).

기준 소스에서 V2 표시 조건은 `privateBriefingRelayFeatures:['privateMorningBriefing',...(config.multiBriefings?['privateMorningBriefingV2']:[])]`입니다. 즉 `multiEnabled()`가 참이어야 V2가 표시됩니다.

## 3. 배포본과 기준 소스 비교

| 모듈 | 배포본 sha256(앞 12) | 81a1f0d sha256(앞 12) |
|---|---|---|
| configured-archive-reader.mjs | e50dfd7d8dae | e50dfd7d8dae (일치) |
| drive-archive.mjs | 08f38d356e36 | 08f38d356e36 (일치) |
| sheets-archive-contract.mjs | 58834283b353 | 58834283b353 (일치) |
| sheets-archive-reader.mjs | 3eac346a1193 | 3eac346a1193 (일치) |
| worker.mjs ↔ worker-dev.mjs | 5811fe1cf892 | 660e6c5e1d77 (다름) |
| worker-multi-binding.mjs | **없음** | adbc25e4f506… |
| sheets-multi-reader.mjs | **없음** | 963b1e2bf4f4… |

V2를 켜려면 다음이 모두 필요합니다. 이번 지시에서는 모두 금지 범위입니다.

1. 배포: worker-dev.mjs(81a1f0d)와 두 모듈, policy.json을 Worker에 올려야 합니다.
2. 설정 2개 추가가 필요합니다. 현재 Worker에는 둘 다 없습니다.
   - `MYINVEST_NEWS_MULTI_ENABLED='true'`
   - `MYINVEST_NEWS_EXTRA_SHEET_ID=<ArchiveExtra 탭의 숫자 sheetId>`
3. **주의:** 81a1f0d의 worker-dev.mjs에는 12/10에 배포한 **점검계정 읽기 경로가 없습니다**(`inspectorUser` 0건, 배포본 3건). 그대로 배포하면 점검계정(claudeinspect)의 브리핑 읽기 기능이 사라집니다. 배포 전에 점검 경로를 합쳐야 합니다.

## 4. 서비스계정의 ArchiveExtra 읽기 — NOT_RUN

- 서비스계정 키는 Worker 비밀값에만 있고 이 작업환경에는 없습니다. `sheets.googleapis.com`은 작업환경 프록시가 차단합니다(403).
- 배포된 Worker에는 V2 경로가 없어서 Worker를 통해 ArchiveExtra를 읽게 할 수도 없습니다.
- 확인할 수 있는 방법은 모두 금지 범위입니다.
  - (a) V2 배포와 설정 추가 후 소유자 로그인으로 `schemaVersion:2, mode:'list'` 호출
  - (b) 서비스계정 키를 작업환경에 새로 등록 → 신규 인증정보에 해당
- 그래서 실행하지 않았습니다.
- 간접 근거:
  - 같은 서비스계정이 같은 스프레드시트의 `Archive` 탭을 정상으로 읽고 있습니다. 12/10 실원문 SHA가 일치했습니다.
  - 탭 단위 공유는 없고 권한은 파일 단위입니다. 그래서 ArchiveExtra 탭이 **같은 스프레드시트 안에 있다면** 추가 권한 없이 읽힐 가능성이 높습니다.
  - 다만 V2 reader는 시트 구성(행 181, 열 21, 헤더 21개)이 정확히 일치해야만 읽습니다. 실제 탭 구성은 확인하지 못했습니다.

## 5. 소유자 인증 경로 (기준 소스 코드 확인)

`worker-dev.mjs`(81a1f0d)의 처리 순서는 다음과 같습니다.

1. 요청 확인: `schemaVersion:2`이면 `multiRequest()`가 키 집합을 엄격히 확인합니다.
   - 허용 키는 `action, token, schemaVersion, mode`와 id입니다.
   - id는 UUID 또는 `regular:YYYY-MM-DD` 형식이어야 합니다.
   - 다르면 `RELAY_BAD_REQUEST`로 거부합니다.
2. `readMulti()`의 `authorize`가 다음을 모두 확인합니다.
   - TEST GAS `sessionInfo` 결과가 `success:true`, `isAdmin:true`, `mustChangePassword:false`
   - `canReadPrivateBriefing !== false`
   - Worker Durable Object의 소유자 로그인 바인딩(`ownerBinding(gate,'check',token)`)
3. reader는 목록을 읽은 뒤 `reauthorize`로 같은 토큰이 계속 유효한지 다시 확인합니다. 본문을 읽고 검증한 뒤에도 한 번 더 확인합니다. 세션이 바뀌었으면 `SESSION_CHANGED`로 거부합니다.
4. 원문 보관소 확인: Drive에서 파일이 지정 폴더 안에 있고 휴지통에 없는지 봅니다. Sheets에서는 헤더, 크기, 메타 행 형식, 본문 SHA-256과 바이트 수를 검증합니다. 응답에는 `cacheable:false`가 붙습니다.

**점검계정(비관리자)은 V2를 읽을 수 없습니다.** `isAdmin:true`가 필수이고 inspector 경로가 없기 때문입니다. 지금의 정기 브리핑 V1 경로와 다른 점입니다.

GAS 2단계와의 관계:
- TEST GAS v14의 `sessionInfo`에는 `canReadPrivateBriefing`이 없어서, 이 조건은 통과로 처리됩니다.
- 권한은 `isAdmin`(→ `verifyAdmin`)이 결정합니다.
- GAS 2단계 후보도 관리자 해제가 다음 요청에 즉시 반영되도록 유지했습니다(PR #74 시험).

## 6. 기존 정기 브리핑 영향

- **현재:** 없습니다. V2 코드와 설정이 배포되지 않아 V1 정기 브리핑 경로는 12/10 상태 그대로입니다. 모듈 4개는 기준 소스와 바이트 단위로 같습니다.
- **V2를 배포할 경우 (기준 소스 기준):**
  - `schemaVersion`이 없는 요청은 기존 V1 경로로 갑니다.
  - V2 설정이 잘못돼도 정기 Sheets reader를 끄지 않도록 되어 있습니다(`multiEnabled` 예외 처리 주석과 코드).
  - V2 목록에는 정기 브리핑도 `regular:YYYY-MM-DD` id로 함께 나옵니다. 정기·수시 합계 90건까지입니다.
  - 3-3의 점검계정 경로 누락은 배포 전에 해결해야 합니다.

## 7. 미완료 항목

1. 서비스계정의 ArchiveExtra 실읽기 검증
   - 사전 조건: V2 배포와 설정 2개 추가 승인
   - 확인 방법: 소유자 로그인으로 `list` 호출
2. ArchiveExtra 탭의 실제 sheetId와 구성(181×21, 헤더) 확인 — 소유자 또는 Google 권한 보유자가 확인해야 합니다.
3. worker-dev.mjs(81a1f0d)와 12/10 점검계정 경로 병합 후보 작성 — 개발 계획이 바뀌므로 승인이 필요합니다.
4. 소유자 계정으로 V2 `latest`·`id` 실조회와 정기 브리핑(V1) 회귀 확인 — 배포 후 진행합니다.
