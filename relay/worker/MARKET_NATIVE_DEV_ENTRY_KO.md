# 실제 개발 Worker 진입점 후보 (등록·실행·배포 제외)

`market-native-dev-entry.mjs` + `build-market-native-dev-entry.py`는 기존 KRX 정규 후보 27개 모듈을 고정된 매니페스트 `d0bc6c0e…`와 각 SHA-256으로 확인한 후, 원본 entry와 실제 `RelayGate`를 다시 내보내는 `market-native-dev.mjs`를 생성한다. 원본 `/api`(공식 KRX 포함), 다른 URL과 원본 Cron은 유지한다. 기존 개발 저장 조회 플래그가 명시적으로 활성 상태일 때만 정확한 기존 저장자료 URL의 요청을 검토된 GAS 인증 → GATE → 권한 확인 → MARKET_D1 SELECT 경로로 연결한다. 후보 기본 호출에는 일반시장 쓰기 포트가 주입되지 않는다.

승인된 호스트가 기존 서비스의 검증된 계정 사용량 로더, 승인 대상 선택기, 기존 제공처 권한·예약 및 Writer 영수증 포트를 전달할 경우에만 `withExistingDevelopmentPorts`로 기존 정규 Cron/중계 수집을 합성한다. 기존 수집·Writer 토글도 필요하며 KRX/예산·권한 확정 전 일반 수집은 보류한다. 인자 없는 기본 진입점은 원본 KRX scheduled를 그대로 사용한다. 이 후보에서 해당 함수에 실제 서비스 포트를 저장하거나 프로비저닝하지 않았다.

## 로컬 검증
```sh
python3 relay/worker/build-market-native-dev-entry.py <기존_KRX_인계_경로> <존재하지_않는_로컬_출력경로>
KRX_REVIEW_HANDOFF=<기존_KRX_인계_경로> node --test tests/market-native-dev-entry.test.mjs tests/market-saved-d1-bridge.test.mjs offline/market-runtime-link/index-cron-host.test.mjs
```
Node의 staged ESM import, 원본 GATE·공식 경로·기본 Cron 보존, 해시 변경 차단, 합성 GAS 인증과 SQLite 정확 키 조회 및 기존 집중회귀 **14/14 PASS**. 실제 Cloudflare 빌드/실행·실제 권한·연결·D1·Cron·원격 CI는 NOT_RUN. 고정 KRX 원본 `active-worker-1fd5de3a.mjs`의 기존 `node:buffer`·`node:crypto` 의존성을 변경하지 않는다. 추가 저장 조회/일반 Writer 모듈은 기존 고정 읽기 번들 해시를 검사한 뒤, 정적 ES 모듈·동일 SHA-256·모듈 범위 UTF-8 길이 계산으로 구성하며 새 Node import나 Wrangler 플래그를 요구하지 않는다. 저장소 Wrangler 기본에는 호환성 플래그가 없으므로, 실제 개발 환경의 기존 플래그 및 승인된 런타임 호환 없이는 게시 적합으로 판정하지 않는다. 플래그를 임의 추가하지 않는다. 활성 버전과 27개 승인 소스의 실환경 일치 및 승인된 포트도 별도 확인이 필요하다. 최종 승인과 실제 배포는 기존 분담대로 한다. Worker 설정, 배포본, D1, GAS, 계좌 및 운영환경 변경 없음.

## 실제 기존 포트 확인 결과 (기준 aa22f68)
- 고정 KRX entry의 `readDeploymentInputs`는 `verified-krx-free-v1`, `krx-approval-20261202`, KRX calendar/rights 및 `cloudflare-free-hard-cap`만 받는다. `createKrxPilotHost`는 이 hard-cap 모드에서 계정 실측 `usage`가 함께 있으면 거부한다. 이 경로로 일반시장 계정 headroom을 제공할 수 없다.
- `configuredMarketSavedHost`의 `MYINVEST_SAVED_INDEX_SCOPE`는 검증된 화면 대상 및 제공처별 `displayGrants`만 해석한다. 이를 자동수집·저장 권한이나 예약으로 격상할 수 없다. `MARKET_D1` 바인딩 존재는 쓰기 권한·행 사용량·영수증 소유권이 아니다.
- 현 source에서 실제 구현이 없는 연결은 ① 인증된 기존 계정 단위 사용량 snapshot 로더, ② 일반 자동수집·보관 허용 및 캘린더가 확인된 대상 선택, ③ 기존 제공처 권한/호출 예산 + 정확 원장 read/conditional write 예산 + 저장 결과의 실행 영수증 포트다. 현재 해당 서비스 연결이 없으므로 임의 바인딩이나 제공처를 추가하지 않았다.
- 정규 5분 이벤트에서만 이미 존재하는 일반 수집·쓰기 토글 두 개를 모두 켰지만 실제 포트가 없으면 원본 KRX 먼저 실행 후 `ordinary: held / ORDINARY_HOST_NOT_LINKED`를 반환한다. 토글이 없거나 다른 스케줄이면 원본 반환을 유지한다. 보류 반환 자체는 외부 수집·D1·계정 사용량 조회가 아니며 영속 실행증거로 판정하지 않는다.
