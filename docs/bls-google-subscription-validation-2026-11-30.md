# BLS Google Calendar 구독 연계 — 개발 검증

상태: **PARTIAL / 미활성**. 기존 직접 BLS 수집기, 정기 GitHub 실행 위치, 정상 공개 자료는 그대로 유지한다. 이 문서는 Google 구독을 공식 대체 경로로 검증하는 독립 잔여과제다. 다른 메뉴 배포를 BLS 해결 완료로 표현하지 않는다.

## 공식 근거와 실제 확인
- BLS 공식 구독 안내 https://www.bls.gov/help/hlpiCAL.htm 에서 Google Calendar 사용자는 https://www.bls.gov/schedule/news_release/bls.ics 를 추가하도록 안내한다. 파일 일회성 가져오기와 URL 구독은 다르다.
- Google 증분 동기화 지침 https://developers.google.com/workspace/calendar/api/guides/sync : 모든 페이지를 마친 뒤 nextSyncToken 저장, 취소 포함, 토큰410 시 전체 재조회.
- 사용자: 공식 URL 구독 추가와 정확한 BLS 캘린더 ID 제공 완료. 목록에는 나타나지 않았지만 지정 ID로 실제 읽기는 성공했다. 개인 일정은 조회하지 않았다.
- Google API 읽기 시각, 개별 이벤트 updated, Google의 원천 피드 갱신시각은 다르다. Google 구독 갱신 지연의 실제 상한은 미검증이며 실시간을 보장하지 않는다. 커뮤니티 글의 ‘24시간’을 서비스 보장으로 사용하지 않는다.

## 변경 파일
- server/google-calendar-google-api.cjs: 기존 인증/HTTPS/타임아웃/무리디렉션 처리 재사용. subscriptionPage 읽기 메서드만 추가. calendar.readonly 범위, 고정 Google API 호스트, 필요한 필드만 반환, 취소 tombstone 포함. 기존 개인 캘린더 DTO는 유지한다.
- server/bls-google-subscription.cjs: 기존 공식 ICS 파서 재사용, UID 기반 비교 및 insert/update/cancel 델타. 전체 원본 파싱 성공 전 데이터 커밋 없음. Google 구독 URL이 서버 설정에서 확인된 고정 캘린더만 받는다. 이름만으로 출처를 확정하지 않는다.
- tests/bls-google-subscription.test.cjs: 신규/변경/취소/중복/DST/불확실한 시간/페이징/410/실패 보존/만료/동시 변경/요청 합치기/호출 제한.

## 안전한 서버 연결 계약 — 활성화 전 필요
기존 신뢰 백엔드가 기존 MY INVEST 인증, 지정 사용자와 Google 연결, 읽기 전용 scope, 해당 캘린더 권한을 검증한 뒤에만 subscription.sync에 서버 액세스 토큰을 전달한다. 토큰을 브라우저·GitHub·로그에 기록하지 않는다. 이 모듈은 HTTP action을 추가하지 않으며 독자적으로 세션을 인증하지 않는다. 임의 클라이언트의 calendar ID나 confirmedUrl을 신뢰하면 안 된다.

binding은 서버 전용이며 method=google-url-subscription, sourceUrl/confirmedUrl이 위 BLS 공식 URL과 정확히 일치해야 한다. 사용자가 Calendar 설정에서 확인한 실제 ID와 URL을 연결해야 하며 calendarList의 표시 이름은 증거가 아니다.

store.read와 store.compareAndSwap(revision,nextState,changes)는 같은 사용자/캘린더에 격리된 **비공개** 저장소에서 원자적 버전 비교를 해야 한다. changes는 일정 insert/update/cancel만 포함한다. 저장 어댑터는 변경 일정과 cursor/UID↔provider ID 매핑 메타데이터만 한 트랜잭션으로 갱신한다. 정상 일정의 내용과 observedAt을 매 읽기마다 재작성하지 않는다. 현재 내구 저장 어댑터 및 live 백엔드 연결은 NOT_RUN이다.

