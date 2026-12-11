# publicFetchBatch v1 — 공통 호출 계약 및 후보 (2026-12-11, Claude)

브랜치 `fix/claude-dev-relay-batch-20261211` · 운영/개발 Worker·Pages 미배포 · main 미병합

## 1. 범위
- `relay/worker/dev-relay-candidate/` : 현재 개발 중계(dev relay, ETag 009b4c21) 27개 모듈 사본. `active-worker-1fd5de3a.mjs` 한 파일만 변경.
- `js/transport.js`, `js/dev_connect.js` : 공통 전송 계층 일괄조회.
- 시험: `tests/dev-relay-public-batch.test.cjs`(13), `tests/transport-public-batch.test.cjs`(12).

## 2. 호출 계약 (코로·GPT 공통)
요청 `POST /api` (기존 publicFetch와 동일 헤더: Authorization Bearer, 개발 클라이언트 헤더)
```json
{"action":"publicFetchBatch","urls":["https://...","https://..."]}
```
- 키는 `action, token(선택), urls` 만 허용. `urls`: 1~12개, 중복 금지, 모두 기존 허용목록 URL. 하나라도 불허 → 403 `RELAY_PUBLIC_URL_DENIED`, 형식 오류 → 400. 이 경우 원천 호출 0회.
- 세션 확인 1회(기존 60초 양성 재사용 정책 그대로, 실패는 재사용 안 함). 세션 없음 → 401 `AUTH_REQUIRED`.
- 호출량 제어: 게이트 1개 임대(lease), 분당 한도에는 `units = urls.length` 만큼 차감(전체 240, IP당 120). 초과 → 429 `RELAY_RATE_LIMIT`.

응답 200
```json
{"success":true,"items":[
 {"url":"...","ok":true,"text":"...","source":"direct|gas","receivedAt":1765...},
 {"url":"...","ok":false,"code":"RELAY_PUBLIC_FAILED","upstreamHttp":503}
]}
```
- `items[i].url === urls[i]` 순서 보장. 항목별 출처(source)·수신시각(receivedAt)·오류코드 유지. `upstreamHttp`는 `RELAY_PUBLIC_FAILED`일 때만.
- 항목 오류코드: `RELAY_PUBLIC_FAILED`, `RELAY_REDIRECT_DENIED`, `RELAY_UPSTREAM_NETWORK`(시간초과 포함), `RELAY_RESPONSE_TOO_LARGE`.
- 제한: 최대 12개 / 전체 병렬 6 / 공급자별 병렬(Google News 2, Yahoo 2, Daum 1, Naver 계열 3, 기타 1) / 응답 합계 4MB(초과 항목만 TOO_LARGE) / 22초 마감(끝난 항목은 반환, 미완료만 NETWORK).
- 지원 여부: `appVersion` 의 `developmentPublicBatchVersion:1`, `developmentPublicBatchMax:12`. 미광고 시 클라이언트는 개별 publicFetch만 사용(호환).

## 3. 클라이언트 동작 (transport.js)
- 조건: relay·persistent·devSession·publicMarket·배치 광고(v1) 모두 충족 + 같은 endpoint·토큰·접근코드.
- 같은 동기 턴에 들어온 publicFetch를 대기열에서 묶어 물리요청 1회, 임대 1개. 나머지는 "동승(rider)"으로 임대를 차지하지 않음. 물리 한도 2는 그대로.
- 각 호출자는 개별 publicFetch와 동일한 형태의 Response를 받음 → 기존 중복제거(publicPending), 공유 수신, 저장자료 우선(salvage), 429/503 쿨다운, 화면이탈·로그아웃·권한폐기 시 늦은 응답 차단(`current()`)이 항목별로 그대로 동작.
- 부분 실패: 실패 항목 호출자만 오류. 다음 재조회 시 해당 URL만 개별/소규모로 다시 요청(전체 재수신 없음).
- 묶음 단위 401/429/503/형식 오류: 모든 호출자에게 동일 전달(추측으로 부분 성공 처리 안 함). 네트워크 오류: 모두 거부, 이후 조회 정상.
- URL 1개만 모이면 기존 `publicFetch` 그대로 전송.
- `readState()`에 `leases, batchRiders, batches, batchedItems` 추가.

## 4. A01 중계 원인 수정 (같은 후보에 포함)
- 원인: TEST GAS v16은 단축명 `선물 2703월(kp)`를 정상 반환하나, 개발 중계 `futureResult`가 `/코스피200|KOSPI200/`만 허용 → 오류 없이 기본값 `NH_NO_PRICE` 생성.
- 수정: A01은 `KOSPI200` 또는 `^선물(YYMM)월(kp|(kp)|[kp])$` 이고 YYMM이 만기와 일치할 때만 허용. A06 규칙 불변. 이름 불일치는 `NH_CONTRACT_NAME`으로 구분.
- 가격·상품코드·만기 검증 완화 없음.

