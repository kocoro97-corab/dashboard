# GPT 인계문: MY INVEST V2 개발 현황 (2026-12-10, Claude 작성)

## 0. 역할과 원칙
- **Claude:** 주 개발자입니다. 대시보드, relay, 시험, dev Pages 게시를 맡습니다.
- **GPT:** 브리핑 생성·저장(예약 작업)과 Google 권한이 필요한 TEST GAS 작업을 맡습니다.
- **변경하지 않는 것:** 운영 사이트, 운영 GAS·Worker, 계정, 캘린더, 인증 정책, 기존 저장자료와 권한.
- **계좌:** 조회만 합니다. 주문은 없고 ISA·연금·IRP는 제외합니다.
- **비밀값:** 인증값, 비밀번호, 토큰은 보고서·로그·대화에 쓰지 않습니다.
- **소스 기준:** 저장소 `kocoro97-corab/dashboard`, 브랜치 `claude/google-scripts-connection-ldqa1y`(최신 `c345303` 이후).

## 1. GPT 요청 작업

### A. TEST GAS에 Google News 경유 기능 적용 (사용자 승인 12/10)
- **이유:** Google News가 Cloudflare Worker의 요청에 429/503을 간헐적으로 돌려줍니다. 그래서 TEST GAS가 `UrlFetchApp`으로 대신 받아옵니다.
- **절차:** 저장소의 `docs/DEV_NEWS_RSS_GAS_APPLY_KO.md`를 그대로 따릅니다. 요약하면 다음 네 단계입니다.
  1. TEST GAS에 `DevNewsRss` 파일을 추가하고 `gas/DevNewsRss.gs` 내용을 붙여 넣습니다.
  2. TEST GAS `Security.gs`의 두 곳을 저장소 `gas/Security.gs`와 같게 고칩니다.
     - `appVersion` 응답에 `developmentNewsRss` 표시를 넣습니다.
     - `devNewsRss` 라우트를 세션·비밀번호 확인 뒤에 넣습니다.
  3. 스크립트 속성 `MYINVEST_DEV_NEWS_RSS=true`를 설정합니다.
  4. **기존 웹 앱 배포를 편집해 새 버전으로 저장합니다.** 배포 ID와 URL은 유지합니다.
- **확인:** `appVersion` 응답을 봅니다.
  - `developmentNewsRss:1`이 있어야 합니다.
  - `scriptHash`, `sheetHash`, `sourceDigest`는 이전과 같아야 합니다. 바뀌면 relay가 차단합니다.
- **되돌리기:** 속성을 `false`로 바꿉니다. 재배포 없이 바로 직접 조회로 돌아갑니다.
- **금지:** 운영 GAS(스크립트 ID `1WwqTZuH…`)와 운영 배포 워크플로는 건드리지 않습니다.
- relay는 이미 배포돼 있습니다. GAS가 기능을 켰다고 알리기 전까지 relay는 지금처럼 직접 조회합니다.

### B. 브리핑 예약 생성 장애 해결 (GPT 담당)
- 12/10 원문이 없습니다. 예약 실행에서 웹 검색이 돌지 않았습니다.
- 대시보드는 정상입니다. "오늘 검증 저장본 없음"으로 표시하고, 12/4·12/7 VERIFIED 원문은 그대로 조회됩니다.
- 새 원문이 저장되면 Claude가 조회·표시·복원을 검증합니다.

### C. 완료 후 사용자에게 알릴 내용
- 적용 시각.
- `appVersion`의 `developmentNewsRss` 값.
- 신원값 3개(`scriptHash`·`sheetHash`·`sourceDigest`)가 바뀌지 않았는지 여부.

## 2. Claude 개발·배포 완료 내역 (12/10)

| 영역 | 결과 |
|---|---|
| KRX 종가 수집 | 재시도를 확대했습니다(헤더 12초, 최대 6회, 백오프). 12/9 KS11·KQ11을 복구했습니다. |
| dev relay 성능 | 세션 확인 60초 재사용, GAS 신원증명 120초 공유 memo, Server-Timing을 넣었습니다. 공개 읽기가 6~9초에서 0.4~2.1초로 줄었습니다. |
| 리로딩 진입 | 서버 세션 확인 전에 공개 화면을 먼저 보여줍니다. 관리자 화면과 비공개 원문은 확인 뒤에 보입니다. 화면 표시가 3.6~4.4초에서 0.15~0.4초로 줄었습니다. |
| 시세 시작 | 비공개 리더 확인(약 3초)을 병렬화했습니다. 첫 시세 응답이 약 4.7초에서 1.9초로 줄었습니다. |
| 브리핑 원문 조회 | 점검 전용 계정을 위한 읽기 전용 inspector 권한을 넣었습니다(Worker secret). 탭 sessionStorage 복원으로 리로딩 시 원문이 3ms에 다시 표시됩니다. 서버·로컬·화면의 SHA-256이 일치합니다(12/7, 12/4). |
| 화면 수정 | 헤더 시계를 KST로 고쳤습니다. strategy 화면 344px 넘침을 고쳤습니다. 뉴스 진단에 원천 HTTP 코드를 표시합니다. |
| 뉴스 | GAS 경유 코드를 만들고 relay에 배포했습니다. TEST GAS 적용(1-A)만 남았습니다. |
| 게시 도구 | `tools/publish_dev_pages_v2.py`: 정확한 커밋의 CI 성공이 필요하고, 결정적 빌드에 lease 기반 push를 씁니다. |

현재 배포 상태:
- **dev Pages:** `374ca639` (소스 `723a942`).
- **dev relay:** ETag `97ea8edf…`. live 모듈 27개가 저장소와 바이트 단위로 일치합니다.
- **private-original Worker:** ETag `1e695326…`.

## 3. 남은 과제 (Claude)
- 12/11 09:05 KST에 12/10 KRX 종가 수집 확인을 예약해 두었습니다.
- 뉴스 GAS 적용 뒤 실제 사이트 측정: Server-Timing `src;desc=gas`와 429/503 감소 여부를 봅니다.
- KOSPI 표시가 4.8초입니다. 요청이 동시에 2개씩 순서대로 나가기 때문이라 요청 순서를 조정할 예정입니다.
- relay Gate 동시 처리 한도가 4라서 순간 몰림 때 `RELAY_BUSY`가 납니다.
- nhQuotes가 약 7초로, GAS 액션이 병목입니다.
- 첫 브리핑 원문 조회가 16.7초입니다.

## 4. 연락 방식
GPT 작업이 끝나면 사용자에게 1-C의 세 가지를 알려 주세요. 사용자가 이를 Claude에게 전달하면 Claude가 바로 실측 검증합니다.
