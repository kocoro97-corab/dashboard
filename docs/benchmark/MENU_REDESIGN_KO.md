# 메뉴별 재설계 기준 및 공유 데이터 계획 (2026-12-11)

원칙
1. 각 화면은 투자자가 그 메뉴에서 답을 얻으려는 질문에서 출발하고, 그 질문에 필요한 데이터만 시각화한다.
2. 데이터는 화면과 분리된 공유 데이터 계층에서 한 번 조회해 모든 화면이 공유한다. 화면 구성은 데이터 보유 여부에 끌려가지 않는다.
3. 판단 → 근거 → 상세 순서(요약 먼저, 상세는 펼침·이동). 빈 칸·중복 표기 최소화. 넓은 화면은 다단, 좁은 화면은 우선순위 1단 + 접힘.
4. 사실·관측시각·출처는 유지하되 한 곳에 모으고 펼쳐 본다(실시간이 아니면 그 사실을 표시).

메뉴 매핑(현재 → 로드맵): 홈→① HOME · 글로벌 시장→② · 산업·테마→③ · 종목 분석→④ · 내 계좌관리→⑤ · 투자 전략+뉴스·이벤트→⑥ · 설정+검증·진단→⑦

---

## ① HOME — "지금 시장과 내 계좌, 오늘 할 일은?"
상세: HOME_BENCHMARK_KO.md. 필요 데이터: quotes.core, quotes.macro, themes.day, flow.kr, breadth.kr, calendar.near, strategy.today, portfolio.risk, data.status

## ② 글로벌 시장 — "위험선호인가 회피인가, 무엇이 움직이는가?"
| 벤치마크 | 가져올 장점 |
|---|---|
| Koyfin 시장 대시보드 | 자산군(주식·금리·환율·원자재·변동성)별 소형 표를 한 화면 격자로 |
| TradingView Markets | 지역 탭(미국·한국·아시아), 금리 곡선/히트맵 |
| Finviz | 시장 폭(상승/하락·신고/신저·이평 위 비율) |
구성: 위험선호 판정 띠(VIX·달러·금리·SOX 방향 조합) → 자산군 격자(값·등락·5일 스파크라인) → 금리(2Y·10Y·장단기차) 미니 차트 → 시장 폭·TICK → 선물(장 전후)
데이터: quotes.core, quotes.macro, rates.curve, series.daily(스파크라인), breadth.kr/us, tick.us, futures.kr

## ③ 산업·테마 — "돈이 어디로 몰리고, 그 흐름이 지속·확산되나?"
| 벤치마크 | 가져올 장점 |
|---|---|
| Finviz/TradingView 히트맵 | 면적=거래대금, 색=등락 트리맵(이미 일부 구현) |
| RRG(상대 회전 그래프)류 | 상대강도×모멘텀 4분면(주도·약화·부진·개선)과 꼬리 궤적으로 지속성 표현 |
| 토스 시장 탭 | 주도 테마 → 대표 종목으로 즉시 이동 |
구성: 기간(1·5·20일) 전환 히트맵 → 강도 4분면(상대강도·모멘텀, 1·5·20일 궤적) → 주도 테마 순위(거래대금 비중·상승 확산률) → 선택 테마 종목표
데이터: themes.day, industries.day, series.daily(테마·업종 기간 성과), quotes.stocks

## ④ 종목 분석(발굴) — "오늘 볼 후보는 무엇이고, 어디서 사고 어디서 판다?"
| 벤치마크 | 가져올 장점 |
|---|---|
| Finviz 스크리너 | 프리셋(거래대금 급증·신고가·RSI) 한 번 클릭, 결과표 밀도 높게 |
| TradingView 스크리너 | 열(지표) 선택·저장, 결과에서 차트로 바로 |
| Finviz 히트맵 → TradingView 차트 | "1차 필터 → 차트 확인" 흐름 |
구성: 단타/스윙 탭 + 프리셋 칩 → 후보표(편입 사유·RS·거래대금 배수·RSI·신고가) → 선택 종목 차트(이평·지지/저항) + 진입·손절·목표 카드 → 탈락 사유 로그
데이터: quotes.stocks, series.daily, themes.day(소속 테마), candidates.scan, strategy.levels

