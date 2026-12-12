# 개발 중계 화면 배치 서버 저장 허용 배포 기록 (2026-12-13)

- 승인: 사용자 결정 카드 "화면 게시 + 서버 저장 배포"(메뉴별 화면 재설계 스레드, 12/13 08:19 KST).
- 소스: `claude/relay-user-layout-20261213` 4f91bcb(1cb4ec8 위, active-worker 6줄).
  - 계좌 읽기 허용에 userLayoutRead·userLayoutState, 쓰기 허용에 userLayoutSave.
  - userLayoutSave 본문: layout 객체(JSON 16,000자 이하), expectedRevision, confirmReplace만.
  - appVersion에 developmentUserLayout 표시.
- 배포 전: 라이브 36674429, ETag b1c7ab5a 일치. 시험 dev-relay-* 50건 중 49건 통과, 1건 실패(`dev-relay-krx-history` 과거 채우기 날짜 의존 시험). 같은 실패가 부모 1cb4ec8에서도 나서 이번 변경과 무관.
- 결과: 새 버전 **89b17c3d**(100%), ETag `91d09aef…`, 바인딩 21개·cron 그대로. 롤백 대상 **36674429**.
- 참고: 중계의 safeCode에 LAYOUT_* 코드가 없어 GAS 쪽 LAYOUT_CONFLICT 등은 화면에 GAS_REJECTED로 전달됩니다.
