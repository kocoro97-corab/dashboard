# private-original-preview V2 통합 후보 (2026-12-11, 미배포)

- 기준: 12/10 실제 배포본 `../private-original-deployed-snapshot/`(ETag `1e695326…`, 모듈 5개 바이트 일치)
- 재사용: `worker-multi-binding.mjs`, `sheets-multi-reader.mjs`는 81a1f0d의 `relay/private-original/`에서 **바이트 그대로** 복사했습니다.
- 정기 판독 모듈 4개는 배포본과 바이트 단위로 같습니다. `worker.mjs`만 바꿨습니다.
- 해시: `CANDIDATE_SHA256SUMS`

## worker.mjs 변경

1. V2 모듈 import를 추가하고, V2 안전 오류코드 6개를 추가했습니다.
2. `configuration()`에서 V2는 선택 기능입니다.
   - V2 설정이 없거나 잘못되면(`MULTI_ENABLED`가 `true`가 아님, `EXTRA_SHEET_ID` 누락·형식 오류·범위 밖, 정기 Sheets 비활성) **V2만 꺼집니다.**
   - V1 설정 검증은 기존과 똑같습니다.
3. `privateMorningBriefing` + `schemaVersion:2` 요청은 `multiRequest`로 키를 엄격히 검사하고, 소유자 V2 경로(`readMulti`)로 보냅니다.
   - V2가 꺼져 있으면 400 `RELAY_BAD_REQUEST`를 돌려줍니다.
4. 인증: TEST GAS `sessionInfo`(관리자, 비밀번호 변경 불필요, `canReadPrivateBriefing !== false`) + 소유자 바인딩 확인. 판독기가 목록 뒤와 본문 뒤에 다시 확인합니다.
   - **점검계정에는 V2 경로가 없습니다.** V1 점검 경로와 정기 브리핑 V1 경로는 그대로입니다.
5. appVersion은 V2가 켜졌을 때만 `privateMorningBriefingV2`를 표시합니다.
6. 시험용 주입 지점 `serviceTokenFactory`(기본값 `createServiceAccountToken`, 동작 동일)를 추가했습니다.

## 켤 때 필요한 설정 (이번에는 적용하지 않음)

- `MYINVEST_NEWS_MULTI_ENABLED=true`
- `MYINVEST_NEWS_EXTRA_SHEET_ID=20261210` (ArchiveExtra, 181행 × 21열)
- 기존 `MYINVEST_NEWS_SHEETS_ENABLED=true`와 `MYINVEST_NEWS_ARCHIVE_SHEET_ID`를 그대로 씁니다. 서비스계정도 기존 것을 그대로 씁니다.
