# 기존 격리 캘린더 연결 — 통합 재개 실행

상태: 실행 코드·합성 검증 완료, **소유자 환경 실제 재개는 미실행**. 반복적인 읽기 전용 점검을 사전점검/재개/확인/복구 한 절차로 통합했다. 운영 배포 또는 BLS 증분 갱신 완료가 아니다.

## 기존 근거 재사용
사용자가 제공한 실제 점검에서 활성4d4f3cd7-02b5-427a-80aa-35217a5ce2cb, 대기5687c074-e99d-4083-8473-29d1edea9915, 기존 비공개 체크포인트1개 및 코드 바이트 일치를 확인했다. 기존 작업은 CANDIDATE_UPLOADED에서 중단됐다. 내부 키와 후보를 재생성하지 않는다. Google 공식 BLS 구독의12월14건 조회/기존 핵심4건 시각 일치는 별도의 실제 읽기 근거다.

## 기존 실행 구조에서 보완한 문제
- 기존 calendar_connection_activate.py는 이미 내부 키/대기 버전이 있는 상태의 재개를 지원하지 않는다. 새 calendar_connection_resume.py가 기존 체크포인트만 재사용한다.
- 원격 확인 후 로컬 계획 저장이 실패해도 실패로 추적하고 원격/로컬을 함께 복구하도록 로컬 커밋을 검증 트랜잭션 안으로 넣었다.
- 응답이 불확실한 키 설정을 쓰기0건으로 보고하지 않는다. 최종 복구 기록 저장 실패와 로그아웃 실패도 PARTIAL로 구분한다.
- 유효 세션을 받았지만 소유자 조건에 실패한 경우도 임시 세션을 로그아웃한다.
- 로컬 대상은 변경 파일명만 확인하지 않고 공개 StagingBridge/CalendarIdentityBridge 코드와 대조한다. 그 외 GAS모듈/인증manifest 변경은 거부한다.

## 한 실행에 포함된 흐름
1. 고정 활성/대기 버전, 기존 비공개 계획·후보 바이트, 바인딩 변경 범위, 실제 격리 appVersion,1시간정책 재확인.
2. 기존 clasp 인증으로 격리 GAS 현재 HEAD와 활성 불변 버전을 읽어 기존 원본과 대조. 다른 변경이면 쓰기 전 중단.
3. 기존 MY INVEST 소유자 로그인. 새 사용자/새 인증 프로젝트를 만들지 않는다.
4. 검증된 기존 target2모듈을 같은 격리 GAS에 반영하고 불변 버전을 생성·대조한 뒤 기존 개발 deployment 갱신.
5. 기존 체크포인트의 bridge/user 키로 개발 캘린더 identity를 설정. 기존 값과 충돌하면 거부하며 회전·덮어쓰지 않는다. 개발 Properties 최대3개가 설정될 수 있다.
6. 업로드된 기존 후보5687...를 활성화. 새 Worker 버전 업로드, 새 키/네임스페이스 생성은 없다.
7. 실제 개발 relay 메타데이터와 소유자 googleCalendarStatus로 end-to-end 연결 검사. 기존 기능 메타데이터/설정 보존 확인.
8. 원격 검증 후 로컬 bundle/fresh-plan을 백업하면서 갱신하고 임시 소유자 세션 로그아웃.

실패 시 이번 실행 소유의 Worker/GAS 변경만 복구한다. 다른 작업자의 버전/소스가 감지되면 강제 롤백을 하지 않고 OWNER_REVIEW_REQUIRED_NO_BLIND_ROLLBACK을 반환한다. 설정한 개발 identity 키는 비공개로 보존하며 자동 삭제하지 않는다. 성공/실패와 관계없이 임시 세션 정리를 확인한다. 같은 실행을 무조건 반복하지 말고 결과 코드와 복구 상태를 기준으로 처리한다.

## 권한과 실제 시험의 경계
--apply는 읽기 전용 명령이 아니다. 기존 승인된 격리 개발 GAS/identity Properties/Worker 활성화를 재개한다. 운영 main/release/pages, 운영 GAS/Worker/Sheets/Properties, 계좌·주문·뉴스예약·공유권한은 바꾸지 않는다. 대시보드 ID/암호와 기존 Cloudflare Account ID/token은 Cloud Shell getpass로만 입력하고 로그·소스·환경 변수에 저장하지 않는다. 기존 clasp 로그인은 그대로 사용하며 별도 Google Cloud/OAuth 권한을 추가하지 않는다.

Google Calendar 읽기 전용 동의가 아직 없으면 런타임 확인 후 nextGate=GOOGLE_READ_ONLY_USER_CONSENT를 반환한다. Google 사용자 동의를 자동 대신하거나 실계정 완료로 위장하지 않는다. BLS 증분 모듈 실제 배포·원본UID/version 수신·변경/취소 전파·갱신지연 실측은 이 기반 연결 다음 별도 검증해야 한다. frozen5687후보를 최신 BLS 모듈이 포함된 빌드로 표현하지 않는다.

## 테스트
- 전체 Node: node --test --test-concurrency=4 tests/*.test.cjs tests/*.test.js tests/*.test.mjs — 1437 PASS,0 FAIL.
- 전체 Python: python -m unittest discover -s tests -p 'test_*.py' — 561 PASS,0 FAIL. 최종 진단 필드 추가 후 통합 흐름8건 재확인.
- tests/test_calendar_connection_resume.py — 8 PASS. 한 시험 안에서 GAS push/version/deploy, identity설정, Worker활성화, 공개 readback, 소유자 status, 로컬 계획 커밋 등8개 실패 지점을 주입했다. 동시 제3자 버전은 롤백하지 않는다.
- 기존 Google/BLS 증분·OAuth·소유자 권한 및 브라우저 회귀 근거는 bls-google-subscription-validation-2026-11-30.md 참조. 해당 결과를 새 실제 서비스 시험 성공으로 계산하지 않는다.
- 현재 Codex 환경에는 관리 인증과 기존 소유자 디렉터리가 없어 실제 --apply를 실행하지 않았다. Cloud Shell에서 한 번 실행해야 한다. 비밀번호/토큰을 채팅에 요구하지 않는다.

실행 전 source HEAD를 고정한 새 임시 체크아웃을 쓰고, 기존 소유자 디렉터리 /home/kocoro97/myinvest-v2-fresh-private-r2를 --environment로 지정한다. 기본 모드는 전체 읽기 전용 사전점검이며 --apply가 통합 재개다. 결과 JSON에는 후보/이전 Worker, 생성한 GAS버전, 대상 소스 리비전, 복구·로그아웃 상태, 실제 BLS/Google동의 미실행을 구분한다.