## 5. 검증
- 중계 13/13: 순서, 부분실패, 병렬상한(전체≤6, Yahoo≤2, Naver≤3), 크기상한, 마감, 허용목록, 세션 실패 비재사용, 게이트 units, 개별 publicFetch 불변, A01/A06 이름.
- 클라이언트 12/12: 묶음 1회, 부분실패 후 실패분만 재요청, 429 쿨다운, 401/형식오류, 네트워크 오류, 최대개수 분할·물리임대≤2, 중복 URL, 경로변경·로그아웃 시 늦은 응답 차단, 다른 세션 미동승, 비활성 시 기존 동작, 비공개 조회 미포함.
- 전체 회귀: Node 시험 전체 통과, Python 618 통과, JS/GS 구문 통과, 브라우저 4종(persistent relay, public market, relay busy, dev connection errors) 통과.
- 합성 실측(실제 Worker 핸들러 브리지, 1440px, 광고 on/off 비교):

| 화면 | 기존 물리요청 | 일괄 | 묶음 크기 |
|---|---|---|---|
| 홈 | 12 | 7 | 5, 2 |
| 시장 | 5 | 2 | 3, 2 |

  합성 응답은 즉시 반환되므로 실제 지연 개선폭은 미측정. 최대 대기 38→80ms(합성).

## 6. 미완료·승인 필요
- 개발 중계 배포(후보 반영)는 별도 승인 필요. 배포 전까지 클라이언트는 광고가 없어 기존 동작.
- 실서비스 지연·묶음률 측정은 배포 후 09:12/15:50 측정에 포함 예정.
- 동시성 창은 같은 동기 턴(마이크로태스크)만 묶음. 모듈별 비동기 시점이 다른 요청은 별도 묶음 — 실측 후 필요 시 조정 검토.

## 7. 개발 중계 배포 (2026-12-11 10:26 KST, 사용자 승인)
- `myinvest-v2-dev-relay` 버전 fd18d790 (ETag 2cf98923). 직전 b2676a73 (ETag 009b4c21). 복구 = b2676a73 100% 배포.
- 27개 모듈 중 `active-worker-1fd5de3a.mjs` 1개만 변경, 바인딩·비밀값·5분 스케줄 유지. RelayGate 저장 유형(sqlite) 명시 필요했음(첫 업로드는 거부되어 변경 없음).
- 무인증 확인: 일괄조회 무세션 401, 허용목록 외 403, 빈 목록 400. appVersion에 v1/12 광고.
- Pages 미배포: 게시 화면은 아직 개별 조회. 아래 실측은 게시 페이지에서 transport.js·dev_connect.js만 로컬로 바꿔 끼운 결과(게시본과 기준본 해시 동일 확인).

## 8. 실측 (실제 개발 페이지·개발 중계, 홈 새로고침 3회씩, 412px)
| | 기존 | 일괄 |
|---|---|---|
| 중계 요청 수 | 11 | 7 |
| 공개 물리요청 | publicFetch 7 | 묶음 1 + 개별 2 |
| HTTP 오류 | 0 | 0 |
| KOSPI 표시(ms) | 2356 / 8374 / 4630 | 3522 / 8372 / 7428 |
- 요청 수는 36% 감소. 표시 시간은 회차별 편차가 커서 3회로는 개선을 판단할 수 없음(개선 미확인). KOSPI 실시간 조회 자체가 6.7~13.3초 시점에 나가는 구조가 지연의 주원인으로 보이며 이는 일괄조회 범위 밖.

## 9. 개발 Pages 게시 (2026-12-11, 사용자 승인)
- 원본 `bee6c7e` = 직전 게시 원본 81a1f0d + transport.js·dev_connect.js(+시험). CI 48691766228 성공.
- `tools/publish_dev_pages_v2.py`: 교체 2개, 파생 3개, 보존 8개 변경 없음. dev-pages 98d4d88 → eaf7370, 원격 확인 VERIFIED, 서빙 파일 해시·sourceCommit 일치.
- 복구: dev-pages를 98d4d88로 되돌리는 게시(같은 도구, 원본 81a1f0d).
- 게시 화면 실측(412px): 홈 3회 요청 7/7/6(기존 11), 오류 0. 시장 2회 요청 8/8, 오류 0. KOSPI 표시 2506/6992/8319ms(편차 큼, 개선 판단 보류).
