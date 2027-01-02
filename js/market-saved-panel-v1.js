(function(root){
'use strict';
const routes=Object.freeze({home:['indices'],market:['indices','fxFutures'],sectors:['sectors'],stocks:['quotes'],news:['news','newsLinks'],strategy:['candidates','strategies'],accounts:['quotes']});
const labels={indices:'시장지수',fxFutures:'환율·선물',sectors:'산업·테마',quotes:'공개 종목 시세',news:'뉴스·공시',newsLinks:'뉴스 연관성',candidates:'공개 관찰 후보',strategies:'조건부 전략'};
const periodic=new Set(['candidates','strategies']);
// Exact configured index identities only. Never infer a mapping from a ticker,
// label, price or reference-only response. Opt-in is separate from panel enable.
const indexMarkets=Object.freeze({'^KS11':'KR','^KQ11':'KR','^GSPC':'US','^IXIC':'US','^DJI':'US','^SOX':'US','^VIX':'US'});
const positive=v=>typeof v==='number'&&Number.isFinite(v)&&v>0;
const instant=v=>Number.isSafeInteger(v)&&v>0;
let nativeOwner=null,lastVerified=null;
const counters=()=>({responses:0,noData:0,errors:0,leasedResponses:0,nativeQuoteInstalls:0,referenceLeaseHits:0,priorIndexDisplays:0});
let stats=counters();
function statsFor(token){
  if(!token||lastVerified!==token){stats=counters();lastVerified=token||null;}
  return stats;
}
function resetStats(){lastVerified=null;stats=counters();}
const sessionToken=()=>typeof LS==='function'?LS('invest_session_token'):null;
const DATE_KR=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'});
function projectIndex(symbol,row,config,now){
 const t=row?.target,d=row?.data,b=config?.nativeIndexReuse;
 if(b?.enabled!==true||!Object.hasOwn(indexMarkets,symbol)||!b.targets||!Object.hasOwn(b.targets,symbol))return null;
 const expected=b.targets[symbol];
 if(expected&&Object.keys(indexMarkets).some(k=>k!==symbol&&indexMarkets[k]===indexMarkets[symbol]&&['venue','listing','basis'].every(f=>b.targets[k]?.[f]===expected[f])))return null;
 if(!expected||typeof expected.basis!=='string'||!expected.basis.startsWith('INDEX:')||t?.kind!=='index'||t.market!==indexMarkets[symbol]||t.session!=='REGULAR'||t.currency!==(t.market==='KR'?'KRW':'USD')||!['venue','listing','basis'].every(k=>typeof expected[k]==='string'&&expected[k].length>0&&t[k]===expected[k])||typeof t.sessionId!=='string'||!t.sessionId)return null;
 if(!d||d.fresh!==true||d.previousCloseVerified!==true||!positive(d.price)||!positive(d.previousClose)||!instant(t.previousCloseAt)||d.previousCloseAt!==t.previousCloseAt||!instant(d.observedAt)||!instant(d.receivedAt)||d.previousCloseAt>=d.observedAt||d.observedAt>d.receivedAt||d.receivedAt>now||!instant(d.nativeUntil)||d.nativeUntil> d.observedAt+60000||d.nativeUntil<=now)return null;
 if(typeof d.provider!=='string'||!b.providers||!Object.hasOwn(b.providers,d.provider)||/^nh(?:$|[-_])/i.test(d.provider))return null;
 const source=b.providers[d.provider];if(!['N','Y'].includes(source))return null;
 const decision=root.MYInvestDataFreshnessPolicyV1?.savedMarketUse?.({category:'indices',now,observedAt:d.observedAt,
  receivedAt:d.receivedAt,marketState:'regular',integrity:true,scopeMatches:true});
 if(decision&&decision.display!=='live-compatible')return null;
 return {quote:{p:d.price,prev:d.previousClose,observedAt:d.observedAt},receivedAt:d.receivedAt,source,until:d.nativeUntil};
}
// Only the known legacy USD/KRW and Yahoo continuous symbols. A verified
// deployment binding must attest exact provider-specific roll/comparison basis.
const macroSymbols=Object.freeze({'KRW=X':'fx','NQ=F':'future','ES=F':'future','YM=F':'future','GC=F':'future','CL=F':'future','BZ=F':'future'});
function projectMacro(symbol,row,config,now){
 const b=config?.nativeMacroReuse,t=row?.target,d=row?.data,kind=macroSymbols[symbol];
 if(b?.enabled!==true||!Object.hasOwn(macroSymbols,symbol)||!b.targets||!Object.hasOwn(b.targets,symbol))return null;
 const e=b.targets[symbol];
 if(!e||!['KR','US'].includes(e.market)||e.kind!==kind||!['venue','listing','basis','session','currency'].every(k=>typeof e[k]==='string'&&e[k].length>0&&t?.[k]===e[k])||t.kind!==kind||t.market!==e.market||typeof t.sessionId!=='string'||!t.sessionId)return null;
 if(Object.keys(macroSymbols).some(k=>k!==symbol&&['kind','market','venue','listing','basis','session','currency'].every(f=>b.targets[k]?.[f]===e[f])))return null;
 if(kind==='fx'&&(e.basis!=='FX:spot:USD:KRW'||e.currency!=='KRW')||kind==='future'&&(!/^FUTURE:continuous:[A-Za-z0-9._-]+$/.test(e.basis)||e.currency!=='USD'||e.market!=='US'))return null;
 if(!d||d.fresh!==true||d.previousCloseVerified!==true||!positive(d.price)||!positive(d.previousClose)||!instant(t.previousCloseAt)||d.previousCloseAt!==t.previousCloseAt||!instant(d.observedAt)||!instant(d.receivedAt)||d.previousCloseAt>=d.observedAt||d.observedAt>d.receivedAt||d.receivedAt>now||!instant(d.nativeUntil)||d.nativeUntil>d.observedAt+60000||d.nativeUntil<=now)return null;
 if(typeof d.provider!=='string'||!b.providers||!Object.hasOwn(b.providers,d.provider)||/^nh(?:$|[-_])/i.test(d.provider))return null;
 const source=b.providers[d.provider];if(kind==='future'?source!=='Y':!['N','Y'].includes(source))return null;
 const decision=root.MYInvestDataFreshnessPolicyV1?.savedMarketUse?.({category:'fxFutures',now,observedAt:d.observedAt,
  receivedAt:d.receivedAt,marketState:'regular',integrity:true,scopeMatches:true});
 if(decision&&decision.display!=='live-compatible')return null;
 return {quote:{p:d.price,prev:d.previousClose,observedAt:d.observedAt},receivedAt:d.receivedAt,source,until:d.nativeUntil};
}
// Only explicitly bound domestic KRX raw regular-session equities. No NXT,
// overseas ticker guesses, adjusted series or account quote substitution.
function projectEquity(symbol,row,config,now){
 const b=config?.nativeEquityReuse,t=row?.target,d=row?.data;
 if(b?.enabled!==true||!/^\d{6}$/.test(symbol)||!b.targets||!Object.hasOwn(b.targets,symbol))return null;
 const e=b.targets[symbol];if(e?.listing!==`KR:KRX:${symbol}`||e.basis!=='EQUITY:raw'||t?.market!=='KR'||t.venue!=='KRX'||t.currency!=='KRW'||t.source!=='ROUTED_PUBLIC'||t.symbol!==symbol||d?.listing!==e.listing||d.basis!==e.basis||d.lane!=='REGULAR'||typeof d.sessionId!=='string'||!d.sessionId)return null;
 if(d.fresh!==true||d.previousCloseVerified!==true||!positive(d.price)||!positive(d.previousClose)||!instant(d.previousCloseAt)||!instant(d.observedAt)||!instant(d.receivedAt)||d.previousCloseAt>=d.observedAt||d.observedAt>d.receivedAt||d.receivedAt>now||!instant(d.nativeUntil)||d.nativeUntil>d.observedAt+30000||d.nativeUntil<=now)return null;
 if(typeof d.provider!=='string'||!b.providers||!Object.hasOwn(b.providers,d.provider)||/^nh(?:$|[-_])/i.test(d.provider)||b.providers[d.provider]!=='N')return null;
 const decision=root.MYInvestDataFreshnessPolicyV1?.savedMarketUse?.({category:'quotes',now,observedAt:d.observedAt,
  receivedAt:d.receivedAt,marketState:'regular',integrity:true,scopeMatches:true});
 if(decision&&decision.display!=='live-compatible')return null;
 return {quote:{p:d.price,prev:d.previousClose,observedAt:d.observedAt},receivedAt:d.receivedAt,source:'N',until:d.nativeUntil};
}
function projectHistoricalIndex(symbol,row,config,now){
 const b=config?.nativeIndexReuse,t=row?.target,d=row?.data,e=b?.targets?.[symbol];
 if(b?.enabled!==true||!Object.hasOwn(indexMarkets,symbol)||!e||t?.kind!=='index'||t.market!==indexMarkets[symbol]||
    t.currency!==(t.market==='KR'?'KRW':'USD')||t.session!=='REGULAR'||typeof t.sessionId!=='string'||!t.sessionId||
    !['venue','listing','basis'].every(k=>typeof e[k]==='string'&&e[k]===t[k])||
    Object.keys(indexMarkets).some(k=>k!==symbol&&indexMarkets[k]===t.market&&['venue','listing','basis'].every(f=>b.targets[k]?.[f]===e[f])))return null;
 if(d?.historicalReference!==true||d.fresh!==false||d.nativeUntil!==undefined||
    typeof d.provider!=='string'||!Object.hasOwn(b.providers??{},d.provider)||/^nh(?:$|[-_])/i.test(d.provider)||
    typeof d.tradingDay!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(d.tradingDay)||!Number.isFinite(Date.parse(d.tradingDay))||
    new Date(d.tradingDay).toISOString().slice(0,10)!==d.tradingDay||
    !positive(d.price)||!instant(d.observedAt)||!instant(d.receivedAt)||d.observedAt>d.receivedAt||d.receivedAt>now||
    !instant(d.displayUntil)||d.displayUntil<=now||d.displayUntil>now+30000)return null;
 return {valid:true,price:d.price,delta:null,stale:true,savedReference:true,tradingDay:d.tradingDay,observedAt:d.observedAt,receivedAt:d.receivedAt,
     source:({N:'Naver',Y:'Yahoo'}[b.providers[d.provider]]??d.provider)+' · '+d.tradingDay+' 저장값 · 실시간 아님'};
}
const text=(v)=>typeof v==='string'?v.slice(0,300):typeof v==='number'&&Number.isFinite(v)?String(v):'미확인';
const date=v=>Number.isSafeInteger(v)&&v>0&&v<=8640000000000000?new Date(v).toISOString():'미확인';
function endpoint(config,relay){try{const e=new URL(config.endpoint),r=new URL(relay.endpoint);return config.enabled===true&&relay.profile==='isolated'&&e.protocol==='https:'&&e.origin===r.origin&&e.pathname==='/api/market-saved-v1'&&!e.username&&!e.password&&!e.search&&!e.hash?e.href:null;}catch{return null;}}
// Completed, explicitly leased public responses only; no pending request sharing,
// no persistent storage, no lease renewal on hit, one bounded login/endpoint scope.
const shared=new Map();let sharedScope=null,sharedTimer=null,sharedWatch=null;
const cacheKey=(k,m,p)=>JSON.stringify([k,m,periodic.has(k)?p:null]);
function clearShared(){shared.clear();sharedScope=null;if(sharedTimer!==null)root.clearTimeout(sharedTimer);sharedTimer=null;if(sharedWatch){for(const e of ['myinvest:development-session','pagehide'])root.removeEventListener(e,sharedWatch);root.document.removeEventListener?.('visibilitychange',sharedWatch);sharedWatch=null;}}
function pruneShared(now){for(const [key,v] of shared)if(v.until<=now())shared.delete(key);if(!shared.size)clearShared();}
function armShared(now){if(sharedTimer!==null)root.clearTimeout(sharedTimer);sharedTimer=null;if(!shared.size){clearShared();return;}const until=Math.min(...[...shared.values()].map(x=>x.until));sharedTimer=root.setTimeout(()=>{sharedTimer=null;pruneShared(now);if(shared.size)armShared(now);},Math.max(0,until-now()));}
function checkShared(token,ep,now){if(sharedScope&&(sharedScope.token!==token||sharedScope.ep!==ep))clearShared();pruneShared(now);}
function lease(v,now){const n=now(),d=v?.data;if(v?.status!=='saved-reference'||!['indices','fxFutures','quotes'].includes(v.dataset)||d?.partial!==false||!Array.isArray(d.items)||!d.items.length||!instant(v.reuseUntil)||v.reuseUntil<=n||v.reuseUntil>n+30000||!d.items.every(r=>r.data?.fresh===true&&r.data.previousCloseVerified===true&&positive(r.data.price)&&positive(r.data.previousClose)&&typeof r.data.provider==='string'&&!/^nh(?:$|[-_])/i.test(r.data.provider)&&instant(r.data.nativeUntil)&&r.data.nativeUntil>=v.reuseUntil&&instant(r.data.observedAt)&&instant(r.data.receivedAt)&&r.data.observedAt<=r.data.receivedAt&&r.data.receivedAt<=n&&v.reuseUntil<=r.data.observedAt+(v.dataset==='quotes'?30000:60000)))return null;return Math.min(v.reuseUntil,d.expiresAt??Infinity);}
function referenceLease(v,now,cfg){
 const n=now(),d=v?.data,until=v?.referenceReuseUntil;
 if(v?.status!=='saved-reference'||v.dataset!=='indices'||v.reuseUntil!==undefined||
   !instant(until)||until<=n||until>n+30000||!Array.isArray(d?.items)||!d.items.length||
   !d.items.every(row=>row.data?.displayUntil>=until&&Object.keys(cfg?.nativeIndexReuse?.targets??{}).some(id=>projectHistoricalIndex(id,row,cfg,n))))return null;
 return until;
}
function saveShared(key,v,token,ep,now,session,verified,config,relay){const until=lease(v,now)??referenceLease(v,now,config());if(until===null||until<=now())return;checkShared(token,ep,now);const size=JSON.stringify(v).length*2;if(size>1048576)return;sharedScope={token,ep};if(!sharedWatch){sharedWatch=event=>{if(event?.type==='pagehide'||root.document.hidden||!verified()||session()!==sharedScope?.token||endpoint(config(),relay())!==sharedScope?.ep)clearShared();};for(const e of ['myinvest:development-session','pagehide'])root.addEventListener(e,sharedWatch);root.document.addEventListener?.('visibilitychange',sharedWatch);}shared.delete(key);shared.set(key,{v,until,size});while(shared.size>8||[...shared.values()].reduce((a,x)=>a+x.size,0)>1048576)shared.delete(shared.keys().next().value);armShared(now);}
function mount(host,page,{config=()=>root.MYINVEST_MARKET_SAVED_CONFIG,relay=()=>root.MYINVEST_PERSISTENT_RELAY,session=()=>typeof LS==='function'?LS('invest_session_token'):null,verified=()=>root.DevelopmentSession?.getStatus()?.state==='VERIFIED',fetcher,now=Date.now}={}){
 const krOnly=config()?.profile==='krx-saved-index-only';
 const datasets=krOnly?(['home','market'].includes(page)?['indices']:null):routes[page]?[...routes[page],...(page==='home'&&config()?.nativeMacroReuse?.enabled===true?['fxFutures']:[]),...(['home','market'].includes(page)&&config()?.nativeEquityReuse?.enabled===true?['quotes']:[])]:null;if(!datasets||!endpoint(config(),relay()))return null;
 const n=(tag,s)=>{const e=root.document.createElement(tag);if(s!==undefined)e.textContent=s;return e;};
 const market=n('select'),period=n('select'),button=n('button','저장자료 조회'),status=n('p','저장자료 확인 중'),body=n('div');button.type='button';status.setAttribute('role','status');market.setAttribute('aria-label','저장자료 시장');period.setAttribute('aria-label','분석기간');for(const v of ['KR','US']){const o=n('option',v);o.value=v;market.append(o);}for(const v of [1,5,20,60]){const o=n('option',v+'일');o.value=String(v);period.append(o);}const hour=Number(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Seoul',hour:'2-digit',hourCycle:'h23'}).format(now()));market.value=krOnly||hour>=7&&hour<21?'KR':'US';if(krOnly)market.hidden=true;period.value='5';
 host.append(n('h2','서버 저장자료 · 참고용'),n('p','공개 저장자료 · 검증된 지수·환율·선물은 설정 시 기존 화면에서 재사용 · 관찰 후보는 매수 신호가 아닙니다.'),market);if(page==='strategy')host.append(period);host.append(button,status,body);
 let active=true,run=null,expiry=null,deadline=null,epoch=0,owner=session(),sessionReady=false,scope=null;
 let resumeAfterHide=false,deniedOwner=null;
 const views=new Map(), recheck=new Map();
 const quoteKinds=new Set(['indices','fxFutures','quotes']);
 const ttl=k=>k==='quotes'?30000:quoteKinds.has(k)?60000:300000;
 function inScope(){return !!scope&&active&&!root.document.hidden&&verified()&&session()===scope.token&&
  endpoint(config(),relay())===scope.ep&&market.value===scope.market&&Number(period.value)===scope.period;}
 function rowsFor(k){return (views.get(k)?.rows??[]).filter(r=>r.until>now()).map(r=>r.row);}
 const installed=new Map(), pending=new Map(),displayedPrior=new Set();
 // Optional short head start for the already running, matching dataset only.
 // The deadline belongs to the original read, never to a later caller.
 function finishPending(k,entry){if(pending.get(k)!==entry)return;pending.delete(k);for(const done of [...entry.waiters])done();}
 function waitForQuotes(symbols){
  if(!active||!run||!verified()||!session()||session()!==owner||root.document.hidden||config()?.nativeHeadStart!==true)return null;
  const cfg=config(),ep=endpoint(cfg,relay());if(!ep)return null;
  const keys=new Set();for(const s of symbols){const idx=Object.hasOwn(indexMarkets,s),eq=/^\d{6}$/.test(s),macro=Object.hasOwn(macroSymbols,s);const b=idx?cfg.nativeIndexReuse:eq?cfg.nativeEquityReuse:macro?cfg.nativeMacroReuse:null;
   if(b?.enabled!==true||!b.targets||!Object.hasOwn(b.targets,s)||(idx?indexMarkets[s]:eq?'KR':b.targets[s]?.market)!==market.value)continue;
   if(!nativeFor(s))keys.add(idx?'indices':eq?'quotes':'fxFutures');}
  const waits=[];for(const k of keys){const entry=pending.get(k);if(!entry||entry.ep!==ep||entry.until<=now())continue;waits.push(new Promise(resolve=>{let timer;const done=()=>{entry.waiters.delete(done);if(timer!==undefined)root.clearTimeout(timer);resolve();};entry.waiters.add(done);timer=root.setTimeout(done,Math.max(0,entry.until-now()));}));}
  return waits.length?Promise.all(waits):null;
 }
 function announce(){if(typeof root.Event==='function')root.dispatchEvent?.(new root.Event('myinvest:market-lane'));}
 function dispose(symbol){const old=installed.get(symbol);if(old){installed.delete(symbol);try{old.cleanup();}catch{}}}
 function reconcile(at=now()){for(const [symbol,old] of installed){const current=nativeFor(symbol);
  if(old.value.until<=at||!current||JSON.stringify(old.value)!==JSON.stringify(current))dispose(symbol);}}
 function nativeFor(symbol){if(!inScope()||!['home','market'].includes(page))return null;
  const index=Object.hasOwn(indexMarkets,symbol),macro=Object.hasOwn(macroSymbols,symbol);const equity=/^\d{6}$/.test(symbol);if(!index&&!macro&&!equity)return null;
  const cfg=config();if((index?indexMarkets[symbol]:equity?'KR':cfg?.nativeMacroReuse?.targets?.[symbol]?.market)!==market.value)return null;
  const matches=rowsFor(index?'indices':equity?'quotes':'fxFutures').map(r=>(index?projectIndex:equity?projectEquity:projectMacro)(symbol,r,cfg,now())).filter(Boolean);return matches.length===1?matches[0]:null;
 }
 function useIndex(symbol,install){const value=nativeFor(symbol);if(!value||typeof install!=='function')return false;const dispose=install(value);if(typeof dispose!=='function')return false;const previous=installed.get(symbol);installed.set(symbol,{cleanup:dispose,value});statsFor(owner).nativeQuoteInstalls++;arm();if(previous)try{previous.cleanup();}catch{};return true;}
 function priorFor(symbol){
  if(!inScope()||indexMarkets[symbol]!==market.value)return null;
  const matched=rowsFor('indices').map(row=>projectHistoricalIndex(symbol,row,config(),now())).filter(Boolean);
  if(matched.length!==1)return null;
  if(!displayedPrior.has(symbol)){displayedPrior.add(symbol);statsFor(owner).priorIndexDisplays++;}
  return matched[0];
 }
 function displayFor(symbol){
  // A late saved response can arrive after the bounded initial quote wait.
  // Display from the verified slot; do not touch live Q/QT or start a fetch.
  const value=(Object.hasOwn(indexMarkets,symbol)||Object.hasOwn(macroSymbols,symbol))?nativeFor(symbol):null;
  if(value)return {valid:true,price:value.quote.p,delta:null,stale:true,savedReference:true,
   observedAt:value.quote.observedAt,receivedAt:value.receivedAt,
   source:({N:'Naver',Y:'Yahoo'}[value.source])+' · 저장값 · 실시간 아님'};
  return priorFor(symbol);
 }
 const ownerApi={useIndex,waitForQuotes,priorFor,displayFor};if(['home','market'].includes(page)){nativeOwner=ownerApi;}
 function refreshIfNeeded(){
  if(scope&&!inScope())clear();
  const due=datasets.filter(k=>(recheck.get(k)??0)<=now());if(due.length)return read(true,due);
 }
 function resetRead(){
  epoch++;for(const [k,entry] of pending)finishPending(k,entry);
  if(deadline!==null){root.clearTimeout(deadline);deadline=null;}
  if(run){run.abort();run=null;}
  button.disabled=!verified()||!session()||!endpoint(config(),relay());
 }
 function clear(){
  resetRead();if(expiry!==null){root.clearTimeout(expiry);expiry=null;}
  const had=views.size>0;views.clear();displayedPrior.clear();recheck.clear();scope=null;
  for(const symbol of installed.keys())dispose(symbol);
  body.replaceChildren();if(had)announce();
 }
 function cancel(){
  clear();status.textContent='조회 취소 또는 인증 변경 · 저장자료 미표시';
 }
 function cancelRefresh(){
  if(!inScope()){cancel();return;}
  resetRead();prune();
  for(const [k,v] of views)if(v.pending){v.pending=false;v.note='조회 지연';draw(k,v);}
  status.textContent='조회 지연 · 유효한 기존 저장자료 유지';
 }
 function draw(k,v){
  if(!v.value){v.slot.replaceChildren(n('h3',labels[k]),n('p',v.note||'저장자료 미확인'));return;}
  render(v.slot,k,v.hasRows?{...v.value,data:{...v.value.data,items:v.rows.map(r=>r.row)}}:v.value);
  if(v.note)v.slot.append(n('p',v.note));
 }
 function prune(at=now()){
  if(!inScope()){clear();return;}
  let changed=false;
  for(const [k,v] of views)if(v.value){
   if(v.hasRows&&v.rows.some(r=>r.until<=at)){
    v.rows=v.rows.filter(r=>r.until>at);if(!v.rows.length)v.value=null;
    draw(k,v);changed=true;
   }else if(!v.hasRows&&v.until<=at){v.value=null;draw(k,v);changed=true;}
  }
  reconcile(at);if(changed)announce();
 }
 function arm(after=now()){
  if(expiry!==null)root.clearTimeout(expiry);expiry=null;if(!inScope())return;
  let end=Infinity;
  for(const v of views.values())if(v.value){
   if(v.hasRows){for(const r of v.rows)if(r.until>after)end=Math.min(end,r.until);}
   else if(v.until>after)end=Math.min(end,v.until);
  }
  for(const old of installed.values())if(old.value.until>after)end=Math.min(end,old.value.until);
  if(end!==Infinity)expiry=root.setTimeout(()=>{expiry=null;const at=Math.max(end,now());prune(at);arm(at);},Math.max(0,end-now()));
 }
 // Only complete, priced identities are eligible for fallback across refreshes.
 // Contract/session dimensions must not be mixed, and older receipts cannot
 // overwrite a newer verified quote.
 function identity(k,r,m){
  const t=r?.target,d=r?.data;if(t?.market!==m||!positive(d?.price)||!instant(d.observedAt)||!instant(d.receivedAt)||
   d.observedAt>d.receivedAt||typeof d.provider!=='string'||/^nh(?:$|[-_])/i.test(d.provider))return null;
  const fields=k==='quotes'?[t.symbol,t.venue,t.currency,t.source,d.listing,d.basis,d.lane]:
   [t.kind,t.venue,t.listing,t.currency,t.session,t.basis];
  return fields.every(x=>typeof x==='string'&&x.length>0)?JSON.stringify(fields):null;
 }
 function update(k,m,slot,v,time){
  if(v.status==='not-ready'&&slot.value?.status==='saved-reference')return false;
  const d=v.data,until=Math.min(time+ttl(k),d?.expiresAt??Infinity);
  if(!quoteKinds.has(k)||v.status!=='saved-reference'){Object.assign(slot,{value:v,until,hasRows:false,rows:[]});return true;}
  const held=new Map(slot.rows.filter(r=>r.key&&r.until>time).map(r=>[r.key,r]));
  const found=new Set(),duplicate=new Set(),next=[];
  for(const row of d.items){const k0=identity(k,row,m);if(k0){if(found.has(k0))duplicate.add(k0);found.add(k0);}}
  for(const row of d.items){
   if(!row||typeof row!=='object'||row.target?.market&&row.target.market!==m||row.data?.receivedAt>time)continue;
   const r=row.data,key=identity(k,row,m),old=held.get(key);
   if(duplicate.has(key)||r?.historicalReference===true&&(!instant(r.displayUntil)||r.displayUntil>time+30000))continue;
   const rowUntil=Math.min(until,r?.displayUntil??Infinity,v.referenceReuseUntil??Infinity,v.reuseUntil??Infinity,r?.nativeUntil??Infinity);
   if(!Number.isFinite(rowUntil)||rowUntil<=time)continue;
   if(old){
    const prev=old.row.data;
    if((r.observedAt-prev.observedAt||r.receivedAt-prev.receivedAt||(r.storedAt??0)-(prev.storedAt??0))<0)continue;
    held.delete(key);
   }
   const bounded=v.reuseUntil===undefined?row:{...row,data:{...r,nativeUntil:Math.min(r.nativeUntil,v.reuseUntil)}};
   next.push({key,row:bounded,until:rowUntil});
  }
  const retained=[...held.values()];
  if(!next.length&&!retained.length&&slot.rows.some(r=>r.until>time))return false;
  const usable=next.filter(r=>r.key),empty=next.filter(r=>!r.key);
  const heldTargets=new Set(retained.map(r=>JSON.stringify(r.row.target)));
  Object.assign(slot,{value:{...v,data:{...d,partial:d.partial===true||retained.length>0}},until,hasRows:true,
   rows:[...usable,...retained,...empty.filter(r=>!heldTargets.has(JSON.stringify(r.row.target)))].slice(0,100)});
  return true;
 }
 function render(slot,dataset,v){const d=v.data;slot.replaceChildren(n('h3',labels[dataset]));if(v.status==='not-ready'){slot.append(n('p','준비되지 않음'));return;}if(!d||typeof d!=='object')throw Error('INVALID_DATA');const rows=dataset==='sectors'?d.groups:d.items;if(!Array.isArray(rows))throw Error('INVALID_ROWS');slot.append(n('p',(d.partial===true||d.coverage?.partial===true?'일부 자료 누락 · ':'')+'저장 참고자료'+(d.fresh===false?' · 오래된 분석':'')+' · '+rows.length+'건 (최대 20건 표시; 뉴스는 기사당 원천 최대 5개)'));
  for(const r of rows.slice(0,20)){if(!r||typeof r!=='object')continue;let line='';if(['indices','fxFutures','quotes'].includes(dataset)){line=[text(r.target?.listing??r.target?.symbol),text(r.target?.venue),text(r.target?.currency),text(r.data?.price),r.data?.fresh===true&&(!instant(r.data?.observedAt)||r.data.observedAt+ttl(dataset)>now())?'장중 관측값 · 확정 아님':'직전 저장 참고값 · 최신 아님',(instant(r.data?.observedAt)&&r.data.observedAt<=8640000000000000?'기준일(KST) '+DATE_KR.format(r.data.observedAt):'기준일 미확인'),'관측 '+date(r.data?.observedAt),'수신 '+date(r.data?.receivedAt),'저장 '+date(r.data?.storedAt),text(r.data?.provider)].join(' · ');}else if(dataset==='news'){const vs=Array.isArray(r.variants)?r.variants:[];for(const a of vs.slice(0,5))slot.append(n('p',[text(a.title),text(a.source),date(a.publishedAt),a.fresh===true?'수신 시 유효 표본':'오래됨 또는 미확인'].join(' · ')));continue;}else if(dataset==='sectors'){line=[text(r.id),text(r.status),text(r.metrics?.windows?.[5]?.relative)].join(' · ');}else if(dataset==='strategies'){line=[text(r.listingId),...['day','swing'].map(m=>(m==='day'?'단타':'스윙')+': '+(r.strategies?.[m]?.status==='ready'?text(r.strategies[m].view?.label):'미확인'))].join(' · ');}else if(dataset==='candidates'){line=[text(r.listingId),'관찰 전용','강세 근거 '+(Array.isArray(r.leaderGroups)?r.leaderGroups.length:0),'이슈 근거 '+(Array.isArray(r.issues)?r.issues.length:0)].join(' · ');}else{line=[text(r.id),text(r.status),'연관 종목 '+(Array.isArray(r.links)?r.links.length:0)].join(' · ');}slot.append(n('p',line));}
 }
 async function read(reuse=false,selected=datasets){
  if(!active||root.document.hidden)return;
  if(scope&&!inScope())clear();if(run)return;
  const token=session(),ep=endpoint(config(),relay()),m=market.value,p=Number(period.value);owner=token;
  if(!verified()||!token||!ep||!['KR','US'].includes(m)||krOnly&&m!=='KR'||![1,5,20,60].includes(p)){clearShared();cancel();return;}
  scope={token,ep,market:m,period:p};prune();sessionReady=true;checkShared(token,ep,now);
  const c=new AbortController(),id=++epoch;run=c;button.disabled=true;status.textContent='저장자료 조회 중 · 기존 화면은 독립적으로 작동';
  const current=()=>epoch===id&&!c.signal.aborted&&inScope();
  const timeout=root.setTimeout(()=>{if(active&&epoch===id)cancelRefresh();},10000);deadline=timeout;const started=now();
  try{await Promise.all(selected.map(async k=>{
   let slot=views.get(k);if(!slot){slot={slot:n('section'),rows:[],value:null,hasRows:false,until:0};views.set(k,slot);body.append(slot.slot);}
   slot.pending=true;slot.note=slot.value?'갱신 중 · 유효한 기존 저장자료 유지':'조회 중';draw(k,slot);
   recheck.set(k,started+10000);
   const entry={ep,until:started+150,waiters:new Set()};pending.set(k,entry);
   try{
    const q={action:'marketSavedV1',token,dataset:k,market:m,...(periodic.has(k)?{period:p}:{})};const key=cacheKey(k,m,p);let v;const cached=reuse===true?shared.get(key):null;if(cached&&cached.until>now()){v=cached.v;}else{if(shared.delete(key))armShared(now);const r=await (fetcher?fetcher(ep,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(q),signal:c.signal,credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer'}):reuse===true&&k==='indices'&&m==='KR'&&['home','market'].includes(page)&&relay()?.profile==='isolated'&&root.MYINVEST_TRANSPORT_CONFIG?.publicMarket===true?root.DashboardTransport.savedIndicesRead(q,{signal:c.signal}):root.DashboardTransport.post(q,{signal:c.signal,waitForCooldown:false}));if(!current())return;if(r.status===401||r.status===403){deniedOwner=token;clearShared();cancel();return;}if(!r.ok)throw Error();v=await r.json();if(!current())return;}if(v?.success!==true||v.canonical!==false||v.dataset!==k||v.market!==m||(periodic.has(k)&&v.period!==p)||!['saved-reference','not-ready'].includes(v.status))throw Error();if(v.data?.expiresAt!==undefined&&(!Number.isSafeInteger(v.data.expiresAt)||v.data.expiresAt<=now()))throw Error();if(v.reuseUntil!==undefined&&lease(v,now)===null||v.referenceReuseUntil!==undefined&&referenceLease(v,now,config())===null)throw Error();
    const d=v.data,time=now();
    if(v.status==='saved-reference'&&(!d||!Array.isArray(k==='sectors'?d.groups:d.items)))throw Error();
    prune();if(!current())return;
    const accepted=update(k,m,slot,v,time);
    slot.pending=false;slot.note=accepted?'':'신규 저장자료 없음 · 유효한 기존 자료 유지';draw(k,slot);
    const metric=statsFor(token);
    if(cached){metric.leasedResponses++;if(v.referenceReuseUntil!==undefined)metric.referenceLeaseHits++;}
    else if(v.status==='not-ready'||!(d?.items?.length||d?.groups?.length))metric.noData++;else metric.responses++;
    if(!cached)saveShared(key,v,token,ep,now,session,verified,config,relay);
    const end=slot.rows.length?Math.min(...slot.rows.map(r=>r.until)):slot.until;
    if(accepted&&v.status==='saved-reference'&&end>time)
     recheck.set(k,Math.max(started+5000,Math.min(time+ttl(k)/2,end-5000)));
    reconcile();if(quoteKinds.has(k)&&accepted)announce();arm();
   }catch{
    if(current()){statsFor(token).errors++;prune();if(current()){slot.pending=false;slot.note=slot.value?'갱신 실패 · 유효한 기존 저장자료 유지':'저장자료 미확인';draw(k,slot);}}
   }finally{finishPending(k,entry);}
  }));if(current())status.textContent='저장자료 조회 완료 · 각 항목의 상태 확인';
  }finally{root.clearTimeout(timeout);if(active&&epoch===id){if(!current())cancel();else{deadline=null;run=null;button.disabled=false;}}}
 }
 function change(){clear();void read(true);}
 function visibility(){
  if(root.document.hidden){
   resumeAfterHide=!!(active&&nativeOwner===ownerApi&&scope&&session()===scope.token&&verified());
   clearShared();cancel();return;
  }
  if(!resumeAfterHide)return;
  resumeAfterHide=false;
  if(active&&nativeOwner===ownerApi&&verified()&&session()===owner&&deniedOwner!==owner)
   void refreshIfNeeded();
 }
 function sessionChange(){
  if(!verified()||session()!==owner){
   resumeAfterHide=false;sessionReady=false;resetStats();clearShared();cancel();return;
  }
  // Initial mount can precede verification. Read once on the transition,
  // not on every event, after 401/403, or before the user logs in.
  if(nativeOwner===ownerApi&&!sessionReady&&owner&&deniedOwner!==owner){
   if(root.document.hidden){resumeAfterHide=true;return;}
   void read(true);
  }
 }
 button.addEventListener('click',read);market.addEventListener('change',change);period.addEventListener('change',change);root.addEventListener('myinvest:development-session',sessionChange);root.addEventListener('myinvest:cancel-reads',cancel);root.addEventListener('pagehide',cancel);root.document.addEventListener?.('visibilitychange',visibility);void read(true);return {refresh:read,refreshIfNeeded,destroy(){active=false;if(nativeOwner===ownerApi)nativeOwner=null;clear();button.removeEventListener('click',read);market.removeEventListener('change',change);period.removeEventListener('change',change);root.removeEventListener('myinvest:development-session',sessionChange);root.removeEventListener('myinvest:cancel-reads',cancel);root.removeEventListener('pagehide',cancel);root.document.removeEventListener?.('visibilitychange',visibility);host.replaceChildren();host.remove?.();}};
}
// Read-only bridge from the already approved ordinary sector cohort. It does
// not store a market quote, extend provider rights, or certify an official close.
// Approved ordinary cohort contents are reused only for these exact index
// identities. No sector ETF stands in for an index and no new record is written.
const durableIndexExchanges=Object.freeze({
 '^KS11':/^(KRX|KSC|KOSPI|SEOUL)$/i,'^KQ11':/^(KRX|KOE|KOSDAQ)$/i,
 '^GSPC':/^(SNP|SPX|SP)$/i,'^IXIC':/^(NIM|NASDAQ|NMS)$/i,'^DJI':/^(DJI|DJ)$/i,
 '^SOX':/^(NIM|NASDAQ)$/i,'^VIX':/^(WCB|CBOE)$/i
});
let lastCloseRestore=null;
function mountDurableReference(page){
 let active=true,epoch=0,records=new Map(),owner=null,config=null,pending=false,attempted=false,expiryTimer=null;
 const maxAge=30*60000,targets=Object.keys(durableIndexExchanges);
 const meter=root.MYInvestWebPerformance?.marketRestore?.(page);
 const session=()=>typeof LS==='function'?LS('invest_session_token'):null;
 const allowed=()=>active&&!root.document.hidden&&root.MYINVEST_TRANSPORT_CONFIG?.devSession===true&&
  root.MYINVEST_TRANSPORT_CONFIG?.publicMarket===true&&root.DevelopmentSession?.getStatus?.()?.state==='VERIFIED'&&
  typeof sessionLeftMs==='function'&&sessionLeftMs()>0&&!!session();
 const announce=()=>{if(typeof root.Event==='function')root.dispatchEvent?.(new root.Event('myinvest:market-lane'));};
 const marketDay=(market,at)=>market==='KR'?root.MyInvestKrxSavedClosePanel?.sessionCalendar?.(at)?.latestCompletedDay:
  root.MYInvestSectorClosedPreviewV1?.session?.('US',at)?.date;
 const observationScope=(market,at)=>root.MYInvestDataFreshnessPolicyV1?.observationScope?.(market,at);
 const bound=()=>allowed()&&session()===owner&&config===root.MYINVEST_TRANSPORT_CONFIG;
 function valid(row,at){return bound()&&row&&at>=row.receivedAt&&at<row.until&&
  marketDay(row.market,at)===row.tradingDay&&observationScope(row.market,at)===row.scope;}
 // Owner-approved confirmed-close references for every fixed index (IndexedDB).
 const CLOSE_SYMBOLS=['^KS11','^KQ11','^GSPC','^IXIC','^DJI','^SOX','^VIX','^RUT','^NDX'],CLOSE_MAX_AGE=4*86400000;
 let closes={},closeOwner=null,closeAttempted=false,closeShapes=new Map(),closeEpoch=0;
 function loadCloses(){
  const store=root.MYInvestFinalPublicSeriesIdbV1;
  if(!allowed()||closeAttempted||typeof store?.readIndexCloses!=='function')return;
  closeAttempted=true;closeOwner=session();const generation=closeEpoch,start=Date.now();
  Promise.resolve().then(()=>store.readIndexCloses(CLOSE_SYMBOLS)).then(out=>{
   if(!active||closeEpoch!==generation||!allowed()||session()!==closeOwner)return;
   closes=out&&typeof out==='object'?out:{};closeShapes=new Map();
   lastCloseRestore={page,requested:CLOSE_SYMBOLS.length,hit:Object.keys(closes).length,readMs:Date.now()-start,at:Date.now()};
   if(lastCloseRestore.hit)announce();
  }).catch(()=>{if(closeEpoch===generation)lastCloseRestore={page,requested:CLOSE_SYMBOLS.length,hit:0,readMs:null,at:Date.now(),failed:true};});
 }
 // 4일까지 보여 주되, 직전 거래일 마감 값이고 그 뒤로 장이 열리지 않았으면 연휴가 길어도 보여 준다.
 const closeKept=(symbol,seen,at)=>at-seen<CLOSE_MAX_AGE||!!root.MYInvestMarketRestV1?.latestClose?.(symbol,seen,at);
 function savedClose(symbol,at){
  const r=closes[symbol];
  if(!r||!allowed()||session()!==closeOwner||!(r.observedAt<=at)||!closeKept(symbol,r.observedAt,at))return null;
  let shape=closeShapes.get(symbol);
  if(!shape||shape.observedAt!==r.observedAt)closeShapes.set(symbol,shape=Object.freeze({price:r.price,valid:true,prev:Number.isFinite(r.prev)&&r.prev>0?r.prev:null,delta:Number.isFinite(r.prev)&&r.prev>0?(r.price/r.prev-1)*100:null,stale:true,
   savedReference:true,savedClose:true,tradingDay:r.tradingDay,observedAt:r.observedAt,receivedAt:r.receivedAt,storedAt:r.storedAt,
   until:r.observedAt+CLOSE_MAX_AGE,source:(r.source==='Y'?'Yahoo':'네이버')+' 저장 종가 '+r.tradingDay+' · 실시간 아님'}));
  return shape;
 }
 function invalidate(){
  closes={};closeOwner=null;closeAttempted=false;closeShapes=new Map();closeEpoch++;
  epoch++;pending=false;attempted=false;if(expiryTimer!==null)root.clearTimeout(expiryTimer);
  expiryTimer=null;const had=records.size;records.clear();owner=config=null;if(had)announce();
 }
 function expire(){
  expiryTimer=null;if(!bound())return invalidate();
  const at=Date.now();let changed=false;
  for(const [id,row] of records)if(!valid(row,at)){records.delete(id);changed=true;}
  if(changed)announce();
  if(records.size)expiryTimer=root.setTimeout(expire,Math.max(1,Math.min(...[...records.values()].map(row=>row.until))-at));
 }
 function load(){
  const store=root.MYInvestFinalPublicSeriesIdbV1;
  loadCloses();
  if(!allowed()||typeof store?.readGeneralSector!=='function'||pending||attempted)return;
  owner=session();config=root.MYINVEST_TRANSPORT_CONFIG;pending=true;attempted=true;const generation=++epoch,start=Date.now();
  const current=()=>epoch===generation&&bound();
  const scopes=Object.fromEntries(['KR','US'].map(market=>[market,observationScope(market,start)]));
  const days=Object.fromEntries(['KR','US'].map(market=>[market,marketDay(market,start)]));
  const eligible=Object.keys(scopes).filter(market=>scopes[market]&&days[market]);
  const planned=targets.filter(id=>eligible.includes(indexMarkets[id]));
  if(!eligible.length){pending=false;meter?.finish?.('miss');return;}
  const reads=eligible.flatMap(market=>['theme','industry'].map(group=>({market,group,period:'1d'})));
  Promise.allSettled(reads.map(c=>Promise.resolve().then(async()=>current()?{market:c.market,cohort:await store.readGeneralSector(c,{now:start})}:null))).then(results=>{
   if(!current())return;
   const at=Date.now(),winners=new Map(),conflicts=new Map();
   for(const {value} of results){
    if(!value)continue;
    const {cohort,market}=value,scope=scopes[market],day=days[market];
    if(cohort?.kind!=='ordinary-app-validated'||cohort.market!==market||cohort.session!==scope||
       observationScope(market,at)!==scope||marketDay(market,at)!==day||
       !instant(cohort.at)||cohort.at>start||at-cohort.at>=maxAge||!Array.isArray(cohort.series))continue;
    const seen=new Set();
    for(const {series:s,readAt} of cohort.series){
     const target=s?.symbol,price=s?.bars?.at(-1);
     if(!Object.hasOwn(durableIndexExchanges,target)||indexMarkets[target]!==market||seen.has(target))continue;
     seen.add(target);
     if(s.currency!==(market==='KR'?'KRW':'USD')||s.instrumentType!=='INDEX'||!durableIndexExchanges[target].test(s.exchange)||
        s.sessionProof?.status!=='ready'||s.sessionProof.zone!==(market==='KR'?'Asia/Seoul':'America/New_York')||
        s.sessionDates?.at(-1)!==day||s.sessionProof.closedDates?.at(-1)!==day||!positive(price)||!instant(s.last)||
        !instant(readAt)||s.last>readAt||readAt>cohort.at||at-readAt>=maxAge)continue;
     const prior=winners.get(target);
     const data=Object.freeze({price,valid:true,delta:null,stale:true,savedReference:true,tradingDay:day,market,scope,
      observedAt:s.last,receivedAt:readAt,storedAt:cohort.at,until:Math.min(cohort.at+maxAge,readAt+maxAge),barTimeOnly:true,
      source:'Yahoo 일봉 저장 참고값 · 실시간 아님'});
     if(!prior||data.receivedAt>prior.receivedAt)winners.set(target,data);
     else if(data.receivedAt===prior.receivedAt&&(data.price!==prior.price||data.observedAt!==prior.observedAt))
      conflicts.set(target,data.receivedAt);
    }
   }
   for(const [target,value] of winners)if(conflicts.get(target)!==value.receivedAt)records.set(target,value);
   meter?.finish?.(records.size?'hit':'miss',planned,[...records.keys()]);
   if(records.size){expiryTimer=root.setTimeout(expire,Math.max(1,Math.min(...[...records.values()].map(r=>r.until))-at));announce();}
  }).catch(()=>{if(current())meter?.finish?.('miss',planned,[]);}).finally(()=>{if(epoch===generation)pending=false;});
 }
 function onScope(){
  if(!allowed()||(owner&&(owner!==session()||config!==root.MYINVEST_TRANSPORT_CONFIG)))invalidate();
  if(allowed())load();
 }
 const watchers=['myinvest:development-connection-settled','myinvest:development-session'];
 for(const event of watchers)root.addEventListener?.(event,onScope);
 root.addEventListener?.('pagehide',invalidate);
 root.document.addEventListener?.('visibilitychange',onScope);
 load();
 return {get(symbol){const at=Date.now(),row=records.get(symbol),ref=valid(row,at)?row:null,close=savedClose(symbol,at);
   return ref&&(!close||ref.observedAt>=close.observedAt)?ref:close;},shown(symbol){meter?.shown?.(symbol);},currentShown(){meter?.currentShown?.();},
  destroy(){active=false;invalidate();for(const event of watchers)root.removeEventListener?.(event,onScope);
   root.removeEventListener?.('pagehide',invalidate);root.document.removeEventListener?.('visibilitychange',onScope);}};
}
root.MYInvestMarketSavedPanelV1=Object.freeze({mount,mountDurableReference,closeRestoreSnapshot:()=>lastCloseRestore?{...lastCloseRestore}:null,clearSessionCache(){clearShared();resetStats();},
 diagnosticSnapshot(){const current=sessionToken();return current&&current===lastVerified&&root.DevelopmentSession?.getStatus()?.state==='VERIFIED'?{...stats}:null;},waitForNativeQuotes:symbols=>nativeOwner?.waitForQuotes(symbols)??null,priorIndexForDisplay:symbol=>nativeOwner?.priorFor(symbol)??null,savedQuoteForDisplay:symbol=>nativeOwner?.displayFor(symbol)??null,useNativeIndex:(symbol,install)=>nativeOwner?.useIndex(symbol,install)===true,useNativeQuote:(symbol,install)=>nativeOwner?.useIndex(symbol,install)===true});
})(window);