초기 상태는 기존 정상 스냅샷을 seed로 복제하며 원본 파일은 쓰지 않는다. Google 원시 응답/캘린더 ID/cursor는 공개하지 않는다. statusView는 마지막 정상 조회, 마지막 내용 변경, 마지막 시도, 기존 자료 수집 시각, 신뢰 상태만 반환한다. 실제 UI 배선과 운영 배포는 아직 하지 않았다.

전체 페이지/유효 cursor가 확인되지 않으면 기존 이벤트와 cursor를 보존한다. 410의 전체 재조회에서 단순 누락된 항목은 취소로 확정하지 않고 reconciliation_required로 남긴다. 명시적 cancelled만 취소한다. 이후 확인된 항목은 누락 상태를 해제한다. 동시에 바뀐 저장소는 덮어쓰지 않는다. 최소5분 간격과 동일 요청 합치기를 적용하며 실제 갱신 주기를 이 값으로 보장하지 않는다.

## 시험 구분
- 합성 Node 회귀: 아래 명령 33 PASS. 기존 OAuth/사용자 격리/개인 캘린더/공통 투자 이벤트 회귀 포함. 일부 기존 파일은 자체 assert 스크립트이므로33은 Node runner 결과 단위다.
- 실제 수집한 BLS102건을 Google 형태로 변환한 로컬 재생: 내용 변경0건, 원본 유지 PASS. **Google 실제102건 조회 성공이 아니다.**
- 실제 Google BLS 조회: PASS(2026년12월 한정). 일정14건, 페이지 종료 확인. 이 중 기존 분석 범위 JOLTS/NFP/CPI/PPI4건 모두 저장된 공식 BLS 원본과 발표시각 일치. JOLTS12/2 00:00, NFP12/4 22:30, CPI12/10 22:30, PPI12/15 22:30 KST. 다른10건을 기존 분석기가 지원하는 것으로 표시하지 않는다.
- 실제 upstream 변경·취소 전파 및 갱신 지연 실측: NOT_RUN. 현재 연결 도구의 search/read 응답에는 iCalUID/updated/nextSyncToken이 없어 서버용 증분 모듈 실검증에는 사용할 수 없다. Google event ID를 원본 UID로 추정하거나 변경시각을 만들어 넣지 않았다.
- 기존 OAuth 부트스트랩 합성 브라우저: 1440/690/344px PASS. 콜백 쿠키 왕복·삭제, URL 세션 토큰 노출 없음. 실제 Google/NH 호출0. 구독 전용 UI 배선과 원격 CI는 NOT_RUN. 기존 동작 시험을 신규 구현의 실환경 성공으로 계산하지 않는다.
- 직접 GitHub BLS403은 미해결. Google 구독 검증 완료 전 기존 경로를 임의 비활성화하거나 공개 JSON을 대체하지 않는다.

```sh
node --test tests/bls-google-subscription.test.cjs tests/calendar-google-api.test.cjs tests/calendar-google-pagination.test.cjs tests/calendar-oauth-backend.test.cjs tests/calendar-google-auth.test.js tests/calendar-google-sync.test.js tests/economic-bls-parser.test.js tests/economic-collector.test.cjs tests/economic-calendar.test.js tests/invest-event-context.test.cjs
```

## 운영 보호 및 후속
운영/개발 게시, GAS/Worker/Sheets/Properties, 기존 뉴스 예약, 공유 권한, NH·주문은 변경하지 않았다. 공식 BLS 문의 초안은 기존 release-readiness 보고서에 있으며 발송하지 않았다. 실제 BLS 캘린더 식별 후 그 캘린더만 제한된 읽기로 대조하고, Google 구독 갱신 지연을 확인한 뒤 활성화 범위를 제시한다. 임의 권한 확대·우회·반복 수집은 하지 않는다.

코드 검증 커밋: 645c1404db0ad52ea095c1cf9d4ce7cfddbb1e76. Node33 PASS 및 OAuth 브라우저3폭 PASS. 원격 push/PR/게시·실제 백엔드 활성화 없음.


