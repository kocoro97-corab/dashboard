# MY INVEST V2 — 비공개 원문 뷰어 장시간·오류 검증 (2026-11-29)

## 판정

**로컬 합성 장시간 시험 PASS. 실서비스 종합 완료는 PARTIAL.** 실제 API·원격 CI·게시·실기기 검증은 수행하지 않았다.

## 소스와 변경

- 측정 대상 커밋: `0c3694a03f49f530257223a3455e425297178a58` (`verify/candidate-63ceb34`).
- 앱 실행 코드는 앞선 통합 커밋 `6cf64827db98b338d5a0b98adf69286e14922cdd`와 동일하다.
- `tests/browser_private_original.py`: 기존 합성 Harness 재사용을 위해 직접 실행 가드를 추가했다.
- `tests/browser_private_original_soak.py`: 실제 경과시간·자원·지연 응답 시험을 추가했다.
- `tests/browser_private_original_faults.py`: 실패·경쟁 상태 8건의 브라우저 검증을 추가했다.
- `tools/offline_browser_review.py`: 별도 `private-reader-soak`, `private-reader-faults` 시험 선택지만 추가했다. 기본 CI에 15분 시험을 임의 추가하지 않았다.
- 앱 JS·HTML·GAS·Worker·게시 도구·원격 CI 파일은 이번 단계에서 변경하지 않았다.

## 장시간 결과

| 항목 | 결과 |
|---|---|
| 순수 반복 경과시간 | **900.774초** — 시간 가속 없음, 예열·최종 로그아웃 관측 별도 |
| 반복 / 화면 전환 | 973회 / 1946회 (예열 6회·12회 전환 포함) |
| 합성 비공개 조회 | 1950회 |
| 화면 너비 | 1440 / 690 / 344 CSS px 반복; 물리 Fold6 아님 |
| 강제 GC 후 힙 증가 | 779,644바이트 (0.744MiB), 사전 한도 8MiB 이내 |
| 최종 DOM 노드 / 이벤트 수 증가 | 0 / 0 |
| 추적 타이머 증가 | 1개; 사전 한도 16개 이내 |
| 점검 시 잔류 작업 | 모든 표본 0개 |
| 원문 갱신 중앙값 / p95 | 61.17 / 74.91ms — 로컬 합성 응답만 측정, 실서비스 속도 아님 |
| 유효한 지연 응답 | 메뉴 이동 후 / 로그아웃 후 모두 원문 재표시 없음 |
| 로그아웃 +8초 | 뷰어 0, 잔류 작업 0, 구독자 0, 추적 타이머 0, 세션 없음 |
| 추가 로그아웃 관측 | 1초 추가 관측에서 비공개 조회 증가 없음 |

노드와 이벤트는 브라우저 전체를 강제로 0으로 만드는 대상이 아니다. 로그아웃 후에도 앱의 정적 문서·이벤트는 유지되며, 위의 0개 판정은 비공개 뷰어와 세션 작업·구독·추적 타이머에 대한 것이다. 타이머 추적은 최초 로그인 후 설치했으므로 최초 전역 타이머 전체를 포괄하지 않는다.

18개 GC 표본은 이 기간의 사전 한도 내 동작을 보여 준다. 모든 조건·더 긴 사용시간에서 메모리 누수가 없다는 증명이나 실제 서버의 1시간 만료 정책 검증으로 확대하지 않는다.

## 오류 시험 8건 — 모두 PASS (합성)

1. 날짜 응답 순서가 역전돼도 마지막 선택 유지.
2. SHA-256 불일치 시 원문 표시 차단·내용 제거.
3. 캐시 가능한 비공개 응답 계약 거부.
4. 서버의 원문 접근 거부 시 표시 차단.
5. 전송 실패 시 이전 원문 제거 및 오류 처리.
6. 요청 중 세션 변경 시 이전 응답 폐기.
7. 잘못된 세션 형식은 요청 전에 차단.
8. 뷰어 파괴 후 늦은 응답이 내용을 복원하지 않음.

처음 6번 시험은 `window.LS`를 대체해 실패했다. 앱은 전역 lexical `const LS`를 사용하므로 이 대체는 앱이 읽는 세션을 바꾸지 않았다. 합성 저장값을 실제 `LS` 경로로 변경하고 반드시 원복하도록 시험을 수정한 뒤 8건 모두 통과했다. 앱 결함으로 오인하여 인증 코드를 수정하지 않았다. 초기 로그도 보존했다.

## 명령과 회귀 범위

```sh
MYINVEST_PRIVATE_SOAK_SECONDS=900 MYINVEST_PRIVATE_SOAK_RAW=<evidence>/900s-samples.jsonl \
  <python> tools/offline_browser_review.py --suite private-reader-soak --jobs 1 \
  --timeout 1100 --source-revision 0c3694a03f49f530257223a3455e425297178a58 \
  --chromium <pinned-chromium> --output /tmp/mips-900
<python> tools/offline_browser_review.py --suite private-reader-faults --jobs 1 \
  --timeout 120 --source-revision 0c3694a03f49f530257223a3455e425297178a58 \
  --chromium <pinned-chromium> --output /tmp/mips-faults-fixed
python -m unittest discover -s tests -p 'test_private_briefing_build_integration.py'
```

브라우저 2개 스크립트 PASS, 오류 시나리오 8개 PASS, 빌드 보호 단위시험 4개 PASS. 문법 검사와 변경 공백 검사도 PASS. 2초·5초 예비 실행 결과는 900초 성공 근거로 사용하지 않았다.

이전 통합 단계의 Node 192개 파일(1,314 node:test + 독립 스크립트 39개), Python 514개, 브라우저 38개 수정 후 검증 증거는 별도 보고서에 유지한다. 이번에는 앱 실행 코드 변경이 없어 해당 전체 검사를 다시 실행하지 않고 추가한 장시간·오류 경로만 검증했다.

## 원자료 및 남은 범위

외부 증거 폴더: `/workspace/myinvest-final-validation-20261128/private-reader-soak/`.

- `verification.json`, `result.json`: 측정 수치와 소스 커밋.
- `900s-samples.jsonl`, `browser-stdout.log`, `runner-summary.json`: 원자료 및 실제 실행 명령.
- `retention.png`, `retention.svg`: 힙·DOM·이벤트·타이머 변화.
- `fault-results.json`, `fault-initial-failure.log`: 실패 처리 결과와 수정 전 시험 로그.
- `source-preservation.json`, `SHA256SUMS.txt`: 실행 코드 보존 및 증거 체크섬.

실제 외부 API·NH·계좌·주문 호출 **0건**. 원격 push·PR·병합·게시, GAS·Worker·Sheets·Properties·키·공유 권한·예약 변경 **0건**. 공개 페이지와 인증·원문은 로컬 응답으로 대체했고 브라우저 외부 통신을 차단했다. 실제 보관함·실제 원문·실제 사용자 인증정보는 사용하지 않았다.

실제 원문 표시, 일반 회원 실계정 차단, 다음 07:00 예약 자동 보관, 실제 Google/NH 연동, 실제 서버 만료, Fold6 실기기 및 GitHub CI는 **NOT_RUN**이다. 현재 실제 API와 게시 금지 지시를 유지한다. 운영 적용 판정은 이 항목들이 허용·검증되기 전까지 보류한다.
