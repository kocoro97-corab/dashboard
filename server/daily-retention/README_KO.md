# 일봉 보관정책 및 수집 서비스 후보
기존 Node 수집 진입점 `createCollectionHost`에 선택적 `dailyCollection`
설정을 추가한다. 기본 설정에서는 일봉 lane 및 저장자료 조회 함수가 없다.
명시적 활성화 시에도 호스트가 실제 5분 Cron 이벤트를 제공해야 하며,
누락·오래된 이벤트는 만들어내거나 처리하지 않는다. 화면을 위한 서버용
`readSavedDaily(viewer,targetId)`는 권한 확인 후 저장 자료만 읽는다.

기존 라우터, 트랜잭션, 호출예산, 저장 증거, 거래일, 기간 검증 및
제공처 대체 통제를 재사용한다. 활성화에는 승인된 실제 포트
(범위 권한, 일정, 사용 계약, 용량·호출 한도, 대상 목록)가 필요하다.
NH는 기존 전용 경로와 입증된 만료 정책을 별도로 요구한다. 연결된
트랜잭션에는 삭제 권한을 전달하지 않는다. 실제 제공처 호출·D1,
Cron 변경, 원문 삭제, 새 설정·권한, 실제 배포는 수행하지 않았다.

시험: `node --test tests/daily-collection-service-v1.test.cjs tests/market-collection-host-v1.test.cjs offline/daily-retention/*.test.cjs`.
실제 기존 Node 진입점과 비공개 로컬 SQLite를 쓰고, 제공처 및 예약은 모의한다.
