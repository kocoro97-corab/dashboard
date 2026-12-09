# 실제 개발 Worker 진입점 후보 (등록·실행·배포 제외)

`market-native-dev-entry.mjs` + `build-market-native-dev-entry.py`는 기존 KRX 정규 후보 27개 모듈을 고정된 매니페스트 `d0bc6c0e…`와 각 SHA-256으로 확인한 후, 원본 entry와 실제 `RelayGate`를 다시 내보내는 `market-native-dev.mjs`를 생성한다. 원본 `/api`(공식 KRX 포함), 다른 URL과 원본 Cron은 유지한다. 기존 개발 저장 조회 플래그가 명시적으로 활성 상태일 때만 정확한 기존 저장자료 URL의 요청을 검토된 GAS 인증 → GATE → 권한 확인 → MARKET_D1 SELECT 경로로 연결한다. 후보 기본 호출에는 일반시장 쓰기 포트가 주입되지 않는다.

승인된 호스트가 기존 서비스의 검증된 계정 사용량 로더, 승인 대상 선택기, 기존 제공처 권한·예약 및 Writer 영수증 포트를 전달할 경우에만 `withExistingDevelopmentPorts`로 기존 정규 Cron/중계 수집을 합성한다. 기존 수집·Writer 토글도 필요하며 KRX/예산·권한 확정 전 일반 수집은 보류한다. 인자 없는 기본 진입점은 원본 KRX scheduled를 그대로 사용한다. 이 후보에서 해당 함수에 실제 서비스 포트를 저장하거나 프로비저닝하지 않았다.

## 로컬 검증
```sh
python3 relay/worker/build-market-native-dev-entry.py <기존_KRX_인계_경로> <존재하지_않는_로컬_출력경로>
KRX_REVIEW_HANDOFF=<기존_KRX_인계_경로> node --test tests/market-native-dev-entry.test.mjs tests/market-saved-d1-bridge.test.mjs offline/market-runtime-link/index-cron-host.test.mjs
```
Node의 staged ESM import, 원본 GATE·공식 경로·기본 Cron 보존, 해시 변경 차단, 합성 GAS 인증과 SQLite 정확 키 조회 및 기존 집중회귀 **14/14 PASS**. 실제 Cloudflare 빌드/실행·실제 권한·연결·D1·Cron·원격 CI는 NOT_RUN. 고정 KRX 원본 `active-worker-1fd5de3a.mjs`의 기존 `node:buffer`·`node:crypto` 의존성을 변경하지 않는다. 추가 저장 조회/일반 Writer 모듈은 기존 고정 읽기 번들 해시를 검사한 뒤, 정적 ES 모듈·동일 SHA-256·모듈 범위 UTF-8 길이 계산으로 구성하며 새 Node import나 Wrangler 플래그를 요구하지 않는다. 저장소 Wrangler 기본에는 호환성 플래그가 없으므로, 실제 개발 환경의 기존 플래그 및 승인된 런타임 호환 없이는 게시 적합으로 판정하지 않는다. 플래그를 임의 추가하지 않는다. 활성 버전과 27개 승인 소스의 실환경 일치 및 승인된 포트도 별도 확인이 필요하다. 최종 승인과 실제 배포는 기존 분담대로 한다. Worker 설정, 배포본, D1, GAS, 계좌 및 운영환경 변경 없음.
