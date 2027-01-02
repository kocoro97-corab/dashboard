/* 홈·글로벌 시장이 함께 쓰는 지수 값 고르기(조회 없음, 화면 계산만).
 * 두 화면이 같은 지수에 서로 다른 값·등락률을 보여 주던 문제를 막으려고, 어떤 값을 보여 줄지 여기 한 곳에서 정한다.
 * - 방금 받은 시세(Q)가 유효하면(받은 지 30분 이내, 원천 관측 4일 이내) 그대로 쓴다. 등락률은 전일값(prev) 기준.
 * - 아니면 받은 시세, KRX 공식 마감값(KOSPI·KOSDAQ), 저장 시세·저장 종가 가운데 원천 시각이 가장 새로운 값을 쓴다.
 *   같은 거래일이면 KRX 공식 마감값을 쓰고, 등락률은 같은 날 다른 값의 전일값으로 계산한다.
 * - 저장 종가도 전일값이 있으면 등락률을 보여 준다(그 거래일 기준).
 * - 쉬는 시장의 값이 직전 거래일 마감 값으로 확인되면 closeDay에 그 날짜를 담고, 받은 시각 대신 '12-30 마감'으로 적는다.
 *   날짜를 모르거나 장중에 적힌 값이면 마감이라 적지 않는다(판정은 market-rest-v1.js closeOf).
 * 새 조회·저장·계좌 자료 없음. Q·SRC·QT는 기존 시세 수집기가 채운 값을 읽기만 한다. */
