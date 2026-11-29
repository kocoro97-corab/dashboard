# MY INVEST V2 | 원격 실행 이력 및 향후 게시 중단·복구 체크리스트

2026-11-27 읽기 전용 GitHub 확인. 아래는 과거 실행의 관측 결과이며, E단계 원격 실행 승인이 아니다. 푸시·PR·워크플로 실행·게시·복구 실행·NH/외부 제공처 호출·설정 변경은 하지 않았다.

## 원격 증거: 실행 상태와 실제 변경을 분리

| 확인 대상 | 관측 결과 | 게시 통제에 반영 |
| --- | --- | --- |
| 개발 캘린더 [예약 실행](https://github.com/kocoro97-corab/dashboard-v2-dev/actions/runs/45923518290/job/140259491687), 11월 27일 10:36 KST 시작 | [워크플로](https://github.com/kocoro97-corab/dashboard-v2-dev/blob/26a461a63c7af864b32aba0a7c7198bacef44088/.github/workflows/calendar-data-refresh.yml)는 매일 09:17·21:17 KST를 선언하지만 이날 실제 시작은 늦었음. BLS HTTP 403으로 원본 유지, BEA·BOK·실적·정책 성공. 집계는 실패였어도 게시·Pages 요청 단계 성공. 기존 f89dfd3에서 [d9ddab9](https://github.com/kocoro97-corab/dashboard-v2-dev/commit/d9ddab96d3175fbae8dd4a5713a2d869c5ee84e5)로 바뀌었고 동일 커밋의 [Pages 빌드](https://github.com/kocoro97-corab/dashboard-v2-dev/actions/runs/45923548947)는 성공. 런 요약상 NH·계좌·주문 호출 0. | 예약 시간만 보고 충돌이 없다고 판단하지 않는다. 전체 실패여도 이미 원격 쓰기가 일어났는지 단계·커밋·Pages 상태를 확인한다. |
| 공개 종목 참조 [수동 실행](https://github.com/kocoro97-corab/dashboard-v2-dev/actions/runs/44228215673/job/134546542032), 11월 18일 | ARK 조회 HTTP 403. 매니페스트 갱신, 저장·푸시, Pages 요청은 건너뜀. [현행 워크플로](https://github.com/kocoro97-corab/dashboard-v2-dev/blob/26a461a63c7af864b32aba0a7c7198bacef44088/.github/workflows/refresh-public-reference.yml)는 성공 시 dev-pages 변경 가능. | 참조 갱신도 잠재적 경쟁 작업이다. 과거 실패는 현재 실행 불능 또는 영구 무변경을 뜻하지 않는다. |
| 개발 게시 26a461a, 11월 27일 | [Pages](https://github.com/kocoro97-corab/dashboard-v2-dev/actions/runs/45957627822)와 [공개 HTTP 검사](https://github.com/kocoro97-corab/dashboard-v2-dev/actions/runs/45957628205)는 성공. 동일 SHA의 [분석 스모크](https://github.com/kocoro97-corab/dashboard-v2-dev/actions/runs/45957628292/job/140367688334)는 동일 오리진/버전 JS URL 테스트에서 실패(기대 15, 실제 0). 이후 통합 검사 생략. | 사이트가 떠도 분석 검증은 통과한 것이 아니다. 게시 전 이 실패를 후보에서 별도로 재현·판정한다. |
| 소스 PR #18 [실행](https://github.com/kocoro97-corab/dashboard/actions/runs/45778191238), 뉴스 PR #17 [실행](https://github.com/kocoro97-corab/dashboard/actions/runs/45957000652) | #18 head 34cc071, base 374a219, 실제 checkout dd20335482c2a224c27da17d2f5d634fedc38845. #17 head 9d1aab8, base 1c9aa4f, 실제 checkout f049672d2788ff39d65f5c75fae5450553624b74. 두 regression 성공, nh-staging-live 건너뜀. | 이전 후보 증거다. 현 통합 후보나 향후 병합의 자동 NH 차단을 증명하지 않는다. |

아직 미확인: 저장소/환경의 실제 변수·승인 규칙·비밀값, 예정된 워크플로의 향후 실행 여부, GitHub 밖 예약 작업, 최종 후보의 원격 CI와 게시본. 원격 main·개발 소스에 조건부 NH 격리 조회·저장 쓰기 경로가 남아 있으므로, 현재는 원격 쓰기 전 단계에서 중단한다.

## 향후에만 적용하는 중단·복구 규칙

1. **권한과 대상을 고정.** 별도 승인, 소스 SHA, 현재 원격 dev-pages SHA, 마지막 검증된 게시본의 매니페스트와 복구본을 먼저 확보한다. 하나라도 불확실하면 실행하지 않는다. 원격 PR에서는 head·base뿐 아니라 실제 checkout SHA와 job별 결과를 확인하고, NH 경로가 실행 불가한지 사전에 확인한다. 이전 PR의 skip은 대체하지 못한다.
2. **쓰기 직전에 재확인.** 예약 캘린더·수동 참조 갱신과 기존 게시 작업의 실행/대기 상태, 원격 SHA를 다시 확인한다. SHA가 바뀌었거나 동시 작업이 확인되면 중단한다. 승인된 기준 SHA에서 단일 커밋을 올리는 조건만 허용하고, 자동 강제 갱신·재시도·기준 변경은 금지한다.
3. **중단이나 응답 유실을 실패 확정으로 보지 않는다.** 원격 SHA, 해당 빌드, 공개 파일의 해시를 서로 대조한다. 원격 SHA만 바뀌고 사이트가 구 버전이면 *게시 미확인*으로 두고 재푸시하지 않는다. 일부 파일만 바뀌었거나 관리 목록 외 변경, 분석 스모크 실패, Pages 불일치가 있으면 완료 처리하지 않는다.
4. **복구 전 경쟁 변경을 보존.** 현재 원격이 실패한 게시 후보와 정확히 일치하고 추가 갱신이 없음을 확인한다. 승인된 복구본을 다시 검증하고, 별도 승인 후 현재 기준의 새 복구 커밋 방식만 계획한다. 다른 자동화가 이미 바꿨거나 대상 파일/매니페스트가 불명확하면 자동 복구하지 않고 차이를 검토한다.
5. **완료 증거를 남김.** 이벤트, 시작·종료, head/base/실제 checkout, 원래·게시·복구 SHA, 매니페스트 해시, job별 상태와 공개 파일 검사 결과를 함께 기록한다. 하나라도 최신 후보와 연결되지 않으면 *미검증*이다.
