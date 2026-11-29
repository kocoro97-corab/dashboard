# MY INVEST V2 — NH 조회 전용 실검증 준비 (2026-11-29)

**오프라인 준비 시험 PASS. 실제 환경 사전 점검·인증·NH 조회는 NOT_RUN.**

기준 로컬 소스: `48da0b2b32bce7ccd6649925808539d83f3c13d0`.

## 발견 결함 및 수정

`tools/nh_v2_live_check.py`의 `verify_account_inquiry`는 잔고 응답 검증이 끝나면 먼저 status를 PASS로 설정했다. 그 뒤 선택적 브라우저 표시가 예외를 발생시키면 except가 오류 코드만 기록해, 전체 상태 PASS와 CLI 종료 코드 0이 남을 수 있었다.

추가 시험에서 이를 재현했다. 예외 처리에 `report['status']='FAIL'`을 추가해 표시 실패를 전체 실패·종료 코드 2로 보고하도록 수정했다. 기존 오류 문구 비노출·로그아웃·로컬 토큰 제거는 유지했다. 실제 NH/GAS/인증/계좌 저장 로직을 수정하지 않았다.

기존 비공개 표시 검사의 너비를 1440·344px에서 **1440·690·344px**로 확장했다. 수신한 계좌 응답 한 건을 메모리에서만 재사용하며 추가 NH 조회·파일·화면 캡처·터널을 만들지 않는다.

추가 파일: `tests/test_account_inquiry_readiness.py`와 이 검증 문서.

## 시험 결과

| 항목 | 결과 |
|---|---|
| 기존 조회 전용 시험 | 4 PASS |
| 기존 격리 환경·진단 모의 회귀 | 31 PASS |
| 기존 실행 모드·경계 모의 회귀 | 25 PASS |
| 신규 준비·실패 시험 | 11 PASS |
| Python 합계 | 71 PASS / 0 FAIL |
| 기존 비공개 표시 어댑터 브라우저 | 합성 응답, 1440·690·344px PASS |
| 실제 Fold6·실계정 표시 | NOT_RUN |

신규 11개 unittest 메서드에서 다음을 확인한다. 여러 입력은 subTest로 검사하며 이를 별도 전체 시험 건수로 부풀리지 않았다.

- login·nhAccounts·logout 각각의 통신 실패: 자동 재시도 없음, 토큰 제거.
- 비밀번호 변경 요구: 계좌 요청 전 중단·발급 세션 로그아웃.
- 누락·빈·잘못된 계좌 응답, 음수·불리언·문자·비유한 수량 차단.
- 검증된 빈 보유 목록과 누락된 국내·해외 시장 응답 구분.
- 표시 성공·실패에서 수신 자료 불변, 한 번의 논리 조회, 로그아웃 유지.
- 스냅샷 승인·복구·추가 시세 등의 충돌 옵션: 사전 점검·입력 전에 차단.
- 비대화형 터미널: 자격증명 입력·계좌 조회 없음.
- CLI의 조회 전용 경로 분기 및 표시 실패의 실패 종료 코드.
- HTTP opener를 모의 대체하여 개별 timeout=120초 설정, 한 번의 호출 및 오류 문자열 비노출 확인.

시험의 `nhAccounts` 1회는 **논리 작업 한 번**이다. 실제 서버가 국내·해외·여러 계좌를 조회하면서 수행하는 내부 NH HTTP 호출 수가 한 번이라는 뜻이 아니다. 이번 실제 NH HTTP 호출은 0건이다.

## 현재 준비 경계

1. 실제 실행 전 기존 소유자 전용 격리 환경의 소스·배포·Sheet 지문이 일치해야 한다. 도구의 preflight는 이를 확인하도록 되어 있으나 이번에는 모의 객체로만 시험했다.
2. 실제 실행에는 별도 허용이 필요하다. 이번 작업에서 소유자 환경·인증정보·실계좌를 열거나 요청하지 않았다.
3. 조회 전용 경로의 허용 작업은 login → nhAccounts → logout이다. 스냅샷 캡처·복구·보유 저장·별도 시세·주문 경로로 대체하지 않는다.
4. `WebApp`의 개별 HTTP 요청 timeout은 120초이며 자동 재시도는 없다. 실제 네트워크·리다이렉트·전체 단계의 총 소요시간 상한은 미검증이다.
5. 오류 보고서는 숫자·계좌키·종목명·토큰·비밀번호·원문 예외를 포함하지 않는다. 이번에는 합성 canary로 검사했으며 실제 정보로 로그를 시험하지 않았다.
6. 화면 실패는 이제 전체 FAIL이다. 개별 너비 중 어느 단계까지 완료됐는지는 기존 도구의 기기별 상태만으로 확정하지 않는다.

잔고 스키마·계좌키 형태·수량·통화 형식 통과를 실제 상장 종목 식별, 가격·환율 정확성, 관측시각 신선도, 시장 상태 또는 투자 신호 검증으로 확대하지 않는다.

## 실행 명령 및 원자료

모든 CLI preflight·자격증명·NH 응답은 시험에서 대체했다. 실제 검사 도구를 실환경 옵션으로 실행하지 않았다.

```sh
python -m unittest discover -s tests -p 'test_account_inquiry_only.py'
python -m unittest discover -s tests -p 'test_account_inquiry_readiness.py'
python -m unittest discover -s tests -p 'test_nh_v2_fresh.py'
python -m unittest discover -s tests -p 'test_nh_v2_final.py'
python -m py_compile tools/nh_v2_live_check.py tests/test_account_inquiry_readiness.py
```

브라우저는 기존 `tools/offline_browser_review.py --worker browser_account_inquiry`로 실행했고, 외부 프록시·DNS 차단을 적용했다. Chromium 151.0.7922.34 / Playwright 1.56.0 / Python 3.12.14. 호스트의 로컬 HTTP 모의 서버 실행만 허용했다.

증거 폴더: `/workspace/myinvest-final-validation-20261128/nh-inquiry-readiness/`. 최초 결함 재현은 `readiness-tests.log`, 수정 후 회귀는 `final-test_*.log`, 브라우저는 `browser-display-final.log`, 집계는 `verification.json`, 무결성 목록은 `SHA256SUMS.txt`다. 시험에서 사용한 create/deploy/capture/restore 이름은 합성 객체 호출이며 실제 프로젝트·배포·저장 호출이 아니다.

관련 진단 도구만 수정했으므로 해당 71개 Python·기존 브라우저 경로를 재검증했다. 전체 Node·Python·900초·DB 복구 시험을 불필요하게 반복하지 않았다.

## 보호 및 남은 상태

실제 API·NH 인증·계좌·시세·주문 호출 0건, 실제 계좌 저장 0건, 원격 push·PR·병합·게시 0건. 운영 main/release-pages·GAS·Worker·Sheets·Properties·키 변경 0건. 기존 프런트엔드와 배포·운영 보호 파일은 그대로다.

실제 소유자 격리 환경의 적합성, 실제 로그인·로그아웃·조회 결과, 실기기, GitHub CI와 게시 여부는 검증하지 않았다. 따라서 전체 실환경 판정은 PARTIAL이며 실검증 실행 승인이 완료됐다고 표현하지 않는다. 기존 실제 API 호출·원격 게시 금지 지시를 유지한다.