## ⑤ 내 계좌관리(포트폴리오) — "내 돈이 어디에, 얼마나 위험하게 있나?"
| 벤치마크 | 가져올 장점 |
|---|---|
| Sharesight | 분산(자산·국가·업종) 리포트, 최대낙폭·위험조정수익(RoMaD) |
| Stock Rover | 보유종목 성과 지도(면적=비중, 색=손익) |
| Koyfin 위젯 | 계좌 합계·일간 변화 상단 고정 |
구성: 합계·일간 손익·위험 경고 띠 → 보유 지도(비중×손익) → 비중·집중도(업종·국가) → 종목별 위험(낙폭·손절선 거리·변동성)과 대응전략 → 거래 원장
데이터: portfolio.holdings, portfolio.ledger, quotes.stocks, series.daily(낙폭·변동성), strategy.levels
보안: 계좌·보유 데이터는 공유 계층에서도 인증 사용자 메모리 전용(공유 캐시 금지 유지)

### ⑤-2 투자 코치 (사용자 지시 반영) — "내 평균단가에서 어떻게 대응하고, 내 습관은 무엇을 고쳐야 하나?"
| 기능 | 내용 | 기존 자산 | 보완 |
|---|---|---|---|
| 평균단가 기반 종목 전략 | 보유 종목별 평균단가 대비 손익, 손익분기·손절선·분할매도/추가매수 구간, 현재 국면·테마 강도와 결합한 대응(보유·축소·청산 검토) | integrated-strategy-engine(avgPrice 손익·hold/reduce/exit 검토), strategy-risk-capacity-v1(위험 한도) | 평균단가 대비 가격대 지도(손절·분기·목표)를 차트에 시각화, 추가매수 시 새 평균단가·위험 증가 계산 |
| 매매정보 관리 | 거래 원장(체결·수수료·세금), 증권사 공식 파일 가져오기, 종목·전략 태그 | account-trade-history-v1, official-trade-file-v1 | 원장 기준 실현·미실현 손익 일치 검증, 거래별 진입 사유 태그 |
| 투자 패턴 분석 | 승률·손익비, 보유기간, 손절 지연·조기 익절, 추격매수, 과매매, 요일·시간대·국면·테마별 성과 | page-invest-coach-v1(전략·방식·국면·요일·보유·통화별 성과, 검토 우선순위), strategy-performance-v1 | 행동 패턴 지표(손절 지연·추격·과매매) 추가, 기간별 추이 |
| 보완·발전 방향 | 약점 패턴별 구체 규칙 제안(예: 손절선 도달 후 평균 n일 지연 → 자동 경고), 개선 추적 | 검토 우선순위 | 제안 → 실천 여부 → 결과 추적 루프 |
| 패턴 맞춤 투자 제안 | 내 성과가 좋은 방식·국면·테마에 맞는 ④ 후보만 우선 제시, 약한 패턴은 경고 | opportunity-review-queue, 후보 스캔 | 후보 점수에 개인 성과 가중 |
구성: 상단 코치 요약(오늘 대응 필요 종목 수·가장 큰 약점 1개) → 보유 종목 카드(평균단가 대비 가격대 막대 + 대응) → 패턴 대시보드(손익비·보유기간 분포·행동 지표) → 개선 과제 목록 → 맞춤 후보
데이터: portfolio.holdings·ledger(인증·비공유), quotes.stocks, series.daily, strategy.levels, candidates.scan, themes.day
원칙: 개인 계좌·거래 데이터는 브라우저 인증 세션 안에서만 계산(외부 전송·공유 캐시·저장소 기록 금지 유지). 제안은 규칙 기반 계산과 근거 표시, 주문 기능 없음. 외부 AI 연동은 별도 승인 사항.

## ⑥ 투자 전략 + 뉴스·이벤트 — "오늘 무엇이 시장을 움직이고, 나는 어떻게 대응하나?"
| 벤치마크 | 가져올 장점 |
|---|---|
| Perplexity Finance | "왜 움직였나" 요약 + 출처 링크 |
| LSEG 시장 동인 대시보드 | 급등락 종목과 촉매 뉴스 짝지어 표시 |
| TradingView 캘린더 | 경제·실적 일정 소형 목록, 중요도 표시 |
구성: 오늘의 전략 요약(브리핑 핵심 3줄 + 시나리오) → 시장 동인(급등락 ↔ 뉴스) → 일정(오늘·내일, 중요도) → 브리핑 날짜·시간 팝업 원문(완료) → 전략 성과
데이터: briefings.index/original(인증), news.feed, calendar.near, quotes.stocks, strategy.today, strategy.performance

