(function(root){
'use strict';
// Market V2: isolated UI. No account, GAS, authentication, or order writes.
const KEY='myinvest_market_priority_v2';
const {orderedCards,setText,setAttr}=DashboardPages;
const ALL=[
 ['^KS11','KOSPI','한국','KRX / Naver'],['^KQ11','KOSDAQ','한국','KRX / Naver'],
 ['k3','KOSPI 200 선물','선물','NH / 시세 중계'],['k4','KOSDAQ 150 선물','선물','시세 중계'],
 ['^GSPC','S&P 500','미국','Naver / Yahoo'],['^IXIC','NASDAQ','미국','Naver / Yahoo'],
 ['^DJI','DOW','미국','Naver / Yahoo'],['^SOX','SOX','산업','Naver / Yahoo'],
 ['^VIX','VIX','변동성','Naver / Yahoo'],['KRW=X','USD/KRW','환율','Naver / Yahoo'],
 ['^TNX','미국 10년물','금리','Naver / Yahoo'],['^IRX','미국 단기금리','금리','Yahoo'],
 ['GC=F','금 선물','원자재','Yahoo'],['CL=F','WTI 원유','원자재','Yahoo'],
 ['NQ=F','NASDAQ 선물','선물','Yahoo'],['ES=F','S&P 500 선물','선물','Yahoo'],
 ['YM=F','DOW 선물','선물','Yahoo'],['TICK','NYSE $TICK','시장 내부','TradingView (별도 확인)']
].map(([id,name,group,origin])=>({id,name,group,origin}));
const DEFAULT={KR:['^KS11','^KQ11','k3','k4','KRW=X','^SOX','^GSPC','^IXIC','TICK'],US:['^GSPC','^IXIC','NQ=F','^SOX','^VIX','KRW=X','ES=F','^DJI','TICK']};
const regionAt=(date=new Date())=>{const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(date);const hour=Number(parts.find(p=>p.type==='hour')?.value);return hour>=7&&hour<21?'KR':'US'};
const byId=id=>ALL.find(x=>x.id===id);
const unitFor=id=>['k3','k4'].includes(id)&&typeof Q!=='undefined'&&Q[id]?.contractVerified?'지수 포인트 · 단일 계약':({'^TNX':'% (공급자 수익률 표기)','^IRX':'% (공급자 수익률 표기)','GC=F':'USD/트로이온스','CL=F':'USD/배럴','KRW=X':'원/USD','NQ=F':'지수 포인트 · 공급자 연속선물','ES=F':'지수 포인트 · 공급자 연속선물','YM=F':'지수 포인트 · 공급자 연속선물','k3':'지수 포인트 · 계약/만기 미확인','k4':'지수 포인트 · 계약/만기 미확인','^VIX':'변동성 지수 포인트','TICK':'NYSE $TICK 지표값'})[id]||'지수 포인트';
const timeLabel=(value,missing)=>{if(value==null||value==='')return missing;const t=typeof value==='number'&&value>0&&value<1e11?value*1000:value;const d=new Date(t);return Number.isFinite(d.getTime())?d.toLocaleString('ko-KR',{timeZone:'Asia/Seoul',hourCycle:'h23',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit'})+' KST':missing};
const contractNote=id=>['NQ=F','ES=F','YM=F','GC=F','CL=F'].includes(id)?'Yahoo 공급자 선물 심볼 · 개별 만기물 아님 / 롤 조정 방식 미확인':['k3','k4'].includes(id)?(typeof Q!=='undefined'&&Q[id]?.contractVerified?'NH 계약 '+Q[id].contractCode+' · 만기 '+Q[id].expiry+' · 단일 계약':'국내 선물 · 계약/만기 식별 미확인'):null;
const el=(tag,txt,cls)=>{const n=document.createElement(tag);if(txt!==undefined)n.textContent=txt;if(cls)n.className=cls;return n};
const btn=(txt,fn)=>{const b=el('button',txt);b.type='button';b.addEventListener('click',fn);return b};
// 핵심 지표는 개수 제한 없이 고른 만큼 모두 표시한다(12/14 사용자). 비어 있으면 기본값.
function restoreSelection(ids,region){
 const selected=[...new Set(ids.filter(id=>byId(id)))].slice(0,ALL.length);
 return selected.length?selected:[...DEFAULT[region]];
}
// 화면 종류(접힘·펼침·탭·PC)별 목록이 있으면 그것을, 없으면 이 브라우저 목록을 쓴다. 화면 종류별 목록은 배치와 함께 서버에 저장된다.
const deviceLayout=()=>root.MYInvestDeviceLayoutV1;

function load(){try{const x=JSON.parse(localStorage.getItem(KEY));if(!x||typeof x!=='object')return structuredClone(DEFAULT);return Object.fromEntries(['KR','US'].map(k=>[k,Array.isArray(x[k])?restoreSelection(x[k],k):[...DEFAULT[k]]]))}catch{return {KR:[...DEFAULT.KR],US:[...DEFAULT.US]}}}
function quote(id){
 const q=typeof Q!=='undefined'&&Q[id];if(!q||typeof q.p!=='number'||!Number.isFinite(q.p))return null;
 const p=q.p,prev=typeof q.prev==='number'?q.prev:null,failed=q.refreshFailed===true;
 const expired=(typeof QT!=='undefined'&&root.MYInvestDataFreshnessPolicyV1?.ageExpired(QT[id],root.MYInvestDataFreshnessPolicyV1.marketQuoteTtl(id)))===true;
 // 쉬는 시장의 직전 거래일 마감 값은 오래된 자료로 적지 않는다.
 const closeDay=root.MYInvestMarketRestV1?.closeOf?.(id,q.observedAt)??null;
 return {p,closeDay,stale:!closeDay&&(failed||expired),staleReason:closeDay?'':failed?'최근 갱신 실패':expired?'수신 유효시간 지남 또는 미확인':'',
  delta:Number.isFinite(prev)&&prev!==0?(p-prev)/prev*100:null,source:typeof SRC!=='undefined'?({N:'Naver',Y:'Yahoo',D:'Daum',H:'NH',W:'NH PLUG 실시간',F:'NH선물',K:'KIS',C:'코스콤',I:'IBKR',X:'dxFeed',M:'수동'}[SRC[id]]||'출처 미확인'):'출처 미확인',
  observed:timeLabel(q.observedAt,'관측시각 미확인'),received:typeof QT!=='undefined'?timeLabel(QT[id],'수신시각 미확인'):'수신시각 미확인'};
}
// 받은 값이 오래돼(유효시간 지남) 표시가 '실시간 아님'이어도, 저장 종가보다 관측이 새롭거나 같으면 받은 값을 우선한다(홈과 같은 값·등락률).
function observedMs(v){const n=typeof v==='number'?v:Date.parse(v||'');return Number.isFinite(n)?n:null}
function cardQuote(id,now,durableRef){
 // 홈과 같은 공용 규칙으로 값을 고른다(같은 값·같은 등락률·같은 출처 문구).
 const S=root.MYInvestMarketQuoteViewV1;if(!S?.observe)return legacyCardQuote(id,now,durableRef);
 const m=S.observe(id,{now,durableRef});if(!m?.valid)return null;
 const reference=!m.closeDay&&(m.kind!=='live'||m.stale===true);
 return {p:m.price,delta:m.delta??null,stale:reference||m.expired===true,staleReason:reference?'실시간 아님':m.expired?'수신 유효시간 지남':'',source:m.closeReference?'KRX 공식 마감':m.source,
  observed:(m.barTimeOnly?'원본 봉 시각 ':'')+timeLabel(m.observedAt,'관측시각 미확인'),received:m.receivedAt!=null?timeLabel(m.receivedAt,'수신시각 미확인'):'수신시각 미제공',closeDay:m.closeDay||null,untimed:m.untimed===true,
  closeReference:m.closeReference||null,origin:m.origin,tradingDay:m.tradingDay,durableShown:!!m.durableShown,contractReference:m.contractReference===true,shared:m,line:S.sourceLine(m)};
}
function legacyCardQuote(id,now,durableRef){
 const latest=quote(id),latestAt=observedMs(typeof Q!=='undefined'?Q[id]?.observedAt:null);
 const newer=ref=>latest&&latestAt!==null&&(observedMs(ref)===null||latestAt>=observedMs(ref));
 const close0=(!latest||latest.stale)&&(root.MyInvestKrxSavedClosePanel?.latestDatedCloseForDisplay??root.MyInvestKrxSavedClosePanel?.latestCloseForDisplay)?.(id);
 const close=close0&&!newer(close0.closeAt)?close0:null;
 if(close)return {p:close.price,delta:null,stale:true,staleReason:'실시간 아님',source:'KRX 공식 마감',
  observed:timeLabel(close.closeAt,'관측시각 미확인'),received:'수신시각 미제공',closeReference:close,origin:root.InvestWorkflow?.marketOrigin?.(id)};
 const archived=(!latest||latest.stale)?(root.MYInvestMarketSavedPanelV1?.savedQuoteForDisplay??root.MYInvestMarketSavedPanelV1?.priorIndexForDisplay)?.(id):null;
 const disk=(!latest||latest.stale)&&!archived?durableRef?.get(id):null,saved=archived??disk;
 const observed=typeof Q!=='undefined'?Q[id]?.observedAt:null;
 if(saved&&(!latest||!observed||observedMs(saved.observedAt)>observedMs(observed)))return {p:saved.price,durableShown:saved===disk,delta:null,stale:true,staleReason:'실시간 아님',source:saved.source,tradingDay:saved.tradingDay,
  observed:(saved.barTimeOnly?'원본 봉 시각 ':'')+timeLabel(saved.observedAt,'관측시각 미확인'),received:timeLabel(saved.receivedAt,'수신시각 미확인')};
 if(latest||(id!=='k3'&&id!=='k4')||typeof previousNhFutureForDisplay!=='function')return latest;
 const p=previousNhFutureForDisplay(id,now);
 return p?{p:p.price,delta:null,stale:true,staleReason:p.referenceOnly?'실시간 아님':'NH 최근 갱신 실패',source:p.referenceOnly?p.source+' · '+p.contractCode+' · 만기 '+p.expiry:'NH · 마지막 정상값',contractReference:p.referenceOnly===true,
  observed:timeLabel(p.observedAt,'관측시각 미확인'),received:timeLabel(p.receivedAt,'수신시각 미확인')}:null;
}
// 쉬는 시장의 차트가 직전 거래일 마감까지 담고 있으면 그 날짜. 일봉은 마지막 봉도 그날 것이어야 한다.
function closeOfChart(id,period,meta,last){
 const R=root.MYInvestMarketRestV1,t=meta?.regularMarketTime,day=Number.isFinite(t)?R?.closeOf?.(id,t*1000)??null:null;if(!day||period!=='일')return day;
 return R.barDay(id,last*1000)===day?day:null;
}
function format(v){return Number.isFinite(v)?v.toLocaleString('ko-KR',{maximumFractionDigits:3}):'미연결'}
function create(){
 function chosen(r){const v=deviceLayout()?.pref?.('market',r);return Array.isArray(v)&&v.length?restoreSelection(v,r):settings[r]}
 const requested=()=>[...new Set([...chosen(region),'^VIX','KRW=X','^TNX','^SOX'])];
 const requestKey=()=>JSON.stringify(requested().sort());
 // 화면 종류 전환이나 다른 기기에서 받은 지표 목록이 바뀌면 다시 그리고, 새 지표가 생겼을 때만 조회한다.
 let prefKey=null,prefOff=null;
 const onPrefs=()=>{if(!alive)return;const before=prefKey;prefKey=requestKey();draw();if(before!==null)requestVisible(before)};
 const currentCaption=()=>region==='KR'?'한국장 표시 · 미국장 전환':'미국장 표시 · 한국장 전환';
 const legacy=DashboardPages.legacy({ids:['marketSection','tickSection','workMacroLivePreview'],intro:'기존 시장 지표 및 거시경제 화면',refresh:async(ctx,force,current)=>{const result=await ctx.market(force,requested());if(!current())return;if(!ctx.development())await ctx.once('tick-widget',()=>{const ti=LS('invest_tick');if(ti){$('tin').value=ti;setTick()}TS.w='wait';tickStatus();embed($('tickq'),'single-quote',{symbol:'USI:TICK',width:'100%',colorTheme:'dark',isTransparent:true,locale:'kr'},ok=>{if(current()){TS.w=ok?'ok':'fail';TS.wAt=new Date();tickStatus()}})});return result}});
 let flowBox=null,agendaBox=null,lastFlowKey=null,lastAgendaKey=null,risk=null,refRow=null,lastRisk=null,lastRef=null,view,modal,grid,coverage,paintCards,legacyDetails,connectionContext=null,region='KR',settings=load(),alive=false,request=0,regionTimer=null,manualRegion=false,regionBtnRef=null,modalCleanups=[];
 // Reuse the existing collector when visible symbols change; no new source/UI engine.
 function requestVisible(before){if(!alive||!connectionContext||(before!==undefined&&before===requestKey()))return;const owner=connectionContext;void legacy.refresh(owner).then(()=>{if(alive&&connectionContext===owner)draw()}).catch(()=>{if(alive&&connectionContext===owner&&typeof $==='function'&&$('mkSt'))$('mkSt').textContent='시세 연결 실패 · 연결 진단을 확인하세요.'})}
 function close(){for(const cleanup of modalCleanups.splice(0))cleanup();if(modal){modal.remove();modal=null}request++}
 function dialog(title){close();modal=el('div',undefined,'miv-overlay');modal.setAttribute('role','dialog');modal.setAttribute('aria-modal','true');modal.setAttribute('aria-label',title);const panel=el('div',undefined,'miv-dialog');panel.append(el('h2',title),btn('✕ 닫기',close));modal.append(panel);modal.addEventListener('click',e=>{if(e.target===modal)close()});view.append(modal);return panel}
 function tickObservation(now){
  const raw=typeof Q!=='undefined'?Q.TICK:null;
  const source=typeof SRC!=='undefined'?SRC.TICK:null,observed=Number(raw?.observedAt);
  const fresh=['I','X'].includes(source)&&Number.isFinite(raw?.p)&&Number.isFinite(observed)&&now-observed>=-60000&&now-observed<=120000;
  return fresh?{price:raw.p,delayed:!!raw.delayed,observed,source:source==='I'?'IBKR':'dxFeed'}:null;
 }
 function tickWidget(){
  const box=el('div');box.style.cssText='width:100%;min-height:64px;overflow:hidden';
  const frame=el('iframe');frame.title='NYSE $TICK TradingView 참고 위젯';frame.src='https://s.tradingview.com/embed-widget/single-quote/?locale=kr#'+encodeURIComponent(JSON.stringify({symbol:'USI:TICK.NY',width:'100%',colorTheme:'dark',isTransparent:true,locale:'kr'}));frame.loading='lazy';frame.referrerPolicy='no-referrer';frame.setAttribute('sandbox','allow-scripts allow-same-origin');frame.style.cssText='width:100%;height:64px;border:0;display:block';box.append(frame);return box;
 }
 function createCard({id}){
  if(id==='empty')return {node:el('p','표시할 지표가 없습니다. 지표 편집에서 추가하세요.')};
  if(id==='TICK'){
   const c=el('section',undefined,'miv-indicator miv-tick'),heading=el('div'),value=el('strong'),provenance=el('small',undefined,'miv-provenance');
   heading.style.cssText='display:flex;align-items:center;justify-content:space-between;gap:6px';value.style.fontSize='22px';
   heading.append(el('strong','NYSE $TICK'),btn('차트',openTick));c.append(heading,provenance);
   return {node:c,value,provenance,content:null,widget:null};
  }
  const c=btn('',()=>openChart(id));c.className='miv-indicator';
  const value=el('div',undefined,'miv-value'),delta=el('small'),provenance=el('small',undefined,'miv-provenance');
  c.append(el('strong',byId(id).name,'miv-name'),value,delta,provenance);
  return {node:c,value,delta,provenance};
 }
 function renderCard(c,{id,q}){
  if(id==='empty')return;
  if(id==='TICK'){
   const content=q?c.value:(c.widget??=tickWidget());
   if(c.content!==content){c.content?.remove();c.node.insertBefore(content,c.provenance);c.content=content}
   const delayed=q?.delayed?' · 지연 시세':'';
   if(q)setText(c.value,Math.round(q.price).toLocaleString('ko-KR'));
   setText(c.provenance,q?q.source+delayed:'참고 위젯 · 판정 미연결');
   setAttr(c.node,'title',q?(root.MyInvestMarketSourcePriority?.tickContext?.(q.price)||'관측된 NYSE TICK')+' · '+q.source+' · '+timeLabel(q.observed,'시각 미확인')+delayed:'TradingView 참고 위젯 · 숫자 API 미연결. ±1000은 극단적인 매수/매도 우위이며 지수 방향과 함께 확인하세요.');
   return;
  }
  const name=byId(id).name;
  setText(c.value,q?format(q.p):'미연결');
  setText(c.delta,q&&q.delta!==null?(q.delta>0?'+':'')+q.delta.toFixed(2)+'%':'등락 미확인');
  const style=q&&q.delta!==null?(q.delta>0?'market-up':q.delta<0?'market-down':'market-flat'):'';
  if(c.delta.className!==style)c.delta.className=style;
  const full=q?.closeDay?q.source+' · '+q.closeDay+' 마감 · 관측 '+q.observed+' · 휴장일이라 다시 받지 않음':q?q.source+(q.stale?' · 이전 자료 · '+q.staleReason:'')+' · 관측 '+q.observed+' · 수신 '+q.received:'시세 미연결 · 상세 화면에서 연결 상태 확인';
  setAttr(c.node,'title',name+' · '+full);setAttr(c.node,'aria-label',name+' · '+(q?format(q.p):'미연결'));
  const time=q?.received.match(/\d{2}:\d{2}:\d{2}/)?.[0];
  setText(c.provenance,q?.line?q.line:q?.closeReference?'KRX 공식 마감 · '+q.closeReference.tradingDay+(q.origin?' · 리비전 '+q.origin.finalRevision:'')+' · 실시간 아님':q?.tradingDay?q.source+' · '+q.tradingDay+' · 실시간 아님':q?(q.contractReference?q.source+' · 실시간 아님':q.stale?'이전 자료':q.source)+(time?' · '+time:''):'수신 없음');
 }
 // Coalesce same-turn source notifications. Explicit user draws still run
 // immediately and supersede a queued paint; a retired mount cannot paint.
 let lanePaint=null;
 function showMarketLane(){
  if(!alive||lanePaint)return;
  const ticket={};lanePaint=ticket;
  Promise.resolve().then(()=>{
   if(lanePaint!==ticket)return;
   lanePaint=null;
   if(alive)draw();
  });
 }
 let trendBox=null,trendRegion=null;
 function drawTrend(){const api=root.MYInvestMarketTrendV1;if(!api||!trendBox||!alive||trendRegion===region)return;trendRegion=region;const box=trendBox;void api.mount(box,{region,onOpen:id=>openChart(id),alive:()=>alive&&trendBox===box}).catch(()=>{})}
 function draw(){drawTrend();
  lanePaint=null;
  if(!alive)return;
  savedCloseUnmount?.refresh?.();
  const now=Date.now(),ids=chosen(region).filter(id=>byId(id)),models=ids.map(id=>({id,q:id==='TICK'?tickObservation(now):cardQuote(id,now,durableRef)}));
  if(!ids.length)models.push({id:'empty',q:null});
  const counts={current:0,reference:0,missing:0};
  for(const {id,q} of models){if(id!=='empty'&&id!=='TICK')counts[!q?'missing':q.closeDay||q.stale||q.closeReference||q.contractReference||q.tradingDay?'reference':'current']++}
  setText(coverage,'수신 유효 '+counts.current+' · 마감/이전 참고 '+counts.reference+' · 미연결 '+counts.missing+' · NYSE $TICK 별도');
  paintCards(models,createCard,renderCard);
  drawRisk(now);drawReference(ids);drawFlow();drawAgenda();
  for(const cell of models)if(cell.q?.durableShown)durableRef?.shown(cell.id);
  if(models.some(x=>x.id!=='TICK'&&x.q&&Number.isFinite(x.q.p)&&x.q.p>0&&!x.q.stale&&!x.q.closeReference))durableRef?.currentShown?.();
 }
 // Rule-based risk appetite from quotes already in the shared store (no extra request).
 // Observation only, not a trading signal; missing inputs are listed, never assumed.
 function drawFlow(){
  if(!flowBox)return;
  const inv=region==='KR'&&typeof INV!=='undefined'?INV:null,n=v=>typeof nnum==='function'?nnum(v):Number(v);
  const parts=inv?[['외국인',inv.f],['기관',inv.i],['개인',inv.p]].map(([k,v])=>[k,n(v)]).filter(([,v])=>Number.isFinite(v)):[];
  const key=JSON.stringify([parts,inv?.d]);if(key===lastFlowKey)return;lastFlowKey=key;
  flowBox.hidden=!parts.length;if(!parts.length)return;
  const peak=Math.max(1,...parts.map(([,v])=>Math.abs(v))),bars=flowBox.querySelector('.miv-flow-bars');
  bars.replaceChildren(...parts.map(([k,v])=>{const row=el('div',undefined,'miv-flow-row'),track=el('div',undefined,'miv-flow-track'),fill=el('i');
   fill.style.width=Math.round(Math.abs(v)/peak*50)+'%';fill.className=v>=0?'pos':'neg';track.append(fill);
   row.append(el('span',k),track,el('b',(v>0?'+':'')+Math.round(v).toLocaleString('ko-KR')+'억',v>=0?'market-up':'market-down'));return row}));
  flowBox.querySelector('.miv-flow-note').textContent='네이버 · 기준 '+(inv.d||'미확인')+' · 장중 집계 · 실시간 보장 아님 · 단위 억원';
 }
 function drawAgenda(){
  if(!agendaBox)return;
  let period=null;try{period=root.MYInvestEventContext?.collect({horizonDays:2})??null}catch{period=null}
  const events=(period?.events??[]).slice().sort((a,b)=>(a.priority==='critical'?0:1)-(b.priority==='critical'?0:1)||a.date.localeCompare(b.date)).slice(0,6);
  const key=JSON.stringify([events.map(e=>e.id),period?.incomplete]);if(key===lastAgendaKey)return;lastAgendaKey=key;
  const items=events.map(e=>{const li=el('li');li.append(el('span',e.date.slice(5),'miv-tag'+(e.priority==='critical'?' critical':'')),el('span',e.title+' · '+e.source));li.title=e.title+' · '+e.source+' · 공식 일정 · 매매 신호 아님';return li});
  if(!items.length)items.push(el('li',period?'오늘·내일 수집된 주요 공식 일정 없음':'일정 미수신 · 홈·뉴스 조회 후 자동 표시'));
  if(period?.incomplete)items.push(el('li','일부 일정 원천 미연결 · 공식 출처 재확인 필요','mini'));
  agendaBox.querySelector('.miv-agenda-list').replaceChildren(...items);
 }
 function drawRisk(now){
  if(!risk)return;
  // 홈과 같은 값·같은 기준(최근 수신 또는 4일 이내 원천 관측, 등락률 있음)으로 판정한다.
  const S=root.MYInvestMarketQuoteViewV1;
  const fresh=S?.observe?id=>{const m=S.observe(id,{now,durableRef});return S.usable(m,now)?{p:m.price,delta:m.delta,kind:m.kind}:null}:id=>{const q=quote(id);return q&&!q.stale&&q.delta!==null?q:null};
  const main=region==='KR'?['^KS11','KOSPI']:['^GSPC','S&P 500'];
  const rules=[
   [main[1],fresh(main[0]),q=>q.delta>0.5?1:q.delta<-0.5?-1:0,q=>(q.delta>0?'+':'')+q.delta.toFixed(2)+'%'],
   ['SOX',fresh('^SOX'),q=>q.delta>1?1:q.delta<-1?-1:0,q=>(q.delta>0?'+':'')+q.delta.toFixed(2)+'%'],
   ['VIX',fresh('^VIX'),q=>q.p>=25||q.delta>5?-1:q.p<18&&q.delta<=0?1:0,q=>q.p.toFixed(1)],
   ['달러/원',fresh('KRW=X'),q=>q.delta>0.5?-1:q.delta<-0.5?1:0,q=>(q.delta>0?'+':'')+q.delta.toFixed(2)+'%'],
   ['금',fresh('GC=F'),q=>q.delta>1?-1:0,q=>(q.delta>0?'+':'')+q.delta.toFixed(2)+'%']
  ];
  const seen=rules.filter(r=>r[1]),score=seen.reduce((s,r)=>s+r[2](r[1]),0);
  const verdict=seen.length<3?['판정 보류','']:score>=2?['위험선호','risk-on']:score<=-2?['위험회피','risk-off']:['중립·혼조',''];
  // 홈 상단과 같은 시장 방향(국내·미국)도 함께 보여 준다.
  const P=root.HomeMarketPolicy,dirOpts=S?.observe?{observe:id=>S.observe(id,{now,durableRef}),usable:S.usable}:{};
  const dirs=P?.marketRegime?[['국내',P.marketRegime('KR',typeof Q!=='undefined'?Q:{},typeof SRC!=='undefined'?SRC:{},typeof QT!=='undefined'?QT:{},now,dirOpts)],['미국',P.marketRegime('US',typeof Q!=='undefined'?Q:{},typeof SRC!=='undefined'?SRC:{},typeof QT!=='undefined'?QT:{},now,dirOpts)]]:[];
  const dirText=j=>j.status==='insufficient'?'판단 보류':(j.status==='last-close'?'종가 기준 ':'')+j.title.replace(/^최근 확인 종가 기준 · /,'').replace('주요 지수 ','');
  const reference=seen.some(r=>r[1].kind&&r[1].kind!=='live');
  const key=JSON.stringify([region,verdict,reference,seen.map(r=>[r[0],r[3](r[1])]),dirs.map(([n,j])=>[n,j.title,j.basis])]);if(key===lastRisk)return;lastRisk=key;
  const head=el('span',undefined,'miv-chip miv-verdict '+verdict[1]);head.append(el('b','시장 심리'),verdict[0]+(seen.length>=3?' ('+(score>0?'+':'')+score+')':''));
  setAttr(head,'title','규칙 기반 관측 · 주 지수·SOX·VIX·달러/원·금의 최근 수신값 · 매매 신호 아님 · 확인 '+seen.length+'/5');
  const chips=seen.map(r=>{const v=r[2](r[1]),c=el('span',undefined,'miv-chip '+(v>0?'on':v<0?'off':''));c.append(el('b',r[0]),r[3](r[1])+(v>0?' ▲선호':v<0?' ▼회피':''));return c});
  const missing=rules.filter(r=>!r[1]).map(r=>r[0]);
  if(missing.length){const m=el('span',undefined,'miv-chip');m.append(el('b','미확인'),missing.join('·'));chips.push(m)}
  const dirChips=dirs.map(([n,j])=>{const c=el('span',undefined,'miv-chip '+(j.status==='insufficient'?'':/상승/.test(j.title)?'on':/하락/.test(j.title)?'off':''));c.append(el('b',n),dirText(j));setAttr(c,'title',j.title+' · '+j.basis);return c});
  if(reference){const m=el('span',undefined,'miv-chip');m.append(el('b','기준'),'최근 종가 포함');chips.push(m)}
  risk.replaceChildren(head,...dirChips,...chips);
 }
 // Indicators outside the selection, shown only when another menu already holds a fresh quote.
 function drawReference(selected){
  if(!refRow)return;
  const items=ALL.filter(d=>d.id!=='TICK'&&!selected.includes(d.id)).map(d=>({d,q:quote(d.id)})).filter(x=>x.q&&!x.q.stale);
  const key=JSON.stringify(items.map(x=>[x.d.id,x.q.p,x.q.delta]));if(key===lastRef)return;lastRef=key;
  refRow.hidden=!items.length;
  refRow.replaceChildren(...items.map(({d,q})=>{const b=btn('',()=>openChart(d.id));const v=el('span',format(q.p)+(q.delta!==null?' · '+(q.delta>0?'+':'')+q.delta.toFixed(2)+'%':''));if(q.delta!==null)v.className=q.delta>0?'market-up':q.delta<0?'market-down':'';b.append(el('span',d.name),v);setAttr(b,'title',d.name+' · '+q.source+(q.closeDay?' · '+q.closeDay.slice(5)+' 마감':' · 수신 '+q.received)+' · 다른 메뉴에서 수신된 공유 시세');return b}));
 }
 function edit(){const panel=dialog('전체 지표 · 표시 및 우선순위 편집');const draft=[...chosen(region)];const profileName={unfold:'폴드 펼침',fold:'폴드 접힘',pc:'PC',tabL:'탭 가로',tabP:'탭 세로'}[deviceLayout()?.current?.()]||'이 화면';const hint=el('p','체크한 지표를 순서대로 모두 표시합니다. ▲▼로 순서를 바꾸세요. 이 목록은 '+profileName+' 화면용으로 저장되고, 로그인한 기기 간에 서버로 맞춰집니다.','mini');panel.append(hint);const search=el('input');search.placeholder='지표 검색';search.setAttribute('aria-label','지표 검색');panel.append(search);const rows=el('div',undefined,'miv-editor');panel.append(rows);
 function render(){rows.replaceChildren();const sorted=[...ALL].sort((a,b)=>{const i=draft.indexOf(a.id),j=draft.indexOf(b.id);return (i<0?999:i)-(j<0?999:j)});sorted.filter(x=>x.name.toLowerCase().includes(search.value.toLowerCase())).forEach(d=>{const row=el('div',undefined,'miv-edit-row'),check=el('input');check.type='checkbox';check.checked=draft.includes(d.id);check.setAttribute('aria-label',d.name+' 표시');check.addEventListener('change',()=>{if(check.checked&&!draft.includes(d.id))draft.push(d.id);if(!check.checked){const i=draft.indexOf(d.id);if(i>=0)draft.splice(i,1)}render()});row.append(check,el('span',d.name+(draft.includes(d.id)?' · '+(draft.indexOf(d.id)+1)+'순위':'')));[-1,1].forEach(dir=>{const b=btn(dir<0?'▲':'▼',()=>{const i=draft.indexOf(d.id),j=i+dir;if(i>=0&&j>=0&&j<draft.length){[draft[i],draft[j]]=[draft[j],draft[i]];render()}});const i=draft.indexOf(d.id);b.disabled=i<0||i+dir<0||i+dir>=draft.length;row.append(b)});rows.append(row)})}
 search.addEventListener('input',render);render();panel.append(btn('기본값 복원',()=>{draft.splice(0,draft.length,...DEFAULT[region]);render()}),btn('순서 저장',()=>{if(!draft.length){alert('표시할 지표를 1개 이상 선택하세요.');return}const before=requestKey();settings[region]=[...draft];try{localStorage.setItem(KEY,JSON.stringify(settings))}catch{}deviceLayout()?.setPref?.('market',region,draft);close();draw();requestVisible(before)}))}
 const movingAverages=new Map();
 const rangeMap={일:['1d','3mo'],주:['1wk','2y'],월:['1mo','5y'],년:['1mo','max']};
 function openChart(id){
  const d=byId(id),panel=dialog(d.name+' · 확대 차트');panel.classList.add('miv-chart-panel');
  const contractSummary=el('p',contractNote(id)||'','mini');if(contractNote(id))panel.append(contractSummary);
  const quoteSummary=el('p','','mini');panel.append(quoteSummary);
  function updateSummary(){const value=cardQuote(id,Date.now(),durableRef);contractSummary.textContent=value?.contractReference?'이전 계약 참고값 · 현재 계약과 구분':contractNote(id)||'';quoteSummary.textContent=value?format(value.p)+' · '+(value.contractReference?'지수 포인트 · 이전 계약':unitFor(id))+(value.delta!==null?' · 등락 '+(value.delta>0?'+':'')+value.delta.toFixed(2)+'%':' · 등락률 미확인')+(value.stale?' · 이전 자료 · '+value.staleReason:'')+' · 출처 '+value.source+(value.closeDay?' · '+value.closeDay.slice(5)+' 마감':value.untimed?' · 거래 시각 미확인 · 휴장일':' · 관측 '+value.observed+' · 수신 '+value.received):'현재 시세 미연결'}
  updateSummary();
  if(id==='k4'){
   const note=el('p','1순위 NH 선물 현재가 · 외부 참고 심볼은 TradingView KRX:KQI1! 연속선물입니다. 연속선물은 개별 월물과 가격이 다를 수 있고, 차트 값은 대시보드 카드로 자동 전송되지 않습니다.','mini');
   const widget=el('p','외부 위젯 미지원 · TradingView 임베드가 이 상품을 Invalid symbol로 반환했습니다. 아래 공식 사이트 링크에서 계약·차트 지원 여부를 직접 확인하세요.');widget.className='mini';
   const link=el('a','TradingView에서 코스닥150 선물 계약·차트 확인');link.href='https://kr.tradingview.com/symbols/KRX-KQI1!/contracts/';link.target='_blank';link.rel='noopener noreferrer';
   const check=btn('코스닥150 선물 조회',async()=>{const cfg=root.MYINVEST_TRANSPORT_CONFIG||{};if(cfg.devSession&&cfg.publicFutures!==true){result.textContent='현재 중계의 선물 조회 기능 미활성 · 기존 격리 GAS 및 승인된 소유자 연결 절차 확인 필요';return}check.disabled=true;result.textContent='코스닥150 선물 한 종목 조회 중…';try{await connectionContext.once('future-inspection:k4',()=>fillNH(['k4']),true);if(!alive||!result.isConnected)return;draw();updateSummary();const value=quote('k4'),contract=typeof Q!=='undefined'?Q.k4:null;result.textContent=value?'NH · 계약 '+contract.contractCode+' · 만기 '+contract.expiry+' · 가격 '+format(value.p)+' · 관측 '+value.observed+' · 수신 '+value.received+' · 장 상태·지연 여부 미확인':'검증된 선물 시세 미수신 · 오류 식별 정보에서 코드 확인'}catch{if(result.isConnected)result.textContent='조회 결과 미확인 · 오류 식별 정보 확인'}finally{if(check.isConnected)check.disabled=false}}),result=el('p','계약·만기·날짜를 포함한 실제 관측시각이 확인된 시세만 표시합니다.','mini');result.setAttribute('role','status');panel.append(check,result,el('p','장 상태·지연 여부 미확인 · OHLCV 차트 미연결','mini'),note,widget,link);

   return;
  }
  const periods=el('div',undefined,'miv-controls'),controls=el('div',undefined,'miv-controls'),graph=el('div','차트 데이터를 불러오는 중…','miv-graph'),info=el('p','','mini'),countLabel=el('span','','mini');
  const zoomOut=btn('− 축소',()=>changeZoom(-1)),zoomIn=btn('+ 확대',()=>changeZoom(1)),reset=btn('전체 보기',()=>{if(chartBars.length){visibleCount=chartBars.length;drawBars()}});
  const countInput=el('input');countInput.type='range';countInput.min='2';countInput.max='200';countInput.step='1';countInput.setAttribute('aria-label','차트 표시 봉 수');
  controls.append(zoomOut,countInput,zoomIn,reset,countLabel);
  panel.append(periods,controls,graph,info);
  let chartBars=[],visibleCount=60,selected='일',receivedAt='',chartClose=null,lastCanvas=null,referenceWidth=null,resizeFrame=null;
  const effectiveWidth=()=>lastCanvas?lastCanvas.getBoundingClientRect().width/(root.visualViewport?.scale||1):0;
  function syncViewport(){resizeFrame=null;if(!alive||!modal||!chartBars.length||!lastCanvas)return;const width=effectiveWidth();if(width<=0)return;if(referenceWidth&&Math.abs(width-referenceWidth)>1){visibleCount=clamp(Math.round(visibleCount*width/referenceWidth),2,chartBars.length);drawBars()}referenceWidth=width}
  const queueResize=()=>{if(resizeFrame===null)resizeFrame=requestAnimationFrame(syncViewport)};
  const observer=typeof ResizeObserver==='function'?new ResizeObserver(queueResize):null;observer?.observe(graph);root.addEventListener('resize',queueResize);root.visualViewport?.addEventListener('resize',queueResize);
  modalCleanups.push(()=>{observer?.disconnect();root.removeEventListener('resize',queueResize);root.visualViewport?.removeEventListener('resize',queueResize);if(resizeFrame!==null)cancelAnimationFrame(resizeFrame);lastCanvas=null;chartBars=[]});
  const clamp=(n,min,max)=>Math.min(max,Math.max(min,n));
  function changeZoom(direction){if(!chartBars.length)return;const amount=Math.max(1,Math.round(visibleCount*.2));visibleCount=clamp(visibleCount+(direction>0?-amount:amount),2,chartBars.length);drawBars()}
  countInput.addEventListener('input',()=>{if(!chartBars.length)return;visibleCount=clamp(Number(countInput.value),2,chartBars.length);drawBars()});
  graph.addEventListener('wheel',e=>{if(!chartBars.length||!e.ctrlKey)return;e.preventDefault();changeZoom(e.deltaY<0?1:-1)},{passive:false});
  function drawBars(){
   if(!chartBars.length||!modal)return;
   visibleCount=clamp(visibleCount,2,chartBars.length);
   const bars=chartBars.slice(-visibleCount),W=1000,H=480,pad=55,plotH=320,ctx=lastCanvas?.getContext('2d');
   if(!ctx)return;
   const min=Math.min(...bars.map(x=>x.l)),max=Math.max(...bars.map(x=>x.h)),span=Math.max(.0001,max-min),step=(W-pad*2)/bars.length;
   const y=v=>pad+(max-v)/span*(plotH-pad);
   ctx.clearRect(0,0,W,H);ctx.fillStyle='#101827';ctx.fillRect(0,0,W,H);ctx.strokeStyle='#344158';ctx.fillStyle='#d4dce8';ctx.font='14px sans-serif';
   for(let k=0;k<5;k++){const yy=pad+(plotH-pad)*k/4;ctx.beginPath();ctx.moveTo(pad,yy);ctx.lineTo(W-pad,yy);ctx.stroke();ctx.fillText((max-span*k/4).toFixed(2),W-pad+4,yy)}
   const maxV=Math.max(1,...bars.map(x=>x.v||0));
   bars.forEach((c,i)=>{const x=pad+(i+.5)*step,up=c.c>=c.o,w=Math.max(2,Math.min(16,step*.6));ctx.strokeStyle=ctx.fillStyle=up?'#ef6b6b':'#5e9df1';ctx.beginPath();ctx.moveTo(x,y(c.h));ctx.lineTo(x,y(c.l));ctx.stroke();ctx.fillRect(x-w/2,Math.min(y(c.o),y(c.c)),w,Math.max(1,Math.abs(y(c.o)-y(c.c))));ctx.globalAlpha=.65;ctx.fillRect(x-w/2,H-30-(c.v||0)/maxV*110,w,(c.v||0)/maxV*110);ctx.globalAlpha=1});
   [[5,'#f5b942'],[20,'#b494f5']].forEach(([n,color])=>{ctx.strokeStyle=color;ctx.lineWidth=2;ctx.beginPath();let started=false;for(let i=chartBars.length-bars.length;i<chartBars.length;i++){if(i<n-1)continue;const key=n+':'+i;if(!movingAverages.has(key))movingAverages.set(key,chartBars.slice(i-n+1,i+1).reduce((sum,c)=>sum+c.c,0)/n);const avg=movingAverages.get(key),x=pad+(i-(chartBars.length-bars.length)+.5)*step;if(!started){ctx.moveTo(x,y(avg));started=true}else ctx.lineTo(x,y(avg))}ctx.stroke()});
   ctx.fillStyle='#d4dce8';ctx.fillText('캔들 · 거래량 · MA5(노랑) · MA20(보라)',pad,H-8);
   countInput.max=String(chartBars.length);countInput.value=String(visibleCount);countLabel.textContent='표시 '+visibleCount+' / 수신 '+chartBars.length+'봉';zoomIn.disabled=visibleCount<=2;zoomOut.disabled=visibleCount>=chartBars.length;
   info.textContent='봉: '+selected+' · 표시 '+visibleCount+'/'+chartBars.length+'봉 · 원천: Yahoo Finance · 공용 중계 · '+(chartClose?chartClose.slice(5)+' 마감':'수신 '+receivedAt)+' · 마지막 봉 '+new Date(chartBars.at(-1).t*1000).toLocaleString('ko-KR')+' · 데이터 지연 가능'+(chartBars.length<20?' · MA20 표본 부족':'')+(chartBars.length<5?' · MA5 표본 부족':'')+(bars.some(c=>!Number.isFinite(c.v))?' · 거래량 미확인':'');
  }
  async function render(period){
   selected=period;periods.querySelectorAll('button').forEach(b=>b.disabled=b.textContent===period);const epoch=++request;movingAverages.clear();chartBars=[];lastCanvas=null;referenceWidth=null;controls.style.display='none';graph.textContent='실제 OHLCV 데이터 조회 중…';info.textContent='시세 제공처: Yahoo Finance · 공용 중계 · 수신 확인 중';
   if(['TICK','k3','k4'].includes(id)){graph.textContent='이 지표의 OHLCV 제공처가 연결되지 않았습니다.';info.textContent='차트 미연결 · 임의 데이터 미표시';return}
   const [interval,range]=rangeMap[period],url='https://query1.finance.yahoo.com/v8/finance/chart/'+encodeURIComponent(id)+'?interval='+interval+'&range='+range;
   try{
    if(typeof getTxt!=='function')throw Error('transport');
    const receipts=root.MYInvestPublicOhlcvReceiptsV1,scope=receipts?.supportsIndexChart(url)?receipts.begin():null;
    const saved=scope?receipts.read(url):null;
    const dayStart=new Date(Date.now());dayStart.setUTCDate(dayStart.getUTCDate()-92);
    const broadUrl='https://query1.finance.yahoo.com/v8/finance/chart/'+encodeURIComponent(id)+'?interval=1d&range=1y';
    let broad=null;
    if(!saved&&period==='일'){
     const complete=receipts?.readCompleteDaily?.(broadUrl,Date.now(),{requireVolume:true});
     if(complete){
      try{const times=JSON.parse(complete.raw)?.chart?.result?.[0]?.timestamp;
       if(times?.length>=21&&times[0]*1000<=dayStart.getTime())broad=complete;
      }catch{}
     }
    }
    const shared=saved&&Date.now()-saved.at<30000?saved:broad;
    // 기기에 남겨 둔 마감 자료를 쓰면 그것을 처음 받은 시각을 적는다.
    let heldAt=null;const raw=shared?.raw??await getTxt(url,{onReceipt:t=>{heldAt=t}}),at=shared?.at??(Number.isSafeInteger(heldAt)&&heldAt<=Date.now()?heldAt:Date.now());
    if(!raw)throw Error('unavailable');
    const result=JSON.parse(raw)?.chart?.result?.[0],q=result?.indicators?.quote?.[0];if(!result||!q||!Array.isArray(result.timestamp)||result.meta?.symbol!==id)throw Error('empty');
    let previous=0;for(const t of result.timestamp){if(!Number.isSafeInteger(t)||t<=previous||t>Date.now()/1000+300)throw Error('invalid-time');previous=t}
    let bars=result.timestamp.map((t,i)=>({t,o:q.open?.[i],h:q.high?.[i],l:q.low?.[i],c:q.close?.[i],v:q.volume?.[i]})).filter(c=>Number.isSafeInteger(c.t)&&[c.o,c.h,c.l,c.c].every(n=>Number.isFinite(n)&&n>0)&&c.h>=Math.max(c.o,c.c,c.l)&&c.l<=Math.min(c.o,c.c,c.h));
    if(broad)bars=bars.filter(c=>c.t*1000>=dayStart.getTime());
    if(period==='년'&&typeof qAgg==='function')bars=qAgg(bars.map(c=>({...c,t:c.t*1000})),3).map(c=>({...c,t:c.t/1000}));
    if(epoch!==request||!modal)return;if(bars.length<2)throw Error('few');
    if(scope&&!shared)receipts.remember(url,raw,scope,at);
    chartBars=bars;visibleCount=Math.min(60,bars.length);receivedAt=new Date(at).toLocaleString('ko-KR');chartClose=closeOfChart(id,period,result.meta,bars.at(-1).t);graph.replaceChildren();const canvas=el('canvas');canvas.width=1000;canvas.height=480;canvas.style.width='100%';canvas.style.height='auto';canvas.style.touchAction='pan-y';let pinchDistance=0;canvas.addEventListener('touchstart',e=>{if(e.touches.length===2){pinchDistance=Math.hypot(e.touches[0].clientX-e.touches[1].clientX,e.touches[0].clientY-e.touches[1].clientY)}},{passive:true});canvas.addEventListener('touchmove',e=>{if(e.touches.length!==2||!pinchDistance)return;e.preventDefault();const distance=Math.hypot(e.touches[0].clientX-e.touches[1].clientX,e.touches[0].clientY-e.touches[1].clientY);if(distance>pinchDistance*1.12){changeZoom(1);pinchDistance=distance}else if(distance<pinchDistance/1.12){changeZoom(-1);pinchDistance=distance}},{passive:false});canvas.addEventListener('touchend',()=>{pinchDistance=0});graph.append(canvas);lastCanvas=canvas;controls.style.display='flex';drawBars();referenceWidth=effectiveWidth();
   }catch{if(epoch!==request||!modal)return;graph.textContent='OHLCV 수신 실패 · 실제 차트를 표시할 수 없습니다.';info.textContent='원천: Yahoo Finance · 공용 중계 · 수신 실패 · 임의 차트 미표시'}
  }
  Object.keys(rangeMap).forEach(p=>periods.append(btn(p,()=>render(p))));render('일')
 }
 function openMacro(){const panel=dialog('거시경제 분석'),macro=document.getElementById('workMacroLivePreview');if(!macro){panel.append(el('p','분석 화면 연결을 확인하세요.'));return}const slot=document.createComment('macro compatibility slot');macro.before(slot);panel.append(macro);modalCleanups.push(()=>{macro.dispatchEvent(new Event('dashboard:pageleave'));slot.replaceWith(macro)})}
 function openTick(){const panel=dialog('NYSE $TICK(순간값) · TradingView'),info=el('p','공급자 명칭: NYSE TICK INDICATOR · 위젯 연결 중','mini'),frame=el('iframe');frame.title='NYSE $TICK TradingView 차트';frame.src='https://s.tradingview.com/widgetembed/?symbol=USI%3ATICK.NY&interval=1&theme=dark&style=1&locale=kr&hideideas=1&saveimage=0&hide_side_toolbar=1';frame.loading='eager';frame.referrerPolicy='no-referrer';frame.setAttribute('sandbox','allow-scripts allow-same-origin');frame.style.cssText='width:100%;height:420px;border:0;display:block';frame.addEventListener('load',()=>{info.textContent='NYSE TICK INDICATOR · TradingView 프레임 수신 · 관측시각은 위젯 기준'});const link=el('a','TradingView 원문에서 $TICK 확인');link.href='https://www.tradingview.com/symbols/USI-TICK.NY/';link.target='_blank';link.rel='noopener noreferrer';panel.append(info,frame,link,el('p','TradingView는 참고용입니다. 위젯의 숫자를 대시보드 자동 분석에 수집하지 않으며, 별도 숫자 API가 없으면 TICK 판정은 미연결로 유지합니다.','mini'));modalCleanups.push(()=>{frame.remove()})}
 function regime(){const panel=dialog('시장 국면 · 관측 지표');
  panel.append(el('p','실제 수신된 지표만 표시합니다. 관측값만으로 추세, 상관관계 또는 매매 신호를 확정하지 않습니다.','mini'));
  const engine=root.MYInvestMarketRegime;
  if(typeof engine?.adaptQuotes==='function'&&typeof engine?.assess==='function'){
   const now=Date.now();
   try{
    // Derived observations only: opening the dialog never fetches market history or private data.
    const values=typeof Q==='undefined'?{}:Object.fromEntries(Object.entries(Q).filter(([,v])=>v?.stale!==true));
    const observations=engine.adaptQuotes(values,typeof SRC==='undefined'?{}:SRC,typeof QT==='undefined'?{}:QT,now);
    const result=engine.assess({region,observations,now});
    const note=el('p',result.status==='descriptive'
      ?'검증된 지수 방향 · '+result.direction.label+' · 추세와 매매 판단은 별도입니다.'
      :'지수 방향 판정 보류 · 원천 관측시각과 기준일이 확인된 핵심 지수가 필요합니다.','mini miv-regime-result');
    panel.append(note);
   }catch{panel.append(el('p','지수 방향 판정 보류 · 분석 근거를 확인할 수 없습니다.','mini miv-regime-result'))}
  }const table=el('div',undefined,'miv-observation');let available=0;for(const id of [...new Set([...chosen(region),'^VIX','KRW=X','^TNX','^SOX'])]){const d=byId(id),q=quote(id);if(!d||!q)continue;available++;const line=el('div',undefined,'miv-observation-row'),delta=el('strong',q.delta===null?'등락 미확인':(q.delta>0?'+':'')+q.delta.toFixed(2)+'%');if(q.delta!==null)delta.className=q.delta>0?'market-up':q.delta<0?'market-down':'market-flat';line.append(el('span',d.name),el('span',format(q.p)+' · '+unitFor(id)),delta);const provenance=el('small','출처: '+q.source+' · 관측: '+q.observed+' · 수신: '+q.received+(contractNote(id)?' · '+contractNote(id):''),'mini');provenance.style.gridColumn='1 / -1';line.append(provenance);table.append(line)}panel.append(table);if(!available)panel.append(el('p','현재 수신된 지표가 없습니다. 중계 연결과 새로고침을 확인하세요.'));panel.append(el('p','판단 시 확인: 한국·미국 지수 방향, 선물, SOX, VIX, 금리, 환율 및 $TICK. 결측치는 추정하지 않습니다.','mini'))}
 function strategy(){const panel=dialog('시장 대응 · 단타 / 스윙');panel.append(el('p','아래는 실시간 매수 추천이 아닌, 관측 지표를 바탕으로 한 사전 점검 항목입니다. 자동 추천 엔진: 미구현입니다.','mini'));const tabs=el('div',undefined,'miv-controls'),body=el('div');panel.append(tabs,body);let mode='단타';function drawStrategy(){body.replaceChildren();const ids=region==='KR'?['^KS11','^KQ11','k3','^SOX','KRW=X']:['^GSPC','^IXIC','NQ=F','^SOX','^VIX'];const observations=ids.map(id=>({id,q:cardQuote(id,Date.now(),durableRef)}));const received=observations.filter(x=>x.q&&!x.q.stale),reference=observations.filter(x=>x.q&&x.q.stale),missing=observations.filter(x=>!x.q);body.append(el('h3',(region==='KR'?'한국장':'미국장')+' · '+mode),el('p','수신 유효시간 내 '+received.length+'/'+ids.length+'개 · 이전/참고 '+reference.length+'개 · 미수신 '+missing.length+'개: '+(missing.map(x=>byId(x.id)?.name||x.id).join(', ')||'없음')+' · 원천 관측시각 별도 확인'));const list=el('ul');(mode==='단타'?['당일 지수·선물 방향과 주도 섹터의 동행 여부','거래대금·분봉·VWAP·실시간 체결 데이터 확인','진입·손절·목표·1회 손실한도 확정']:['지수·SOX의 20일/60일 추세 및 변동성 확인','실적·경제지표 발표와 환율·금리 위험 확인','보유 기간 2~3주를 가정한 손익비·갭 위험 검토']).forEach(t=>list.append(el('li',t)));const evidence=root.MYInvestPublicSectorEvidenceV1?.disclosure({market:region,period:mode==='단타'?'1d':'20d'});if(evidence)body.append(evidence);body.append(list,btn('섹터·테마 확인',()=>{close();root.location.hash='#/sectors'}),btn('매매계획 계산',()=>{close();root.location.hash='#/strategy'}))}['단타','스윙'].forEach(m=>tabs.append(btn(m,()=>{mode=m;drawStrategy()})));drawStrategy()}
 let savedCloseUnmount,durableRef;
 // 기기별 기본 배치. lanes=열 너비 비율, place=위치(top/bottom/열 번호), order=쌓는 순서.
 const MARKET_LAYOUTS={
  unfold:{lanes:[1,1],order:['risk','grid','ref','trend','summary','flow','coverage','hint','agenda','krx','events'],place:{risk:'top',grid:'top',ref:'top',trend:'top',summary:'top',flow:0,coverage:0,hint:0,agenda:1,krx:1,events:1}},
  fold:{lanes:[1],order:['risk','grid','summary','ref','trend','flow','agenda','krx','coverage','hint','events'],place:{}},
  pc:{lanes:[5,2],order:['risk','coverage','grid','ref','trend','hint','summary','agenda','flow','krx','events'],place:{risk:0,coverage:0,grid:0,ref:0,trend:0,hint:0,summary:1,agenda:1,flow:1,krx:1,events:1}},
  tabL:{lanes:[7,3],order:['risk','coverage','grid','ref','trend','hint','summary','agenda','flow','krx','events'],place:{risk:0,coverage:0,grid:0,ref:0,trend:0,hint:0,summary:1,agenda:1,flow:1,krx:1,events:1}},
  tabP:{lanes:[1,1],order:['risk','coverage','grid','ref','trend','summary','flow','hint','agenda','krx','events'],place:{risk:'top',coverage:'top',grid:'top',ref:'top',trend:'top',summary:'top',flow:0,hint:0,agenda:1,krx:1,events:1}}
 };
 let dlDetach=null;
 function mount(container,ctx){alive=true;prefKey=null;root.addEventListener?.('myinvest:device-prefs',onPrefs);prefOff=root.MYInvestDeviceLayoutV1?.onChange?.(onPrefs)||null;connectionContext=ctx;manualRegion=false;region=regionAt();prefKey=requestKey();view=el('section',undefined,'miv-market');const css=el('style');css.textContent='.miv-market{margin-bottom:16px}.miv-top{display:flex;gap:8px;flex-wrap:wrap;align-items:center;justify-content:space-between;margin-bottom:12px}.miv-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}.miv-indicator{display:flex;flex-direction:column;gap:5px;text-align:left;padding:12px;min-width:0;background:#172238;border:1px solid #35445c;border-radius:10px;color:#e7eef9}.miv-indicator{overflow-wrap:anywhere}.miv-indicator small{font-size:11px;color:#b6c5d9;overflow-wrap:anywhere}.miv-indicator .market-up{color:#ff7777;font-weight:800;font-size:14px}.miv-indicator .market-down{color:#79b8ff;font-weight:800;font-size:14px}.miv-indicator .market-flat{color:#e7eef9;font-weight:700}.miv-overlay{position:fixed;inset:0;z-index:9999;background:#000b;display:flex;align-items:center;justify-content:center;padding:12px}.miv-dialog{background:#111d30;color:#e7eef9;border:1px solid #465775;border-radius:12px;padding:18px;width:min(750px,96vw);max-height:90vh;overflow:auto}.miv-chart-panel{width:min(1150px,96vw)}.miv-graph{min-height:170px;margin:12px 0}.miv-controls{display:flex;gap:8px;flex-wrap:wrap;margin:12px 0}.miv-editor{max-height:55vh;overflow:auto}.miv-edit-row{display:flex;align-items:center;gap:8px;border-bottom:1px solid #344158;padding:6px}.miv-edit-row span{flex:1}.miv-market button{cursor:pointer}.miv-market .mini{font-size:12px;color:#b6c5d9}.miv-legacy-details{border:1px solid #344158;border-radius:9px;margin-top:14px;padding:9px;color:#e7eef9}.miv-legacy-details>summary{cursor:pointer;padding:8px;font-weight:650}@media(max-width:720px){.miv-grid{gap:5px}.miv-indicator{padding:7px 5px;gap:3px}.miv-name{word-break:keep-all;overflow-wrap:normal;font-size:11px;line-height:1.25;min-height:28px;display:flex;align-items:center}.miv-value{font-size:clamp(13px,2.8vw,20px);font-weight:750;white-space:nowrap;letter-spacing:-.4px}.miv-indicator small{font-size:10px;line-height:1.2}.miv-indicator .market-up,.miv-indicator .market-down,.miv-indicator .market-flat{font-size:12px}.miv-provenance{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.miv-tick>div:first-child{flex-wrap:wrap}.miv-tick strong{font-size:11px}.miv-tick button{padding:3px 6px;font-size:10px;min-height:28px}.miv-top{gap:4px;margin-bottom:6px}.miv-top h2{font-size:14px;margin:0}.miv-top .miv-controls{gap:4px;margin:4px 0}.miv-top button{font-size:10px;padding:6px 7px;min-height:32px}}.miv-observation-row{display:grid;grid-template-columns:minmax(0,1fr) auto auto;gap:12px;padding:9px;border-bottom:1px solid #344158}.miv-observation-row .market-up{color:#ff7777}.miv-observation-row .market-down{color:#79b8ff}.miv-coverage{margin:0 0 8px;overflow-wrap:anywhere}.miv-controls button{min-height:44px}.miv-market button:focus-visible{outline:2px solid #9bd8ff;outline-offset:2px}@media(max-width:420px){#pageViewport .miv-market .miv-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.miv-top .miv-controls{width:100%}#pageViewport .miv-market .miv-controls button{min-height:44px;font-size:11px}#pageViewport .miv-market .miv-indicator{padding:8px;min-height:70px}#pageViewport .miv-market .miv-value{white-space:normal;overflow-wrap:anywhere}}.miv-risk{display:flex;flex-wrap:wrap;gap:5px;align-items:center;margin:0 0 6px}.miv-chip{border:1px solid #35445c;background:#131d30;border-radius:999px;padding:3px 9px;font-size:12px;white-space:nowrap}.miv-chip b{margin-right:4px;color:#b6c5d9}.miv-chip.on{border-color:#c0504d}.miv-chip.off{border-color:#3a76d6}.miv-verdict{font-weight:750;font-size:13px}.miv-verdict.risk-on{border-color:#d64040;color:#ffb0b0}.miv-verdict.risk-off{border-color:#3a76d6;color:#a9cbff}#pageViewport .miv-market .miv-grid{grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:6px}.miv-indicator:not(.miv-tick){display:grid;grid-template-columns:auto minmax(0,1fr);grid-template-areas:"n n" "v v" "d s";gap:1px 6px;padding:7px 9px;align-items:baseline}.miv-indicator:not(.miv-tick) .miv-name{grid-area:n;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-height:0}.miv-indicator:not(.miv-tick) .miv-value{grid-area:v;font-size:clamp(15px,1.35vw,19px);font-weight:750;font-variant-numeric:tabular-nums;white-space:nowrap}.miv-indicator:not(.miv-tick)>small:not(.miv-provenance){grid-area:d;white-space:nowrap}.miv-indicator:not(.miv-tick) .miv-provenance{grid-area:s;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-align:right;font-size:10px}.miv-tick{padding:7px 9px}.miv-ref{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:5px;margin:6px 0}.miv-ref button{display:flex;justify-content:space-between;gap:6px;border:1px solid #35445c;background:#131d30;color:#e7eef9;border-radius:7px;padding:4px 8px;font-size:12px;min-height:30px;min-width:0}.miv-ref button span:first-child{font-weight:650;white-space:nowrap;flex-shrink:0}.miv-ref button span:last-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}@media(max-width:420px){#pageViewport .miv-market .miv-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.miv-ref{grid-template-columns:repeat(2,minmax(0,1fr))}}';view.append(css);const top=el('div',undefined,'miv-top'),heading=el('h2','시장환경 · 핵심 지표'),actions=el('div',undefined,'miv-controls');const regionBtn=btn(currentCaption(),()=>{const before=requestKey();manualRegion=true;region=region==='KR'?'US':'KR';setText(regionBtn,currentCaption());draw();requestVisible(before)});regionBtnRef=regionBtn;actions.append(regionBtn,btn('지표 편집',edit),btn('주도 섹터·테마 보기',()=>{root.location.hash='#/sectors'}));top.append(heading,actions);view.append(top);const summary=el('div',undefined,'miv-controls');summary.append(btn('시장 국면 · 근거 보기',regime),btn('투자 대응 · 단타 / 스윙',strategy),btn('투자전략 페이지',()=>{root.location.hash='#/strategy'}),btn('거시경제 분석',openMacro));grid=el('div',undefined,'miv-grid');paintCards=orderedCards(grid);summary.setAttribute('role','group');summary.setAttribute('aria-label','시장 해석 및 대응');
 coverage=el('p','','miv-coverage mini');
 risk=el('div',undefined,'miv-risk');risk.setAttribute('aria-label','위험선호 판정');refRow=el('div',undefined,'miv-ref');refRow.setAttribute('aria-label','참고 지표 · 다른 메뉴에서 수신된 공유 시세');lastRisk=null;lastRef=null;
 // Wide screens: indicators + flow on the left, schedule/evidence/KRX close on the right (shared data only).
 const split=el('div',undefined,'miv-split'),mainCol=el('div',undefined,'miv-col'),sideCol=el('div',undefined,'miv-side');
 flowBox=el('section',undefined,'miv-panel miv-flow');flowBox.hidden=true;flowBox.append(el('h3','투자자별 순매수 · KOSPI'),el('div',undefined,'miv-flow-bars'),el('p','','mini miv-flow-note'));
 agendaBox=el('section',undefined,'miv-panel miv-agenda');agendaBox.append(el('h3','오늘·내일 주요 일정'),el('ul',undefined,'miv-agenda-list'));lastFlowKey=null;lastAgendaKey=null;
 trendBox=el('div');trendBox.dataset.module='market-trend-host';trendRegion=null;mainCol.append(risk,coverage,grid,refRow,trendBox,el('p','지표를 선택해 차트·출처·원천 관측 및 수신시각을 확인하세요.','mini'),flowBox,summary);sideCol.append(agendaBox);split.append(mainCol,sideCol);const m2=el('style');m2.textContent='.miv-split{display:grid;gap:8px;min-width:0}.miv-col,.miv-side{display:grid;gap:6px;min-width:0;align-content:start}@media(min-width:1100px){.miv-split{grid-template-columns:minmax(0,1fr) minmax(300px,28%)}}#pageViewport .miv-market .miv-grid{align-items:start}#pageViewport .miv-market .miv-tick{min-height:0;padding:7px 9px;gap:2px}#pageViewport .miv-market .miv-tick>div:first-child{flex-wrap:nowrap}#pageViewport .miv-market .miv-tick>div:first-child>strong{font-size:12px;white-space:nowrap}#pageViewport .miv-market .miv-tick button{min-height:26px;padding:2px 8px}.miv-panel{background:#131d30;border:1px solid #35445c;border-radius:8px;padding:8px 10px;min-width:0}.miv-panel h3{font-size:13px;margin:0 0 5px}.miv-flow-row{display:grid;grid-template-columns:44px minmax(0,1fr) 92px;gap:8px;align-items:center;font-size:12px;margin:3px 0}.miv-flow-row b{text-align:right;font-variant-numeric:tabular-nums}.miv-flow-track{position:relative;height:10px;background:#1c2940;border-radius:5px}.miv-flow-track::before{content:"";position:absolute;left:50%;top:-2px;bottom:-2px;border-left:1px solid #627389}.miv-flow-track i{position:absolute;top:0;bottom:0;border-radius:5px}.miv-flow-track i.pos{left:50%;background:#c4474f}.miv-flow-track i.neg{right:50%;background:#3d6aa8}.miv-agenda-list{list-style:none;margin:0;padding:0;display:grid;gap:3px}.miv-agenda-list li{font-size:12px;display:flex;gap:6px;min-width:0}.miv-agenda-list li span:last-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.miv-tag{color:#b6c5d9;flex-shrink:0}.miv-tag.critical{color:#ffb4b4}.miv-panel[hidden]{display:none}';view.append(m2,split);
 const eventsProof=el('details');eventsProof.className='miv-event-proof';eventsProof.style.margin='12px 0';
 const title=el('summary','공식 경제 이벤트 근거·발표 일정 펼치기');
 const evidence=el('div');evidence.style.padding='10px';eventsProof.append(title,evidence);sideCol.append(eventsProof);
 function drawEvidence(){
  evidence.replaceChildren();
  const report=root.MYInvestEventContext?.assessment({mode:'swing'});
  if(!report){evidence.append(el('p','이벤트 근거 모듈 미연결'));return}
  evidence.append(el('p',report.label+' · '+report.basis,'mini'));
  if(!report.events.length)evidence.append(el('p','검증된 발표 일정 없음 · 미수집 기관 일정은 별도 확인','mini'));
  for(const e of report.events.slice(0,12)){
   const row=el('div'),link=el('a','원문 ↗');link.href=e.sourceUrl;link.target='_blank';link.rel='noopener noreferrer';
   row.append(el('span',e.date+' · '+e.title+' · '+e.source+' · '),link);evidence.append(row)
  }
 }
 eventsProof.addEventListener('toggle',()=>{
  if(!eventsProof.open)return;drawEvidence();
  root.MYInvestEventContext?.refreshAll().then(()=>{if(alive&&eventsProof.isConnected&&eventsProof.open)drawEvidence()}).catch(()=>{});
 });legacy.mount(container,ctx);const legacyContent=container.querySelector(':scope > .page-content');if(legacyContent){legacyDetails=el('div');legacyDetails.hidden=true;legacyContent.replaceWith(legacyDetails);legacyDetails.append(legacyContent)}container.prepend(view);savedCloseUnmount?.();savedCloseUnmount=root.MyInvestKrxSavedClosePanel?.mount(sideCol);
 // 기기별 배치(폴드 펼침·접힘, PC, 탭). 배치 모듈이 없으면 기존 배치 그대로.
 {const hint=trendBox.nextElementSibling,krx=()=>[...sideCol.children].find(x=>x.tagName==='DETAILS'&&x!==eventsProof);
 const dl=root.MYInvestDeviceLayoutV1?.attach('market',{container:split,title:'글로벌 시장',css:'.miv-split.dl-on[data-dl-profile="fold"] .mtr-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.miv-split.dl-on[data-dl-profile="fold"] .mtr-card{padding:5px 6px}.miv-split.dl-on[data-dl-profile="fold"] .mtr-nums{font-size:10px}#pageViewport .miv-market .miv-split.dl-on[data-dl-profile="tabL"] .miv-grid{grid-template-columns:repeat(auto-fill,minmax(136px,1fr))}#pageViewport .miv-market .miv-split.dl-on[data-dl-profile="pc"] .miv-ref{grid-template-columns:repeat(auto-fit,minmax(170px,1fr))}',holders:()=>[mainCol,sideCol],blocks:[
  {id:'risk',label:'위험선호 판정',get:()=>risk},{id:'coverage',label:'수신 현황',get:()=>coverage},{id:'grid',label:'핵심 지표',get:()=>grid},{id:'ref',label:'참고 지표',get:()=>refRow},
  {id:'trend',label:'지수·금리 추세',get:()=>trendBox},{id:'hint',label:'지표 안내',get:()=>hint},{id:'flow',label:'투자자별 순매수',get:()=>flowBox},{id:'summary',label:'해석·대응 버튼',get:()=>summary},
  {id:'agenda',label:'주요 일정',get:()=>agendaBox},{id:'events',label:'경제 이벤트 근거',get:()=>eventsProof},{id:'krx',label:'KRX 공식 마감값',get:krx}],defaults:MARKET_LAYOUTS});
 const dlBtn=dl?.button?.('배치');if(dlBtn)actions.append(dlBtn);dlDetach=dl?.detach||null}root.addEventListener('myinvest:market-lane',showMarketLane);root.addEventListener('myinvest:krx-close-reference',showMarketLane);durableRef=root.MYInvestMarketSavedPanelV1?.mountDurableReference?.('market');draw();const checkRegion=()=>{if(!alive)return;if(!manualRegion){const next=regionAt();if(next!==region){const before=requestKey();region=next;if(regionBtnRef)setText(regionBtnRef,currentCaption());requestVisible(before)}}draw();regionTimer=setTimeout(checkRegion,60000-Date.now()%60000+5)};regionTimer=setTimeout(checkRegion,60000-Date.now()%60000+5);pendingChart()}
 // Home index cards hand over a chart request (MYInvestMarketChartRequest) and route here.
 function pendingChart(){const id=root.MYInvestMarketChartRequest;if(!id)return;root.MYInvestMarketChartRequest=null;if(byId(id))setTimeout(()=>{if(alive&&view?.isConnected)openChart(id)},0)}
 return {mount,resume(ctx){
   if(!alive)return;pendingChart();
   draw();
   return ctx.resumeMarket(requested()).then(()=>{if(alive&&connectionContext===ctx)draw()});
 },refresh:async(ctx,force)=>{const result=await legacy.refresh(ctx,force);if(alive)draw();return result},unmount:()=>{root.removeEventListener?.('myinvest:device-prefs',onPrefs);prefOff?.();prefOff=null;dlDetach?.();dlDetach=null;trendBox=null;trendRegion=null;flowBox=null;agendaBox=null;durableRef?.destroy();durableRef=null;savedCloseUnmount?.();savedCloseUnmount=null;alive=false;lanePaint=null;root.removeEventListener('myinvest:market-lane',showMarketLane);root.removeEventListener('myinvest:krx-close-reference',showMarketLane);connectionContext=null;if(regionTimer!==null){clearTimeout(regionTimer);regionTimer=null}regionBtnRef=null;manualRegion=false;close();view?.remove();paintCards=null;grid=null;legacy.unmount();legacyDetails?.remove();legacyDetails=null},getStatus:()=>({status:alive?'ready':'unmounted'})};
 }
 DashboardPages.register('market',create);
})(window);
