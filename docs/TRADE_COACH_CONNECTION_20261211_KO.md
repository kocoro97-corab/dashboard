# 계좌별 거래내역과 V6 투자코치 연결 후보

기준 소스 `81a1f0d06778ed9a67a3e4631ca1a641971872dc`. 배포 대상이 아닌 개발 후보다. 기존 화면·GAS·Worker·원장·FIFO 코드는 수정하지 않는다.

## 확인한 기존 구현과 실제 제약

- `server/personal-coach/trade-ledger.cjs`: 소유자·계좌별 해시 키, 트랜잭션, 중복 방지, 원장 체크포인트, 정정 전 버전 보존이 구현되어 있다.
- `incremental-trades.cjs`: 초기 구간 수집 후 최근 정정 구간과 새 구간만 조회한다. `read-only-collector.cjs`는 정규화된 페이지를 받는 추상 어댑터이며 NH HTTP 구현이 아니다.
- `incremental-fifo-cache.cjs`, `coach-bridge.cjs`: 증명된 원장에 대한 FIFO 재사용·체결손익·습관·조건부 보유전략 연결이 구현되어 있다. 새 분석 엔진을 만들지 않는다.
- `gas/ExternalHoldings.gs`의 `externalHistory`는 수동 보유목록 변경 이력이다. NH 매수·매도 체결내역으로 사용할 수 없다.
- 기존 허용 공개 명세 URL `https://www.nhplug.com/openapi-docs/krstock/openapi.json`, `.../gbstock/openapi.json`의 이번 실제 응답은 모두 HTTP 404였다. 실제 체결 경로·페이지 필드·정정 식별자·수수료 계약은 확인하지 못했다. 추정 경로 추가 또는 계좌 API 탐색 호출은 하지 않았다.
- Codex에서 기존 소유자 NH 인증 세션은 이용할 수 없었다. 실제 NH 체결 조회·실거래 영속 저장·실계좌 코치 결과는 NOT_RUN이다. 로컬 합성 시험으로 대체 판정하지 않는다.

## 연결부

새 `createAccountTradeService`는 기존 승인 저장소의 `storage.transaction`을 받아 원장·증분 수집·FIFO 캐시·V6 보고서를 조립한다. 새 DB·테이블·서버·스케줄러·공개 경로를 생성하지 않는다. 기존 `openPrivateMarketStore`와의 재개방 시험만 로컬 임시 합성 DB에서 수행한다. 실제 저장소에 연결하거나 실제 보관자료를 변경하지 않았다.

호스트는 다음 의존성을 제공해야 한다.

- `resolveScope(session)`: 서버에서 검증한 `{owner, account, generation}`. 계좌는 내부 식별자다. 실제 계좌번호·인증정보를 브라우저나 로그에 전달하지 않는다. 계좌 변경·재로그인 시 generation이 바뀌어야 한다.
- `authorize(scope, operation, session)`: 기존 권한을 확인한다. `TRADE_HISTORY_READ`, `TRADE_HISTORY_STORE`, `TRADE_HISTORY_CORRECT`, `COACH_ANALYSIS_READ`를 구분한다. 이 문자열은 자동 권한 부여나 새 OAuth scope가 아니다.
- `loadPolicy(scope)`: 기존 승인된 초기 시작시각·수집 종료시각·구간 길이·정정 재확인 구간 수·실행 상한을 반환한다. 브라우저가 계좌나 수집 범위를 임의 지정할 수 없다.
- `provider.verifyContract(scope)`: 실제 NH 조회 경로, 기존 이용권한과 보관 허용, 완전한 페이지 조회, 체결·정정·비용·지원 이벤트 범위가 독립 확인되었을 때만 true를 반환한다. 연결을 위해 무조건 true를 반환하면 안 된다.
- `provider.readPage(scope, request, {signal})`: 확인된 기존 NH 조회 어댑터를 사용한다. 반환값은 기존 collector의 `{snapshot,total,fills,next}` 계약이다. 명세를 확보하기 전에는 HTTP 구현을 등록하지 않는다.
- `provider.attestPages`, `attestWindow`, `proveOpening`, 선택적 `attestCorrection`: 기존 원장 증명 계약을 재사용한다. 전체 이력이 없다고 기초잔고 0을 가정하면 안 된다. 정정은 기존 digest와 별도 정정권한 및 증명을 요구한다. 임의 충돌 복구는 하지 않는다.
- `facts`: 기존 V6 `readFacts`, `attest`, 선택적 `readOpening`, `attestOpening`, `attestAdvice`. 거래 패턴과 보유전략은 기존 증명된 메타데이터·보유·시장자료만 사용한다. 자료가 없으면 해당 결과를 보류한다.

`sync(session, {signal})`는 상태·변경 구간 수·페이지 호출 수·재계산 시작시각만 반환한다. 소유자·계좌·체결 원문은 반환하지 않는다. 동일 계좌의 동시 실행은 busy로 제한한다. 재시작·다중 프로세스의 중복 및 정정 충돌은 기존 원장의 트랜잭션과 digest 비교가 처리한다. `report(session)`는 기존 V6의 허용된 projection을 반환한다. 주문 경로는 없다.

## 검증 경계와 후속 조건

합성 NH 어댑터와 실제 로컬 SQLite를 사용한 연결 집중시험 16건이 통과했다. 초기 수집·재개방·증분·정정·계좌격리·취소·권한 철회·동시 실행·FIFO·기존 보유전략을 검증했다. 기존 관련 V1/V2/V5/V6·원장·갱신 회귀 128건은 기존 결과를 재사용하며, 최종 변경 이후 관련 새 연결 집중시험만 재실행했다. 화면 변경이 없어 브라우저 전체 회귀는 반복하지 않는다.

실제 완료를 위해 기존 인증환경에서 확인된 NH 체결 조회 명세와 기존 호스트 인증·보관권한·저장소 연결이 필요하다. 이 후보는 그 연결을 위한 서버 조립부이며, GAS/Worker의 실제 요청 처리기에 등록된 상태가 아니다. 제공처 응답을 받기 전에도 가능한 연결 개발은 완료했지만, 실제 데이터 연결 완료로 보고하지 않는다.

코로 TOP 20 후보 `894c84f`, `1c96b17`, `26a693b`, `2c4e93a`는 이번 작업환경의 첨부 ZIP 내부 및 GitHub commit 조회에서 원본 객체를 찾지 못해 등록하지 않았다. 원본 ZIP·Git bundle이 필요하며, 동일 내용으로 새 SHA를 만들어 대신 등록하지 않는다.

GPT·코로의 현재 원격 브랜치 목록과 Claude `468ab502c545b9d3cf2241a05c6a1d9fbbb8bf95`를 확인했다. 비교한 브랜치에 이 원장·투자코치 경로 변경은 없었다. 다른 개발자의 미등록 로컬 작업까지 확인한 것은 아니다. 변경은 신규 연결 파일·집중시험·이 문서로 제한한다. main 병합·이번 후보 배포·원격 데이터 쓰기·주문·권한 변경은 시행하지 않는다.
