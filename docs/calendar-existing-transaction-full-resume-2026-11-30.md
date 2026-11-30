# 기존 격리 캘린더 연결 — 전체 재개 실행

상태: **개발·전체 합성 검증 완료 / 소유자 환경 실제 적용 대기**. 운영 배포 완료나 BLS 증분 자동 갱신 완료가 아니다. 중간 읽기 전용 점검을 사전점검/적용/연결 확인/복구 한 절차로 통합했다. 초기 독립 실행기 c8738ab는 뉴스 의존성 보완 전 버전이므로 실행 대상으로 사용하지 않는다.

## 확인된 기존 상태
사용자 실환경 결과: 활성 Worker4d4f3cd7-02b5-427a-80aa-35217a5ce2cb, 대기5687c074-e99d-4083-8473-29d1edea9915, 기존 private checkpoint1개, 업로드 코드=비공개 후보 바이트 일치. 로컬 계획은 CalendarIdentityBridge/StagingBridge만 변경하고 인증manifest는 같다. 단계 CANDIDATE_UPLOADED에서 중단됐다. 기존 내부 키와 캘린더 후보를 재사용한다.

Google 공식 BLS 구독12월14건 실제 조회, 기존 핵심4건 시각 일치는 별도 근거다. 실제 서버 증분 API 및 Google 계정 동의는 아직 검증하지 않았다.

## 전체 흐름 시험에서 보완한 결함
- 기존 활성화 도구는 이미 내부 키/대기 버전이 있는 상태를 재개할 수 없다. 새 calendar_connection_resume.py가 기존 작업만 재개한다.
- GAS 리비전/해시 변경 시 기존 뉴스 원문 조회기의 고정 metadata가 불일치하여 원문이 차단될 수 있다. calendar_news_pin.py가 **조회기 코드·키·저장소·보관함·예약을 유지**하고 MYINVEST_EXPECTED_METADATA만 갱신한다. 미수정 상태를 모의 재현하여 성공으로 판정하지 않는 회귀를 추가했다.
- 중계기 기능을 직접 GAS 응답과 비교하면 정상 중계 기능도 사라진 것으로 오인한다. 전후 비교는 실제 relay 응답끼리 수행한다.
- 원격 확인 후 로컬 계획 커밋 실패까지 트랜잭션에 넣어 원격/로컬을 함께 복구한다.
- 응답 불확실한 설정 쓰기는0건으로 단정하지 않는다. 최종 기록 저장 실패, 로그아웃 실패, 로그아웃 후 접근 검증 실패는 PARTIAL이다.
- 유효 토큰을 받은 소유자 조건 실패도 로그아웃한다. 다른 작업자의 버전/설정을 강제로 복구하지 않는다.
- 설정/코드 전파 지연은 제한된 재시도로 같은 실행에서 처리한다. 실패 후 남은 이번 작업 소유 뉴스 metadata 후보는 private record로 확인하고 재사용한다.
- HTTP 상태/숫자 provider code/실패 단계는 출력하고 공급자 원문·비밀값은 출력하지 않는다.

## 한 번의 실행 순서
1. 고정 source HEAD 및 기존 합성 CI 정책 SHA를 확인하고 같은 소스 push CI 성공을 기다린다. CI실패/조회불가/대기시간 초과면 인증 입력·서버 변경 전에 중단한다.
2. 현재 활성/대기 Worker, 비공개 계획/코드, 변경 범위, 실제 격리 appVersion,1시간정책을 재확인한다. clasp 기존 인증으로 GAS HEAD/활성 버전이 기존 원본과 같은지 확인한다.
3. 뉴스 조회기의 기존 버전·모듈 바이트·키 이름/타입·로그 비활성화·고정 메타데이터 의존성을 확인한다. 다른 작업자의 대기 버전은 사용하지 않는다.
4. 기존 MY INVEST 소유자로 뉴스 조회기를 통해 임시 로그인하고,11/27 원문16526바이트 SHA256 688fb86de4e2d2f03c90703b69164c820d7e9c2147247cfc372dde5b35a2fff3을 확인한다. 원문은 메모리에서만 해시한다.
5. 뉴스 조회기의 **metadata-only 버전**을 준비한다. 원본 모듈 바이트와 다른 모든 bindings를 상속하며 기존 서비스 계정 키를 읽거나 재발급하지 않는다. 아직 활성화하지 않는다.
6. 검증된 기존 GAS target2모듈을 같은 격리 프로젝트에 반영하고 불변 버전/업로드 소스를 대조한 뒤 기존 개발 deployment를 갱신한다.
7. 기존 checkpoint bridge/user 키로 개발 identity를 설정한다. 기존 값과 충돌하면 거부하고 덮어쓰지 않는다. 동일 키가 이미 설정됐으면 쓰기 없이 검증한다.
8. 기존 캘린더 후보와 뉴스 metadata 버전을 활성화한다. 임의 신규 Worker/네임스페이스를 만들지 않는다.
9. 실제 relay 기능 보존, 소유자 googleCalendarStatus,11/27 원문 해시 및 익명 접근 차단을 확인한다.
10. 원격 확인 후 로컬 bundle/fresh-plan을 백업·갱신하고 임시 세션을 로그아웃한다. 로그아웃된 토큰의 원문 접근 차단도 확인한다.

