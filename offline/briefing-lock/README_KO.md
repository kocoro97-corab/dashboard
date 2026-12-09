# MY INVEST V2 — 수시 브리핑 배타적 쓰기 후보

기준: 07f82f8303e819c9f007a93ff5e7c42f921db6af의 tests/briefing-integrated/{extra-save-execution,briefing-multi-contract}.cjs 원본을 그대로 포함. 신규 sheets-writer-lock.cjs는 해당 저장 실행기의 host 포트 후보. 실제 저장소/권한/예약/배포에는 변경 없음.

## 설계
기존 Sheets API batchUpdate의 원자적 일괄 처리와 addNamedRange의 고유 ID 제약을 활용한다. 동일 spreadsheet 안에서 ArchiveExtra E1을 가리키는 고정 잠금 ID 및 실행마다 고유한 소유권 ID를 한 batch로 생성. 고정 ID 충돌 시 동시 취득 차단을 기대한다. PENDING(21열), VERIFIED(E열만), 해제는 고정 및 소유권 marker updateNamedRange를 각각 같은 batch에 포함한다. 오래된 소유권 ID가 없으면 batch 전체 실패해야 한다. 기존 정기 Archive는 변경하지 않는다. 모든 수시 쓰기 경로가 동일 계약을 사용한다는 전제가 필수다. 브라우저 또는 읽기 전용 서비스 계정에 쓰기 권한을 부여하지 않는다. 모듈은 네트워크 구현이나 계정/토큰을 포함하지 않는다.

## 실패 안전성
잠금 획득 전 접근 검사. 대상 탭/행/원문 검증, 쓰기 직전 재검사. 기존 저장 실행기의 PENDING → readback → VERIFIED → 최종 readback 및 중복 run 보존 정책 유지. 외부 PENDING 임의 확정 금지. 불명확한 결과/권한 상실/부분 처리/실패 시 자동 해제·재시도·강제 만료 금지. 잠금이 남을 수 있으며, 실행 종료 및 늦은 요청 처리 여부/실제 행과 ID를 읽기 전용 대조한 후 별도 승인 복구 필요. 테스트는 원자적 batch 및 존재하지 않는 namedRange ID 갱신/삭제 거부를 모델링한 합성 API로 수행. 실제 API에서 두 실행 경합, missing-ID update 실패 및 전체 롤백, stale release, timeout-after-commit 및 metadata readback을 입증하기 전 활성화 금지. 공식 문서가 모든 동시성·취소 동작을 보장한다고 해석하지 않는다. 사람이 직접 수정하거나 계약을 우회하는 writer에 대한 범용 잠금이 아니다.

## 실행환경 연결
현재 Google Sheets 커넥터에 raw batchUpdate 요청 인터페이스가 있음. 실제 예약 실행환경에 동일 쓰기/메타데이터 조회/계산 인터페이스가 제공되는지 확인 필요. 연구 완료 증빙을 attestation할 실제 예약 조회 port 및 단일 승인 수시 writer 구성은 별도 검증. 현재 ArchiveExtra 미생성. 기존 보관함을 수정하지 말고 승인된 검증 환경에서만 실제 API 동작 검증할 것. 신규 키·권한·인프라·비용 금지.

공식 계약: https://developers.google.com/workspace/sheets/api/guides/batch ; https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/request#AddNamedRangeRequest

## 시험
node --test sheets-writer-lock.test.cjs : 12/12 PASS. 실제 저장 실행기와 연결한 모의 시험 포함. 테스트 원문은 합성, 실제 사용자 원문/인증정보 없음. 실제 Sheets 호출/원격 CI/배포 NOT_RUN. 기존 07f82f8 원격 CI 승인 범위는 변경하지 않음. 별도 후보 검토 및 실환경 검증 후 통합할 것.

## 이 통합 후보의 적용 범위

0fe8a75의 기존 실행기와 자료 계약을 그대로 가져와 사용하며 복제하지 않는다.
저장소 루트에서 `node --test tests/briefing-exclusive-offline.test.cjs`로 통합 모의시험을 실행한다.
`offline/briefing-lock`은 시험에서만 가져오며 Worker, GAS, 예약작업 및 브라우저 경로는 연결하지 않았다. 기본 비활성 상태다.

실제 활성화 전 검토사항: 기존 저장 실행기는 잠금 해제 요청 또는 메타데이터
재조회가 불명확하면 이미 VERIFIED 쓰기가 확인된 경우에도
ARCHIVE_SAVE_FAIL(outcomeUnknown=false)을 반환할 수 있다. 저장 성공과 잠금의
미확정 상태를 별도로 판정하고, 안전한 읽기 전용 대조 후에만 복구해야 한다.
에러 응답만 근거로 자동 재실행 또는 기존 보관함 변경을 하지 않는다.
