# MY INVEST V2 — 1단계 현황 조사 (Claude, 2026-12-11 KST 14시대)

읽기 전용 조사. 운영·개발 환경, PR, 예약, 데이터 변경 없음.

## 1. 배포 기준선
| 대상 | 실제 상태 |
|---|---|
| 운영 Pages | `release/pages`(11/11)와 index.html 동일. 스크립트 10개 |
| main | 11/12 (`d99b9a0`, PR #6). 이후 개발은 전부 미병합 |
| 개발 Pages | `dashboard-v2-dev/dev-pages` eaf7370 = 소스 bee6c7e. main보다 1,027커밋 앞섬. 스크립트 114개 |
| 원격 브랜치 | 142개 (fix 93, feat 27, coro 7, gpt 4, claude 3 등) |
| 열린 PR | 78개, 대부분 DRAFT·연쇄 구조 |

### PR 포함 관계 (개발 Pages 소스 bee6c7e 기준)
- 59개: 이미 포함.
- 11개: PR #85 계보에 포함 → #75·#76~#81(TOP20)·#82·#83·#84·#85. #85 헤드는 bee6c7e보다 99커밋 앞섬.
- 최종 후보 `claude/final-candidate-20261211`(GAS v20·중계 로그아웃 폐기·일괄조회): #85에 없는 33커밋. #74 포함.
- #68(국내 혼합 종목코드 분석), #63(뉴스 RSS 압축): #85에 없음.
- 가상 병합: #85 헤드 + 최종 후보 + #68 + #63 **충돌 없음**(git merge-tree).
- 11월 PR #8·#9·#15·#18, #50: 오래된 후보 또는 문서 전용. 통합 대상 아님(정리 필요).

**기준선 제안:** #85 헤드 + 최종 후보 + #68 + #63 통합 브랜치 1개를 만들어 CI·회귀 후 개발 Pages 기준선으로 삼는다. 운영 반영은 별도 승인.

## 2. 메뉴 대응 (개발 화면 10개 → 로드맵 7개)
| 로드맵 | 현재 메뉴 | 판단 |
|---|---|---|
| HOME | 홈 | 지표 카드·시장 정책 있음. 보유종목 위험 요약·오늘 전략 연결 미확인 |
| GLOBAL MARKET | 글로벌 시장 | 지수·선물·금리(2·10년)·환율·VIX·SOX·유가·금·NYSE TICK 코드 있음. 실데이터 충족은 실측 필요 |
| INDUSTRY & THEME | 산업·테마 | 섹터·테마·히트맵(page-sectors) 있음 |
| STOCK DISCOVERY | 종목 분석, 투자 전략(TOP20) | 기술지표(RSI 등)·단타/스윙 있음. 신고가 탐색 없음, 스크리너 형태 없음 |
| PORTFOLIO | 내 계좌관리, MY AI 투자코치 | NH 연동·거래내역·원장(#75·#82 미게시) |
| NEWS & AI STRATEGY | 뉴스·이벤트 | 비공개 원문 뷰어·Chart/SVG(#84 미게시). 원문 생성·저장 경로 미완 |
| SYSTEM & DATA | 설정·진단, 전략 성과 | 진단 화면 있음. 데이터 품질 대시보드 형태는 아님 |

중복 후보: 종목 분석/투자 전략, 내 계좌관리/투자코치 — 통합 여부는 화면 설계 결정 사항.

## 3. 데이터 경로 (Cloudflare 읽기 전용 조회)
- Worker 2개: `myinvest-v2-dev-relay`(cron `*/5`), `myinvest-v2-private-original-preview`(cron 없음, 여러 건 읽기 꺼짐 b557ddb2). 운영 Worker는 이 계정에 없음.
- 중계 action: login/logout, publicFetch/publicFetchBatch, krxSavedClose, nhQuotes/nhExternalQuotes, 외부계좌·보유 저장/복원, Google 캘린더 6종.
- 공개 조회처: Yahoo(query1), 네이버(stock/m.stock/polling), 다음, Google News RSS, KRX.
- D1 `myinvest-v2-dev-market`(143KB) 11테이블. 실제 저장은 KRX 지수 종가만(ic5_heads 9건: KOSPI 12/3·4·8·9·10, KOSDAQ 12/3·4·9·10). **12/7 양 지수, 12/8 KOSDAQ 누락.** `public_market_index_observations_v1` 0건.
- GAS: TEST GAS v20(개발). 운영 GAS 미변경.

## 4. 브리핑 경로
- 07:00 생성 예약(ChatGPT) 활성, 07:30·08:30 저장 예약 일시중지 (GPT 인계).
- Claude: 시트·Drive API 403, 커넥터 0개 → 쓰기·읽기 경로 없음.
- 웹 검색만으로는 당일 수치 확보 실패(6개 지표 그룹 전부). 중계 공개 조회처(Yahoo 등)는 미국 지수·VIX·SOX·환율·유가·금·선물을 제공 → 브리핑 수치 경로로 재사용 가능(로그인 필요).
- 원문 검사기 db6a497, CI 48718373430 성공.

## 5. 우선 결함·위험
1. 미병합 1,027커밋·열린 PR 78개 → 기준선 부재가 최대 위험.
2. KRX 종가 D1 누락일(12/7, 12/8 KOSDAQ) → 저장 우선 정책의 데이터 공백.
3. 브리핑 저장 경로 부재(권한 결정 필요).
4. #82 CI FAIL 기록(GPT 인계) — 통합 전 원인 확인 필요.

## 6. 다음 단계 제안 (승인 필요 표시)
1. 통합 기준선 브랜치 생성·CI(개발 브랜치 작업, 승인 불필요) → 결과 보고.
2. #82 CI FAIL 원인 확인(읽기).
3. KRX 누락일 원인 조사(읽기) → 복구는 승인 후.
4. 브리핑: 저장 경로·수치 경로·Chart 기준 결정 후 진행(승인 필요).