실패하면 이번 실행 소유 Worker/GAS/뉴스 연결만 복구한다. 제3자 변경이면 OWNER_REVIEW_REQUIRED_NO_BLIND_ROLLBACK과 이유를 반환한다. 구성한 개발 identity 키는 비공개로 유지하고 자동 삭제하지 않는다. 원문 파일은 생성·재작성·업로드하지 않는다. 현재 뉴스 코드가 승인된 공개 모듈/기존 특정 해시와 다르면 덮어쓰지 않고 중단한다.

## 실제 변경 범위와 제한
--apply는 기존 승인된 **개발 환경**의 실제 재개다. 격리 GAS2모듈 및 identity 설정 최대3개, 기존 primary Worker 후보 활성화, 개발 뉴스 조회기의 고정 metadata 갱신용 버전1개와 활성화를 수행할 수 있다. primary 새 버전·새 내부 키·새 Google 서비스 계정 키·새 프로젝트·새namespace·새 OAuth scope는 만들지 않는다. 뉴스 metadata 후보가 이미 이번 실행의 검증된 기록에 있으면 새로 올리지 않는다.

운영 main/release/pages/GAS/Worker/Sheets/Properties, 계좌·주문, 뉴스 예약, 보관함·공유 권한은 변경하지 않는다. 관리 인증은 Cloud Shell getpass로만 입력한다. 대시보드 로그인은 기존 인증을 사용하며 다른 계정으로 재시도하지 않는다. 계좌·주문 API는 실행기 경계에서 거부한다.

Google 동의가 없으면 기반 런타임 검증 후 nextGate=GOOGLE_READ_ONLY_USER_CONSENT가 된다. 본인의 실제 Google 동의를 대신하지 않는다. frozen5687후보는 기존 Google 기본 연결용이며 최신 BLS 증분 모듈의 실배포로 표현하지 않는다. BLS 원본UID/version 수신, 변경·취소 전파, 갱신지연, 공개 자료 반영과 정기 실행 검증은 그 뒤에 남는다. BLS GitHub 수집 위치를 변경하지 않는다.

## 검증과 증거
- 전체 Node: node --test --test-concurrency=4 tests/*.test.cjs tests/*.test.js tests/*.test.mjs —1437 PASS,0 FAIL.
- 전체 Python: python -m unittest discover -s tests -p 'test_*.py' —579 PASS,0 FAIL.
- 최종 연결/기존 활성화/CI 게이트 관련21건 및 뉴스 pin13건 PASS(전체 시험과 중복이며 합산하지 않음).
- 통합 흐름에는 GAS push/version/deploy, identity설정, Worker활성화, 기존 기능 변경, 뉴스 단계/활성화/원문해시, 소유자 status, 로컬 커밋 실패 등 실패 지점을 주입했다.
- 코드와 키를 그대로 둔 metadata 갱신, 원문 공백도 정규화하지 않는 해시 검사, 익명/로그아웃 거부, 다른 후보 재사용 거부, 기존 작업 후보 재사용을 검증했다.
- 자격증명 없는 실제 GitHub CI 조회를 기존 성공 소스 c8738ab에서 검증 PASS. Actions실행·배포는 하지 않았다.
- 기존 OAuth1440/690/344px 모의 브라우저와 BLS실제14건 읽기 근거는 bls-google-subscription-validation-2026-11-30.md 참조. 이 결과를 새 실제 적용 PASS로 계산하지 않는다.

현재 Codex 환경에는 관리 인증과 소유자 디렉터리가 없어 실제 --apply는 NOT_RUN이다. 고정 SHA 새 임시 체크아웃에서 --environment /home/kocoro97/myinvest-v2-fresh-private-r2 --apply로 한 번 실행한다. 결과 JSON만 공유하며 비밀번호·토큰·원문·private checkpoint는 공유하지 않는다. 실행 결과를 기준으로 실제 연동/실패/복구/미검증을 구분한다.
