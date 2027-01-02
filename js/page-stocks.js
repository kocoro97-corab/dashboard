(function(root){
'use strict';
// Stock analysis V2: public OHLCV only. Never submits orders or modifies account records.
const WATCH_KEY='myinvest_sector_watch_v2';
const STRATEGY_KEY='myinvest_strategy_selection_v2';
const SELECT_KEY='myinvest_stock_selection_v2';
const readSelection=()=>{const shared=root.InvestWorkflow?.current();if(shared)return shared;try{const x=JSON.parse(sessionStorage.getItem(SELECT_KEY));return x&&valid(x.symbol)&&Date.now()-x.at<3600000?x:null}catch{return null}};
const clearSelection=()=>{try{sessionStorage.removeItem(SELECT_KEY)}catch{}};
const valid=s=>/^(?:[0-9][0-9A-Z]{5}|[A-Z][A-Z0-9.=-]{0,14})$/.test(s);
// Korean listings: six digits, or KRX alphanumeric short codes for new listings (e.g. 0130D0).
const isKrCode=s=>/^[0-9][0-9A-Z]{5}$/.test(s);
const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e};
const btn=(text,fn)=>{const b=el('button',text);b.type='button';b.addEventListener('click',fn);return b};
const fmt=n=>typeof n==='number'&&Number.isFinite(n)?n.toLocaleString('ko-KR',{maximumFractionDigits:2}):'미확인';
const average=(a,n)=>a.length<n?null:a.slice(-n).reduce((s,x)=>s+x,0)/n;
function legacyCalculate(bars){
 const closes=bars.map(x=>x.c),last=closes.at(-1),prior=closes.at(-2),ma5=average(closes,5),ma20=average(closes,20),ma60=average(closes,60);
 const gains=[],losses=[];for(let i=1;i<closes.length;i++){const d=closes[i]-closes[i-1];gains.push(Math.max(0,d));losses.push(Math.max(0,-d))}
 const g=average(gains,14),l=average(losses,14),rsi=g===null||l===null?null:l===0?(g===0?50:100):100-100/(1+g/l);
 const previous=bars.slice(-21,-1),high20=previous.length>=20?Math.max(...previous.map(x=>x.h)):null,low20=previous.length>=20?Math.min(...previous.map(x=>x.l)):null;
 const vol=bars.slice(-21,-1).map(x=>x.v);const hasVol=vol.length===20&&vol.every(x=>typeof x==='number'&&Number.isFinite(x)&&x>=0)&&typeof bars.at(-1).v==='number'&&bars.at(-1).v>=0;
 const vavg=hasVol?average(vol,20):null,volumeRatio=vavg>0?bars.at(-1).v/vavg:null;
 const change=prior>0?(last/prior-1)*100:null;
 return {last,change,ma5,ma20,ma60,rsi,high20,low20,volumeRatio,trend:ma20===null?'추세 판단 대기':last>ma20&&ma5>ma20?'상승 추세 관찰':last<ma20&&ma5<ma20?'하락 추세 관찰':'혼조 · 방향 확인 필요'};
}
// Presentation only: compare the observed close with already calculated reference prices.
function technicalPosition(metrics,currency){
 if(!['KRW','USD'].includes(currency)||!Number.isFinite(metrics?.last)||metrics.last<=0)return null;
 const last=metrics.last,rows=[['MA5',metrics.ma5],['MA20',metrics.ma20],['MA60',metrics.ma60],['직전 20봉 고점',metrics.high20],['직전 20봉 저점',metrics.low20]].map(([label,price])=>{
  const distance=Number.isFinite(price)&&price>0?(last/price-1)*100:null;
  return {label,price:distance!==null&&Number.isFinite(distance)?price:null,distance:Number.isFinite(distance)?distance:null};
 });
 if(!rows.some(row=>row.distance!==null))return null;
 const low=metrics.low20,high=metrics.high20,range=Number.isFinite(low)&&Number.isFinite(high)&&low>0&&high>low;
 const raw=range?(last-low)/(high-low)*100:null;
 return {last,currency,rows,rangePosition:Number.isFinite(raw)?raw:null,
  rangeStatus:!Number.isFinite(raw)?null:raw<0?'직전 범위 아래':raw>100?'직전 범위 위':'직전 범위 안'};
}
function positionPanel(metrics,currency,observedAt,stale){
 const p=technicalPosition(metrics,currency);if(!p||!Number.isFinite(observedAt)||observedAt<=0)return null;
 const panel=el('section',undefined,'sva-card sva-position');panel.dataset.module='stock-technical-position-v1';
 panel.append(el('h3','종가의 기술적 위치'),el('p','관측 종가 '+p.last.toLocaleString('ko-KR',{maximumSignificantDigits:16})+' '+currency+' · '+new Date(observedAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})+' KST'+(stale?' · 오래된 관측, 현재 판단에 사용하지 마세요.':''),'sva-muted'));
 const table=el('table',undefined,'sva-position-table'),thead=el('thead'),tr=el('tr');
 for(const title of ['기준','기준가격','기준 대비 종가']){const th=el('th',title);th.setAttribute('scope','col');tr.append(th)}
 thead.append(tr);table.append(thead);const body=el('tbody');
 for(const r of p.rows){const row=el('tr'),th=el('th',r.label);th.setAttribute('scope','row');
  const distance=r.distance===null?'미확인':(r.distance>0?'+':'')+r.distance.toFixed(2)+'%';
  row.append(th,el('td',r.price===null?'미확인':r.price.toLocaleString('ko-KR',{maximumSignificantDigits:16})),el('td',distance));body.append(row)}
 table.append(body);panel.append(table);
 if(p.rangePosition!==null){
  panel.append(el('p','직전 20봉 고저 범위 · '+p.rangeStatus));
  const track=el('div',undefined,'sva-position-track');track.setAttribute('aria-hidden','true');
  const dot=el('span',undefined,'sva-position-marker');
  dot.setAttribute('style','left:'+Math.max(0,Math.min(100,p.rangePosition))+'%');track.append(dot);panel.append(track);
  const ends=el('div',undefined,'sva-position-ends');ends.append(el('span','직전 저점 '+fmt(metrics.low20)),el('span','직전 고점 '+fmt(metrics.high20)));panel.append(ends);
 }
 panel.append(el('p','기준 대비 종가 = (종가 ÷ 기준가격 − 1) × 100. 직전 20봉 범위 밖이면 표시점은 끝에 고정하고 위·아래 상태를 별도로 표시합니다. 일봉 관측의 위치이며 실시간 진입 신호가 아닙니다.','sva-muted'));
 return panel;
}
// A compact price trace from the very same validated bars; no fetch or indicator engine.
function priceTrace(bars){
 if(!Array.isArray(bars)||bars.length<2)return null;
 const points=bars.slice(-60);
 if(points.some((b,i)=>!Number.isFinite(b?.t)||!Number.isFinite(b?.c)||b.c<=0||(i>0&&b.t<=points[i-1].t)))return null;
 const min=Math.min(...points.map(b=>b.c)),max=Math.max(...points.map(b=>b.c)),span=max-min;
 return {count:points.length,min,max,first:points[0].t,last:points.at(-1).t,
  line:points.map((b,i)=>(8+i*304/(points.length-1)).toFixed(2)+','+(span===0?50:8+(max-b.c)*84/span).toFixed(2)).join(' ')};
}
// 봉 날짜(거래소 시간대 기준 YYYY-MM-DD).
function barDays(points,currency){
 let f=null;try{f=new Intl.DateTimeFormat('en-CA',{timeZone:currency==='USD'?'America/New_York':'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'})}catch{return null}
 return points.map(b=>{const p=Object.fromEntries(f.formatToParts(new Date(b.t)).map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day});
}
// 오늘(잠정) 봉: Yahoo 일봉에 오늘 것이 아직 없으면 서버 5분 기록(+ 더 새 공용 현재가)으로 만든다(미리보기와 같은 계산).
// 한국 종목만. 저장 일봉 마지막 날보다 뒤인 날만 붙인다. 실패하면 조용히 기존 차트 그대로.
async function todayProvisional(code,lastDay){
 const peek=root.MYInvestStockPeekV1,store=root.MYInvestStockStoreV1?.shared;
 if(typeof peek?.todayBar!=='function'||typeof store?.intraday!=='function')return null;
 let intra=null;try{const v=await store.intraday([code]);intra=v?.ok?{day:v.day,rows:v.series?.[code]||[]}:null}catch{intra=null}
 const hub=root.MYInvestQuoteHubV1,last=intra?.rows?.length?intra.rows.at(-1):null;
 const liveAt=last&&Number.isFinite(last[1])&&intra?.day?hub?.toMs?.(intra.day+'T'+String(last[0]).replace(/^(\d\d)(\d\d)$/,'$1:$2')+':00'):null;
 let h=null;try{h=hub?.read?.(code)||null}catch{h=null}
 const base=liveAt||Date.parse(lastDay+'T15:30:00+09:00');
 const today=new Date(Date.now()+9*3600000).toISOString().slice(0,10);
 try{return peek.todayBar(intra,h&&h.observedAt>base?h:null,lastDay,{today})}catch{return null}
}
// '왜 움직였나' 칸(차트 바로 아래). 모듈이 없거나 종목을 모르면 null이고 차트는 그대로다.
function reasonsFor(who,currency,bars){
 const M=root.MYInvestMoveReasonsV1,before=bars.length>60?barDays(bars.slice(-61,-60),currency):null;
 if(!M||!who?.symbol||(currency==='KRW')!==isKrCode(who.symbol))return null;
 const first=before?{day:before[0],c:bars.at(-61).c}:null,card=M.panel(document,{symbol:who.symbol,market:currency==='KRW'?'KR':'US',name:who.name,opened:who.opened});
 // before: 넘긴 첫 봉의 바로 앞 봉. 잠정 봉을 붙이며 맨 앞 봉을 뺐으면 그 봉을 넘긴다.
 return {card,pick:(rows,before=first)=>M.pickDays(rows,before),marks:days=>days.map(d=>({day:d.day,pct:d.pct,text:M.markText(d)}))};
}
function priceTracePanel(bars,currency,stale,code,who){
 const p=priceTrace(bars);if(!p||!['KRW','USD'].includes(currency)||typeof document.createElementNS!=='function')return null;
 const panel=el('section',undefined,'sva-card sva-price-trace');panel.dataset.module='stock-price-trace-v1';
 const points=bars.slice(-60),days=barDays(points,currency),peek=root.MYInvestStockPeekV1;
 // 시가·고가·저가가 있으면 캔들 + 아래 날짜 축(미리보기와 같은 그림). 없으면 종가 선.
 const ohlc=days&&typeof peek?.candleChart==='function'&&points.every(b=>Number.isFinite(b.o)&&Number.isFinite(b.h)&&Number.isFinite(b.l));
 panel.append(el('h3','가격 추세 · 최근 '+p.count+'봉'),el('p',(ohlc?'일봉 캔들':'일봉 관측 종가')+' · '+currency+(days&&peek?.rangeText?' · '+peek.rangeText(days):'')+(stale?' · 오래된 자료':'')+' · 실시간 가격 아님','sva-muted'));
 if(ohlc){
  const rows=points.map((b,i)=>({day:days[i],o:b.o,h:b.h,l:b.l,c:b.c,v:Number.isFinite(b.v)&&b.v>0?b.v:null}));
  const why=reasonsFor(who,currency,bars);let moved=why?.pick(rows)||[];
  // 공시·뉴스·배당락이 있던 날은 거래 막대 아래 따로 한 줄로 표시한다(큰 움직임 세모와 섞지 않음).
  let marked=[],shown=[rows,'최근 일봉 캔들'];const ev=why&&typeof root.MYInvestMoveReasonsV1.eventsPanel==='function'?root.MYInvestMoveReasonsV1.eventsPanel(document,{symbol:who.symbol,market:currency==='KRW'?'KR':'US',name:who.name,onReady:list=>{marked=list;swap(draw(...shown))}}):null;
  const draw=(list,label)=>{shown=[list,label];return peek.candleChart(document,list,{label,...(why?{marks:why.marks(moved),onPick:day=>why.card.pick(day)}:{}),...(marked.length?{events:marked,onEvent:day=>ev.pick(day)}:{})})};
  const swap=next=>{if(typeof chart.replaceWith==='function')chart.replaceWith(next);else{const k=panel.children.indexOf?.(chart);if(k>=0)panel.children[k]=next}chart=next};
  let chart=draw(...shown);
  const note=el('p','빨강 상승·파랑 하락 · 점선 20일 평균 · 아래 막대 거래량 · 마지막 봉 '+days.at(-1)+' · 표시 범위 저가 '+fmt(Math.min(...points.map(b=>b.l)))+' ~ 고가 '+fmt(Math.max(...points.map(b=>b.h)))+' '+currency,'sva-muted');
  panel.append(chart,...(ev?[ev.element]:[]),note);
  if(currency==='KRW'&&typeof code==='string'&&isKrCode(code)){
   panel.ready=todayProvisional(code,days.at(-1)).then(t=>{
    if(!t||!Number.isFinite(t.c))return false;
    const all=rows.slice(-59).concat([{day:t.day,o:t.o,h:t.h,l:t.l,c:t.c,v:t.v,prov:true}]),next=(moved=why?.pick(all,rows.length>=60?rows.at(-60):undefined)||moved,draw(all,'최근 일봉 캔들('+(t.today===false?t.day.slice(5).replace('-','/'):'오늘')+' 잠정 포함)'));
    swap(next);
    const lo=Math.min(...all.map(b=>Number.isFinite(b.l)?b.l:b.c)),hi=Math.max(...all.map(b=>Number.isFinite(b.h)?b.h:b.c));
    note.textContent='빨강 상승·파랑 하락 · 점선 20일 평균 · 아래 막대 거래량 · 마지막 봉 '+t.day+(t.today===false?' 잠정(저장 일봉이 아직 없어 5분 기록으로 만든':' 오늘(잠정')+', 점선 빈 봉: '+t.src+' 기준, 시가는 첫 5분 기록 값이라 실제와 다를 수 있고 장 마감 뒤 확정 일봉으로 바뀜) · 표시 범위 저가 '+fmt(lo)+' ~ 고가 '+fmt(hi)+' '+currency;
    return true;
   }).catch(()=>false);
  }
  // 잠정 봉까지 정해진 뒤 한 번만 조회한다.
  if(why){panel.append(why.card.element);panel.reasons=why.card;why.card.mark(moved);panel.reasonsReady=Promise.resolve(panel.ready).then(()=>Promise.all([why.card.show(moved),ev?.show(shown[0].map(b=>b.day))])).catch(()=>{});
   if(ev){const gone=why.card.destroy;panel.reasons=Object.freeze({...why.card,destroy(){gone();ev.destroy()}})}}
  return panel;
 }
 const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),line=document.createElementNS(ns,'polyline');
 svg.setAttribute('viewBox','0 0 320 100');svg.setAttribute('role','img');svg.setAttribute('aria-label','최근 '+p.count+'봉 종가 추세, 최저 '+fmt(p.min)+', 최고 '+fmt(p.max)+' '+currency);
 line.setAttribute('points',p.line);line.setAttribute('fill','none');line.setAttribute('stroke','currentColor');line.setAttribute('stroke-width','2');line.setAttribute('stroke-linejoin','round');svg.append(line);panel.append(svg);
 const ends=el('div',undefined,'sva-position-ends');ends.append(el('span',new Date(p.first).toLocaleDateString('ko-KR',{timeZone:'Asia/Seoul'})),el('span',new Date(p.last).toLocaleDateString('ko-KR',{timeZone:'Asia/Seoul'})));panel.append(ends);
 panel.append(el('p','표시 범위 최저 '+fmt(p.min)+' · 최고 '+fmt(p.max)+' '+currency+' (종가 기준, 자동 축 범위)','sva-muted'));return panel;
}
function watchRead(){try{const a=JSON.parse(localStorage.getItem(WATCH_KEY));return Array.isArray(a)?a.filter(x=>typeof x==='string'&&valid(x)).slice(0,100):[]}catch{return []}}
function watchToggle(symbol){const list=watchRead(),i=list.indexOf(symbol);if(i>=0)list.splice(i,1);else list.push(symbol);try{localStorage.setItem(WATCH_KEY,JSON.stringify(list.slice(0,100)));return i<0}catch{return false}}
// 시세 읽기 실패(getTxt의 onReadError 값) → 구분되는 오류. 원천이 404면 조회처에 그 종목 일봉이 없는 것이다.
function readFailure(e){
 const missing=e?.upstreamHttp===404,code=missing?'CHART_NOT_FOUND':e?.code==='TIMEOUT'?'READ_TIMEOUT':/^(?:READ|RELAY|AUTH)_[A-Z_]+$/.test(e?.code||'')?e.code:'READ_NETWORK';
 return Object.assign(Error(code),{why:missing?'missing':code==='AUTH_REQUIRED'?'auth':['READ_COOLDOWN','RELAY_BUSY','RELAY_RATE_LIMIT'].includes(code)?'busy':'connect'});
}
// 분석하지 못한 이유를 사용자 말로(순수). '목록에 없음'·'목록을 못 읽음'·'시세 연결 실패'·'일봉 부족'을 섞지 않는다.
function failureText(error,sym,{listDay=null,listError=''}={}){
 const why=error?.why||(['INVALID_CHART_IDENTITY','INVALID_CHART_EXCHANGE','CHART_CURRENCY_MISMATCH','ANALYSIS_IDENTITY_MISMATCH'].includes(error?.code||error?.message)?'mismatch':'other');
 const n=error?.partial?.bars?.length??0;
 const [status,text]={
  list:['국내 종목 목록을 확인하지 못했습니다','국내 종목 목록을 불러오지 못했거나 받은 지 30일이 지나 종목을 확인할 수 없습니다'+(listError?' ('+listError+')':'')+'. 이 종목의 문제가 아닙니다.'],
  unlisted:['종목 목록에 없는 종목입니다','종목 목록'+(listDay?'('+listDay+' 기준)':'')+'에 '+sym+'이(가) 없습니다. 그 뒤에 새로 상장했거나 코드가 다를 수 있습니다.'],
  missing:['시세 조회처에 이 종목의 일봉이 없습니다','시세 조회처(Yahoo)에 '+sym+' 일봉이 아직 없습니다. 새로 상장했거나 코드가 다를 수 있습니다.'],
  busy:['시세 연결 실패','시세 서버가 잠시 붐벼 일봉을 받지 못했습니다. 종목의 문제가 아니니 잠시 뒤 다시 눌러 주세요.'],
  connect:['시세 연결 실패','시세 조회처에서 일봉을 받지 못했습니다. 종목의 문제가 아닐 수 있으니 잠시 뒤 다시 눌러 주세요.'],
  auth:['로그인 확인이 필요합니다','로그인이 풀려 일봉을 받지 못했습니다. 다시 로그인한 뒤 눌러 주세요.'],
  mismatch:['받은 시세가 종목과 맞지 않습니다','받은 일봉의 종목·시장·통화가 요청과 달라 표시하지 않았습니다.'],
  few:['일봉이 부족합니다','일봉이 '+n+'개뿐이라 종합 판단을 할 수 없습니다(21개부터 계산).'],
  other:['검증된 일봉 데이터 부족 또는 공용 시세 중계 미연결','실제 OHLCV 21봉 이상이 필요합니다. 종목 코드는 상장 종목 원천 확인 후 사용하세요.']}[why];
 return {why,status:'분석 불가 · '+status,text:text+' 가짜 가격이나 점수를 만들지 않습니다.'};
}
// 일봉이 21개보다 적은 종목(대개 새 상장)의 있는 만큼의 봉과, 확인되는 범위의 상장 날짜 수.
// Yahoo 일봉(firstTradeDate로 첫 거래일 확인) 또는 서버에 저장된 KRX 일봉(같은 기간의 삼성전자 일봉으로 그 전 영업일이 있는지 확인).
const REFERENCE='005930',PARTIAL_MAX=20;
async function partialDaily(sym,error){
 const near=error?.partial,num=v=>Number.isFinite(v)&&v>0?v:null;let best=null;
 if(near?.bars?.length){
  const days=barDays(near.bars,near.currency);
  if(days){const day=near.firstTradeAt?barDays([{t:near.firstTradeAt}],near.currency)[0]:null,known=near.complete===true&&!!day&&day===days[0];
   best={rows:near.bars.map((b,i)=>({day:days[i],o:b.o,h:b.h,l:b.l,c:b.c,v:num(b.v)})),currency:near.currency,source:'Yahoo Finance ('+near.provider+')',
    volume:'거래량',firstDay:known?day:null,since:known?days.length:null,basis:'Yahoo 첫 거래일'}}
 }
 const daily=root.MYInvestDailySeriesV1?.shared;
 if(isKrCode(sym)&&typeof daily?.get==='function'){
  const [list,ref]=await Promise.all([daily.get(sym,{days:60}),daily.get(REFERENCE,{days:60})].map(p=>Promise.resolve(p).catch(()=>null)));
  const rows=(Array.isArray(list)?list:[]).filter(r=>Array.isArray(r)&&/^\d{4}-\d\d-\d\d$/.test(r[0])&&num(Number(r[4]))!==null)
   .map(r=>({day:r[0],o:num(Number(r[1])),h:num(Number(r[2])),l:num(Number(r[3])),c:Number(r[4]),v:num(Number(r[6]))}));
  if(rows.length&&rows.length<=PARTIAL_MAX&&rows.length>(best?.rows.length??0)){
   const market=(Array.isArray(ref)?ref:[]).map(r=>r?.[0]).filter(d=>typeof d==='string'),known=market.some(d=>d<rows[0].day);
   best={rows,currency:'KRW',source:'서버에 저장된 KRX 일봉',volume:'거래대금',firstDay:known?rows[0].day:null,
    since:known?market.filter(d=>d>=rows[0].day&&d<=rows.at(-1).day).length:null,basis:'KRX 일봉에 처음 나온 날'};
  }
 }
 return best;
}
// 봉 n개로 계산할 수 있는 지표와 아직 못 하는 지표(순수). 필요한 봉 수는 legacyCalculate와 같다.
const NEEDS=Object.freeze([['5일선',5,'ma5'],['RSI(14)',15,'rsi'],['20일선',20,'ma20'],['직전 20봉 고점·저점',21,'high20'],['거래량 / 직전 20봉 평균',21,'volumeRatio'],['60일선',60,'ma60']]);
function indicatorGaps(n){return {ready:NEEDS.filter(x=>n>=x[1]),missing:NEEDS.filter(x=>n<x[1]).map(([label,need])=>({label,need,left:need-n}))}}
function partialPanel(data,sym){
 const {rows,currency}=data,n=rows.length,last=rows.at(-1),m=legacyCalculate(rows.map(r=>({...r,t:0}))),gaps=indicatorGaps(n),peek=root.MYInvestStockPeekV1;
 const panel=el('section',undefined,'sva-card sva-price-trace');panel.dataset.module='stock-partial-daily-v1';
 panel.append(el('h3','있는 일봉만큼 보기 · '+n+'봉'),
  el('p',data.since?'상장 '+data.since+'거래일째로 확인됩니다 · '+data.basis+' '+data.firstDay+' · 마지막 일봉 '+last.day+'까지 셈':'상장일은 확인하지 못했습니다 · 받은 일봉 '+n+'개 · 마지막 일봉 '+last.day),
  el('p','종가 '+fmt(last.c)+' '+currency+(m.change===null?'':' · 전일 대비 '+(m.change>0?'+':'')+m.change.toFixed(2)+'%')+' · 시가 '+fmt(last.o)+' · 고가 '+fmt(last.h)+' · 저가 '+fmt(last.l)));
 if(typeof peek?.candleChart==='function'){
  const draw=(list,label)=>peek.candleChart(document,list,{label,min:1});let chart=draw(rows,'일봉 캔들');
  const about='빨강 상승·파랑 하락 · 아래 막대 '+data.volume+' · 원천 '+data.source,note=el('p',about+' · 실시간 가격 아님','sva-muted');panel.append(chart,note);
  if(currency==='KRW')panel.ready=todayProvisional(sym,last.day).then(t=>{
   if(!t||!Number.isFinite(t.c))return false;
   const next=draw(rows.concat([{day:t.day,o:t.o,h:t.h,l:t.l,c:t.c,v:data.volume==='거래대금'?t.v:null,prov:true}]),'일봉 캔들('+(t.today===false?t.day.slice(5).replace('-','/'):'오늘')+' 잠정 포함)');
   if(typeof chart.replaceWith==='function')chart.replaceWith(next);else{const k=panel.children.indexOf(chart);if(k>=0)panel.children[k]=next}chart=next;
   note.textContent=about+' · 맨 오른쪽 점선 봉은 '+(t.today===false?t.day:'오늘')+' 잠정('+t.src+' 기준)';return true;
  }).catch(()=>false);
 }
 const shown=gaps.ready.map(([label,,key])=>[label,m[key]]).filter(([,v])=>Number.isFinite(v));
 if(shown.length)panel.append(el('p','계산한 지표: '+shown.map(([k,v])=>k+' '+fmt(v)).join(' · ')));
 panel.append(el('p','아직 계산할 수 없는 지표: '+gaps.missing.map(x=>x.label+'('+x.left+'봉 더 필요)').join(' · ')),
  el('p','봉이 적어 추세·매매 판단은 하지 않습니다.','sva-muted'));
 return panel;
}
async function publicAnalysis(sym,{signal,force=false,onPrior}={}){
 let provider=sym;if(isKrCode(sym)){if(typeof loadExternalMaster==='function')await loadExternalMaster();const list=typeof EXT_MASTER!=='undefined'?EXT_MASTER?.byCode:null,listing=list?.get(sym);if(!listing||!['KOSPI','KOSDAQ'].includes(listing.market))throw Object.assign(Error('INVALID_SYMBOL'),{why:list?'unlisted':'list'});provider=sym+(listing.market==='KOSPI'?'.KS':'.KQ')}
 if(signal?.aborted)throw Error('READ_CANCELLED');
 const receipts=root.MYInvestPublicOhlcvReceiptsV1,tech=root.MYInvestPublicTechnicalIndicatorsV1;
 const boot=receipts?.waitUntilReady?.();if(boot)await boot;
 if(signal?.aborted)throw Error('READ_CANCELLED');
 const scope=receipts?.begin();
 const current=()=>!signal?.aborted&&receipts?.current(scope)===true;
 const store=scope?root.MYInvestFinalPublicSeriesIdbV1:null,url='https://query1.finance.yahoo.com/v8/finance/chart/'+encodeURIComponent(provider)+'?interval=1d&range=1y';
 const startedAt=Date.now(),measureStart=tech?.clock?.();
 const saved=store?await store.readStockTechnical(sym,provider):null;
 if(signal?.aborted||scope&&!current())throw Error('READ_CANCELLED');
 if(store)tech?.measure?.('restoreMs',measureStart);
 const key=data=>({symbol:sym,provider,currency:data.currency,exchange:data.exchange,basis:data.basis,
  session:data.sessionProof.status==='ready'?data.sessionProof.zone+':'+(data.sessionProof.openDates?.length?'forming':'closed'):'unverified'});
 if(saved){
  if(saved.currentMethod!==false)tech?.seed?.(saved.data.bars,key(saved.data),saved.data.metrics);
  if(!force&&saved.fresh){root.MYInvestWebPerformance?.dataUse?.('stock','restore_hit');tech?.note?.('restores');return {...saved.data,sourceRevision:saved.sourceRevision,sourceContentHash:saved.sourceContentHash}}
  if(!force&&saved.rawFresh&&saved.currentMethod===false&&tech?.VERSION&&typeof tech.detail==='function'){
   const data={...saved.data,analysisVersion:tech.VERSION,sourceRevision:saved.sourceRevision,sourceContentHash:saved.sourceContentHash,
     metrics:tech.detail(saved.data.bars,key(saved.data))};
   if(current()){root.MYInvestWebPerformance?.dataUse?.('stock','raw_restored');void store.rememberStockTechnical(data,current).catch(()=>{});}
   return data;
  }
 }
 // Already-read, checksum-verified ordinary cache: a prior closed-bar
 // reference only, never an official final revision or a current strategy.
 if(!force&&saved&&current()&&saved.data.sessionProof?.status==='ready'){
  const data=saved.data,proof=data.sessionProof,day=proof.closedDates?.at(-1);
  const index=proof.dates?.indexOf(day),bar=index>=0?data.bars[index]:null;
  if(day&&bar&&Number.isFinite(bar.c)&&bar.c>0)try{
   onPrior?.({kind:'saved-closed-reference',symbol:sym,day,currency:data.currency,last:bar.c,receivedAt:data.receivedAt});
  }catch{}
 }
 const shared=!force&&scope?receipts.readCompleteDaily?.(url,Date.now(),{requireVolume:true}):null;
 let raw=shared?.raw,j,readError=null;
 if(shared)tech?.note?.('memoryRawHits');
 else if(store)root.MYInvestWebPerformance?.dataUse?.('stock','refresh_needed');
 if(typeof getTxt==='function'){
  if(!raw)raw=scope&&receipts?.readDailyCoalesced?
   await receipts.readDailyCoalesced(url,scope,{signal,force,loader:requestSignal=>getTxt(url,{signal:requestSignal,dailyForce:force,onReadError:e=>{readError=e}})}):
   await getTxt(url,{signal,dailyForce:force,onReadError:e=>{readError=e}});
  // 본문을 받지 못한 것은 '종목이 맞지 않음'이 아니라 연결 실패다. 따로 알린다.
  if(raw===null||raw===undefined){if(signal?.aborted||scope&&!current())throw Error('READ_CANCELLED');throw readFailure(readError)}
  try{j=JSON.parse(raw)}catch{}
 }else j=await getJSON(url,{signal});
 // 원천이 막혀 서버가 지난 확정 일봉을 준 경우: 분석은 하되 새로 받은 자료로 기억하지 않고, 화면에 적는다.
 const savedCopy=!shared&&typeof isSavedCopy==='function'&&isSavedCopy(url,raw);
 const r=j?.chart?.result?.[0],q=r?.indicators?.quote?.[0],meta=r?.meta||{};
 const validationStart=tech?.clock?.();
 if(!Array.isArray(r?.timestamp)||!q||meta.symbol!==provider||meta.currency!==(isKrCode(sym)?'KRW':'USD'))throw Error('INVALID_CHART_IDENTITY');
 const exchange=String(meta.exchangeName||'').toUpperCase();if(isKrCode(sym)&&exchange&&!(/\.KQ$/.test(provider)?/^(KOE|KOSDAQ)$/:/^(KSC|KOSPI|KRX|SEOUL)$/).test(exchange))throw Error('INVALID_CHART_EXCHANGE');
 const now=Date.now(),bars=[];let previous=0;for(let i=0;i<r.timestamp.length;i++){const epoch=r.timestamp[i],t=epoch*1000,o=q.open?.[i],h=q.high?.[i],l=q.low?.[i],c=q.close?.[i],v=q.volume?.[i];if(!Number.isSafeInteger(epoch)||epoch<=0||t>now+300000||t<=previous||![o,h,l,c].every(n=>Number.isFinite(n)&&n>0)||h<Math.max(o,c,l)||l>Math.min(o,c,h))continue;previous=t;bars.push({t,o,h,l,c,v})}
 if(bars.length<21)throw Object.assign(Error('INSUFFICIENT_BARS'),{why:'few',partial:{bars,currency:meta.currency,provider,complete:bars.length===r.timestamp.length,
  firstTradeAt:Number.isSafeInteger(meta.firstTradeDate)&&meta.firstTradeDate>0?meta.firstTradeDate*1000:null}});
 const session=root.MYInvestExchangeSessionProof?.infer({market:isKrCode(sym)?'KR':'US',
  meta,timestamps:bars.map(b=>Math.floor(b.t/1000)),now});
 const sessionProof=session?.status==='ready'?{
  status:'ready',dates:session.dates,closedDates:session.closedDates,
  openDates:session.openDates,zone:session.zone}:{
  status:'unavailable',reason:session?.reason||'세션 검증 모듈 미연결'};
 if(signal?.aborted||scope&&!current())throw Error('READ_CANCELLED');
 const basis=typeof meta.priceBasis==='string'&&['raw','split-adjusted','total-return-adjusted'].includes(meta.priceBasis)?meta.priceBasis:'unspecified';
 const data={symbol:sym,provider,currency:meta.currency,exchange,basis,bars,source:'Yahoo Finance ('+provider+')'+(savedCopy?' · 서버 저장본':''),...(savedCopy?{savedCopy:true}:{}),
  legacyCompatible:bars.length===r.timestamp.length,observedAt:bars.at(-1).t,receivedAt:shared?.at??Date.now(),startedAt:shared?Math.min(startedAt,shared.at):startedAt,sessionProof,
  analysisVersion:tech?.VERSION};
 tech?.measure?.('inputValidationMs',validationStart);
 data.sourceContentHash=await root.MYInvestPublicDailyTechnicalRecordV1?.contentHash?.(data)??null;
 if(signal?.aborted||scope&&!current())throw Error('READ_CANCELLED');
 // Restore identical normalized inputs without calling the calculator again;
 // changed inputs go through its existing per-indicator incremental logic.
 const sameBytes=data.sourceContentHash&&data.sourceContentHash===saved?.sourceContentHash&&
   saved.currentMethod===true;
 data.metrics=sameBytes?saved.data.metrics:(tech?.detail(bars,key(data))??legacyCalculate(bars));
 if(sameBytes){tech?.note?.('restores');root.MYInvestWebPerformance?.dataUse?.('stock','unchanged_analysis');}
 else if(data.sourceContentHash&&saved?.sourceContentHash&&data.sourceContentHash!==saved.sourceContentHash)
  root.MYInvestWebPerformance?.dataUse?.('stock','changed_input');
 if(current()&&!shared)receipts.remember(url,raw,scope,data.receivedAt);
 if(store&&!savedCopy)void store.rememberStockTechnical(data,current).catch(()=>{});
 root.InstrumentNames?.ingest(sym,meta);
 return data;
}
root.InvestWorkflow?.registerAnalyzer(publicAnalysis);
function create(){
 let ctxRef=null,unsubscribe=null,holdingArea=null,lastAnalysis=null,lastHoldingKey=null,analysisController=null,analysisJob=null;
 function verifiedName(sym){const id=String(sym||'').trim().toUpperCase();const verified=root.InstrumentNames?.lookup(id);if(verified)return verified.nameKo||verified.nameEn;const supplied=String(selectedContext?.name||'').trim();if(selectedContext?.symbol===id&&supplied&&supplied.toUpperCase()!==id)return supplied;let snap;try{snap=ctxRef?.snapshot()}catch{}const h=Array.isArray(snap?.details)?snap.details.find(x=>String(x?.code||'').trim().toUpperCase()===id&&!x.draft&&typeof x.name==='string'&&x.name.trim()&&x.name.trim().toUpperCase()!==id):null;if(h)return h.name.trim();if(typeof THM!=='undefined'&&Array.isArray(THM)){for(const theme of THM){const row=(Array.isArray(theme?.rows)?theme.rows:[]).find(x=>String(x?.code||'').trim().toUpperCase()===id&&typeof x.name==='string'&&x.name.trim()&&x.name.trim().toUpperCase()!==id);if(row)return row.name.trim()}}return null}
 function stockLabel(sym){const name=verifiedName(sym);return name?name+' ('+sym+')':sym+' · 종목명 미확인'}
 function holdingsFor(sym){const found=root.InvestWorkflow.holdingRows(ctxRef,{symbol:sym});return {status:found.rows.length?'verified':found.excluded?'unverified':'unavailable',rows:found.rows,unresolved:found.excluded}}
 function renderHolding(){if(!active||!holdingArea||!symbol)return;const found=holdingsFor(symbol);const a=lastAnalysis?.symbol===symbol?lastAnalysis:null;
 // View-local fingerprint of only the visible inputs. Never persisted or logged.
 const key=JSON.stringify([symbol,found.status,found.unresolved,a?[a.currency,a.exchange,a.barTime,a.stale,a.m.last,a.m.ma20]:null,found.rows.map(({h,a})=>[h.broker,h.accountLabel,h.currency,h.quantity,h.avgPrice,h.currentPrice,h.observedAt,a.returnPct])]);
 // Compatibility may change independently of visible prices, e.g. instrument ID correction.
 const compatible=JSON.stringify(found.rows.map(({h})=>a?root.InvestWorkflow.compatible(h,a.exchange):false));
 const signature=key+'|'+compatible;if(signature===lastHoldingKey)return;lastHoldingKey=signature;holdingArea.replaceChildren();holdingArea.append(el('h3','내 보유종목 · 계좌별 매입단가 분석'));if(!found.rows.length){holdingArea.append(el('p','검증된 개별 계좌 보유정보 미확인 · 미보유를 의미하지 않습니다.','sva-muted'));return}if(found.unresolved)holdingArea.append(el('p','일부 계좌는 식별자·통화·매입단가가 미확인되어 제외했습니다.','sva-muted'));for(const {h,a} of found.rows){const card=el('section',undefined,'sva-card'),ccy=h.currency,qty=h.quantity,avg=h.avgPrice;card.append(el('h4',(h.broker||'증권사 미확인')+' · '+(h.accountLabel||'계좌명 미확인')),el('p','보유 '+fmt(qty)+'주 · 평균매입가 '+fmt(avg)+' '+ccy+' · 매입원가 '+fmt(qty*avg)+' '+ccy));if(Number.isFinite(h.currentPrice)&&h.currentPrice>0){card.append(el('p','계좌 관측 시세 '+fmt(h.currentPrice)+' '+ccy+' · 평단 대비 '+((h.currentPrice/avg-1)*100).toFixed(2)+'% · '+(h.observedAt||'시각 미확인'),'sva-muted'))}else card.append(el('p','계좌 관측 시세 미확인','sva-muted'));if(Number.isFinite(a.returnPct))card.append(el('p','계좌 평가 기준 수익률 '+a.returnPct.toFixed(2)+'% · 원천 평가금액 기준','sva-muted'));if(lastAnalysis?.symbol===symbol&&lastAnalysis.currency===ccy&&root.InvestWorkflow.compatible(h,lastAnalysis.exchange)){const {m,barTime,stale}=lastAnalysis,rate=(m.last/avg-1)*100,profit=(m.last-avg)*qty;card.append(el('p','차트 마지막 종가 기준 '+rate.toFixed(2)+'% · 평가차익 '+fmt(profit)+' '+ccy+' · '+new Date(barTime).toLocaleString('ko-KR')+(stale?' · 오래된 봉':''),'sva-muted'));const notes=[];if(m.ma20!==null)notes.push(m.last<m.ma20?'20일선 하회: 계좌별 이익 보전·손실 관리 기준 점검':'20일선 상회: 계좌별 추세 유지 및 이탈 기준 점검');notes.push(rate<0?'손실 구간: 평단 회복만을 이유로 물타기하지 않고 손절 조건 검토':rate>0?'이익 구간: 계좌별 분할익절·추적손절 조건 검토':'평단 부근: 손익분기점보다 추세·위험한도 우선');const list=el('ul');notes.forEach(t=>list.append(el('li',t)));card.append(list)}holdingArea.append(card)}holdingArea.append(el('p','각 계좌의 매입단가를 유지합니다. 통합 평균매입가는 개별 계좌 판단에 사용하지 않습니다. 동일 통화·시장 검증과 관측 시각 확인이 필요하며 실시간 수익률은 아닙니다.','sva-muted'))}
 const onScopeClear=()=>{moveReasons?.destroy();moveReasons=null;root.MYInvestMoveReasonsV1?.shared.clear();analysisController?.abort();analysisJob=null;sequence++;lastAnalysis=null;
  lastHoldingKey=null;symbol='';selectedContext=null;if(detailChart){detailChart.open=false;view.classList?.toggle?.('sva-detail-open',false);stopDetailedChart()}if(formInput)formInput.value='';if(holdingArea)holdingArea.replaceChildren();
  if(results){results.replaceChildren();status.textContent='인증 변경 · 기존 분석 표시 종료';}
 };
 const onSelection=()=>{if(!active)return;const selection=readSelection();if(selection){pickStock(selection.symbol,selection)}};
 const legacy=DashboardPages.legacy({ids:['chartsec'],refresh:async(ctx,force,current)=>{await ctx.chart(force);if(current()&&typeof drawQ==='function')drawQ()}});
 let view,formInput,status,results,contextLine,searchResults,modeTabs,detailChart=null,selector=null,mode='swing',symbol='',active=false,sequence=0,selectedContext=null,moveReasons=null;
 const css='.sva{margin-bottom:18px}.sva-form{display:flex;gap:8px;flex-wrap:wrap;margin:12px 0}.sva-form input{padding:8px;min-width:180px;flex:1}.sva button{cursor:pointer}.sva-tabs{display:flex;gap:8px;margin:10px 0}.sva-tabs button{padding:8px 12px;border-radius:7px;border:1px solid #465775;background:#172238;color:#e7eef9}.sva-tabs button[aria-pressed="true"]{background:#264365;border-color:#72b5ff}.sva-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.sva-card{background:#172238;border:1px solid #344158;color:#e7eef9;border-radius:9px;padding:12px}.sva-muted{font-size:12px;color:#b6c5d9}.sva-position{margin-top:10px;min-width:0}.sva-position-table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:12px;font-variant-numeric:tabular-nums}.sva-position-table th,.sva-position-table td{padding:5px 2px;text-align:right;overflow-wrap:anywhere}.sva-position-table th:first-child{text-align:left}.sva-position-track{height:9px;position:relative;margin:14px 7px 6px;border-radius:6px;background:#52637c}.sva-position-marker{position:absolute;top:50%;width:11px;height:11px;border:2px solid #172238;border-radius:50%;background:#85bfff;transform:translate(-50%,-50%)}.sva-position-ends{display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px;font-size:12px}.sva-alert{border:1px solid #465775;border-radius:8px;padding:10px;margin:8px 0}.sva-tabs{flex-wrap:wrap}.sva-form input{min-width:0;max-width:100%}.sva-grid{grid-template-columns:repeat(auto-fit,minmax(min(100%,125px),1fr));gap:6px}.sva-grid .sva-card{min-width:0;padding:8px;overflow-wrap:anywhere}.sva-grid h3{margin:4px 0;font-size:16px;font-variant-numeric:tabular-nums}.sva-price-head{display:flex;align-items:baseline;flex-wrap:wrap;gap:8px}.sva-price-head h3{font-size:23px;margin:4px 0}.sva-price-trace{min-width:0}.sva-price-trace svg{display:block;width:100%;max-height:180px;color:#85bfff}.sva details>summary{cursor:pointer;padding:8px 0}.sva-actions{display:flex;flex-wrap:wrap;gap:8px}.sva-detail-open .sva-price-trace{display:none}.sva-detail-chart{min-width:0;margin:8px 0}.sva-detail-chart>.page-content{min-width:0}';
 const disclosure=(title,content)=>{const d=el('details',undefined,'sva-alert');d.append(el('summary',title),content);return d};
 const metric=(name,value)=>{const c=el('div',undefined,'sva-card');c.append(el('small',name),el('h3',value));return c};
 // 사용자가 이 화면에서 종목을 누르면 차트로 화면을 옮긴다. 차트는 늦게 그려지므로 먼저 조회 안내 줄로, 그려진 뒤 차트로 맞춘다.
 // 자동 새로고침·화면 진입·단타/스윙 전환에서는 움직이지 않고, 그 사이 사용자가 직접 밀거나 누르면 그만둔다.
 const JUMP_STOP=['wheel','touchstart','pointerdown','keydown'];let jump=null,chartBox=null;
 function endJump(){if(!jump)return;clearTimeout(jump.timer);for(const e of JUMP_STOP)root.removeEventListener?.(e,endJump,true);jump=null}
 function placeChart(done){
  const el=detailChart?.open?detailChart:chartBox?.isConnected?chartBox:done?results:status,port=el?.closest?.('#pageViewport');
  if(!port||!el.getBoundingClientRect)return;
  // 붙어 있는 단타·스윙 줄에 가리지 않게 그 높이만큼 내려 맞춘다. 문서 전체가 아니라 화면 영역만 움직인다.
  const gap=(modeTabs?.offsetHeight||0)+6,by=el.getBoundingClientRect().top-port.getBoundingClientRect().top-gap;
  if(Math.abs(by)>2)port.scrollTop=Math.max(0,port.scrollTop+by);
 }
 function pickStock(sym,options){
  endJump();selectStock(sym,options,false);if(!active||symbol!==sym)return;
  jump={sym,timer:setTimeout(endJump,30000)};for(const e of JUMP_STOP)root.addEventListener?.(e,endJump,{capture:true,passive:true});
  placeChart(false);
 }
 // 그려진 직후와, 위쪽 칸의 높이가 바뀔 수 있어 잠시 뒤 한 번 더 맞춘다.
 function arrived(sym){selector?.rename?.();if(jump?.sym!==sym)return;placeChart(true);clearTimeout(jump.timer);jump.timer=setTimeout(()=>{placeChart(true);endJump()},500)}
 function display(bars,source,sym,stamp,currency,analysis){if(!active||symbol!==sym)return;const tech=root.MYInvestPublicTechnicalIndicatorsV1,start=tech?.clock?.();const m=analysis.metrics??legacyCalculate(bars),last=bars.at(-1),stale=Date.now()-last.t>4*86400000&&root.MYInvestMarketRestV1?.latestBar?.(isKrCode(sym)?'KR':'US',last.t,analysis.receivedAt)!==true;
 lastAnalysis={symbol:sym,m,barTime:last.t,stale,currency,exchange:analysis.exchange};renderHolding();results.replaceChildren();results.append((()=>{const h=el('h3');h.setAttribute('aria-label',stockLabel(sym)+' · 기술적 분석');h.append(root.InstrumentNames?.node(sym,verifiedName(sym)||sym)||document.createTextNode(stockLabel(sym)));h.append(document.createTextNode(' · 기술적 분석'));return h})(),el('p','원천: '+source+' · 수신: '+stamp+' · 마지막 가격 봉: '+new Date(last.t).toLocaleString('ko-KR')+(stale?' · 오래된 데이터 가능':''),'sva-muted'));
 const selection=root.InvestWorkflow.current()||{symbol:sym,market:isKrCode(sym)?'KR':'US',mode,themeReturn:null},decisionContext=root.InvestWorkflow.decisionContext(analysis,selection,ctxRef),judgment=decisionContext.judgment,decision=el('section',undefined,'sva-alert workflow-judgment');decision.append(el('h3','종합 판단 · '+judgment.label),el('p',judgment.basis),el('p','유리한 조건: '+(judgment.favorable.join(' · ')||'확인 자료 없음')),el('p','불리한 조건: '+(judgment.unfavorable.join(' · ')||'확인 자료 없음')),el('p','판단 변경: '+judgment.changes.join(' · ')),el('p','시장 방향: '+(judgment.marketRate==null?'미확인':judgment.marketRate.toFixed(2)+'%')+' · 산업·테마 '+(selection.industry||selection.theme||'미확인')+' · 순위 '+(selection.rank||'미확인')+' · 강도 '+(selection.strength==null?'미확인':selection.strength)),el('p','기준 '+new Date(analysis.observedAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})+' KST','sva-muted'));const path=decisionContext.path,route=el('section',undefined,'sva-alert workflow-opportunity');route.append(el('h3','산업·테마 → 종목 · '+path.label),el('p','관찰 근거: '+(path.checks.join(' · ')||'관련 산업·테마 근거 미확인')),el('p','추가 검증: '+(path.warnings.join(' · ')||'연결된 자료 범위에서 추가 확인 항목 없음'),'sva-muted'));const price=el('div',undefined,'sva-price-head');price.append(el('h3',fmt(m.last)+' '+currency),el('span',m.change===null?'직전 봉 대비 미확인':'직전 봉 대비 '+(m.change>0?'+':'')+m.change.toFixed(2)+'%'));results.append(price,decision);const opened=moveReasons?.symbol===sym?moveReasons.opened():[];moveReasons?.destroy();const trace=priceTracePanel(bars,currency,stale,isKrCode(sym)?sym:null,{symbol:sym,name:verifiedName(sym),opened});moveReasons=trace?.reasons||null;chartBox=trace||null;if(trace)results.append(trace);
 const grid=el('div',undefined,'sva-grid');[['MA5 / MA20',fmt(m.ma5)+' / '+fmt(m.ma20)],['MA60',fmt(m.ma60)],['RSI(14)',fmt(m.rsi)],['거래량 / 직전 20봉 평균',m.volumeRatio===null?'미확인':m.volumeRatio.toFixed(2)+'배'],['직전 20봉 고점',fmt(m.high20)],['직전 20봉 저점',fmt(m.low20)]].forEach(([k,v])=>grid.append(metric(k,v)));results.append(grid);const position=positionPanel(m,currency,last.t,stale);if(position)results.append(position);drawIdea(sym,analysis,m,bars,currency,decisionContext.owned);results.append(disclosure('산업·테마 연결 및 상세 근거',route));
 results.append(el('h3','시장 해석 · '+m.trend));
 const info=mode==='day'?'단타: 이 일봉 자료만으로는 VWAP·체결강도·분봉 돌파를 검증할 수 없습니다. 실시간 진입 신호를 확정하지 않습니다.':'스윙: 일봉 추세·20봉 고저점을 관찰합니다. 실적·기관 수급·뉴스 촉매는 별도 검증이 필요합니다.';
 results.append(el('p',info,'sva-alert'));
 const triggers=[];if(m.high20!==null)triggers.push('상방 관찰 조건: 직전 20봉 고점 '+fmt(m.high20)+' 돌파 후 종가 유지 여부');if(m.ma20!==null)triggers.push('추세 무효화 관찰: 20봉 평균 '+fmt(m.ma20)+' 이탈 여부');if(m.low20!==null)triggers.push('하방 위험 기준: 직전 20봉 저점 '+fmt(m.low20)+' 이탈 여부');
 if(m.rsi!==null)triggers.push('RSI '+fmt(m.rsi)+(m.rsi>=70?' · 과열 구간 주의':m.rsi<=30?' · 약세/과매도 구간 주의':' · 중립 범위'));
 const ul=el('ul');triggers.forEach(t=>ul.append(el('li',t)));results.append(ul);
 results.append(el('p','판단 근거: '+bars.length+'개 일봉 OHLCV · 이동평균/RSI 단순 계산. 신뢰도 한계: 수정주가·분봉·호가·기관/외국인 수급·실적·뉴스 미검증. AI 예측 확률 또는 매수 추천이 아닙니다.','sva-muted'));
 {const how=root.MYInvestMethodNoteV1?.make?.(document,'stocks');if(how)results.append(how)}
 const actions=el('div',undefined,'sva-actions');actions.append(strategyButton());
 const watchBtn=btn(watchRead().includes(sym)?'관심종목 해제':'관심종목 등록',()=>{const added=watchToggle(sym);watchBtn.textContent=added?'관심종목 해제':'관심종목 등록'});actions.append(watchBtn);results.append(actions);tech?.measure?.('displayMs',start);tech?.note?.('displays');
 }
 // 매매 제안: 투자 전략 화면과 같은 카드·같은 계산(trade-idea-v1). 자세한 참고 신호는 접어 둔다.
 let idea=null;
 function drawIdea(sym,analysis,metrics,bars,currency,owned){
  idea?.destroy();idea=root.MYInvestTradeIdeaV1?.panel?.(document,{input:()=>active&&symbol===sym?{symbol:sym,analysis:{...analysis,bars,metrics,currency},mode,holdings:owned}:null})||null;
  const L=root.MYInvestLeaderRadarV1,full=idea?.update()?.full||(idea?null:L?.plan({bars,metrics,currency,mode})),more=full&&L?.renderPlan?L.renderPlan(document,full):null;
  if(idea)results.append(idea.element);
  if(more)results.append(idea?disclosure('매매 계획 자세히(참고 신호, 종가 기준)',more):more);
 }
 function strategyButton(){return btn('이 종목 투자전략',()=>{const selected=root.InvestWorkflow.select(symbol,{...selectedContext,name:verifiedName(symbol)||symbol,mode,source:'analysis'});if(selected)root.location.hash='#/strategy'})}
 function analyze(sym,force=false){
  const job=runAnalysis(sym,force);analysisJob=job;return job;
 }
 async function runAnalysis(sym,force=false){
  const release=root.MYInvestForegroundRead?.()||(()=>{}),prior=analysisController,controller=new AbortController();
  analysisController=controller;
  const keep=symbol===sym&&root.InvestWorkflow.retained({symbol:sym});
  symbol=sym;if(!keep){lastAnalysis=null;chartBox=null;results.replaceChildren();}
  renderHolding();const seq=++sequence;
  const timing=root.MYInvestWebPerformance?.dataStart('stocks',isKrCode(sym)?'KR':'US',mode);
  let outcome='failed';status.textContent=keep?'이전 분석 표시 중 · 최신 자료 확인 중':'실제 일봉 데이터 조회 중 · '+stockLabel(sym);
  try{
   const work=root.InvestWorkflow.ensure({symbol:sym},force,{signal:controller.signal,onPrior:prior=>{
    if(seq!==sequence||!active||symbol!==sym||keep)return;
    results.replaceChildren(el('p','저장된 완료 일봉 참고 · '+prior.day+' · 종가 '+fmt(prior.last)+' '+prior.currency+
     ' · 공식 마감 확정자료 아님 · 최신 분석 확인 중','sva-muted'));
   }});
   prior?.abort();
   const data=await work;if(seq!==sequence||!active)return;
   const known=holdingsFor(sym).rows;
   if(known.some(({h})=>h.currency!==data.currency))throw Error('CHART_CURRENCY_MISMATCH');
   const kept=Date.now()-data.receivedAt>=300000;
   status.textContent='분석 완료 · 일봉 '+data.bars.length+'개 · '+(data.savedCopy?'지금 시세를 받지 못해 서버에 저장된 마지막 확정 일봉('+new Date(data.bars.at(-1).t).toISOString().slice(0,10)+')으로 계산':kept?'장 마감 뒤 '+new Date(data.receivedAt).toLocaleString('ko-KR')+'에 받은 자료(다음 장까지 그대로 씀)':new Date().toLocaleString('ko-KR'));
   display(data.bars,data.source,sym,new Date(data.receivedAt).toLocaleString('ko-KR'),data.currency,data);
   timing?.first();outcome='ready';
  }catch(error){
   if(seq!==sequence||!active)return;
   // Same-session retention is only safe when there is no conflicting
   // evidence. An invalid identity, bar set or revision invalidates display.
   const code=error?.code||error?.message;
   const transient=['READ_CANCELLED','READ_COOLDOWN','READ_NETWORK','READ_TIMEOUT','RELAY_BUSY','RELAY_RATE_LIMIT','RELAY_UPSTREAM_NETWORK'].includes(code);
   if(transient&&keep&&root.InvestWorkflow.retained({symbol:sym})){
    status.textContent='갱신 실패 · 이전 유효 분석 유지';return {dataState:'degraded'};
   }
   lastAnalysis=null;renderHolding();
   const at=typeof EXT_MASTER_SOURCE_AT!=='undefined'&&EXT_MASTER_SOURCE_AT>0?new Date(EXT_MASTER_SOURCE_AT+9*3600000).toISOString().slice(0,10):null;
   const why=failureText(error,sym,{listDay:at,listError:typeof EXT_MASTER_ERROR!=='undefined'?EXT_MASTER_ERROR:''});
   status.textContent=why.status;results.replaceChildren(el('p',why.text,'sva-alert'));
   // 봉이 적은 새 상장 종목은 있는 봉만큼 그린다. 종합 판단·투자전략에는 넘기지 않는다.
   if(['few','unlisted','missing','busy','connect'].includes(why.why)){
    const data=await partialDaily(sym,error).catch(()=>null);
    if(seq!==sequence||!active||symbol!==sym)return;
    if(data){if(why.why!=='few')status.textContent=why.status+' · 저장된 일봉 '+data.rows.length+'개만 표시';results.append(partialPanel(data,sym))}
   }
   return {dataState:'degraded'};
  }finally{
   if(analysisController===controller)analysisController=null;
   if(seq===sequence&&active)arrived(sym);
   timing?.end(seq!==sequence||!active?'cancelled':outcome);release();
  }
 }
 function stopDetailedChart(){
  // Reuse the chart's existing cancellation boundary; leave its public cache intact.
  document.getElementById?.('chartsec')?.dispatchEvent?.(new Event('dashboard:pageleave'));
 }
 function openDetailedChart(){
  if(!active||!detailChart?.open||typeof showQ!=='function')return;
  if(symbol)showQ(symbol,verifiedName(symbol)||symbol,'',1);
  else showQ('^KS11','코스피','',1);
 }
 function onDetailToggle(){
  if(!active||!detailChart)return;
  view.classList?.toggle?.('sva-detail-open',detailChart.open);
  if(detailChart.open)openDetailedChart();else stopDetailedChart();
 }
 function selectStock(sym,options={},force=false){if(!valid(sym))return;searchResults?.replaceChildren();selectedContext=root.InvestWorkflow.select(sym,{...options,name:options.name||verifiedName(sym)||sym,mode:options.mode||mode})||options;selector.show(sym,verifiedName(sym),selectedContext?.instrumentId);mode=options.mode==='day'?'day':options.mode==='swing'?'swing':mode;modeTabs?.querySelectorAll('button').forEach((b,i)=>b.setAttribute('aria-pressed',String(i===(mode==='day'?0:1))));const routeName=options.theme?'테마 '+options.theme:options.industry?'산업 '+options.industry:options.source==='holding'?'보유종목':options.source==='search'?'직접 검색':'종목 선택';const sourcePeriod=selectedContext?.mode==='swing'?({'5d':'5일','20d':'20일','60d':'60일'}[selectedContext.period]||'20일'):'1일';contextLine.textContent='선택 경로: '+routeName+' → '+stockLabel(sym)+' · '+(selectedContext?.mode==='swing'?'스윙':'단타')+' · 선택기간 '+sourcePeriod+' (기술지표 자체의 계산기간과 구분)';const chartChanged=symbol!==sym;void analyze(sym,force);if(detailChart?.open&&chartChanged)openDetailedChart()}
 function showMatches(matches){searchResults.replaceChildren();for(const item of matches){const b=btn('',()=>{searchResults.replaceChildren();pickStock(item.symbol,{name:item.nameKo||item.nameEn})});b.append(root.InstrumentNames.node(item.symbol,item.nameEn));searchResults.append(b)}}
 let cands=null,radar=null;
 // Leader radar above today's candidates: shared theme rows only (live, else today's stored record, else the themes received so far).
 // 아무것도 없으면 까닭과 '다시 받기'를 보인다.
 function leaderRadar(ctx){
  const api=root.MYInvestLeaderRadarV1;if(!api)return null;
  const element=el('div'),bar=el('div'),body=el('div');element.dataset.module='leader-radar-host';
  // 시장: 자동이면 한국 시간 07~21시 한국, 그 밖 미국. 미국은 중계의 공개 목록을 그대로 쓰고 새 요청 종류를 더하지 않는다.
  const MARKET_KEY='myinvest_radar_market_v1',US_AGE=5*60000,usApi=()=>typeof api.renderUsRadar==='function'?root.MYInvestUsTopV1||null:null;
  let setting='AUTO',us={value:null,at:0,loading:false,note:''},barKey=null;try{const v=root.localStorage?.getItem(MARKET_KEY);if(v==='KR'||v==='US')setting=v}catch{}
  const market=()=>!usApi()?'KR':setting!=='AUTO'?setting:root.HomeMarketPolicy?.regionAt?.()==='US'?'US':'KR';
  const choose=v=>{if(setting===v)return;setting=v;try{root.localStorage?.setItem(MARKET_KEY,v)}catch{}usFresh();draw()};
  // 받기는 화면에 들어올 때·시장을 바꿀 때·1분 시계에서만 부른다. 그리기에서 부르지 않으므로 실패해도 되풀이해 묻지 않는다.
  const usLoad=async force=>{
   const top=usApi();if(!top||us.loading||!connected())return;us={...us,loading:true};draw();
   let v=null;try{v=await top.shared.load({force})}catch{}
   const bad=v?.ok?'':v?.message||'미국 목록을 받지 못했어요.',keep=!v?.ok&&us.value?.ok;
   us={value:keep?us.value:v||{ok:false,message:bad,rows:[]},at:Date.now(),loading:false,note:keep?bad+' 앞서 받은 목록을 보여 드려요.':''};draw();
  };
  const usFresh=()=>{if(market()!=='US')return;if(!us.at){const old=usApi().shared.peek?.();if(old?.ok)us={...us,value:old}}if(!us.at||Date.now()-us.at>US_AGE)void usLoad(false)};
  const drawBar=M=>{if(!usApi()||!api.marketButtons)return;const next=setting+M;if(next===barKey)return;barKey=next;api.marketButtons(bar,{setting,market:M,onChoose:choose})};
  let alive=true,stored=null,asked=false,key=null,wanted=false,busy=false;
  const connected=()=>ctx?.publicConnected?.()!==false&&ctx?.authenticated?.()!==false;
  // 화면이 먼저 열리고 연결이 나중에 되면 그때 한 번 묻는다. 받지 못해도 까닭을 보이도록 다시 그린다.
  const want=()=>{if(wanted||!connected())return;const job=root.MYInvestDataHub?.need?.('themes.day');if(!job)return;wanted=true;job.then(r=>{if(r==='skipped')wanted=false;else draw()},()=>draw())};
  const again=async()=>{if(busy||!connected())return;busy=true;draw();try{await ctx.sectors(true)}catch{}finally{busy=false;draw()}};
  const reasonOf=st=>{
   const msg=typeof THM_MSG==='string'?THM_MSG:'';
   if(!connected())return '로그인하고 시세 서버에 연결되면 표시돼요.';
   if(busy||st==='loading')return '주도 테마 구성종목을 받는 중이에요.';
   if(st==='partial')return '테마 목록은 받았지만 구성종목을 받지 못했어요.';
   if(st==='failed')return (msg||'테마 구성종목을 받지 못했습니다')+'.';
   if(st==='ready')return (msg||'현재 상승 중인 테마가 없습니다').replace(/\.?$/,'.');
   return '주도 테마 구성종목을 아직 받지 않았어요.';
  };
  const draw=()=>{
   if(!alive)return;const M=market();drawBar(M);
   let held=new Set();try{held=new Set(root.InvestWorkflow.holdings(ctx).map(h=>String(h.code)))}catch{}
   const pick=(r,more)=>{if(cands)cands.element.open=false;pickStock(r.code,{name:r.name,source:'theme',from:'candidate',mode,...more})};
   if(M==='US'){
    const on=connected();if(on&&!us.at&&!us.loading){usFresh();return}// 화면이 먼저 열리고 연결이 나중에 된 경우 한 번
    const next=JSON.stringify(['US',us.at,us.value?.at??null,us.value?.ok?usApi().marketState?.(us.value)?.text:null,us.loading,us.note,on,[...held].sort().join()]);if(next===key)return;key=next;
    api.renderUsRadar(body,{us:usApi(),lead:bar,value:us.value,loading:us.loading,held,note:on?us.note:us.value?.ok?'':'로그인하고 시세 서버에 연결되면 표시돼요.',onRetry:us.loading||!on||us.value?.ok&&!us.note?null:()=>void usLoad(true),onPick:r=>pick(r,{market:'US'})});return;
   }
   if(bar.parentNode!==element)element.prepend(bar);// 한국 화면은 전처럼 단추가 위에 따로 있다.
   want();
   const live=typeof THM!=='undefined'&&Array.isArray(THM)&&THM.length?THM:null;
   if(!live&&!asked&&ctx?.development?.()===true){asked=true;const session=root.MYInvestDataFreshnessPolicyV1?.observationScope?.('KR',Date.now());
    Promise.resolve(session?root.MYInvestFinalPublicSeriesIdbV1?.readKrDay?.('theme',session):null).then(record=>{if(alive&&record&&root.MYInvestSectorPublicPreviewV1?.krDayFresh?.(record,session)===true&&Array.isArray(record.rows)){stored=record;draw()}}).catch(()=>{})}
   const part=!live&&!stored&&typeof THM_PARTIAL!=='undefined'&&THM_PARTIAL?.rows?.length?THM_PARTIAL:null,state=typeof THM_STATUS!=='undefined'?THM_STATUS?.kind??null:null;
   const themes=live??stored?.rows??part?.rows??[],at=live&&typeof THM_AT!=='undefined'?THM_AT:stored?.received??part?.at??null;
   const loading=busy||state==='loading',partial=part?part.rows.length+'/'+part.total:'',reason=themes.length&&!(partial&&loading)?'':reasonOf(state);
   const next=JSON.stringify([at,themes.length,held.size,partial,reason,loading]);if(next===key)return;key=next;
   api.renderRadar(body,{themes,at,held,partial,reason,onRetry:loading||!connected()?null:()=>void again(),onPick:(r,theme)=>pick(r,{market:'KR',theme})});
  };
  const off=ctx?.subscribe?.(()=>draw());root.addEventListener?.('myinvest:theme-preview',draw);
  // 1분마다 시장이 바뀌었는지, 미국 목록이 5분 넘게 묵었는지 본다. 화면이 가려져 있으면 묻지 않는다.
  const timer=root.setInterval?.(()=>{if(!alive||document.hidden===true)return;usFresh();draw()},60000)??null;
  element.append(bar,body);draw();
  return {element,destroy(){alive=false;root.clearInterval?.(timer);off?.();root.removeEventListener?.('myinvest:theme-preview',draw);element.remove()}};
 }
 function mount(container,ctx){analysisJob=null;lastHoldingKey=null;active=true;ctxRef=ctx;unsubscribe=ctx.subscribe?.(()=>renderHolding());root.addEventListener('myinvest:stock-selection',onSelection);root.addEventListener('myinvest:analysis-scope-cleared',onScopeClear);view=el('section',undefined,'sva');const style=el('style');style.textContent=css;view.append(style);selector=root.InvestWorkflow.selector({ctx,searchId:'stockSearch',onSelect:selected=>pickStock(selected.symbol,selected)});cands=root.InvestWorkflow.candidates?.({ctx,onSelect:selected=>pickStock(selected.symbol,selected)})||null;radar=leaderRadar(ctx);view.append(...(radar?[radar.element]:[]),...(cands?[cands.element]:[]),selector.element);formInput=selector.input;searchResults=selector.results;const tabs=modeTabs=el('div',undefined,'sva-tabs');[['day','단타'],['swing','스윙']].forEach(([m,label])=>{const b=btn(label,()=>{mode=m;if(symbol)selectedContext=root.InvestWorkflow.select(symbol,{...selectedContext,mode});tabs.querySelectorAll('button').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));if(symbol)void analyze(symbol)});b.setAttribute('aria-pressed',String(mode===m));tabs.append(b)});view.append(tabs);contextLine=el('p','선택 경로: 직접 종목 검색','sva-muted');view.append(contextLine);status=el('p','종목을 입력하면 실제 일봉을 조회합니다.','sva-muted');results=el('div');holdingArea=el('section',undefined,'sva-alert');view.append(status);legacy.mount(container,ctx);const legacyView=container.firstElementChild;
 detailChart=el('details',undefined,'sva-alert sva-detail-chart');detailChart.dataset.module='stock-detailed-chart';detailChart.append(el('summary','상세 차트 · 일·주·월·연봉 / 캔들·라인'));if(legacyView)detailChart.append(legacyView);detailChart.addEventListener('toggle',onDetailToggle);
 const coachLink=el('a','전체 보유종목 투자코치 보기','sva-muted');coachLink.href='#/coach/holding';view.append(detailChart,results,disclosure('계좌별 보유현황 및 매입단가 분석',holdingArea),coachLink);container.prepend(view);const selection=readSelection();if(selection){if(cands)cands.element.open=false;selectStock(selection.symbol,selection)}}
 async function refresh(ctx,force){
  const legacyJob=detailChart?.open?Promise.resolve(legacy.refresh(ctx,force)):Promise.resolve();
  if(force&&symbol)analyze(symbol,true);
  const legacyResult=await legacyJob;
  // Mount stays synchronous. Route completion waits for the latest selected
  // stock analysis already in progress; never starts a duplicate for a normal navigation.
  while(active&&analysisJob){const job=analysisJob,result=await job;
   if(!active||!analysisJob)break;
   if(analysisJob===job)return result?.dataState==='degraded'?result:legacyResult;
  }
  return legacyResult;
 }
 return {mount,selectStock,refresh,unmount:()=>{active=false;endJump();chartBox=null;moveReasons?.destroy();moveReasons=null;cands?.destroy();cands=null;idea?.destroy();idea=null;radar?.destroy();radar=null;detailChart?.removeEventListener?.('toggle',onDetailToggle);detailChart=null;analysisController?.abort();analysisController=null;analysisJob=null;selector?.destroy();selector=null;unsubscribe?.();unsubscribe=null;ctxRef=null;lastAnalysis=null;lastHoldingKey=null;root.removeEventListener('myinvest:stock-selection',onSelection);root.removeEventListener('myinvest:analysis-scope-cleared',onScopeClear);sequence++;view?.remove();legacy.unmount()},getStatus:()=>({status:active?'ready':'unmounted',symbol,mode})};
}
DashboardPages.register('stocks',create);
root.MYInvestStockTechnicalPositionV1=Object.freeze({project:technicalPosition});
// 다른 화면에서 종목을 누르면 먼저 미리보기 창(서버 저장 일봉)을 띄우고, 창의 '종목 분석'이 peek:false 로 다시 부른다.
root.MYInvestStockSelection=Object.freeze({open(symbol,options={}){if(options?.peek!==false&&root.location.hash!=='#/stocks'&&root.MYInvestStockPeekV1?.open?.({code:symbol,name:options?.name},{options}))return true;const value=root.InvestWorkflow.select(symbol,options);if(!value)return false;if(root.location.hash==='#/stocks')root.dispatchEvent(new Event('myinvest:stock-selection'));else root.location.hash='#/stocks';return true}});
})(window);
