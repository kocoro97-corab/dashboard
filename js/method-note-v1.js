/* 화면이 자체 분석한 자료의 '선정·분석 방식' 설명(처음에는 접혀 있음).
 * 문구는 각 화면의 실제 계산을 그대로 옮긴 것이다. 계산을 바꾸면 여기 문구도 같이 고친다.
 *  - 산업·테마: js/themes.js(강도 점수), js/page-sectors.js(기간 표본·상대강도), js/sector-insights.js(분류)
 *  - 종목 분석: js/page-stocks.js(지표), js/invest-workflow.js judgeWithHoldings(종합 판단)
 *  - 매매 제안 카드(종목 분석·투자 전략): js/trade-idea-v1.js METHOD
 *  - 투자 전략: js/invest-workflow.js scenarios(조건 시나리오), js/page-strategy.js plan·checkPlan(계산기)
 *  - 계좌 한눈에·보유종목: js/portfolio-risk-v1.js, js/page-accounts.js, js/cash-ledger-v1.js, js/coach-avg-price-v1.js
 * 조회·저장 없음. 글자만 그린다(innerHTML 사용 안 함). */
(function(root){
'use strict';
const TEXTS=Object.freeze({
 sectors:Object.freeze([
  ['한국 테마 · 오늘',[
   '네이버 국내 테마 중 오늘 오르는 테마를 상승률 순으로 12개까지 후보로 고르고, 각 테마의 구성종목 시세를 받아요.',
   '강도(0~100) = 후보 12개 안의 순위 비율로 상승률 35% + 구성종목 거래대금 합계 45% + 거래량 합계 20%. 강도 순 상위 6개를 보여 줘요.',
   '테마 안 대장주는 거래대금이 큰 순서(같으면 등락률 순)예요.']],
  ['한국 산업 · 오늘',[
   '네이버 국내 업종 등락률 순서 그대로예요. 따로 점수를 매기지 않아요.']],
  ['5·20·60일 기간 분석',[
   '상위 테마(산업은 상위 업종) 6개마다 거래대금이 큰 구성종목 5개를 표본으로 골라 일봉으로 기간 수익률을 구해요.',
   '표본 수익률은 종목마다 같은 비중으로 평균해요. 상대강도 = 표본 평균 수익률 − 같은 기간 코스피(미국은 SPY) 수익률.',
   '표본의 60% 이상을 받은 테마만 순위에 넣어요. 날짜가 서로 맞지 않거나 일봉이 모자란 종목은 빼요.']],
  ['미국',[
   '산업: 미국 11개 섹터 ETF의 기간 수익률을 SPY와 비교한 상대강도예요.',
   '테마: 운용사가 공개한 구성자료에서 고른 미국 상장 일반종목 표본을 같은 비중으로 평균해 SPY와 비교해요.']],
  ['종목 분류',[
   '기간 상대강세 후보: 오르면서 기준지수보다 강함 · 상승·기준지수 후행: 올랐지만 기준지수보다 약함',
   '하락·보합·상대방어: 내렸지만 기준지수보다 덜 내림 · 기간 상대약세 관찰: 내리고 기준지수보다 약함']],
  ['한계',[
   '시세와 구성종목 목록은 무료 공개 자료라 늦거나 빠질 수 있어요. 실적·수급·뉴스는 보지 않아요. 매수 추천이 아니에요.']]
 ]),
 stocks:Object.freeze([
  ['지표',[
   '최근 일봉으로 계산해요: 이동평균 MA5·MA20·MA60, RSI(14, 상승폭·하락폭 단순 평균), 직전 20봉 고점·저점(오늘 봉 제외), 거래량은 직전 20봉 평균 대비 배수.',
   '추세: 종가와 MA5가 모두 MA20 위면 상승 추세 관찰, 모두 아래면 하락 추세 관찰, 그 밖은 혼조예요.']],
  ['종합 판단',[
   '보유 중이면 보유 관리예요.',
   'RSI 75 이상이거나, 종가와 MA5가 모두 MA20 아래면 위험 회피예요.',
   '종가 > MA20 > MA60, RSI 70 미만, 거래량이 평소의 1.2배 이상, 시장(코스피·S&P500)과 테마가 모두 오르는 중이면 스윙 기술적 관찰후보예요.',
   '그 밖은 관찰이에요. 일봉 60개와 기준 시각을 확인하지 못하면 판단 불가로 둬요. 단타 기준은 분봉·호가가 없어 판단 불가예요.']],
  ['한계',[
   '규칙에 따른 분류일 뿐 AI 예측이나 매수 추천이 아니에요. 수정주가·분봉·수급·실적·뉴스는 확인하지 않아요.']]
 ]),
 strategy:Object.freeze([
  ['돌파·눌림목 관찰 조건 (스윙, 접어 둔 옛 계산)',[
   '돌파 관찰: 진입 = 직전 20봉 고점, 손절 = 직전 20봉 저점.',
   '눌림목 관찰: 진입 = MA20, 손절 = 직전 20봉 저점.',
   '목표가는 손절폭(진입 − 손절)의 1배(1차)·2배(2차)를 진입가에 더한 값이에요. 가격 예측이 아니에요.',
   '직전 20봉 저점을 깨거나 시장·테마가 약해지면 무효로 봐요. 단타 기준은 분봉이 없어 시나리오를 만들지 않아요.']],
  ['매매계획 계산기',[
   '수량 = 둘 중 작은 값: (투자금 × 위험허용% ÷ 손절폭) 또는 (투자금 × 배분% ÷ 진입가). 소수점 아래는 버려요.',
   '점검: 1회 허용 손실 2% 이하, 종목당 비중 30% 이하, 손절폭 10% 이내, 손익비 3:1 이상인지 봐요.']],
  ['한계',[
   '저장된 일봉 기준 계산이에요. 주문을 내지 않고, 매수·매도 추천이 아니에요.']]
 ]),
 accountsOverview:Object.freeze([
  ['평가액·손익',[
   '증권사·등록 자료의 수량·평균단가와 받은 현재가로 원화 평가액을 계산해요. 시세를 못 받은 종목은 합계에서 빼요.',
   '비중의 분모는 확인된 원화 평가액 합계예요. 예수금·현금과 연결하지 않은 계좌는 넣지 않아요.']],
  ['위험표',[
   '평단 기준 손절선(기본 −7%)과 목표선(기본 +15%)까지 남은 거리를 계산해요. 손절선 도달 → 평단 아래 → 목표 도달 → 평단 위 순서로, 같은 상태면 손절선에 가까운 종목부터 보여요.',
   '한 종목이 확인된 평가액의 25% 이상이면 집중 경고를 띄워요. 알림 저장 때 현재가가 평단의 0.2배 미만·10배 초과면 평단부터 확인하라고 알려요.',
   '오늘 등락률은 이미 받아 둔 현재가(전일 종가가 있는 값)만 써요. 미국은 그런 값이 없으면 미국 TOP20 목록에 있는 종목만 보여요.']],
  ['자산 증감·추이',[
   '실현 손익과 현금 수익은 저장된 매매·입출금 기록으로 계산해요(이동평균 원가).',
   '자산 추이는 계좌를 모두 조회한 평일의 평가액으로 그려요. 같은 날 여러 번 조회하면 그날 마지막 값만 남겨요.']],
  ['한계',[
   '기준 숫자에 따른 참고값이에요. 주문을 내지 않고, 매수·매도 지시가 아니에요.']]
 ]),
 accountsHoldings:Object.freeze([
  ['목록',[
   '평가금액·평가손익은 원화, 평균단가·현재가는 거래 통화 기준이에요. 비중은 그 계좌(합쳐 보기면 전체) 안의 몫이에요.',
   '오늘 등락률은 이미 받아 둔 현재가(전일 종가가 있는 값)만 써요. 오늘 값이 아니면 날짜를, 시각을 모르면 (시각 미확인)을 붙이고, 모르면 —로 둬요.',
   '종목 이름을 누르면 국내는 서버 저장 일봉, 미국은 종목 분석과 같은 일봉으로 차트를 열어요.']],
  ['총수익',[
   '총수익 = 평가손익 + 실현 매매손익 + 배당·분배금. 저장된 매매·입출금 기록이 있을 때만 보여요(이동평균 원가).']],
  ['평균단가 대응 지도',[
   '여러 계좌에 나눠 있으면 수량으로 가중한 평균단가를 써요. 평단 기준 손절(기본 −7%)·목표(기본 +15%) 위치를 보여 줘요.',
   '추가매수 계산은 입력한 수량·가격으로 새 평균단가만 계산해요. 주문을 내지 않아요.']]
 ])
});
const CSS='.mth-note{font-size:12px;color:#b6c5d9;margin:8px 0;border:1px solid #2c3a52;border-radius:8px;padding:0 10px}'+
 '.mth-note summary{cursor:pointer;min-height:34px;display:flex;align-items:center;font-weight:600;color:#cfe0f5}'+
 '.mth-note h4{margin:8px 0 2px;font-size:12px;color:#dbe6f5}.mth-note ul{margin:2px 0 6px;padding-left:18px;display:grid;gap:3px}';
let styled=null;
function style(doc){if(!doc?.head||styled===doc)return;if(doc.getElementById?.('mth-note-style')){styled=doc;return}const s=doc.createElement('style');s.id='mth-note-style';s.textContent=CSS;doc.head.append(s);styled=doc}
// key: TEXTS의 이름. 처음에는 접힌 details를 돌려준다.
function make(doc,key,{title='선정·분석 방식'}={}){
 if(!doc||!TEXTS[key])return null;style(doc);
 // 매매 제안 카드가 있는 두 화면은 카드의 규칙을 맨 앞에 적는다(글은 계산하는 trade-idea-v1.js에 있다).
 const card=key==='strategy'||key==='stocks'?root.MYInvestTradeIdeaV1?.METHOD:null,sections=[...(card?.length?[['매매 제안 카드',card]]:[]),...TEXTS[key]];
 const el=(tag,text)=>{const n=doc.createElement(tag);if(text!=null)n.textContent=text;return n};
 const d=el('details');d.className='mth-note';d.dataset&&(d.dataset.method=key);d.append(el('summary',title));
 for(const [head,lines] of sections){d.append(el('h4',head));const ul=el('ul');for(const t of lines)ul.append(el('li',t));d.append(ul)}
 return d;
}
const api=Object.freeze({TEXTS,make});
if(typeof module==='object'&&module.exports)module.exports=api;
root.MYInvestMethodNoteV1=api;
})(typeof window!=='undefined'?window:globalThis);
