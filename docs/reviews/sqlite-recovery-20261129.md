# MY INVEST V2 — SQLite 이관·복구 검증 (2026-11-29)

**합성 자료를 담은 실제 임시 SQLite 파일 시험 32건 PASS. 실제 운영 이관은 NOT_RUN.**

## 재사용한 구현

기준 로컬 커밋: `1b123c6d7afc3cfbe8f775bc922bd3cee8a5fa5b`.

- `server/private-market-sqlite-v1.cjs`: 신뢰할 수 있는 로컬 Node 호스트용 저장소. 0700 디렉터리·0600 파일, 원자적 트랜잭션, SQLite DELETE 저널 사용.
- `server/archive-row-store-v1.cjs`: 기존 뉴스 보관 JSON을 최초 성공 쓰기에서 행 단위로 이관. 일반 KV와 다른 스트림은 보존.
- 기존 `archive-row-store-v1.test.cjs`, `market-collection-host-v1.test.cjs` 재사용.
- 추가 파일은 `tests/sqlite-recovery-rehearsal.test.cjs`와 이 검증 문서뿐이다. 제품·인증·게시 코드는 변경하지 않았다.

계좌·앱 전체 데이터 이관이나 운영 백업 서비스를 새로 만들지 않았다. 기존 설계 문서의 분리된 비공개 저장소와 승인 경계를 유지했다.

## 결과

| 검증 | 결과 |
|---|---|
| 기존 행 단위 이관 회귀 | 8 PASS |
| 기존 저장소·수집 호스트 회귀 | 17 PASS |
| 추가 실제 파일 복구 리허설 | 7 PASS |
| 합계 | 32 PASS / 0 FAIL |

추가 7건은 다음을 확인한다.

1. 닫힌 기존 JSON 형식 DB 사본 복원: 복사한 파일 SHA-256과 복원 직후 파일 SHA 일치, 논리 데이터 SHA 일치.
2. 닫힌 행 단위 DB 사본 복원: 같은 검사 및 0600 권한 확인. 새 자료가 들어간 원본 DB를 덮어쓰지 않고 별도 임시 경로로 복원.
3. 뉴스 이관 트랜잭션 중 자식 프로세스 **SIGKILL**: SQLite 재시작 후 기존 JSON·일반 KV 유지, 부분 이관 행 0개.
4. 커밋 완료 직후 **SIGKILL**: 재시작 후 커밋된 이관 행·일반 KV 유지.
5. 독립 저장소 핸들의 쓰기 경합: 잠금 실패를 성공으로 처리하지 않으며, 롤백 후 정상 조회 회복.
6. 손상된 복원 후보: 열기 거부, 정상 원본·백업 및 손상 후보 원문 바이트 보존.
7. 공개 파일 권한 또는 연결된 사이드카: 열기 거부, 원본 유지.

두 형식의 복원 데이터는 동일한 논리 해시 `5716215d3b5a2305c5b5c661a127e2f5262d9cb6c111663fae800edb59aa0a0e`를 갖는다. 이는 **합성 자료**의 정렬된 객체 키·보존된 배열 순서를 기준으로 계산한 해시다. 실제 사용자 자료의 해시가 아니다. 파일 해시는 `verification.json`의 두 영수증에 별도로 기록했다. 복원 후 `PRAGMA integrity_check`가 `ok`, `foreign_key_check`가 빈 결과임을 확인했다.

## 명령과 실행 환경

```sh
node tests/sqlite-recovery-rehearsal.test.cjs
node tests/archive-row-store-v1.test.cjs
node tests/market-collection-host-v1.test.cjs
node --check tests/sqlite-recovery-rehearsal.test.cjs
git diff --check
```

Node v24.22.1 / SQLite 3.53.4 / Linux. 원격 CI의 Node 22에서 실행한 결과로 표현하지 않는다.

처음 추가 시험에 문법 오류가 있어 수정했다. 이후 제한된 샌드박스에서 자식 프로세스 출력 전달이 막혀 강제 종료 시험 2건이 준비 신호 대기 중 실패했다. DB를 쓰지 않는 최소 자식 프로세스에서도 재현됐고, 자식 프로세스를 실행할 수 있는 환경에서는 준비 신호와 복구 시험이 통과했다. 이 과정에서 제품 DB 코드를 바꾸거나 실패한 검사를 제거하지 않았다. 수정 전 로그와 최종 로그를 모두 보존했다.

`node --test` 런처 출력은 파일 수를 보고했으므로 최종 건수는 각 스크립트를 직접 실행한 7·8·17건의 로그에서 집계했다. 이 범위 밖의 Node/Python/브라우저 전체 시험은 제품 실행 코드가 동일하므로 반복하지 않았다.

## 보호·한계

- DB는 저장소·웹 루트 밖의 0700 임시 폴더에서 생성하고 시험 후 제거했다. 합성 원문·설정만 사용했다.
- 실제 API·NH·계좌·주문 호출 0건. 원격 push·PR·게시·운영 변경 0건.
- GAS·Worker·Sheets·Properties·인증정보·공유 권한·실제 보관함 변경 0건.
- 정상 종료한 SQLite DELETE 저널 DB의 **오프라인 사본 복구**만 시험했다. 열린 DB 단순 복사, WAL 실시간 백업, 클라우드 저장소, 전원 장애, 디스크 고장, 다중 프로세스 동시 쓰기 내구성을 검증한 것은 아니다.
- 실제 대상 DB·권한·용량·호환 런타임·서버 구성·복구 목표는 미검증이다. 실제 이관 또는 운영 적용을 시작하지 않는다.
- 앞선 900.774초 브라우저 안정성 결과는 별도 증거로 보존한다. 이번 시험으로 실제 뉴스 제공처의 저장·분석 허가나 07:00 원문 자동 전달을 검증했다고 주장하지 않는다.

## 원자료

`/workspace/myinvest-final-validation-20261128/sqlite-recovery/`의 `verification.json`, `rehearsal-evidence.log`, `archive-regression.log`, `host-regression.log`, 수정 전 로그 및 `SHA256SUMS.txt`를 참조한다. 전체 실환경 검증의 상태는 실제 API·원격 CI·실기기·운영 이관이 남아 **PARTIAL**이다.