## ⑦ 설정 + 검증·진단(시스템·데이터) — "지금 보이는 숫자를 믿어도 되나?"
| 벤치마크 | 가져올 장점 |
|---|---|
| 상태 페이지(서비스 상태판)류 | 원천별 정상/지연/실패 신호등, 최근 실패 시각 |
구성: 원천별 상태 신호등(최종 수신·지연·실패·재시도) → 공유 데이터 계층 캐시 현황(데이터셋별 유효시간·적중률·요청 수) → 브리핑 무결성(SHA-256) → 설정
데이터: data.status(공유 계층이 자동 생성)

---

## 공유 데이터 계층 — 데이터셋 목록

| 데이터셋 | 내용 | 사용 메뉴 | 현재 조회 코드 | 유효시간(안) | 상태 |
|---|---|---|---|---|---|
| quotes.core | 국내·미국 지수 | ①②③ | market.js 시세 레인 | 30초 | 있음 |
| quotes.macro | 환율·금리·VIX·금·WTI | ①② | market.js | 30초~5분 | 있음(금·WTI 카탈로그) |
| futures.kr | KOSPI200·KOSDAQ150 선물 | ①② | NH 선물 | 30초 | 있음 |
| rates.curve | 미 2Y·10Y, 국내 채권 | ② | 일부(10Y) | 5분 | 일부 |
| flow.kr | 외국인·기관·개인 순매수 | ①② | market.js readMarketFlow | 30초(장중) | 있음 |
| breadth.kr / us | 상승·하락 수, 거래대금, 신고/신저 | ①② | 없음 | 1분 | 원천 확인 필요 |
| tick.us | NYSE TICK | ② | 없음(미수신) | 1분 | 원천 확인 필요 |
| themes.day | 테마 등락·거래대금·대표 종목 | ①③④ | themes.js fetchTopThemes | 10분 | 있음 |
| industries.day | 업종 등락·거래대금 | ③ | industry-data.js | 10분 | 있음 |
| series.daily | 지수·업종·종목 일봉 | ②③④⑤ | final-public-series(IDB) | 거래일 | 있음 |
| quotes.stocks | 개별 종목 시세 | ③④⑤⑥ | market-data-v2 | 30초 | 있음 |
| candidates.scan | 단타·스윙 후보 | ④① | 단타·스윙 분석 | 10분 | 있음 |
| strategy.today / levels / performance | 전략·진입·손절·성과 | ①④⑤⑥ | integrated-strategy-engine 등 | 이벤트 | 있음 |
| calendar.near | 경제·실적·휴장 일정 | ①⑥ | economic/earnings-calendar | 1시간 | 있음 |
| news.feed | 뉴스 | ⑥ | market.js(RSS) | 5분 | 있음 |
| briefings | 브리핑 목록·원문 | ⑥① | briefing-browser-v2 | 세션 | 있음(인증) |
| portfolio.holdings / ledger | 계좌·보유·거래 | ⑤① | account 모듈 | 세션 | 있음(인증·비공유) |
| data.status | 원천별 상태 | ⑦ 전 메뉴 | 공유 계층이 생성 | 실시간 | 신규 |

조회 순서(사용자 지시) — 기존 선조회 로직 확장
- 1순위: 현재 메뉴의 보이는 칸 데이터(포그라운드). 진행 중에는 백그라운드 조회 일시 정지(기존 `MYInvestForegroundRead` hold).
- 2순위: 현재 메뉴 조회 완료 후, 메뉴를 선택하지 않았어도 사용 빈도 높은 데이터셋부터 백그라운드 순차 조회 → 다른 메뉴 진입 시 즉시 게시.
- 기존 자산: `js/view-idle-preload.js`(MYInvestIdlePrefetch: 포그라운드 완료 후 유휴 750ms 시작, 대상별 재조회 대기시간, 포그라운드 우선 hold, 화면 숨김 시 중단, 결과 통계) + `app-shell.js` 연결 + `MYInvestSectorWarm`(benchmark·market-inputs) + 계좌 예열(warmAccount, 인증 조건 유지).
- 확장: ① 대상을 페이지 고정 목록 → 데이터셋 목록으로 일반화(themes·industries·calendar·news·candidates 추가) ② 순서 = 메뉴 사용 빈도(브라우저 내 메뉴별 방문 횟수만 저장, 개인정보 없음) × 데이터셋 공유 수 ③ 각 데이터셋 유효시간 내면 건너뜀(재요청 0) ④ 동시 1~2건·장중 시세 우선 등 기존 상한 유지.
- 측정: 메뉴 첫 게시 시간(선조회 전/후), 백그라운드 요청 수, 재사용률을 ⑦ 시스템 화면과 성능 측정 스크립트에 표시.

