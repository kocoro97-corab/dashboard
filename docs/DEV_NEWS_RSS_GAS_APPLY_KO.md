# dev GAS: Google News를 GAS로 받아오는 기능 적용 절차 (2026-12-10 승인)

**대상:** 격리된 **TEST GAS**(nh-staging)만 해당합니다.
- 운영 GAS(스크립트 ID `1WwqTZuH…`)는 절대 수정하지 않습니다.
- 운영 배포 워크플로(`Deploy verified Nhplug…`)도 실행하지 않습니다.

**배경:** Google News가 Cloudflare relay의 요청에 429/503을 간헐적으로 돌려줍니다. 그래서 TEST GAS가 `UrlFetchApp`으로 대신 받아옵니다.

**이미 준비된 것:**
- relay는 배포를 마쳤습니다(dev relay ETag `97ea8edf…`).
- relay는 TEST GAS의 `appVersion`에 `developmentNewsRss:1`이 나올 때만 GAS 경로를 씁니다. 그 전에는 지금처럼 직접 조회합니다.
- GAS 쪽에서 실패하면 relay가 직접 조회로 한 번 되돌아갑니다.

## 적용 순서 (Google 권한 보유자: GPT 또는 사용자)

1. TEST GAS 프로젝트를 엽니다. 운영 프로젝트가 아닌지 스크립트 ID로 먼저 확인합니다.
2. 새 스크립트 파일 `DevNewsRss`를 만들고, 저장소 `gas/DevNewsRss.gs`의 내용을 그대로 붙여 넣습니다(커밋 `cdf7a0a` 이후 판).
3. TEST GAS의 `Security.gs`에 두 곳을 반영합니다. 저장소 `gas/Security.gs`의 해당 줄과 같아야 합니다.
   - `appVersion` 응답의 `readOnly:true}` 바로 뒤에 다음을 추가합니다.
     `,typeof devNewsRssEnabled_==='function'&&devNewsRssEnabled_()?{developmentNewsRss:1}:{}`
   - `if(['nhSnapshotRead',…` 줄 바로 앞에 다음 한 줄을 넣습니다. 이 위치는 세션 확인과 비밀번호 변경 확인 뒤입니다.
     `if(action==='devNewsRss')return jsonResponse(typeof devNewsRssRead_==='function'?devNewsRssRead_(body):{success:false,code:'DEV_NEWS_DISABLED'});`
4. 프로젝트 설정 → 스크립트 속성에 `MYINVEST_DEV_NEWS_RSS` = `true`를 추가합니다.
5. 배포 → 배포 관리에서 **기존 웹 앱 배포를 편집 → 새 버전**으로 저장합니다.
   - 배포 ID와 URL은 그대로 둡니다. 새 배포를 만들지 않습니다.
   - 권한 범위 `script.external_request`는 이미 매니페스트에 있습니다.
6. 확인: `appVersion` 응답에 다음 세 가지가 맞는지 봅니다.
   - `developmentNewsRss:1`이 있습니다.
   - `scriptHash`, `sheetHash`, `sourceDigest`는 이전과 같습니다. 바뀌면 relay가 `RELAY_TARGET_MISMATCH`로 막습니다.

## 되돌리기
- 스크립트 속성 `MYINVEST_DEV_NEWS_RSS`를 `false`로 바꾸거나 지웁니다. 재배포 없이 바로 직접 조회로 돌아갑니다.

## 안전 조건
- 고정된 검색어 2개만 조회합니다. URL은 GAS 안에서 만들고, 호출자가 정할 수 없습니다.
- 응답 본문이 RSS가 아니면 거부합니다. 크기 상한은 1.5MB입니다.
- 결과는 5분 동안 CacheService에 보관합니다. 90KB를 넘는 결과는 보관하지 않습니다.
- 로그에는 토큰, 사용자, 본문을 남기지 않습니다.
- 운영 묶음(`tools/security_patch.py`)에는 이 파일이 없습니다. 운영 `Security.gs`의 라우트 줄은 함수가 없어서 `DEV_NEWS_DISABLED`만 반환합니다.

## 적용 후 확인 (Claude)
- 실제 사이트의 뉴스 요청에서 `Server-Timing`에 `src;desc=gas`가 찍히는지 확인합니다.
- 429/503이 줄었는지, 응답 시간이 어떤지 측정합니다.

## 종목 뉴스 검색 추가(2026-12-30 승인분)

`DevNewsRss.gs` 한 파일만 저장소와 같게 바꾸면(`Security.gs`는 그대로), 같은 스위치(`MYINVEST_DEV_NEWS_RSS`)로 종목 뉴스 검색도 켜집니다.

- relay는 지금도 나오는 `developmentNewsRss:1`을 보고 이 길을 씁니다. 이전 판의 스크립트는 종목 검색을 구글에 묻지 않고 `DEV_NEWS_BAD_REQUEST`로 거절하므로, 반영 전에는 지금처럼 직접 조회만 되는 것과 같습니다.
- 요청은 `action, q, stock`(`ko` 또는 `en`)만 받고, 검색말은 relay가 만드는 모양(따옴표로 묶은 이름, 정해 둔 낱말, 날짜 범위)일 때만 읽습니다. 그 밖은 `DEV_NEWS_QUERY_DENIED`입니다.
- 로그인 확인과 비밀번호 변경 확인 뒤에만 실행되는 것은 기존 경로와 같습니다. 검색말에는 종목 이름이 들어가므로 기록(log)에 남기지 않습니다.
- 되돌리려면 이 파일을 이전 버전으로 되돌립니다. 스위치를 끄면 AI 뉴스가 쓰는 기존 경로도 함께 꺼집니다.
