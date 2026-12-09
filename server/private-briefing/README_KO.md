# 수시 브리핑 저장 서비스 후보

서버 진입점: `scheduled-extra-briefing-v1.cjs`의
`createScheduledExtraBriefingService(...)( {taskId,runId,date,kind} )`.
기본 꺼짐. 기존 비공개 예약 실행호스트만 다음 포트를 공급해야 한다.

- 실제 실행 결과 및 조사 증거를 확인하는 `readAuthorizedRun`
- ArchiveExtra의 정확한 대상/ACL을 확인하는 `verifyArchiveAccess`
- 기존 Sheets 원본 문자열 기반 `readIndex`, `readRow`
- 기존 인증 아래 Sheets의 `readNamedRanges`, 원자적 `batchUpdate`

이 체크아웃에서 위 인증·쓰기·실행 증거가 함께 연결된 예약 호스트는 확인하지
못했다. 따라서 기존 예약이나 Worker에서는 호출하지 않으며 실제 쓰기는
미검증이다. 보고에는 실행 ID, 원문, 인증값과 외부 예외 내용을 내보내지
않는다. 저장과 잠금 해제는 별도 증거이며 불명확한 경우 자동으로 다시
실행하거나 해제하지 않는다.

기존 비공개 V2 읽기(Worker 소유자 세션 + 기존 읽기 전용 서비스 계정)는
그대로 둔다. `ArchiveExtra`와 정규 `Archive`의 기존 형태, VERIFIED
필터, UTF-8/SHA-256 확인, 기능 플래그를 변경하지 않는다. 쓰기에 기존
읽기 전용 토큰을 재사용하지 않으며 신규 토큰·권한·라우트·탭은 추가하지 않는다.
실제 Sheets 경합/rollback, 늦은 응답, 기존 쓰기 호스트/권한 및 예약 연결을
별도로 입증하기 전 활성화하지 않는다.
