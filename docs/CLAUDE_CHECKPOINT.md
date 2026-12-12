# MY INVEST V2 — Claude 작업 체크포인트 (재개 시 이 파일부터)

> **언어 규칙(최우선)**: 사용자에게 보이는 모든 출력은 한국어. 대화 요약 이후에도 동일. 영어는 코드·주석·커밋·경로·명령어에만. 상세는 `CLAUDE.md`.

- 기준: 코로 최신 누적 후보 `9258942` (Tree `7492c62`, bundle 검증 일치) ← `e2277dc` ← 게시 소스 `96677e8`(PR #49)
- 작업 브랜치: `claude/google-scripts-connection-ldqa1y` (dashboard). 9258942 위로 재배치. PR·배포 없음.
- 환경 제약: dev Worker/Pages/script.google.com 네트워크 차단, Cloudflare 인증 없음 → 실D1·실원천·실기기 NOT_RUN.

## 완료 (9258942 이후 Claude 추가분)
1. 메뉴 이동 뒤 도착한 공용 relay 응답 15초 메모리 재사용 (`js/transport.js`). 9258942의 Yahoo 동일 URL 합치기와 별개(그쪽은 진행 중 요청 공유, 이쪽은 이탈 후 도착 응답). 원래 수신시각 유지(`js/market.js` receiptAt). 진단 `salvageStores/salvageReuses`.
2. 일반 뉴스 실패 시 relay 코드·HTTP·계층을 피드 상태와 개발 진단에 기록.
3. **사용자 승인(12/10)**: 고정 지수 확정 종가 IndexedDB 저장·복원.
   - 저장: 기존 DB/스토어에 `index-close:v1:<symbol>` 1건/지수(^KS11 ^KQ11 ^GSPC ^IXIC ^DJI ^SOX ^VIX ^RUT ^NDX). 평일 현지 정규장 마감 이후 관측값만(조기폐장일은 저장 안 함), 관측시각 단조 증가, 인증 VERIFIED 때만.
   - 복원: 홈/글로벌 진입 즉시 읽기, "저장 종가 YYYY-MM-DD · 실시간 아님", 4일 표시 한도, 현재 시세·KRX 공식값 우선, 9258942 일봉 참고값과 비교해 더 최신 관측 사용.
   - 진단: `savedCloseRestore {hit/requested/readMs}`.
- 시험: Node 전체 0 실패(신규 index-close-restore 5, transport-route-salvage 6 포함), Python 전체 OK, JS/GS 구문 OK. 실제 Chromium IndexedDB 저장→새로고침→복원 6ms(읽기 1ms). Python Playwright 브라우저 시험은 로컬 미설치로 NOT_RUN(CI에서 실행).

## B(KRX) 실D1 확인 결과 (12/10, Cloudflare 읽기 전용 토큰, SELECT만)
- 토큰: Default 환경 network secret(api.cloudflare.com). D1 `myinvest-v2-dev-market`, Worker `myinvest-v2-dev-relay`(수정 12/08, cron */5).
- 12/9 KS11·KQ11: job failed attempt 3, fetch 3 / HTTP 응답 0 / 저장 0, `NO_PUBLISHED_HEAD`. 시도 12/10 08:20~08:45 KST 모두 `awaiting-headers` 5000ms 시간초과.
- 이력: 12/3 실패, 12/4 성공, 12/7 실패, 12/8 KS 성공(헤더 617ms)·KQ 실패, 12/9 둘 다 실패.
- 원인(배포 소스 확인): KRX reader timeout 5000ms(`krx-close-read.mjs`), 5분 간격 최대 3회(`index-close-d1-candidate.mjs` retryMs/maxAttempts), 3회 후 `krx-close-due-loader.mjs`가 `attempt>=3`을 영구 제외 → 그날 자료 포기. 복구 grant 테이블은 12/3 하루 전용 수동 승인.
- 배포본 27모듈 바이트 일치 스냅샷: `relay/worker/krx-deployed-snapshot/` (커밋 5e42cd0, DEPLOYED_SHA256SUMS).
- **수정 후보(사용자 승인 12/10, 85889e4)**: header 12초, 최대 6회, 5·10·20·40·80분 백오프, due-loader `attempt>=6`. 시험 `tests/krx-retry-backoff.test.cjs` 3/3(node:sqlite 실SQL). 배포 절차 `DEPLOY_KRX_RETRY_KO.md`, `deploy_content.py`(content만 교체, ETag 불일치 시 중단). 점검 모드 실행: ETag 일치.
- wrangler dry-run에서 상위 폴더 모듈 누락 위험 발견 → wrangler 배포 금지.
- 배포가 12/11 08:20 KST 전이면 12/9 job(attempt 3<6)이 24시간 창 안에서 자동 재시도 → 수동 D1 복구 불필요할 수 있음.
- **배포 완료 12/10 06:02 UTC (Claude 실행, 사용자 지시)**: 새 ETag `52915dad…`, 3파일만 변경 확인. 코덱스는 Cloudflare 인증 미연결로 차단됐었음. PR #50(draft, base fix/pr48-cumulative-integrated-ci) CI 48482366671 SUCCESS @88fcf21.
- Cloudflare 토큰: Workers Scripts Edit + D1 Read(만료 12/18), Default 환경. D1 쓰기 금지 원칙 유지.

## 배포 결과 (12/10)
- KRX Worker(06:02 UTC): 12/9 KQ11 4회차 수집·저장 성공(ic5_heads rev1). KS11 12/9도 이후 회차에서 저장(heads rev1). 12/9 KRX 완전 복구.
- dev Pages: tools/publish_dev_pages_v2.py로 88fcf21 게시 → dev-pages 2fb5f197 (base bf07f0c9). JS 15 교체, 식별자 114, 보존 9(캘린더5·auth.js 등). Pages 빌드/전달 probe/스모크 3개 success.

## 실브라우저 점검 (12/10 15:4x KST, 점검계정 claudeinspect, 비관리자)
- 네트워크 기준선: 컨테이너→Pages/Worker 0.05~0.27s. 지연은 서버측.
- 실측: appVersion 2.6s, login 9.4s, sessionInfo 6.7~7.0s, nhQuotes 8.5s, krxSavedClose 16.1s, publicFetch 5.7~13.2s(뉴스 502 2회), privateMorningBriefing 7.3~8.1s.
- 브리핑: PRIVATE_BRIEFING_FORBIDDEN (stage OWNER_SESSION_OR_ENTITLEMENT) — 소유자 전용 설계. 점검계정 열람권한은 권한변경이라 미요청/미변경.
- 리로딩: 세션·페이지 복원 OK. 브리핑 원문은 메모리 5분 캐시만 → 리로딩 시 재조회(정책상). sessionStorage 보관안 승인 대기.
- 브라우저 시험 27종(Python PW 1.63): 25 PASS → strategy 344px@150% 13px 넘침 수정, final_integration 뉴스 배치 단언 갱신(f40636a). CI(PW 1.56)는 둘 다 PASS였음.

## 12/10 오후 배포·실검증
- private-original-preview: 배포본 스냅샷 기준 worker.mjs만 수정(읽기전용 점검자) 배포, ETag 1e695326…, 재다운로드 5모듈 일치, secret MYINVEST_NEWS_INSPECTOR_USER=claudeinspect (바인딩 21).
- dev Pages 2858d615 (src 47153ec, CI 48497791715): 브리핑 탭 복원 + strategy 넘침 수정.
- 실원문: 12/7 SHA f5a628d3… 12/4 SHA 834a3cf9… 서버값=로컬계산=화면 일치. 12/7 SVG3·표14, 12/4 표6(SVG 없음, 원문 기준), 넘침 없음(412/1440).
- 조회시간: 최초 원문 16.7s(요청 8.5s+대기), 화면이동 재사용 9ms(재조회 0), 리로딩 후 원문 3ms(재조회 0) 단 세션복원 sessionInfo 6.3s가 전체 6.5s 지배. 로그인 11~19s, appVersion 2.3~3.8s.
- 12/10 신규 원문 없음(GPT 예약 웹검색 장애, GPT 담당). 대시보드 표시 "오늘 검증 저장본 없음" 정상.
- 헤더 시계 KST 오표시(기기 TZ 의존) 수정 커밋(미게시).

## 12/10 저녁: relay 성능·리로딩 진입
- 위임 규칙(사용자 12/10): 오류·식별 문제 조치는 개발계획 변경 외 무승인 자동 진행. 계획 변경만 문의.
- dev relay(ETag f75fd61a…, live 27모듈=스냅샷 일치): 양성 세션 60s 재사용 + GAS 신원증명 120s를 Gate DO 메모리 공유 memo로 공유, Server-Timing, upstreamHttp 노출.
- 실측 전→후: 공개 읽기 6~9s → 0.4~2.1s, krxSavedClose 4.9~7.6s, nhQuotes ~7s(GAS 액션), 리로딩→대시보드 6.5s → 3.6~4.4s(잔여 = sessionInfo ~3.2s).
- B(승인): 리로딩 시 세션 재검증 전 공개 화면 먼저 표시(dev 전용 auth.js, 게시 도구 변환). 관리자·비공개 원문은 VERIFIED 대기, 거부 시 로그아웃. 합성시험 화면 0.17~0.19s. 브리핑 동시 refresh 복원 경합(재조회 1회) 수정. 커밋 42f3426.
- Google News: Worker에 429/503 간헐 반환 → Worker 내 해결 불가. 경로 변경(dev GAS UrlFetchApp)은 계획 변경이라 문의 필요.
- 로컬 기존 실패(수정 전 커밋도 동일, CI 미포함): e_freeze_resume·phase2_closed(Yahoo KS11 신규호출), global_market_review 시간초과, unit_a/b 3종(얕은 복제 옛 커밋 없음), performance_phase1(인자 필요).

## 12/10 밤: 시세 시작 병렬화·뉴스 GAS 경로
- dev Pages 374ca639 (src 723a942): 비공개 리더 appVersion(~3s)을 병렬화 → 첫 publicFetch 시작 3.3s→0.5s, 첫 응답 ~4.7s→1.9s, 화면 0.15s. KOSPI 표시 4.8s(요청 동시 2개 순차, 4번째) = 다음 개선 후보.
- Google News GAS 경유(사용자 승인 12/10): gas/DevNewsRss.gs + Security.gs 라우트(속성 MYINVEST_DEV_NEWS_RSS=true일 때만), relay는 appVersion developmentNewsRss:1일 때만 GAS 사용·실패 시 직접조회 1회. relay 배포 ETag 97ea8edf…(27모듈 일치). TEST GAS 적용은 Google 권한 보유자 몫: docs/DEV_NEWS_RSS_GAS_APPLY_KO.md.

## 12/11 2단계 세션 경량화 후보 (GPT 승인 개발, TEST GAS 미적용)
- 브랜치 `fix/claude-gas-session-phase2-20261211` (base c4f3196). 보고서 `docs/GPT_SESSION_PHASE2_CANDIDATE_2026-12-11_KO.md`.
- 요청 내부 범위만 재사용(요청 간 재사용 없음): 세션 확인·Users 읽기·시트 열기·세션 쓰기 요청당 1회(nhAccounts 기준 3/4/6/3 → 1/1/1/1).
- A01: 종목명 검증 유지 + 만기 연·월↔코드 일치 검증 추가, 진단 `nhq_diag_v1_<code>`/`nhFutDiag()`.
- TEST GAS Security는 저장소보다 옛 판 → `tools/port_security_phase2_to_test_gas.py`로 변경분만 이식(`tests/staging/Security.test-gas-v14-phase2.gs` e19e3166). 적용은 GPT 최종 승인 후.
- GPT 보완(12/11): CI 얕은 체크아웃 대응(기준 고정 사본+해시), 계측 action 허용목록·자체비용, 로그아웃/비번변경 경합(기존 결함) → 폐기 표식 X_<token> 수정.

## 12/11~12 메뉴 재설계 (브랜치 claude/home-dense-20261211, 작업본 scratchpad/wt-home)
- 공유 데이터 계층 `js/data-hub-v1.js`(소스 index에 신규 스크립트로 포함). 데이터셋 themes.day·news.feed·calendar.near·flow.kr, 사용빈도순 백그라운드 워밍.
- 게시 도구는 index.html에 **신규 스크립트 줄 추가만** 허용 → `?v=` 캐시키 변경 금지(게시본은 `&dev=커밋`으로 갱신됨).
- 첫 화면 효율 측정: `scratchpad/br/density.py <tag> [name=path…]`(크롬 높이·자료/빈공간 비율·첫 자료 위 버튼). 목표: 빈 공간 ≤25%, 1440 자료 ≥50%, 첫 자료 위 버튼 ≤2.
- 셸: 메뉴 아래 제목 줄 숨김, 새로고침·일정은 헤더 고정(모바일 포함), 중복 '현재 페이지 갱신' 제거(헤더 버튼이 같은 이름 제공) → 상단 201→150px.
- 홈 H1~H3, 시장 M1~M2(위험선호·수급 막대·일정·KRX 사이드), 산업·테마 S1(전체 목록 지도·분포), 종목·전략 공통 '오늘의 후보', 뉴스 N1(브리핑|실시간 뉴스 2단).
- 시장 첫 화면은 일정 원천 직접 조회 금지(테스트 calendar_final). 테마 구성종목 검증(완전성) 완화 금지 — 주말엔 partial이라 후보 미표시가 정상.
- 시스템 상태판(12/12, 사용자 승인): `js/system-status-board-v1.js`(순수 model/render) → 검증·진단 화면 상단. 판정 띠·시세 신호등 19칸·공유 캐시(hub.status에 settledAt/ok/loading 추가)·기능군 8칸·속도 막대. 새 조회 없음. 1440 높이 389px, 412 넘침 0.
- 포트폴리오 위험(12/12, 사용자 승인): `js/portfolio-risk-v1.js` → 전체 자산 탭 KPI 아래 위험 띠·보유 지도(평가액×수익률)·집중도(상위1/3/5·실질 분산)·종목별 위험표(평단 −7%/+15%). 기존 pv-kpi 4칸·도넛 유지, 넓은 화면 패널 3열. 일간 손익·업종 집중도는 별도 승인 필요.
- 로컬 브라우저 시험: `pip install playwright==1.56.0` 후 sitecustomize로 executable_path=/usr/bin/google-chrome 지정(CDN 차단). browser_market_feature_review는 변경 전에도 실패(기존).
- 뉴스 요약 행(12/12, 사용자 승인): `js/news-drivers-v1.js` → 뉴스 화면 상단 시장 동인(강·약 테마 3개+대표 종목+제목 매칭 기사)·오늘내일 일정·브리핑 소제목 목차·보유종목 언급 기사 바로가기. themes.day·calendar.near는 공유 계층 need. browser_briefing_v2_integration은 변경 전에도 실패(기존).
- 산업·테마 4분면(12/12, 사용자 승인): `js/sector-quadrant-v1.js` + page-sectors `quadrantEntries`(alignedWindow 5·20일, 표본 전원 값 있을 때만). 분석 표 위 산점도·구역 칩·목록, 점 클릭 시 표 행 이동. 새 조회 없음.
- 로컬 브라우저 시험 패치: executable_path가 None이어도 google-chrome 지정, MYINVEST_CHROMIUM=/usr/bin/google-chrome.
- 빈 공간 채우기(12/12, 사용자 원칙): 상태판 2단 열·최근 문제 패널, 포트폴리오 평단 대비 분포, 뉴스 7일 일정·주요 지표, 4분면 구역 평균·읽는 법.
- 주도주 원칙 반영(12/12, 사용자 승인 1~5 전체): `js/leader-radar-v1.js`(순수 leaders/flow/plan/session/portfolioRules + render). 종목발굴 상단 주도주 레이더(테마별 거래대금 1위=대장주·2등주, 거래대금 1천억·장대양봉·상한가권 배지, 거래대금 쏠림 막대, 대장주 우선순위), 분석 결과에 매매 계획 카드(눌림 −3/−6/−9%, 최근 10봉 저점 손절, 스윙 분할, 20봉/60일 신고가), 홈 장중 시간대 띠, 포트폴리오 주도주 원칙 점검(3종목·30%·대장주 여부). 거래대금 단위는 가격×거래량으로 원/백만원 판별, 불명이면 '단위 미확인'. 새 조회 없음.
- 매매 패턴 분석(12/12, 사용자 승인): `js/coach-pattern-v1.js` → 투자코치 기간 집계 위에 통화별 패턴 대시보드(방식·보유·요일·국면·테마별 승률/손익비 막대, 전체 성과, 표본 5건↑ 최대 약점·최고 패턴, 단타 vs 스윙 비교, 주도주 원칙 개선 규칙). 검증된 selected.stats만 사용, 새 조회 없음.
- 시장 지수·금리 추세(12/12, 사용자 승인 · 추가 조회 포함): `js/market-trend-v1.js` → 시장 화면 참고 지표 줄 아래 6칸(한국: 코스피·코스닥·원달러·SOX·미10년·VIX / 미국 순서 다름) 6개월 스파크라인, 1일·1개월·3개월 변화, 20일선, 1년 범위 위치, 주도주 관점 한 줄 해석. Yahoo `interval=1d&range=1y`(기존 주소)만, 공유 수신 캐시 우선·10분 메모리 캐시·동시 2건. browser_global_market_review는 변경 전에도 실패(기존).
- 홈 주도주 요약(12/12, 사용자 선택): 홈 시간대 띠 아래 한 줄(오늘의 대장주 3·돈 몰리는 테마·시장 추세 신호등). leader-radar `renderHomeSummary` + market-trend `cached(region)`(이미 읽은 일봉만), 새 조회 없음.
- 다음: 시장 기본 지수 차트(추가 조회·테스트 조건 변경 필요 → 승인 후), 산업·테마 기간 전환·4분면, 뉴스 전략 요약·시장 동인.

## 차단 / 미해결
- C: 뉴스 502 실제 원인은 다음 실측 진단의 relay 코드로 확정 필요. 브리핑 생성 실패는 GPT 정기 실행 문제.
- D: `ORDINARY_HOST_NOT_LINKED` 유지(계정 사용량·예산·영수증 포트 부재).

## 다음
- 개발 Pages 배포(코덱스 보호 경로, 사용자 승인) 후 PC/Fold6 진단: savedCloseRestore 적중, 첫 저장값/첫 현재값 표시 ms, salvageReuses, 최대 큐 대기, 뉴스 실패 코드.

## 승인 필요
- 개발 Pages 배포: 완료(2fb5f197). 다음 게시도 같은 도구 + 게시별 승인.
- 배포 완료 통보 후 Claude: Worker content/ETag 3파일 변경 확인, 12/9 job 재시도·ic5_heads 확인, 12/11 08:20~ KST 12/10 종가 수집 확인, Pages 진단 수치 분석.

## 2026-12-12 거래내역 파일 원장 저장 (미배포)
- gas/TradeLedger.gs: 사용자별 TradeLedger 시트, 저장(리비전 확인·confirmReplace·체결번호 중복 건너뜀)·업로드 단위 되돌리기·25행 조회(account-trade-history 계약)·분석용 전체(최근 5,000건). Security.gs doPost에서 tradeLedger* 분기, security_patch 모듈 목록에 TradeLedger 추가.
- js/trade-ledger-v1.js: MYInvestTradeHistorySourceV1 등록(extPost 경유), 검토 통과 행만 2단계 확인 후 150행 묶음 저장, 업로드 기록·되돌리기. 브라우저 저장소 사용 없음.
- js/trade-behavior-v1.js: 원장 FIFO 행동 지표(보유기간별 승률, 손절 지연 −7%, 손익비 1.5, 처분효과, 하루 10회 이상 과매매, 평균가 −3% 아래 추가매수). 투자코치 화면 상단 '원장 행동 분석' 버튼으로만 조회.
- 남은 배포: GAS(main 병합 후 deploy-gas), 중계 Worker 허용 목록(relay/app.py·account_scope.py·worker.mjs·policy.json, worker_code_only 검토 해시 갱신 필요). 변경안은 /mnt/project-files/trade-ledger/relay-ledger.patch.
