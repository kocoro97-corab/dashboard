# MY INVEST V2 투자전략 사후검증 V5 — 로컬 통합 후보

## 기준과 범위
- 코로 원본 14a146210e8d05d36df6793c4a33468814cb452a, 원본 트리 93e82957863c7095ff59507d55c27fe695ce5ba5. 원본 source.tar.gz 복원 후 동일 트리 확인. 코로 제출 체크섬 31개, GPT V4 체크섬 15개 검증.
- GPT V4의 평가/저장/집단 분석 모듈을 server/strategy-review로, 자동시험을 기존 Node 시험 glob에 통합. V4 평가 산식과 저장소 코드 그대로 유지. 코로의 기존 실행증거 독립 검증기는 변경하지 않음.
- 기존 Codex 63ceb34 및 코로 원본 변경 없음. 원격, 실제 API, 주문, 실사용 DB, 운영환경 변경 없음.

## 서버 및 화면 계약
`server/strategy-review/performance-publisher.cjs`의 `createPerformancePublisher({authenticate,resolveStudy,authorizeView,attestManifest,attestResult,now,leaseMs})`는 신뢰 서버에서만 사용한다. 모든 권한/자료 증거 콜백은 호스트가 제공해야 하며, 허용 기본값이 없다. 반환 함수는 현재 서버 세션을 받는다. `resolveStudy(owner,asOf)`는 저장된 당시 전략 명부, 기존 저장 평가결과, 해당 시세/달력 증거와 접근 유효시각을 읽어 `{manifest,results,proofs,validUntil}`로 제공한다. `proofs`는 전략 ID를 키로 하며 스윙은 실제로 확인된 sessions/bars를 사용한다. 클라이언트의 owner/manifest/result/proof를 신뢰하지 않는다. manifest와 결과별 이용권한 및 출처를 검증하고 발행 직전에 인증/권한을 재검사한다. 30초 기본 표시 임대(최대 60초). 누락·진행중·검증불가·권한 상실·시각 오류가 있으면 이전 숫자 없이 unavailable. 소스는 backtest만 허용.

수익률 = (청산가격-매도비용 - (진입가격+매수비용))/(진입가격+매수비용). 독립 산술 재검산. 슬리피지는 V3 모의가격에 포함되어 별도 비용 차감 금지. 스윙의 진입은 증거가 있는 세션 개장 시각, 청산 시각 필드는 봉 결과를 이용할 수 있었던 시각이다. 단타도 exitAt은 exitKnownAt으로 전달한다. 실제 체결시각이 아니다. 동일 봉 거래는 OHLCV 모의 결과이며 독립 실행증거 검증을 통과한 실제 체결로 간주하지 않는다. `auditExecutionEvidence(input)`은 코로의 독립 검증기를 별도 호출한다. 이 결과를 V4 모의성과에 대한 인증으로 사용하지 않는다. 실제 체결 증거 비용 모델은 종전 그대로이며 이와 자동 합산하지 않는다. 실현 원장/MDD/보유 대응 연계는 미완료.

기존 UI 계약에 `reviewPolicy`(schemaVersion, model, manifestDigest, minClosed, minDays, minSymbols)와 행의 comparisonKey, regime, theme, role을 추가. 집계에서 시장·통화·모델·전략 버전·보유기간·분봉·트리거 혼합 차단. 전체/하위 그룹 및 날짜 필터에서 표본 조건 재검증. 개별 모의거래 이력은 표본 부족 시에도 표시하고 집계 성과는 숨김. 미체결은 전체 기회에 남기되 0% 수익률로 계산하지 않는다. `StrategyPerformanceV1.createSessionSource`는 메모리 내 세션별 소스 어댑터로, 호스트가 인증된 수신 경로를 연결해야 한다. 현재 세션의 고유 세대 마커로 `begin()`→비동기 인증 서버 읽기→`accept(ticket, envelope)`; 로그아웃/계정 전환에는 `clear()`하고 페이지를 해제해야 한다. 유효기간 만료 및 늦은 응답 차단. 브라우저 메모리 상태는 서버 권한 증거가 아니다. 구형 v1 입력 지원은 유지되며 실제 V5 발행 경로는 reviewPolicy가 필수다.

## 재현
격리된 소스 폴더에서 Node v22.16.0 (node:sqlite 사용), Python 3.13.5.
```
node --test --test-concurrency=2 tests/strategy-review-*.test.cjs tests/strategy-{validation-v1,performance-v1,performance-page-v1,analysis-alignment}.test.cjs
node --test --test-concurrency=4 tests/*.test.cjs tests/*.test.js
python3 tools/build_dev_pages.py --output /tmp/myinvest-v5-dev-build
```
집중 156/156, 전체 Node 1471/1471, 정적 빌드 PASS. 신규 테스트 15개(발행·세션·실제 SQLite 합성 이력 연계 13, 합성 DOM 2). 이전 실패 로그 보존(스크립트 버전 고정값 및 거부 경로 명시 false 필드). 실제 API/실사용 DB 미사용. 전체 Python·실제 Chromium·실기기는 이번 차수에 미실행.

## 다음 단계 및 한계
이 패키지는 런타임에 발행기/클라이언트 소스를 자동 등록하지 않는다. 현재 운영 인증 호스트, 승인된 원천 권한과 고정 명부/평가 저장 조회, 실제 분봉 저장 reader, 자동 평가 스케줄러를 연결해야 UI가 실제 자료를 표시한다. 인증 경로 미연결 상태에서는 기존 화면의 정직한 빈 상태 유지. 결과는 합성 기반 로컬 통합이며, 증거 콜백의 진위와 생존편향/홀드아웃 실험 정책을 보증하지 않는다. 다음 6단계에서는 과최적화 방지, 사전 고정 표본/원천 권한 검증, 독립 교차검증 및 남은 통합 차단 조건에 집중한다. 실거래 권한이나 수익성을 인증하지 않는다.