## 실제 조회 후 남은 연결 단계
기존 서버 Google OAuth 연결의 읽기 전용 토큰으로, 권한 검증된 고정 BLS 캘린더의 Calendar API `events.list`를 읽어 원본 iCalUID/updated/nextSyncToken이 실제 제공되는지 검증해야 한다. 현재 Codex Calendar 연결 도구의 토큰을 추출·재사용하지 않는다. 이 단계와 비공개 CAS 저장소 연결이 완료되지 않아 기존 GitHub 자동 수집 실행 위치 및 공개 자료를 변경하지 않았다. 기준4건은 변경0건으로 확인되므로 재작성하지 않았다. 성공한 Google 조회시각을 BLS 원천 갱신시각으로 바꾸지 않았다. 실제 Google 신규/수정/취소 전파는 공식 원천의 실제 변화가 관측될 때 별도 확인하며, 테스트 목적으로 원천/구독 일정을 수정하지 않는다.

## 기존 개발 서버 실환경 준비 상태 확인
2026-11-30 appVersion 읽기: success=true, freshTestEnvironment=true, testEnvironment=nh-staging. developmentGoogleCalendarOverlayVersion, developmentGoogleCalendarReadOnly, calendarIdentityVersion, calendarIdentityConfigured 네 필드는 모두 응답에 없었다. null을 잘못된 OAuth 자격증명이나 Google 구독 실패로 해석하지 않는다. 현재 프런트엔드는 readOnly===true일 때만 Google 연결을 켜므로 이 응답으로 연결 준비 PASS를 판정할 수 없다.

현재 Codex 환경에는 CLOUDFLARE_ACCOUNT_ID/API_TOKEN 설정과 기존 /home/kocoro97/myinvest-v2-fresh-private-r2 체크아웃이 없다. 소유자의 기존 Cloud Shell에서 read-only preflight가 필요하며 값은 숨김 입력으로만 받는다. 실제 Google 토큰·배포·설정 변경은 이 검증에서 수행하지 않았다. 공개 메타데이터 확인과 비밀 설정의 실검증을 구분한다.

기존 공개 소스 fea6d485b791705307e7104fdcff35beab2553e9의 tools/calendar_owner_preflight.py를 GitHub에서 재확인했다(동일 Git blob97e0e4761af0557783ff48850c862d5cd240f07f, SHA256 bf741da7a1b4a2df012f347c8ce5bba34020f1af71b584d9faa19b03cc89c2cf). 이 도구는 기존 Worker의 배포·설정·비밀 이름만 읽으며 값을 출력하지 않고, 실제 Google/NH 요청이나 비밀·설정 쓰기를 하지 않는다. 점검 PASS는 활성화 승인이나 Google 연결 PASS가 아니다.

## 소유자 읽기 전용 점검 수신 및 다음 검토
사용자 제공 실제 CALENDAR_OWNER_READ_ONLY_PREFLIGHT는 PASS다. 활성4d4f3cd7-02b5-427a-80aa-35217a5ce2cb, 최신 후보 미활성. 필수4개 설정의 존재·타입, nodejs_compat, 기존GATE, 소유자BUNDLE체크아웃/리비전,1시간세션 확인. Text client ID는 정상이며 secret false를 오류로 해석하지 않는다. 유일한 blocker PENDING_VERSION_REVIEW_REQUIRED다. 비밀값 유효성·실제Google동의·증분수신은 여전히 미검증이다.

새 tools/calendar_pending_review.py는 독립 표준라이브러리 도구로 고정된 기존 개발 Worker의 GET /deployments, /versions, /versions/UUID, /settings만 허용한다. 스크립트 원문과 비밀값 조회/모든 쓰기는 금지한다. 후보와 활성의 바인딩 차이 이름, provider ETag 비교 가능 여부, 기존 calendar-connect-*/private-checkpoint.json의 후보 일치 여부만 출력한다. 비공개 체크포인트 키와 바인딩값은 출력하지 않는다. ETag/메타데이터 일치를 실제 코드 바이트나 secret 일치로 간주하지 않는다. 응답과 체크포인트가 맞아도 readyForActivation은 false다. 먼저 후보 코드와 소유자 계획을 검토해야 한다. 기존키를 재생성·덮어쓰거나 오래된 활성화 도구를 무조건 재실행하지 않는다.

