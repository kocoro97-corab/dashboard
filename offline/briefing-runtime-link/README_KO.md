# 수시 브리핑 저장 결과·잠금 결과 분리 (오프라인)
기존 `createExtraSaver`와 Sheets 배타적 writer는 복제하거나 수정하지 않는다.
검증 전용 링크는 기본 비활성이며 `reviewEnabled:true`와 **기존 인증된 호스트의**
run attestation, ACL, index, row, named-range metadata/batch callbacks가 있을 때만 연결한다.
새 인증 및 탭 생성 코드는 없다. 이 체크아웃에 실제 예약 환경에서 호출할 수 있는
인증된 write와 research-attestation 조합은 확인되지 않았다. 실제 API 계약, 권한,
탭 존재, 경합·롤백, 늦은 응답 및 직접 수정 가능성은 별도 검증 대상이다.

최종 원문 재조회 검증 후에도 marker 해제가 불명확하면 `archive=VERIFIED_READBACK`,
`lock=RECONCILIATION_REQUIRED`를 동시에 반환한다. 쓰기 이후 저장/조회가 입증되지
않은 경우는 저장 상태도 별도로 대조해야 한다. 재시도·해제·원문 출력은 자동으로
수행하지 않는다. 개인정보·토큰·원문·오류 본문·실행 ID·해시는 결과에 포함하지 않는다.
실제 저장소 쓰기 또는 활성화에는 별도 승인과 실환경 검증이 필요하다.