세션 유지 중 즉시 표시(사용자 지시)
- 로그인 세션이 유지되는 동안 조회된 데이터는 메뉴 전환·새로고침(리로딩) 후에도 초기화하지 않고 즉시 표시한다.
- 실시간 변화 데이터(시세·선물·수급 등)는 마지막 값을 "이전 수신 · 시각"으로 즉시 보여주고 곧바로 갱신(표시 후 재검증).
- 비실시간 데이터(테마·업종 당일 집계, 일봉, 일정, 뉴스, 후보, 브리핑 목록)는 유효시간 내면 재조회 없이 그대로 사용.
- 보관: 공개 데이터는 브라우저 IndexedDB에 세션 토큰 범위로 저장(기존 final-public-series IDB 방식 확장), 로그아웃·세션 만료·토큰 변경 시 전부 삭제.
- 개인 데이터(계좌·보유·거래·비공개 브리핑): 현재 정책은 메모리 전용 → 메뉴 전환 시에는 유지, 새로고침 시에는 재조회. 새로고침 후 즉시 표시를 위해 브라우저 세션 저장을 허용할지는 보안 정책 변경이므로 별도 승인 필요.

계층 동작
- 화면은 `need(['themes.day','flow.kr'])`처럼 필요 데이터만 선언 → 계층이 유효시간 내 재사용, 진행 중 요청 합류(중복 0), 화면 이탈 시 구독만 해제.
- 우선순위: 보이는 칸 > 접힌 칸(펼칠 때) > 미리받기(유휴 시간).
- 기존 ctx.once·전역 저장(THM·INV·Q)을 데이터셋 어댑터로 감싸 점진 이전. 새 외부 원천·Worker 변경 없음.
- 계좌·브리핑 원문 등 개인자료는 기존 인증 조건 유지, 공유 캐시 금지 그대로.
- 검증: 메뉴 순회(HOME→②→③→HOME) 시 유효시간 내 재요청 0건, data.status로 요청 수·적중률 표시.

## 진행 순서(각 단계 CI·게시 1회)
1. D1 공유 데이터 계층 골격 + 기존 데이터셋 어댑터(quotes·themes·industries·flow·calendar) + 기존 선조회(view-idle-preload) 확장: 사용 빈도 순 백그라운드 조회 + data.status
2. HOME(H1 배치 + H2·H3 데이터 칸) — 계층 사용 첫 화면
3. ② 글로벌 시장 → ③ 산업·테마 → ④ 종목 → ⑤ 계좌 → ⑥ 전략·뉴스 → ⑦ 시스템
4. 원천 확인 필요 항목(시장 폭·TICK·국내 채권)은 무료 원천 확인 후 별도 제안

## 출처
- 공통/HOME: HOME_BENCHMARK_KO.md 출처
- 스크리너: https://www.thestockdork.com/tradingview-vs-finviz/ , https://daytradingtoolkit.com/comparisons/finviz-vs-tradingview
- 포트폴리오: https://www.sharesight.com/blog/multi-asset-portfolio-tracker/ , https://www.stockrover.com/?p=25522
- 회전 그래프: https://chartschool.stockcharts.com/table-of-contents/chart-analysis/chart-types/relative-rotation-graphs-rrg-charts
- AI 뉴스: https://coldiq.com/university/perplexity/perplexity-finance , https://www.lseg.com/en/data-analytics/wealth-management-solutions/digital-wealth-management/ai-news-summaries
- 캘린더: https://www.tradingview.com/support/solutions/43000707391
