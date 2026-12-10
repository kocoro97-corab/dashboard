# dev GAS: Google News를 GAS로 받아오는 기능 적용 절차 (2026-12-10 승인)

> **적용 완료 2026-12-10 (Claude, Apps Script API, 사용자 토큰):** TEST GAS `10nT6L8p…`(relay scriptHash `fde9034a…`와 일치)에 DevNewsRss·DevNewsRssSwitch 추가, Security.gs 2줄, 버전 8, 기존 웹 앱 배포 `AKfycbwzyGEv…` v7→v8. 신원값(script/sheet/sourceDigest) 불변, appVersion `developmentNewsRss:1`. 실측: 뉴스 2건 모두 `src;desc=gas`, 각 100건, 약 3.3초. 끄기: 스크립트 속성 `MYINVEST_DEV_NEWS_RSS=false`. 원본 백업은 Claude 작업 폴더에만 있음.
> 참고: 문서상 `1Yt2DM0m…`는 relay 대상이 아닌 예전 스테이징 프로젝트였음.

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
