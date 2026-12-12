# TEST GAS NH 체결 조회·거래 원장 반영 기록 (2026-12-12)

- 대상: TEST GAS(nh-staging, Drive "NH-STAGING V2 FRESH 7093e64e0e73"), 개발 중계가 보내는 웹앱 배포 `AKfycbwzyGEv…`. 운영 GAS·main은 건드리지 않았습니다.
- 승인: 사용자 결정 카드 "둘 다 진행"(12/12 19:47 KST).
- 기준 커밋: `737e8d1`(국내 dailyOrderExecution + 해외 dailyTransaction). 도구: `tools/apply_nh_executions_test_gas.py`.

## 반영 전 확인
- 라이브 파일 14개. `TradeLedger`·`NhTradeExecutionsV2` 없음 → 지난 원장 작업이 TEST GAS에는 실제로 반영되지 않았던 것이 맞습니다.
- 라이브 `Security`는 후보에서 tradeLedger·nhTradeExecutions 두 줄만 빠진 상태와 정확히 일치.
- 라이브 `NhGatewayV2`(789fc684…)는 저장소보다 오래된 판(토큰 재발급 경합 수정 전)입니다. 범위 밖 변경을 피하려고 저장소 파일로 바꾸지 않고, 라이브 파일에 조회 경로 2줄만 넣었습니다(결과 해시 고정).
- 새 파일이 부르는 함수(nhCall_, sessionUser_, externalStoreSheet_, securityWithLock_ 등)가 라이브에 모두 있음.

## 결과
| 파일 | 반영 전 | 반영 후 sha256 |
|---|---|---|
| NhTradeExecutionsV2 | 없음(추가) | 0ca351ca164dda7ca2ca474f86ab30c4e1b458136fa369720c7f4283164bb337 |
| TradeLedger | 없음(추가) | 93cf82de614356f78ffd91f7759a7101a0b31101dda85471d70da87fd7c946ba |
| NhGatewayV2 | 789fc684fc9f | c481bda37cb9860304bd598f1b81476e5bc67502b773e3956b5b65119134412d |
| Security | f3337de11cc4 | 55628755b10de666302c8be5dce947e98013e21ef7efefd03e6189cab2159bef |

- 배포 버전 v20 → **v21**, 웹앱 설정(ANYONE_ANONYMOUS / USER_DEPLOYING) 그대로, 나머지 파일 바이트 변경 없음.
- 백업: 작업 컨테이너에 v20 전체 내용+배포 설정 저장(권한 600, 저장소 미포함).
- 롤백: 배포 `AKfycbwzyGEv…`를 버전 20으로 되돌리면 됩니다(Apps Script 편집기 → 배포 관리).
- 실동작 확인: 이 작업 환경은 script.google.com 호출이 막혀 있어 웹앱 직접 호출은 못 했습니다. 개발 화면에서 로그인 후 거래내역 → '증권사 체결내역 조회'로 확인이 필요합니다.

## 추가 반영: NH 현재가 전일대비·등락률·거래대금 (12/12 20:42 KST)
- 승인: 사용자 "nh 승인"(메뉴별 화면 재설계 스레드, 12/12 20:42 KST).
- 기준: `4fa4864`의 `gas/Nhplug.gs`. 도구 `tools/apply_nhplug_quote_change_test_gas.py`.
- 라이브 Nhplug `6efeda45…`가 4fa4864~1과 정확히 같아, 바뀐 곳은 `nhExternalChange_` 추가와 `prices[code]=Object.assign(...)` 한 줄 두 곳뿐입니다.
- 반영 후 Nhplug sha256 `9b0a4f77ce8a389802694bf149d9954e13cd1e937c4520527e507e468e0a0cdf`, 나머지 파일 그대로.
- 배포 v21 → **v22**, 웹앱 설정 그대로. 롤백: 배포를 v21로.

## 추가 반영: 화면 배치 서버 저장 (12/13 08:38 KST)
- 승인: 사용자 결정 카드 "화면 게시 + 서버 저장 배포"(메뉴별 화면 재설계 스레드, 12/13 08:19 KST).
- 도구 `tools/apply_user_layout_test_gas.py`, 기준 `e94c5ec`의 `gas/UserLayout.gs`(6ef23b42…, 추가).
- 라이브 Security(55628755…)에 tradeLedger 분기 바로 앞 userLayout 분기 한 줄만 삽입 → e0d301ce….
- 배포 v22 → **v23**, 웹앱 설정·다른 파일 그대로. 롤백: 배포를 v22로.