Python명령 python -m unittest discover -s tests -p test_calendar_pending_review.py -v : 8 PASS. 이 결과는 합성시험이고 실제 후보 검토는 소유자 실행 대기다. 기존 관리 인증정보는 이 Codex 환경에 없어 다음 읽기 전용 검사만 기존 Cloud Shell에서 실행해야 한다.

## 대기 후보 메타데이터 실검증 수신
사용자 점검 결과: pending5687c074-e99d-4083-8473-29d1edea9915, 현재 활성 바로 다음 버전이며 활성/배포ID 유지, 기존 비공개 calendar 체크포인트 정확히1개 일치. 바인딩 변경 이름은 CALENDAR_IDENTITY_BRIDGE_KEY, GOOGLE_CALENDAR_ENABLED, GOOGLE_CALENDAR_ENCRYPTION_KEY이며 그 외 변경0. 코드ETag는 다르다. 이 결과를 코드 내용 검증이나 활성화 준비 완료로 간주하지 않는다.

동일 도구에 --verify-code 읽기 전용 단계를 추가했다. 명시할 때만 기존 격리 Worker의 /content/v2를 읽어 메모리에서 multipart 단일 worker.mjs를 확인하고 기존 비공개 calendar-worker.mjs와 바이트 비교한다. 원문/키는 출력·저장하지 않는다. 기존 private checkpoint oldPlan과 fresh-plan, owner bundle과 original, target의 변경 모듈이 StagingBridge/CalendarIdentityBridge뿐인지, 인증manifest 불변을 함께 검토한다. 실제 GAS 원문/구성은 조회하지 않으므로 일치해도 liveGasSourceVerified=false 및 readyForActivation=false를 유지한다. 새로운 키/버전/배포/자동 롤백을 만들지 않는다. Python 회귀13 PASS. 실제 후보 바이트 대조 결과는 아직 대기다.

## 후보 코드와 로컬 계획 실검증 수신
사용자 결과는 후보 바이트=기존 private candidate 일치, ownerPlan 불변, 현재 owner bundle=original 일치, 로컬 계획 변경 CalendarIdentityBridge/StagingBridge만, 인증manifest 불변으로 PASS다. phase=CANDIDATE_UPLOADED. 실제 GAS 소스·Identity설정은 미검증이며 후보의 빌드 소스를 이번 점검에서 재컴파일한 것은 아니다. 이 후보는 기존 Google 기본 연결용이며 오늘 작성한 BLS 증분 모듈의 실배포 성공과는 다르다.

동일 도구의 --verify-readiness 단계는 위 검증 후 기존 격리 GAS의 appVersion만1회 읽는다. 운영 script/deployment 및 비HTTPS/다른호스트 리디렉션을 거부하고, scriptHash/sheetHash 및 nh-staging 격리 근거를 확인한다. 로그인·키설정·Calendar/NH·소스수정·배포는 없다. 정상시 gasCalls1은 appVersion 요청 수이며 NH호출0과 구분한다. 실패 시 요청 수를0으로 단정하지 않는다. UI gate도 코드 검증 다음 실제 메타데이터 확인으로 전진하도록 수정했다. 로컬 Python17 PASS. 실제 readiness는 소유자 Cloud Shell 실행 대기다.

기존 활성화 도구는 현재 상태에서 그대로 재실행하지 않는다. 현재 중단 상태와 기존 내부 키를 보존한 복구안이 필요하다. 출처/코드 검증, 실제 격리 GAS 일치와 identity 상태, 기존 설정 동시 변경 검사를 완료하기 전 후보를 활성화하거나 새 키를 만들지 않는다.
