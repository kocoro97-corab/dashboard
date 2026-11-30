# MY AI 투자코치 V6 — 조건부 매매계획과 체결손익 화면

기준 V5 원본 `25efed733f12e8eac2361ff1e488065fe3d9d1e3`, 트리 `a9f0c8d4056896a168708c67569bb23661d9aa4b`. 재구성한 로컬 커밋 ID는 다름. 기존 V6 투자전략 검증 및 코덱스 후보는 변경하지 않음.

## 서버 연결 계약

기존 `createCoachBridge`에 선택적 호스트 콜백 `readOpening(owner,account,{revision,start})`, `attestOpening(owner,account,opening,range)`, `attestAdvice(owner,account,{revision,plans,preferences,personalEvidence,analysis,asOf})`를 추가. 실제 인증과 자료 원천을 독립 검증하는 호스트가 제공해야 한다. 단순 true 콜백은 합성 시험 전용. `readOpening`은 `evaluateAccountFifo`의 `{asOf,proofRef,lots}` 계약을 따르고 시작 시점과 조회 후 revision을 대조한다. 기초잔고가 미검증인 경우 보류. `readFacts`의 기존 입력/출력 계약을 유지하며 다음 선택 항목을 추가한다.

- `plans`: `{listingId,currency,scope,horizon,strategy,marketRegime,action,observedAt,validUntil,entryLowMinor,entryHighMinor,stopMinor,targetMinor,condition,invalidation,reason,risk?}` 배열. scope는 new/holding, horizon DAY/SWING. 계획은 호스트가 증명 가능한 현 시장·산업·종목 자료로 준비해야 한다. 이 변경분은 새로운 종목 발굴/가격 예측 알고리즘이 아니며, 외부 AI 생성 연동도 하지 않는다. 가격은 양의 정수 minor unit 문자열, stop < entryLow <= entryHigh < target. 현재 보유와 신규 범위 일치 검증. 신규 watch/entry-review, 보유 hold-review/add-review/reduce-review/exit-review. 위험 입력은 V3 `sizeLongCandidate` 계약. 상한은 종목별 조건부 값이고 복수 후보를 합산해 주문할 수 없다. 손절을 보장하지 않는다. 현금·손실예산·종목 및 산업 한도 확인 실패시 수량 없음.
- `preferences`: 사용자가 선언한 `{horizon,strategy}` 목록, 없으면 미확인. 공격적 성향만으로 위험한도를 늘리지 않음.
- `personalEvidence`: V3 `buildPersonalEvidence` 입력 중 `analysis` 제외. 원장의 분석을 서버에서 주입, `labels,policy,observedAt,validUntil,proofRef`를 독립 증명. 동일 통화·전략·기간·시장국면 그룹의 최소 표본을 충족한 과거 수익률 및 표본 수만 표시. 자료 부족은 null. 수익 최적화나 추천 순위로 해석 금지. 기존 V4 비교 엔진과 실제/모의 분리 유지.

## 집계 및 화면

`report.fillSummary`는 조회 범위 전체의 매도 체결 기준 통화별 순손익 및 원가, 승/패/보합 건수. 부분매도 포함. `report.periods`의 완전 종료 포지션 집계와 구분. 기초잔고 또는 미종료 포지션의 부분매도가 존재할 경우 종료 포지션 전체 집계·습관·모의 비교는 보류하고 체결 손익 및 검증된 보유 현황은 별도 제공. 다계좌 통합, 기업행동, 증권사 공식 손익 대사, 계좌 수익률 등 미완료. 보유 집계는 단일 계좌 기준.

`report.plans`는 신규와 보유 대응을 분리하고, 진입범위·목표/손절 검토가·개인 선호·동일 전략 과거 성과·조건부 수량·근거와 무효화 조건을 표시한다. 독립 증명된 계획과 위험한도만 전달. 세션 메모리 projection은 허용 필드만, 원본 계좌/거래/위험 예산은 전달 금지. 계획/개인 성과 유효기간과 기존 보고서 만료 중 가장 이른 시각 적용, 세션 및 revision 재검사. 기존 브라우저 스크립트 URL 버전 2.

## 남은 운영 연결

실제 NH 거래내역 조회 허용경로, 실제 인증 세션, 원장 및 기초잔고 독립 증명, 시장/산업/기술 데이터에서 계획 자동 생성, 데이터 수집 자동화, V4 실제/모의 성과 자료 연결, 실제 기기 및 환경 검증 필요. 자동주문 없음. V5를 기준으로 한 독립 개발/합성 검증 후보이며 운영 배포 승인이 아님.