(function(root){
'use strict';
const DAY=86400000;
const num=v=>typeof v==='number'&&Number.isFinite(v);
const ms=v=>{const n=typeof v==='number'?v:Date.parse(v||'');return Number.isFinite(n)&&n>0?n:null};
const kstDay=t=>t==null?null:new Date(t+9*3600000).toISOString().slice(0,10);
const pct=(p,prev)=>num(p)&&num(prev)&&prev>0?(p/prev-1)*100:null;
function g(name){try{return root[name]}catch{return undefined}}
function globalsOf(o){
 return {quotes:o.quotes??(typeof Q!=='undefined'?Q:g('Q')),sources:o.sources??(typeof SRC!=='undefined'?SRC:g('SRC')),received:o.received??(typeof QT!=='undefined'?QT:g('QT'))};
}
// 직전 거래일 마감 값이면 표시를 붙인다. 쉬는 날에는 바뀔 값이 없으므로 오래됨·받기 실패로 적지 않는다.
function closed(id,m,now){
 // 원천이 거래 시각을 주지 않는 국내 지수 선물(NH A01): 쉬는 날 받은 시각을 적으면 오늘 거래된 값처럼 보이므로 모른다고 적게 한다.
 if((id==='k3'||id==='k4')&&m.valid&&m.observedAt==null&&root.MYInvestMarketRestV1?.resting?.(id,now)===true)return {...m,untimed:true};
 const day=m.valid&&m.observedAt!=null?root.MYInvestMarketRestV1?.closeOf?.(id,m.observedAt,now)??null:null;if(!day)return m;
 return m.closeReference?{...m,closeDay:day}:{...m,closeDay:day,stale:false,timely:false,expired:false,...(m.refreshFailed?{refreshFailed:false}:{})};
}
// 한 지수의 보여 줄 값. 홈 카드 모양(valid, price, delta, source, observedAt, receivedAt, stale, timely, …)으로 돌려준다.
function observe(id,opts={}){
 const P=root.HomeMarketPolicy,now=num(opts.now)?opts.now:Date.now(),{quotes,sources,received}=globalsOf(opts);
 if(!P?.quote)return {id,valid:false,reason:'시세 미수신'};
 const fresh=P.quote(id,quotes,sources,received,now),prevOf=x=>num(x?.prev)&&x.prev>0?x.prev:null;
 const ttl=root.MYInvestDataFreshnessPolicyV1?.marketQuoteTtl?.(id);
 const expired=fresh.valid&&num(ttl)?root.MYInvestDataFreshnessPolicyV1.ageExpired(fresh.receivedAt,ttl,now)===true:false;
 const failed=quotes?.[id]?.refreshFailed===true;
 if(fresh.valid&&!fresh.stale)return closed(id,{...fresh,prev:prevOf(quotes?.[id]),expired,kind:'live'},now);
 // 국내 야간선물(k3·k4)은 받은 값이 없으면 계약이 확인된 NH 마지막 정상값을 먼저 쓴다(예전 홈과 같은 순서).
 const nhPrev=!fresh.valid&&(id==='k3'||id==='k4')&&typeof root.previousNhFutureForDisplay==='function'?root.previousNhFutureForDisplay(id,now):null;
 if(nhPrev)return nhPrevView(id,nhPrev);
 // 참고값 후보: 원천 시각(at)이 가장 새로운 것을 고른다. 시각이 같으면 rank가 작은 것.
 const cands=[];
 if(fresh.valid)cands.push({at:fresh.observedAt??fresh.receivedAt,rank:1,day:kstDay(fresh.observedAt??fresh.receivedAt),prev:prevOf(quotes?.[id]),m:{...fresh,prev:prevOf(quotes?.[id]),expired,refreshFailed:failed,kind:'live'}});
 if(id==='^KS11'||id==='^KQ11'){
  const K=root.MyInvestKrxSavedClosePanel,close=(K?.latestDatedCloseForDisplay??K?.latestCloseForDisplay)?.(id);
  if(close&&num(close.price)&&close.price>0)cands.push({at:ms(close.closeAt),rank:0,day:close.tradingDay||kstDay(ms(close.closeAt)),krx:true,
   m:{id,valid:true,price:close.price,delta:null,stale:true,closeReference:close,origin:root.InvestWorkflow?.marketOrigin?.(id),source:'KRX 공식 마감',tradingDay:close.tradingDay,observedAt:ms(close.closeAt),receivedAt:null,kind:'krx-close'}});
 }
 const S=root.MYInvestMarketSavedPanelV1,archived=(S?.savedQuoteForDisplay??S?.priorIndexForDisplay)?.(id);
 if(archived&&num(archived.price))cands.push({at:ms(archived.observedAt),rank:2,day:archived.tradingDay||kstDay(ms(archived.observedAt)),prev:prevOf(archived),m:{...archived,kind:'saved'}});
 const disk=!archived?opts.durableRef?.get?.(id):null;
 if(disk&&num(disk.price))cands.push({at:ms(disk.observedAt),rank:3,day:disk.tradingDay||kstDay(ms(disk.observedAt)),prev:prevOf(disk),disk:true,m:{...disk,kind:'saved'}});
 if(cands.length){
  cands.sort((a,b)=>(b.at??-1)-(a.at??-1)||a.rank-b.rank);
  let pick=cands[0];
  // KRX 공식 마감값과 같은 거래일 값이면 공식값을 쓰고, 등락률은 같은 날 전일값으로 낸다.
  const krx=cands.find(c=>c.krx);
  if(krx&&!pick.krx&&krx.day&&krx.day===pick.day)pick=krx;
  const m={id,...pick.m};
  if(m.delta==null){const same=cands.find(c=>c!==pick&&c.day&&c.day===pick.day&&c.prev);const prev=pick.prev??same?.prev??null;m.delta=pct(m.price,prev);m.prev=prev}
  const shown={...m,durableShown:!!pick.disk};return pick.m.kind==='saved'?shown:closed(id,shown,now);
 }
 const p=(id==='k3'||id==='k4')&&typeof root.previousNhFutureForDisplay==='function'?root.previousNhFutureForDisplay(id,now):null;
 if(p)return nhPrevView(id,p);
 return fresh;
}
function nhPrevView(id,p){
 return {id,valid:true,price:p.price,delta:null,stale:true,observedAt:p.observedAt??null,receivedAt:p.receivedAt??null,kind:'nh-prev',contractReference:p.referenceOnly===true,
  source:p.referenceOnly?p.source+' · '+p.contractCode+' · 만기 '+p.expiry+' · 이전 자료(실시간 아님)':'NH · 마지막 정상값'};
}
// 시장 방향·심리 판정에 쓸 수 있는 값인가(두 화면 같은 기준): 등락률이 있고, 최근 받았거나 원천 관측이 4일 이내.
// 4일이 지났어도 직전 거래일 마감 값이고 그 뒤로 장이 열리지 않았으면 쓴다(긴 연휴 끝과 그다음 개장 전).
function usable(m,now=Date.now()){
 if(!m?.valid||m.delta==null||!num(m.delta))return false;
 if(m.kind==='live'&&(m.timely||m.closeDay))return true;
 const at=m.observedAt??null;if(at===null||at>now+300000)return false;
 return now-at<=4*DAY||!!root.MYInvestMarketRestV1?.latestClose?.(m.id,at,now);
}
// 쉬는 날에는 전날 받아 둔 값을 계속 쓰므로 받은 날짜도 적는다.
const restDay=id=>root.MYInvestMarketRestV1?.resting?.(id)===true;
// 출처·시각 한 줄(두 화면 같은 문구).
function sourceLine(m,{short=false}={}){
 if(!m?.valid)return '수신 없음';
 const hm=t=>t==null?null:new Date(t+9*3600000).toISOString().slice(11,16);
 if(m.closeDay)return (m.closeReference?'KRX 공식':m.source)+' · '+m.closeDay.slice(5)+' 마감';
 if(m.closeReference)return 'KRX 공식 마감 · '+m.closeReference.tradingDay+(m.origin&&!short?' · 리비전 '+m.origin.finalRevision:'')+' · 실시간 아님';
 if(m.kind==='saved'||m.savedReference)return String(m.source||'저장 자료').replace(/ · 실시간 아님$/,'')+(m.tradingDay&&!String(m.source||'').includes(m.tradingDay)?' · '+m.tradingDay:'')+' · 실시간 아님';
 if(m.kind==='nh-prev')return m.source;
 const day=kstDay(m.observedAt),today=kstDay(Date.now());
 const when=m.untimed?'거래 시각 미확인':m.observedAt!=null?(day!==today?day.slice(5)+' ':'')+hm(m.observedAt):m.receivedAt!=null?'수신 '+(restDay(m.id)&&kstDay(m.receivedAt)!==today?kstDay(m.receivedAt).slice(5)+' ':'')+hm(m.receivedAt):'';
 // 다시 받기에 실패해 이전 값을 그대로 보여 줄 때는 '이전 자료', 오래된 관측은 '실시간 아님'.
 return m.source+(when?' · '+when:'')+(m.refreshFailed?' · 이전 자료':m.stale||m.expired?' · 실시간 아님':'');
}
root.MYInvestMarketQuoteViewV1=Object.freeze({observe,usable,sourceLine});
})(typeof window!=='undefined'?window:globalThis);
