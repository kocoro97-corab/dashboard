# MY INVEST V2 — Claude 작업 체크포인트 (재개 시 이 파일부터)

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

## 차단 / 미해결
- C: 뉴스 502 실제 원인은 다음 실측 진단의 relay 코드로 확정 필요. 브리핑 생성 실패는 GPT 정기 실행 문제.
- D: `ORDINARY_HOST_NOT_LINKED` 유지(계정 사용량·예산·영수증 포트 부재).

## 다음
- 개발 Pages 배포(코덱스 보호 경로, 사용자 승인) 후 PC/Fold6 진단: savedCloseRestore 적중, 첫 저장값/첫 현재값 표시 ms, salvageReuses, 최대 큐 대기, 뉴스 실패 코드.

## 승인 필요
- 개발 Pages 배포: 완료(2fb5f197). 다음 게시도 같은 도구 + 게시별 승인.
- 배포 완료 통보 후 Claude: Worker content/ETag 3파일 변경 확인, 12/9 job 재시도·ic5_heads 확인, 12/11 08:20~ KST 12/10 종가 수집 확인, Pages 진단 수치 분석.

## 12/11 GAS 성능개선 1단계 (사용자 승인, 배포 금지)
- 브랜치 `fix/claude-gas-cache-phase1-20261211` (기준 4561092), 구현 `0b71faa`. 제출 `docs/GPT_REVIEW_GAS_CACHE_PHASE1_2026-12-11_KO.md`.
- 뉴스: RSS 실측 99,952/106,325자 → 압축 29.5k/31.9k자. v2 키, 길이+SHA 검증, 실패 시 기존 조회.
- 선물(GPT 보완, `a352427`): v3. 확정 마감=A06 관측이 직전 세션 안+종료 2분 후 조회일 때만(별도 키, 다음 개장까지, 30분 재검증, 오류 시 확정본). 미확정 60초, 장중 12초(관측)/10초(A01)/60초(무체결). 조회 중 월물 전환→폐기 후 재조회, 세션 경계→미저장. 계측 `nhFutCacheStats()`.
- 최종 오류 보완 `7d5f848`: 장후 검증 관측(officialClose:false), 실패 후 재검증·2분 재시도, 대기 중 월물·만료 검증, 계측 read/http 분리(하한). 뉴스는 PR #63 분리.
- 시험: 선물 28, Node 전체 2,790 실패 0. 실환경 NOT_RUN. PR #56~59 미변경.

## 12/11 TEST GAS 적용 (PR #65 c4f3196, 사용자 승인)
- TEST GAS 10nT6L8p… 배포 AKfycbwzyGEv… v8→v9(Nhplug 승인본)→v10(DevNewsRss 승인본: developmentNewsRss 소실)→v11(DevNewsRss v8판 복구). 현재 v11.
- 사용자 속성 설정 후 v12 실패(미저장)→v13 복구→재저장 후 **v14 = 승인 두 파일 모두 적용 완료**(developmentNewsRss:1).
- 뉴스 실측: 원천 재사용 12/12, Google 호출 −75%, GAS 시간 적중 중앙 2.73s vs 기존 2.80s(차이 없음, 세션 확인이 병목).
- 실측: A06 미적중 8.55s→적중 중앙 3.05s(검증 제외 약 −2.0s). A01은 기존 NH_CONTRACT_NAME 오류(v8도 동일). 보고 `docs/GPT_TEST_GAS_APPLY_PHASE1_2026-12-11_KO.md`.
- 백업: scratchpad gasbk(600). 인계 ZIP(잠금 조회 어댑터) 35/35 로컬 확인, Sheets 인증 없음 → 실환경 NOT_RUN.
