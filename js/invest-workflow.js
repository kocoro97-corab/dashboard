/* Public selection/analysis state shared by stock and strategy views.
   Account rows are read on demand and never stored here or placed in URLs. */
(function(root){
'use strict';
const SELECT='myinvest_stock_selection_v2',STRATEGY='myinvest_strategy_selection_v2',TTL=3600000;
const valid=s=>typeof s==='string'&&/^(?:[0-9][0-9A-Z]{5}|[A-Z][A-Z0-9.=-]{0,14})$/.test(s),text=v=>typeof v==='string'?v.replace(/[\x00-\x1f]/g,'').slice(0,120):'',finite=v=>typeof v==='number'&&Number.isFinite(v)?v:null;
let analyzer=null,epoch=0;const analyses=new Map(),pending=new Map();let themeGroups=[];
const event=name=>root.dispatchEvent(new Event(name));
function authMarker(){
 if(typeof LS!=='function')return null;
 const status=root.DevelopmentSession?.getStatus?.()?.state;
 return ['EXPIRED','DENIED','LOCKED'].includes(status)?null:LS('invest_session_token')??null;
}
let authScope=authMarker();
function synchronizeAuth(){
 const auth=authMarker();if(authScope!==auth){authScope=auth;clear();}
}
root.addEventListener?.('myinvest:development-session',synchronizeAuth);
// 처음 고른 화면(from)과 그때의 주도주 판정(pick)은 종목 분석·투자 전략을 오가도 남는다. 판정은 이미 받은 결과에서만 싣는다(새 조회 없음).
const SOURCES=['theme','holding','search','analysis','strategy','industry','news','home','top20','candidate'],ORIGINS=SOURCES.filter(s=>s!=='analysis'&&s!=='strategy');
function cleanPick(p){if(!p||typeof p!=='object'||!/^[yn?]{4}$/.test(p.conds||''))return null;return {rank:Number.isInteger(p.rank)&&p.rank>0&&p.rank<=500?p.rank:null,leader:p.leader===true,top:text(p.top),conds:p.conds,day:dateId(p.day),t:/^([01]\d|2[0-3])[0-5]\d$/.test(p.t||'')?p.t:null}}
function clean(input){if(!input||!valid(input.symbol))return null;return {symbol:input.symbol,name:text(input.name),market:/^[0-9][0-9A-Z]{5}$/.test(input.symbol)?'KR':'US',theme:text(input.theme),industry:text(input.industry),source:SOURCES.includes(input.source)?input.source:'search',from:ORIGINS.includes(input.from)?input.from:ORIGINS.includes(input.source)?input.source:null,pick:cleanPick(input.pick),mode:input.mode==='day'?'day':'swing',period:input.mode==='day'?'1d':(['5d','20d','60d'].includes(input.period)?input.period:'20d'),rank:finite(input.rank),strength:finite(input.strength),themeReturn:finite(input.themeReturn),relativeStrength:finite(input.relativeStrength),themeReceivedAt:finite(input.themeReceivedAt),observedAt:finite(input.observedAt),dataScope:['kr_theme_daily','kr_industry_sample','us_sector_etf','us_theme_sample'].includes(input.dataScope)?input.dataScope:null,benchmark:['^KS11','SPY'].includes(input.benchmark)?input.benchmark:null,coveragePct:finite(input.coveragePct)!==null&&input.coveragePct>=0&&input.coveragePct<=100?input.coveragePct:null,stockReturn:finite(input.stockReturn),stockRelativeStrength:finite(input.stockRelativeStrength),contextOrigin:publicOrigin(input.contextOrigin),instrumentId:/^[A-Z]{2}:[A-Z0-9]{3,8}:[A-Z0-9._-]{1,20}$/.test(input.instrumentId||'')?input.instrumentId:null,at:Date.now()}}
function current(){synchronizeAuth();for(const key of [SELECT,STRATEGY])try{const x=JSON.parse(sessionStorage.getItem(key)||'null');if(x&&valid(x.symbol)&&Number.isFinite(x.at)&&x.at<=Date.now()+60000&&Date.now()-x.at<TTL)return {...clean(x),at:x.at}}catch{}return null}
function select(symbol,options={}){synchronizeAuth();const code=String(symbol||'').trim().toUpperCase();let pick=null;try{pick=root.MYInvestTradeIdeaV1?.pickOf?.(code)||null}catch{}const value=clean({...options,symbol:code,pick:pick||options?.pick});if(!value)return null;try{const json=JSON.stringify(value);sessionStorage.setItem(SELECT,json);sessionStorage.setItem(STRATEGY,json)}catch{return null}event('myinvest:workflow-selection');return value}
function clear(){epoch++;root.MYInvestPublicTechnicalIndicatorsV1?.clear();root.MYInvestPublicOhlcvReceiptsV1?.clear();analyses.clear();for(const p of pending.values())p.controller?.abort();pending.clear();latest.clear();themeGroups=[];for(const k of [SELECT,STRATEGY])try{sessionStorage.removeItem(k)}catch{}event('myinvest:analysis-scope-cleared');}
const latest=new Map();
const versionId=v=>typeof v==='string'&&/^[A-Za-z0-9._:^=-]{1,128}$/.test(v)?v:null;
function windowFor(symbol,now){
 const market=/^[0-9][0-9A-Z]{5}$/.test(symbol)?'KR':'US',clock=root.MYInvestDataFreshnessPolicyV1?.observationScope(market,now)??market;
 const kr=market==='KR'?root.MyInvestKrxSavedClosePanel?.sessionCalendar?.(now):null;
 const us=market==='US'?root.MYInvestSectorClosedPreviewV1?.session?.('US',now):null;
 return {market,scope:[clock,kr?.state??(us?'closed':'unknown')].join('|'),
  latestCompletedDay:kr?.latestCompletedDay??us?.date??null};
}
const sourceHash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v)?v:null;
const dateId=v=>typeof v==='string'&&/^20\d{2}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&
 new Date(Date.parse(v)).toISOString().slice(0,10)===v?v:null;
function publicOrigin(raw){
 if(!raw||!['sector-analysis','market-close','stock-daily'].includes(raw.kind))return null;
 const tradingDay=dateId(raw.tradingDay),hash=sourceHash(raw.sourceContentHash),method=versionId(raw.analysisVersion);
 if(!tradingDay||!hash||!method)return null;
 return Object.freeze({kind:raw.kind,tradingDay,sourceContentHash:hash,
  finalRevision:raw.kind==='sector-analysis'?null:versionId(raw.finalRevision),analysisVersion:method});
}
const identityOf=a=>a?.analysisContext??null;
function marketOrigin(id){
 const close=root.MyInvestKrxSavedClosePanel?.latestDatedCloseForDisplay?.(id);
 return publicOrigin({...close?.provenance,kind:'market-close'});
}
function publish(analysis){
 if(!analysis||!valid(analysis.symbol)||!Array.isArray(analysis.bars)||analysis.bars.length<21)return false;
 const now=Date.now(),receivedAt=analysis.receivedAt??now;
 if(!Number.isSafeInteger(receivedAt)||receivedAt<=0||receivedAt>now)return false;
 const working=windowFor(analysis.symbol,receivedAt),proof=analysis.sessionProof;
 const validDates=proof?.status==='ready'&&Array.isArray(proof.dates)&&Array.isArray(proof.openDates);
 const tradingDay=validDates?dateId(proof.dates.at(-1)):null,hash=sourceHash(analysis.sourceContentHash);
 const sourceRevision=versionId(analysis.sourceRevision??analysis.sourceContentHash),method=versionId(analysis.analysisVersion);
 // Ordinary Yahoo/IndexedDB checksums are not evidence of an official close.
 const final=analysis.finalEvidence;
 const finalVerified=!!(tradingDay&&!proof.openDates.length&&sourceRevision&&hash&&method&&
  final?.verified===true&&final.market===working.market&&final.tradingDay===tradingDay&&final.sourceRevision===sourceRevision&&
  sourceHash(final.sourceContentHash)===hash);
 const context=Object.freeze({...working,tradingDay,sourceRevision,sourceContentHash:hash,
  finalRevision:finalVerified?sourceRevision:null,final:finalVerified,method,analysisVersion:method});
 analyses.set(analysis.symbol,{value:Object.freeze({...analysis,receivedAt,analysisContext:context}),context});
 while(analyses.size>64)analyses.delete(analyses.keys().next().value);return true;
}
function consume(p,signal,onReuse,onPrior){
 if(signal?.aborted)return Promise.reject(Error('READ_CANCELLED'));
 p.users++;
 return new Promise((resolve,reject)=>{
  let done=false;
  const preview=value=>{if(!done&&!signal?.aborted)try{onPrior?.(value)}catch{}};
  const finish=(fn,value)=>{
   if(done)return;done=true;p.previewListeners?.delete(preview);signal?.removeEventListener?.('abort',cancel);
   p.users--;if(!p.users&&!p.settled)p.controller?.abort();fn(value);
  };
  const cancel=()=>finish(reject,Error('READ_CANCELLED'));
  signal?.addEventListener?.('abort',cancel,{once:true});
  if(typeof onPrior==='function'){p.previewListeners?.add(preview);if(p.preview)preview(p.preview)}
  p.job.then(value=>{if(!done){finish(resolve,value);try{onReuse?.();}catch{}}},error=>finish(reject,error));
 });
}
function expectation(selection){
 const expected=versionId(selection.sourceRevision),day=dateId(selection.tradingDay),hash=sourceHash(selection.sourceContentHash),
  method=versionId(root.MYInvestPublicTechnicalIndicatorsV1?.VERSION)??versionId(selection.analysisVersion);
 if((selection.sourceRevision!==undefined&&!expected)||(selection.tradingDay!==undefined&&!day)||
    (selection.sourceContentHash!==undefined&&!hash)||(selection.analysisVersion!==undefined&&
      versionId(selection.analysisVersion)!==method))throw Error('ANALYSIS_SOURCE_REVISION_INVALID');
 return {expected,day,hash,method};
}
function matches(c,{expected,day,hash,method}){
 return !!c&&(!expected||c.sourceRevision===expected)&&(!day||c.tradingDay===day)&&
   (!hash||c.sourceContentHash===hash)&&(!method||c.method===method);
}
// 마감 뒤 받은 확정 일봉이면 다음 장이 열리는 시각, 아니면 0.
const settledUntil=value=>root.MYInvestDataFreshnessPolicyV1?.settledUntil?.(value)??0;
function retained(selection,now=Date.now()){
 synchronizeAuth();
 if(!selection||!valid(selection.symbol))return null;
 const scope=windowFor(selection.symbol,now),entry=analyses.get(selection.symbol);
 if(!entry||!matches(entry.context,expectation(selection))||now<entry.value.receivedAt)return null;
 const c=entry.context,ttl=root.MYInvestDataFreshnessPolicyV1?.TTL_MS.strategyAnalysis??300000;
 return c.scope===scope.scope&&now-entry.value.receivedAt<ttl||now<settledUntil(entry.value)?entry.value:null;
}
async function ensure(selection,force=false,{signal,background=false,onReuse,onPrior}={}){
 synchronizeAuth();
 if(!selection||!valid(selection.symbol)||!analyzer)throw Error('ANALYSIS_UNAVAILABLE');
 if(signal?.aborted)throw Error('READ_CANCELLED');
 const symbol=selection.symbol,now=Date.now(),scope=windowFor(symbol,now),cached=analyses.get(symbol);
 const spec=expectation(selection),{expected,day,hash,method}=spec,c=cached?.context;
 const same=matches(c,spec);
 const verifiedFinal=same&&expected&&hash&&day&&method&&c.final&&scope.latestCompletedDay===c.tradingDay;
 if(!force&&cached&&now>=cached.value.receivedAt&&(verifiedFinal||retained(selection,now))){
  root.MYInvestWebPerformance?.dataUse?.('shared','memory_hit');onReuse?.();return cached.value;
 }
 const key=JSON.stringify([symbol,scope.scope,expected,day,hash,method]),prior=pending.get(key);
 if(prior&&!prior.controller?.signal.aborted){
  if(!force||prior.force)return consume(prior,signal,()=>{
   root.MYInvestWebPerformance?.dataUse?.('shared','pending_join');onReuse?.();
  },force?undefined:onPrior);
  const priorEpoch=epoch;
  try{await consume(prior,signal)}catch{}
  if(priorEpoch!==epoch||signal?.aborted)throw Error('READ_CANCELLED');
  return ensure(selection,true,{signal,background,onReuse});
 }
 const generation=epoch,diagnosticRoute=root.location?.hash,ticket=Symbol();
 const controller=typeof AbortController==='function'?new AbortController():null;
 const p={job:null,controller,force,users:0,settled:false,preview:null,previewListeners:new Set()};
 latest.set(symbol,ticket);
 const priorDisplay=value=>{
  synchronizeAuth();
  if(force||expected||day||hash||generation!==epoch||controller?.signal.aborted||latest.get(symbol)!==ticket||
     windowFor(symbol,Date.now()).scope!==scope.scope||value?.symbol!==symbol||value.kind!=='saved-closed-reference'||
     value.currency!==(scope.market==='KR'?'KRW':'USD')||!dateId(value.day)||!Number.isFinite(value.last)||value.last<=0||
     !Number.isSafeInteger(value.receivedAt)||value.receivedAt<=0||value.receivedAt>Date.now()||
     Date.now()-value.receivedAt>=86400000||p.settled)return;
  p.preview=Object.freeze({kind:value.kind,symbol,day:value.day,currency:value.currency,last:value.last,receivedAt:value.receivedAt});
  for(const listener of p.previewListeners)listener(p.preview);
 };
 let lookup;
 try{lookup=analyzer(symbol,{signal:controller?.signal,force,sourceRevision:expected,tradingDay:day,sourceContentHash:hash,analysisVersion:method,onPrior:priorDisplay});}
 catch(error){lookup=Promise.reject(error);}
 p.job=Promise.resolve(lookup).then(data=>{
  synchronizeAuth();
  if(generation!==epoch)throw Error('SESSION_CHANGED');
  if(controller?.signal.aborted||latest.get(symbol)!==ticket||windowFor(symbol,Date.now()).scope!==scope.scope)throw Error('READ_CANCELLED');
  if(data?.symbol!==symbol)throw Error('ANALYSIS_IDENTITY_MISMATCH');
  const actualDay=dateId(data.sessionProof?.dates?.at(-1));
  if(expected&&versionId(data.sourceRevision??data.sourceContentHash)!==expected||day&&day!==actualDay||
   hash&&hash!==sourceHash(data.sourceContentHash)||method&&method!==versionId(data.analysisVersion))throw Error('ANALYSIS_SOURCE_CHANGED');
  return publish(data)?analyses.get(symbol).value:data;
 }).catch(error=>{
  const failure=error?.code||error?.message;
  if(generation===epoch&&latest.get(symbol)===ticket&&!controller?.signal.aborted&&
     ['INVALID_CHART_IDENTITY','INVALID_CHART_EXCHANGE','ANALYSIS_IDENTITY_MISMATCH','ANALYSIS_SOURCE_CHANGED'].includes(failure))
    analyses.delete(symbol);
  if(!background&&generation===epoch&&diagnosticRoute===root.location?.hash&&!controller?.signal.aborted&&
     !['SESSION_CHANGED','READ_CANCELLED'].includes(error?.code||error?.message))root.DevelopmentDiagnostics?.note({source:'analysis',code:error?.code||error?.message});
  throw error;
 }).finally(()=>{
  p.settled=true;p.preview=null;p.previewListeners.clear();
  if(pending.get(key)===p)pending.delete(key);
  if(latest.get(symbol)===ticket)latest.delete(symbol);
 });
 pending.set(key,p);return consume(p,signal,undefined,force?undefined:onPrior);
}
function compatible(h,exchange){if(h.market==='domestic')return h.currency==='KRW';const id=String(h.instrumentId||''),e={NMS:'XNAS',NGM:'XNAS',NCM:'XNAS',NYQ:'XNYS',PCX:'ARCX',ASE:'XASE',BTS:'BATS'}[exchange];return h.currency==='USD'&&!!e&&id.split(':')[1]===e}
// Keep the same account eligibility rules for selection, stock analysis and strategy.
function holdingRows(ctx,selection){
 let snap;try{snap=ctx?.snapshot()}catch{return {ready:false,rows:[],excluded:0}}
 if(!Array.isArray(snap?.details)||!Array.isArray(snap?.result?.rows)||snap.details.length!==snap.result.rows.length)return {ready:false,rows:[],excluded:0};
 const rows=[];let excluded=0;
 for(let i=0;i<snap.details.length;i++){
  const h=snap.details[i],a=snap.result.rows[i],symbol=String(h?.code||'').trim().toUpperCase();
  if(selection&&symbol!==selection.symbol)continue;
  const market=/^[0-9][0-9A-Z]{5}$/.test(symbol)?'domestic':'overseas';
  if(!valid(symbol)||h.market!==market||h.draft||!a?.identity||a.issues?.includes('IDENTITY_UNKNOWN')||
    !Number.isFinite(h.quantity)||h.quantity<=0||!Number.isFinite(h.avgPrice)||h.avgPrice<=0||
    !(market==='domestic'?h.currency==='KRW':typeof h.currency==='string'&&/^[A-Z]{3}$/.test(h.currency)&&h.currency!=='KRW')){
   excluded++;continue;
  }
  rows.push({h,a});
 }
 return {ready:true,rows,excluded};
}
function holdings(ctx,selection,analysis){return holdingRows(ctx,selection).rows.map(x=>x.h).filter(h=>!analysis||compatible(h,analysis.exchange))}

function registerThemes(groups){const incoming=Array.isArray(groups)?groups:[],markets=new Set(incoming.map(g=>g.market+':'+(g.kind||'theme')));themeGroups=[...themeGroups.filter(g=>!markets.has(g.market+':'+(g.kind||'theme'))),...incoming].filter(g=>g&&typeof g.name==='string'&&Array.isArray(g.stocks)).slice(0,80).map(g=>({...g,stocks:g.stocks.filter(s=>valid(s.symbol)).slice(0,60)}));event('myinvest:workflow-themes')}
// The two public symbol catalogs are independent. Share only an in-flight load;
// their own caches and retry rules remain authoritative. Empty input does no work.
let searchMasterJob=null;
function searchMasters(){
 if(searchMasterJob)return searchMasterJob;
 const job=Promise.all([
  Promise.resolve().then(()=>root.InstrumentNames?.load()),
  Promise.resolve().then(()=>typeof loadExternalMaster==='function'?loadExternalMaster():undefined).catch(()=>{})
 ]);
 searchMasterJob=job;
 const release=()=>{if(searchMasterJob===job)searchMasterJob=null};
 job.then(release,release);return job;
}
async function search(query){
 const q=String(query||'').trim().toLowerCase(),result=[];
 if(!q)return result;
 await searchMasters();
 if(typeof EXT_MASTER!=='undefined'&&EXT_MASTER?.byCode)for(const r of EXT_MASTER.byCode.values())if(r.code.toLowerCase().includes(q)||r.name.toLowerCase().includes(q))result.push({symbol:r.code,name:r.name,market:'KR',exchange:r.market,type:r.type==='ETF'?'ETF':'EQUITY'});
 for(const r of root.InstrumentNames?.search(query,20)||[])result.push({...r,name:r.nameKo||r.nameEn,market:'US'});
 return result.slice(0,25)
}
const positive=v=>Number.isFinite(v)&&v>0;
const recentObservation=(stamp,now)=>positive(stamp)&&stamp<=now+300000&&now-stamp<=4*86400000;
// 연휴가 길면 직전 거래일의 일봉도 4일을 넘긴다. 그 뒤로 장이 열리지 않았으면 그보다 새로운 일봉이 없으므로 쓴다(테마 등락에는 쓰지 않는다).
const latestBar=(analysis,now)=>root.MYInvestMarketRestV1?.latestBar?.(/^[0-9][0-9A-Z]{5}$/.test(analysis.symbol)?'KR':'US',analysis.observedAt,analysis.receivedAt,now)===true;
function verifiedAnalysis(analysis,selection,now){
 return valid(selection?.symbol)&&analysis?.symbol===selection.symbol&&!!analysis.exchange&&
  Array.isArray(analysis.bars)&&analysis.bars.length>=60&&(recentObservation(analysis.observedAt,now)||latestBar(analysis,now));
}
// The saved KRX close proves the current official value, not a prior close.
// Never combine it with an unrelated quote's price, delta or session.
function benchmarkEvidence(indexId,market,now){
 const usable=market?.refreshFailed!==true&&positive(market?.observedAt)&&now-market.observedAt<86400000&&market.observedAt<=now+300000&&positive(market?.p)&&positive(market?.prev);
 const observed=usable?(market.p/market.prev-1)*100:null;
 const fallback={rate:Number.isFinite(observed)?observed:null,verification:'ordinary-observation',origin:null};
 if(indexId!=='^KS11')return fallback;
 const panel=root.MyInvestKrxSavedClosePanel,policy=root.MYInvestDataFreshnessPolicyV1;
 const proof=panel?.finalReuseProof?.(indexId,now);
 if(!proof||panel.sessionState?.(now)!=='closed'||policy?.marketQuoteRequest?.({id:indexId,category:'indices',marketState:'closed',now,finalClose:proof})!=='reuse-final')return fallback;
 const row=panel.latestCloseForDisplay?.(indexId),origin=publicOrigin({...row?.provenance,kind:'market-close'});
 if(!origin||!sourceHash(proof.sourceContentHash)||!positive(row.price)||
    row.closeAt!==proof.closeAt||row.revision!==proof.revision||row.tradingDay!==proof.tradingDay||
    origin.tradingDay!==proof.tradingDay||origin.sourceContentHash!==proof.sourceContentHash||
    origin.finalRevision!==String(proof.revision))return fallback;
 // Only an exact current-close observation can retain its own previous-value
 // comparison. A revised official value never patches the ordinary quote.
 if(fallback.rate===null||market.observedAt!==row.closeAt)return {rate:null,verification:'official-close-only',origin};
 if(market.p!==row.price)return {rate:null,verification:'official-close-differs',origin};
 return {rate:fallback.rate,verification:'official-close-agrees',origin};
}
function judge(analysis,selection,ctx){return judgeWithHoldings(analysis,selection,()=>holdings(ctx,selection,analysis),Date.now())}
function judgeWithHoldings(analysis,selection,getHeld,now){
 const favorable=[],unfavorable=[],changes=[],m=analysis?.metrics;
 if(!verifiedAnalysis(analysis,selection,now)||![m?.last,m?.ma5,m?.ma20,m?.ma60].every(positive)||!Number.isFinite(m.rsi)||m.rsi<0||m.rsi>100)
  return {label:'판단 불가',favorable,unfavorable:['유효한 최근 일봉 60개와 기준시각 확인 필요 · 핵심 지표 미확인 또는 선택 종목 불일치'],changes:['유효 시계열 수신 후 재분석'],basis:'자료 부족 또는 오래된 관측'};
 const held=getHeld(),benchmark=selection.market==='KR'?'^KS11':'^GSPC',market=typeof Q!=='undefined'?Q[benchmark]:null;
 const benchmarkInput=benchmarkEvidence(benchmark,market,now),marketRate=benchmarkInput.rate;
 const volumeOk=Number.isFinite(m.volumeRatio)&&m.volumeRatio>=1.2,themeRate=recentObservation(selection.observedAt,now)?finite(selection.themeReturn):null;
 if(m.last>m.ma20)favorable.push('종가가 MA20 위');else unfavorable.push('종가가 MA20 아래');
 if(m.ma5>m.ma20)favorable.push('MA5가 MA20 위');else unfavorable.push('단기 추세 약세');
 if(m.rsi>=70)unfavorable.push('RSI 과열');
 if(volumeOk)favorable.push('직전 20봉 평균 대비 거래량 증가');
 if(benchmarkInput.verification==='official-close-differs')unfavorable.push('KRX 공식 마감값과 기존 관측값 불일치 · 시장 방향 판단 보류');
 else if(marketRate===null)unfavorable.push(benchmarkInput.origin?'KRX 공식 마감값 확인 · 같은 기준의 등락률 미확인':'시장 방향 미확인');
 if(themeRate===null)unfavorable.push('테마 적합성 미확인');
 changes.push('MA20 이탈 또는 직전 20봉 저점 이탈 시 재평가','돌파 후 종가 유지와 거래량 증가 확인');
 let label=held.length?'보유 관리':m.rsi>=75||m.last<m.ma20&&m.ma5<m.ma20?'위험 회피':
  m.last>m.ma20&&m.ma20>m.ma60&&m.rsi<70&&volumeOk&&marketRate>0&&themeRate>0?'스윙 기술적 관찰후보':'관찰';
 if(selection.mode==='day')label='판단 불가';
 return {label,favorable,unfavorable:selection.mode==='day'?['분봉·호가·실시간 체결 미수신으로 단타 진입 판단 불가',...unfavorable]:unfavorable,
  changes,basis:'일봉 기술 조건의 규칙 기반 분류 · AI 확률/주문 신호 아님',marketRate,benchmarkInput,holdingCount:held.length};
}
// P3: public-only path evidence; no quote guessing, account persistence or order authority.
function opportunity(selection,analysis,ctx,now=Date.now()){return opportunityWithHoldings(selection,analysis,()=>holdings(ctx,selection,analysis),now)}
function opportunityWithHoldings(selection,analysis,getHeld,now){
 const fallback={track:'unverified',status:'insufficient',label:'전략 판단 보류',basis:'선택 종목 및 원천 관측자료 확인 필요',checks:[],warnings:['검증된 시계열이나 산업·테마 맥락을 확인하지 못했습니다.']};
 if(!selection||!valid(selection.symbol))return fallback;
 const held=getHeld().length>0;
 const track=held?'holding':'candidate_unconfirmed';
 const kind=selection.dataScope,group=selection.industry||selection.theme;
 const scopeLabels={kr_theme_daily:'국내 당일 테마 후보',kr_industry_sample:'국내 산업 구성종목 표본',us_sector_etf:'미국 섹터 ETF 대리지표',us_theme_sample:'미국 일반종목 테마 표본'};
 const correctBenchmark=selection.market==='US'?'SPY':'^KS11';
 const scoped=!!scopeLabels[kind]&&!!group&&selection.benchmark===correctBenchmark;
 const requiresCoverage=kind==='us_theme_sample'||kind==='kr_industry_sample';
 const coverageOk=!requiresCoverage||(Number.isFinite(selection.coveragePct)&&selection.coveragePct>=60);
 const timeOk=recentObservation(selection.observedAt,now);
 const barsOk=verifiedAnalysis(analysis,selection,now);
 const validRates=Number.isFinite(selection.relativeStrength)&&Number.isFinite(selection.stockRelativeStrength);
 const positiveStrength=validRates&&selection.relativeStrength>0&&selection.stockRelativeStrength>0;
 const checks=[];
 if(scoped)checks.push((scopeLabels[kind]||'종목')+' · '+group+' · '+correctBenchmark+' 대비');else checks.push('산업·테마 분류 또는 비교기준 미검증');
 if(requiresCoverage)checks.push('검증 표본 충족률 '+(Number.isFinite(selection.coveragePct)?selection.coveragePct.toFixed(1)+'%':'미확인'));
 if(validRates)checks.push('그룹 상대강도 '+selection.relativeStrength.toFixed(2)+'%p · 종목 상대강도 '+selection.stockRelativeStrength.toFixed(2)+'%p');
 const warnings=[];
 if(!scoped)warnings.push('검증된 산업·테마와 시장 대비 기준지수가 필요합니다.');
 if(!coverageOk)warnings.push('분석 표본이 60% 미만이거나 충족률이 미확인입니다.');
 if(!timeOk)warnings.push('산업·테마 원천 관측일이 없거나 오래됐습니다. 수신 시각을 종가 시각으로 대체하지 않습니다.');
 if(!barsOk)warnings.push('식별자·거래소·최근 60개 일봉의 확인이 필요합니다.');
 if(!validRates)warnings.push('그룹 및 해당 종목의 상대강도를 모두 확인하지 못했습니다.');
 if(kind==='us_sector_etf')warnings.push('섹터 ETF 가격은 실제 산업 구성종목의 수익률이나 자금유입이 아닙니다.');
 if(kind==='kr_theme_daily')warnings.push('국내 당일 테마 점수는 스윙 상대강도나 산업 전체 순위가 아닙니다.');
 if(selection.mode==='day')warnings.push('분봉·호가·체결 자료가 없어 단타 진입/손절 신호를 생성하지 않습니다.');
 if(!held)warnings.push('검증된 보유행이 없거나 계좌가 미조회일 수 있으며 실제 미보유로 단정하지 않습니다.');
 const qualified=scoped&&['us_theme_sample','kr_industry_sample'].includes(kind)&&coverageOk&&timeOk&&barsOk&&positiveStrength&&selection.mode==='swing';
 const status=held?'holding':qualified?'qualified_watch':selection.mode==='day'?'intraday_unverified':'insufficient';
 const label=held?'기존 보유종목 관리':qualified?'스윙 상대강세 관심후보':selection.mode==='day'?'단타 관찰 · 진입 판단 보류':'스윙 검증 보류';
 return {track,status,label,basis:'주도 산업·테마 → 종목 상대강도 → 기술적 일봉 검증의 관찰 경로 · 매수 권유/주문 신호 아님',checks,warnings,origin:identityOf(analysis),contextOrigin:publicOrigin(selection.contextOrigin),
  marketOrigin:marketOrigin(selection.market==='KR'?'^KS11':'^GSPC')};
}
// One synchronous view evaluation, one account snapshot. Never retain account
// rows across a redraw or in the public technical/strategy cache.
function decisionContext(analysis,selection,ctx,now=Date.now()){
 let owned;
 const getHeld=()=>owned??(owned=holdings(ctx,selection,analysis));
 return {judgment:judgeWithHoldings(analysis,selection,getHeld,now),
  owned:getHeld(),path:opportunityWithHoldings(selection,analysis,getHeld,now)};
}
function scenarios(analysis,selection){
 const now=Date.now(),received=analysis?.receivedAt,ttl=root.MYInvestDataFreshnessPolicyV1?.TTL_MS.strategyAnalysis??300000;
 if(!verifiedAnalysis(analysis,selection,now)||selection.mode==='day'||
  !Number.isSafeInteger(received)||received<=0||received>now||now-received>=ttl&&now>=settledUntil(analysis))return [];
 const m=analysis.metrics;
 if(![m?.high20,m?.low20,m?.ma20,m?.last].every(positive))return [];
 return [['돌파 관찰',m.high20,m.low20,'직전 20봉 고점 돌파 뒤 종가 유지·거래량 확인'],
  ['눌림목 관찰',m.ma20,m.low20,'MA20 부근 지지와 단기 추세 회복 확인']]
  .filter(([,entry,stop])=>stop<entry)
  .map(([name,entry,stop,condition])=>({name,entry,stop,target1:entry+(entry-stop),target2:entry+2*(entry-stop),
   condition,invalid:'직전 20봉 저점 이탈 또는 시장·테마 약화 시 무효',
   basis:'진입: 관측 고점/MA20 · 손절: 관측 20봉 저점 · 목표: 손절폭의 1R/2R 조건부 계산, 예측가격 아님'}))
  .filter(row=>Number.isFinite(row.target1)&&Number.isFinite(row.target2));
}

const el=(tag,value,cls)=>{const e=document.createElement(tag);if(value!=null)e.textContent=value;if(cls)e.className=cls;return e};
function preferredThemeMarket(now=Date.now()){const h=Number(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Seoul',hour:'2-digit',hourCycle:'h23'}).format(now));return h>=7&&h<21?'KR':'US'}
function krThemeStoreScope(ctx,at=Date.now()){
 if(ctx.development?.()!==true||ctx.authenticated?.()!==true||ctx.publicConnected?.()!==true||
    typeof sessionLeftMs==='function'&&sessionLeftMs()<=0)return null;
 return root.MYInvestDataFreshnessPolicyV1?.observationScope?.('KR',at)??null;
}
function selector({ctx,onSelect,searchId='workflowStockSearch'}){const element=el('section',null,'workflow-selector'),tabs=el('div',null,'sva-tabs'),body=el('div'),input=el('input'),results=el('div',null,'dense-search-results');let tab='search',alive=true,seq=0,themeMarket=null,restored=null,searchTimer=null;const loading=new Set(),tried=new Set();input.id=searchId;input.placeholder='종목명·회사명·코드·티커';input.setAttribute('aria-label','국내 6자리 코드 또는 미국 티커');input.maxLength=100;
 // 고른 종목은 칸에 이름으로 보이되, 조회는 함께 기억한 종목코드로 한다. 글자를 고치면 기억을 버리고 다시 검색한다.
 let shown=null;
 function nameOf(symbol,supplied){
  const row=root.InstrumentNames?.lookup?.(symbol),own=text(supplied).trim();if(row)return row.nameKo||row.nameEn||symbol;
  if(own&&own.toUpperCase()!==symbol)return own;
  const listed=typeof EXT_MASTER!=='undefined'?EXT_MASTER?.byCode?.get(symbol)?.name:null;return text(listed).trim()||symbol;
 }
 function show(symbol,name,instrumentId){
  cancelLookup();input.value=nameOf(symbol,name);input.title=symbol;
  // 이름은 늦게 올 수 있어 원래 받은 이름도 둔다. 비교는 칸에 실제로 들어간 글자로 한다.
  shown={symbol,name:text(name),instrumentId:instrumentId||null,text:input.value};
 }
 const forget=()=>{shown=null;input.title=''};
 const kept=()=>shown!==null&&input.value===shown.text;
 // 이름 목록이 나중에 도착하면 보이는 이름만 바꾼다. 사용자가 고친 글자나 쓰고 있는 칸은 건드리지 않는다.
 const rename=()=>{if(kept()&&document.activeElement!==input)show(shown.symbol,shown.name,shown.instrumentId)};
 const wipe=()=>{if(shown){forget();input.value=''}};
 function pick(stock,options={}){cancelLookup();const s=select(stock.symbol,{...options,...stock,name:stock.name||stock.nameKo||stock.nameEn,mode:current()?.mode||'swing',period:options.period||current()?.period});if(s){show(s.symbol,s.name,s.instrumentId);results.replaceChildren();onSelect(s)}}
 function choices(matches){results.replaceChildren();for(const r of matches){const b=el('button');b.type='button';b.append(root.InstrumentNames?.lookup(r.symbol)?root.InstrumentNames.node(r.symbol,r.name):document.createTextNode(r.name+' ('+r.symbol+')'));b.append(el('small',' · '+(r.market||'US')+' / '+(r.exchange||'거래소 미확인')+(r.type==='ETF'?' / ETF':'')));b.onclick=()=>pick(r,{source:'search'});results.append(b)}}
 function cancelLookup(){++seq;if(searchTimer!==null){root.clearTimeout(searchTimer);searchTimer=null}}
 function lookupCurrent(version,value,generation){synchronizeAuth();return alive&&tab==='search'&&version===seq&&input.value===value&&generation===epoch}
 async function lookup(version,value,generation){
  try{const found=await search(value);if(!lookupCurrent(version,value,generation))return null;choices(found.slice(0,12));return found}
  catch{if(lookupCurrent(version,value,generation)){results.replaceChildren(el('p','종목 검색 자료를 불러오지 못했습니다. 다시 시도하세요.'))}return null}
 }
 function scheduleLookup(){
  synchronizeAuth();cancelLookup();results.replaceChildren();const value=input.value,version=seq,generation=epoch;
  if(!value.trim()||!alive||tab!=='search')return;
  searchTimer=root.setTimeout(()=>{searchTimer=null;if(lookupCurrent(version,value,generation))void lookup(version,value,generation)},150)
 }
 input.addEventListener('input',()=>{forget();scheduleLookup()});
 // 이름이 들어 있는 칸을 누르면 통째로 골라 두어 바로 새로 쓸 수 있게 한다.
 // 마우스·손가락은 누름이 끝날 때 선택이 풀리므로, 처음 들어온 누름에서 한 번 더 고른다.
 let entered=false;const markAll=()=>{if(kept())input.select?.()};
 input.addEventListener('focus',()=>{entered=true;markAll()});
 const form=el('form',null,'sva-form'),submit=el('button','종목 분석');submit.type='submit';form.append(input,submit);
 // 검색 결과는 다른 곳을 누르면 닫고, 적어 둔 글자는 남긴다. 입력칸을 다시 누르면 같은 글자로 다시 찾는다.
 let outsideClosed='';
 const unwatch=root.MYInvestOutsideCloseV1?.watch({inline:true,inside:[form,results],isOpen:()=>tab==='search'&&(results.children.length>0||searchTimer!==null),
  close:()=>{if(searchTimer!==null){root.clearTimeout(searchTimer);searchTimer=null}outsideClosed=input.value;results.replaceChildren()}});
 // 테마마다 펼치는 종목 목록. 다른 곳(다른 테마 포함)을 누르면 접는다. 다시 그리면 등록도 새로 한다.
 let themeWatches=[];
 const unwatchThemes=()=>{for(const off of themeWatches)off();themeWatches=[]};
 function watchTheme(box){
  const off=root.MYInvestOutsideCloseV1?.watch({inline:true,inside:box,isOpen:()=>box.open===true,close:()=>{box.open=false;
   // 위쪽 목록이 접히며 방금 연 테마가 화면 밖으로 밀리면 다시 보이게 한다.
   for(const x of body.children)if(x!==box&&x.open===true)x.children[0]?.scrollIntoView?.({block:'nearest'})}});
  if(off)themeWatches.push(off);
 }
 input.addEventListener('click',()=>{if(entered){entered=false;markAll()}const again=outsideClosed!==''&&outsideClosed===input.value&&!results.children.length;outsideClosed='';if(again)scheduleLookup()});
 form.onsubmit=async e=>{e.preventDefault();synchronizeAuth();cancelLookup();const raw=input.value,value=raw.trim(),version=seq,generation=epoch;if(!value){results.replaceChildren();return}if(kept()){pick({symbol:shown.symbol,name:shown.name||shown.text,instrumentId:shown.instrumentId},{source:'search'});return}const found=await lookup(version,raw,generation);if(!found||!lookupCurrent(version,raw,generation))return;const owned=holdings(ctx).find(h=>h.code===value.toUpperCase()),exact=found.find(r=>r.symbol===value.toUpperCase())||(owned?{symbol:owned.code,name:owned.name,instrumentId:owned.instrumentId}:null)||found.filter(r=>[r.name,r.nameKo,r.nameEn].some(n=>String(n||'').toLowerCase()===value.toLowerCase())).filter((r,i,list)=>list.length===1)[0];if(exact){pick(exact,{source:'search'});return}if(found.length===1){pick(found[0],{source:'search'});return}if(found.length>1){results.prepend(el('p','회사명이 겹칩니다. 티커·거래소를 확인해 선택하세요.'));return}if(valid(value.toUpperCase())&&!/^[0-9][0-9A-Z]{5}$/.test(value.toUpperCase()))pick({symbol:value.toUpperCase(),name:value.toUpperCase()},{source:'search'});else results.append(el('p','검증된 종목 검색 결과가 없습니다.'))};
 async function loadThemes(market){
  if(loading.has(market)||tried.has(market))return;
  loading.add(market);tried.add(market);
  const groups=[];
  try{
   if(market==='KR'&&typeof THM!=='undefined'&&!THM.length){
    if(ctx.authenticated?.()===false)return;
    const scope=krThemeStoreScope(ctx),epoch=root.DashboardTransport?.readState?.().generation;
    const unchanged=()=>alive&&scope===krThemeStoreScope(ctx)&&epoch===root.DashboardTransport?.readState?.().generation;
    let record=null;
    if(scope)try{record=await root.MYInvestFinalPublicSeriesIdbV1?.readKrDay('theme',scope)}catch{}
    if(!alive||scope&&!unchanged())return;
    if(!THM.length&&root.MYInvestSectorPublicPreviewV1?.krDayFresh?.(record,scope)===true&&record?.rows?.length){
     // The approved ordinary-day store has verified its envelope. Reuse
     // composition only, not inferred observation times or final analysis.
     restored={record,scope,epoch,groups:record.rows.map(t=>({name:t.name,market:'KR',rank:null,strength:null,
      themeReturn:null,themeReceivedAt:record.received,stocks:t.rows.map(r=>({symbol:r.code,name:r.name,market:'KR'}))}))};
     return;
    }
    try{await ctx.sectors()}catch{}
   }
   if(market==='KR'&&typeof THM!=='undefined'&&Array.isArray(THM))for(const [i,t] of THM.entries()){
    if(typeof t?.name!=='string'||!Array.isArray(t.rows))continue;
    groups.push({name:t.name,market:'KR',rank:i+1,strength:t.sc,themeReturn:t.rate,dataScope:'kr_theme_daily',benchmark:'^KS11',
      stocks:t.rows.filter(r=>valid(r.code)).map(r=>({symbol:r.code,name:r.name,market:'KR'}))});
   }
   if(market==='US')try{
    const r=await fetch('data/us-theme-instruments.json',{cache:'no-cache'}),d=await r.json();
    if(r.ok&&d.schemaVersion===1&&Array.isArray(d.themes))for(const t of d.themes){
     if(typeof t?.name!=='string'||!Array.isArray(t.instruments))continue;
     groups.push({name:t.name,market:'US',rank:null,strength:null,themeReturn:null,dataScope:'us_theme_sample',benchmark:'SPY',
       stocks:t.instruments.filter(x=>valid(x.symbol)).map(x=>({symbol:x.symbol,name:x.name,market:'US'}))});
    }
   }catch{}
  }finally{
   loading.delete(market);
   if(alive){
    const seen=new Set(themeGroups.map(g=>g.market+':'+(g.kind||'theme')+':'+g.name));
    for(const group of groups){
     const key=group.market+':'+(group.kind||'theme')+':'+group.name;
     if(seen.has(key))continue;
     seen.add(key);themeGroups.push(group);
    }
    themeGroups=themeGroups.slice(0,80);
    if(tab==='themes')draw();
   }
  }
 }
 function restoredGroups(){
  if(!restored||themeMarket!=='KR')return [];
  if(restored.epoch!==root.DashboardTransport?.readState?.().generation||
     root.MYInvestSectorPublicPreviewV1?.krDayFresh?.(restored.record,krThemeStoreScope(ctx))!==true){
   restored=null;tried.delete('KR');return [];
  }
  return restored.groups;
 }
 function draw(){if(!alive)return;if(tab==='themes'&&themeMarket===null)themeMarket=preferredThemeMarket();const prior=tab==='themes'?restoredGroups():[];if(tab==='themes'&&!prior.length&&!themeGroups.some(g=>g.market===themeMarket)&&!tried.has(themeMarket)&&!loading.has(themeMarket))void loadThemes(themeMarket);unwatchThemes();body.replaceChildren();for(const b of tabs.children)b.setAttribute('aria-pressed',String(b.dataset.tab===tab));if(tab==='search'){body.append(form,results);return}if(tab==='holdings'){const rows=holdings(ctx);if(!rows.length)body.append(el('p','검증된 계좌 자료 미수신 또는 선택 가능 종목 없음 · 미보유를 의미하지 않습니다.'));const grid=el('div',null,'workflow-holding-grid');grid.style.display='grid';grid.style.gridTemplateColumns='repeat(auto-fit,minmax(min(100%, 150px),1fr))';grid.style.gap='6px';for(const h of rows){const b=el('button',(h.name||h.code)+' ('+h.code+') · '+h.accountLabel+' · '+h.quantity+'주 · 평단 '+h.avgPrice+' '+h.currency);b.type='button';b.onclick=()=>pick({symbol:h.code,name:h.name,instrumentId:h.instrumentId},{source:'holding'});b.style.whiteSpace='normal';b.style.overflowWrap='anywhere';grid.append(b)}body.append(grid);return}const markets=el('div',null,'sva-tabs');for(const [m,label] of [['KR','한국 테마'],['US','미국 테마']]){const b=el('button',label);b.type='button';b.setAttribute('aria-pressed',String(themeMarket===m));b.onclick=()=>{themeMarket=m;draw()};markets.append(b)}body.append(markets);const current=themeGroups.filter(g=>g.market===themeMarket);const visible=current.length?current:prior;if(!current.length&&prior.length)body.append(el('p','저장된 테마 구성종목 · 확정 분석 아님'));if(!visible.length){body.append(el('p',(themeMarket==='KR'?'한국':'미국')+' · '+(loading.has(themeMarket)?'테마 구성종목 조회 중…':'검증된 테마 구성종목 미수신')));if(!loading.has(themeMarket)){const retry=el('button','테마 다시 조회');retry.type='button';retry.onclick=()=>{tried.delete(themeMarket);draw()};body.append(retry)}return}for(const group of visible){const box=el('details',null,'dense-details');box.append(el('summary',(group.market==='KR'?'한국':'미국')+(group.kind==='industry'?(group.proxy==='ETF'?' · 산업 ETF':' · 산업'):' · 테마')+' · '+group.name+(group.rank?' · '+group.rank+'위':'')));for(const s of group.stocks){const b=el('button',root.InstrumentNames?.label(s.symbol,s.name)||s.name+' ('+s.symbol+')');b.type='button';b.onclick=()=>pick(s,{source:group.kind==='industry'?'industry':'theme',industry:group.kind==='industry'?group.name:'',theme:group.kind==='industry'?'':group.name,rank:group.rank,strength:group.strength,themeReturn:group.themeReturn,relativeStrength:group.relativeStrength,themeReceivedAt:group.themeReceivedAt,observedAt:group.observedAt,period:group.period,dataScope:group.dataScope,benchmark:group.benchmark,coveragePct:group.coveragePct,stockReturn:s.stockReturn,stockRelativeStrength:s.stockRelativeStrength,contextOrigin:group.contextOrigin});box.append(b)}body.append(box);watchTheme(box)}}
 for(const [value,label] of [['themes','테마 종목'],['holdings','내 보유종목'],['search','직접 검색']]){const b=el('button',label);b.type='button';b.dataset.tab=value;b.onclick=()=>{if(tab!==value){cancelLookup();results.replaceChildren();tab=value;draw()}};tabs.append(b)}element.append(el('h3','공통 종목 선택'),tabs,body);const off=ctx.subscribe?.(()=>{if(tab!=='search')draw()});const update=()=>{if(tab==='themes')draw()};root.addEventListener('myinvest:workflow-themes',update);root.addEventListener('myinvest:instrument-names',rename);root.addEventListener('myinvest:analysis-scope-cleared',wipe);draw();return {element,input,results,show,rename,refresh:draw,destroy(){alive=false;cancelLookup();unwatch?.();unwatchThemes();off?.();root.removeEventListener('myinvest:workflow-themes',update);root.removeEventListener('myinvest:instrument-names',rename);root.removeEventListener('myinvest:analysis-scope-cleared',wipe);element.remove()}}}
// '주도주' 탭은 홈·TOP20과 같은 판정 결과(leader-pick-v1)를 그대로 보여 준다. 아직 받은 결과가 없으면 누를 때만 확인한다.
// Shared "today's candidates" list for the stock and strategy menus. It reads the
// shared theme dataset (themes.day) and the existing IndexedDB day record only:
// no new request, no storage write, not a buy signal.
function candidates({ctx,onSelect}){
 const element=el('details',null,'wf-cands'),style=el('style',CAND_CSS),head=el('div',null,'wf-cand-head'),note=el('p','','wf-cand-note'),list=el('div',null,'wf-cand-list'),buttons=[];
 const pick=root.MYInvestLeaderPickV1,store=pick?.shared;let sort=store?'lead':'rate',key=null,alive=true,checking='',stored=null,asked=false;element.open=true;
 for(const [k,label] of [...(store?[['lead','주도주']]:[]),['rate','상승률'],['val','거래대금'],['theme','테마 강도'],['held','보유 우선']]){const b=el('button',label);b.type='button';b.dataset.sort=k;b.onclick=()=>{sort=k;draw()};buttons.push(b);head.append(b)}
 element.append(style,el('summary','오늘의 후보'),head,note,list);
 function rows(){
  const live=typeof THM!=='undefined'&&Array.isArray(THM)&&THM.length?THM:null;
  const partial=typeof THM_STATUS!=='undefined'&&THM_STATUS?.kind==='partial'&&Array.isArray(THM_STATUS.rows)?THM_STATUS.rows:null;
  const seen=new Map();
  for(const t of live??partial??stored?.rows??[])for(const r of (t.rows||t.top||[])){
   if(!r||!/^[0-9][0-9A-Z]{5}$/.test(String(r.code))||!Number.isFinite(r.rate))continue;
   const prev=seen.get(r.code);if(prev&&prev.themeRate>=t.rate)continue;
   seen.set(r.code,{code:String(r.code),name:r.name||String(r.code),rate:r.rate,val:Number.isFinite(r.val)?r.val:null,theme:t.name,themeRate:t.rate,themeScore:Number.isFinite(t.sc)?t.sc:null});
  }
  return [...seen.values()];
 }
 // 홈·TOP20이 받아 둔 주도주. 없으면 단추를 눌렀을 때만 같은 확인을 한 번 한다(홈과 같은 요청을 함께 쓴다).
 function drawLeaders(){
  const got=['KR','US'].map(m=>store.peek(m)).filter(v=>v?.ok),held=new Set(holdings(ctx).map(h=>String(h.code)));
  const next=JSON.stringify(['lead',checking,...['KR','US'].map(m=>store.peek(m)?.received??null),held.size]);if(next===key)return;key=next;
  for(const b of buttons)b.setAttribute('aria-pressed',String(b.dataset.sort===sort));
  const label=v=>v.market==='US'?'미국':'한국';
  note.textContent=got.length?got.map(v=>label(v)+' '+v.leaders.length+'종목('+pick.basisText(v)+')'+(v.leaders.length?'':' · '+pick.countText(v))).join(' / ')+' · 홈·TOP20과 같은 기준':'홈이나 TOP20에서 받은 주도주가 아직 없어요. 아래 단추를 누르면 같은 기준으로 확인해요.';
  const items=got.flatMap(v=>v.leaders.slice(0,12)).map(r=>{const b=el('button',null,'wf-cand');b.type='button';
   b.onclick=()=>{const s=select(r.code,{name:r.name,market:r.market,source:'candidate',theme:r.themes?.[0]||'',mode:current()?.mode||'swing'});if(s){element.open=false;onSelect(s)}};
   b.append(el('b',(held.has(r.code)?'◆ ':'')+r.rank+'. '+r.name),el('small',r.top?r.top+' 대장주':r.themes?.[0]||(r.market==='US'?'미국':'한국')),el('span',(r.rate>0?'+':'')+r.rate.toFixed(2)+'%',r.rate>=0?'up':'down'),el('small',r.conds[1].text));
   b.title=r.name+' ('+r.code+') · 주도주 '+r.rank+'번째 · 누르면 선택';return b});
  for(const [m,name,ask] of [['KR','한국 확인',()=>store.kr({themes:typeof THM!=='undefined'&&Array.isArray(THM)?THM:[]})],['US','미국 확인',()=>store.us({need:3})]]){
   const v=store.peek(m);if(v?.ok)continue;
   const b=el('button',checking===m?'확인하는 중…':name+(v?.msg?' · '+v.msg:''),'wf-cand-ask');b.type='button';b.disabled=!!checking;
   b.onclick=()=>{if(checking)return;checking=m;drawLeaders();Promise.resolve().then(ask).catch(()=>{}).then(()=>{checking='';if(alive&&sort==='lead')draw()})};items.push(b);
  }
  list.replaceChildren(...items);
 }
 function draw(){
  if(!alive)return;
  if(sort==='lead'){drawLeaders();return}
  if(!asked&&!(typeof THM!=='undefined'&&THM.length)&&ctx?.development?.()===true){
   asked=true;const session=root.MYInvestDataFreshnessPolicyV1?.observationScope?.('KR',Date.now());
   Promise.resolve(session?root.MYInvestFinalPublicSeriesIdbV1?.readKrDay?.('theme',session):null).then(record=>{if(alive&&record&&root.MYInvestSectorPublicPreviewV1?.krDayFresh?.(record,session)===true&&Array.isArray(record.rows)){stored=record;key=null;draw()}}).catch(()=>{});
  }
  const all=rows(),held=new Set(holdings(ctx).map(h=>String(h.code)));
  const at=typeof THM!=='undefined'&&THM.length&&typeof THM_AT!=='undefined'?THM_AT:stored?.received??null;
  const next=JSON.stringify([sort,at,all.length,held.size,store?.peek('KR')?.received??null]);if(next===key)return;key=next;
  const by={rate:(a,b)=>b.rate-a.rate,val:(a,b)=>(b.val??-1)-(a.val??-1),theme:(a,b)=>(b.themeScore??-1)-(a.themeScore??-1)||b.rate-a.rate,held:(a,b)=>(held.has(b.code)-held.has(a.code))||b.rate-a.rate};
  const shown=all.sort(by[sort]).slice(0,24),peak=Math.max(1,...all.map(r=>r.val??0));
  for(const b of buttons)b.setAttribute('aria-pressed',String(b.dataset.sort===sort));
  note.textContent=all.length?'주도 테마 구성종목 '+all.length+'개 중 '+shown.length+'개 · 수신 '+(at?new Date(at).toLocaleTimeString('ko-KR',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit',hour12:false}):'미확인')+' KST · 네이버 · 실시간 아님 · 거래대금 막대는 후보 내 상대 크기 · 매수 신호 아님':(typeof THM_STATUS!=='undefined'&&THM_STATUS?.kind==='partial'?'테마 구성종목 검증 미완료(일부 수신 실패) · 확인되지 않은 후보는 표시하지 않습니다':typeof THM_STATUS!=='undefined'&&THM_STATUS?.kind==='failed'?'테마 자료 수신 실패 · 산업·테마에서 다시 조회':'테마 구성종목 수신 대기 · 산업·테마 또는 홈 조회 후 자동 표시');
  list.replaceChildren(...shown.map(r=>{const b=el('button',null,'wf-cand');b.type='button';
   b.onclick=()=>{const s=select(r.code,{name:r.name,market:'KR',source:'candidate',theme:r.theme,mode:current()?.mode||'swing'});if(s){element.open=false;onSelect(s)}};
   const bar=el('i');bar.style.width=(r.val===null?0:Math.max(4,Math.round(r.val/peak*100)))+'%';
   b.append(el('b',(held.has(r.code)?'◆ ':'')+r.name),el('small',(store?.find('KR',r.code)?.leader?'주도주 · ':'')+r.theme+' '+(r.themeRate>0?'+':'')+r.themeRate.toFixed(2)+'%'),el('span',(r.rate>0?'+':'')+r.rate.toFixed(2)+'%',r.rate>=0?'up':'down'),bar);
   b.title=r.name+' ('+r.code+') · '+r.theme+(held.has(r.code)?' · 보유':'')+' · 클릭하면 선택';return b}));
 }
 const off=ctx?.subscribe?.(()=>draw());root.addEventListener?.('myinvest:theme-preview',draw);
 root.MYInvestDataHub?.need?.('themes.day').then(()=>draw(),()=>{});
 if(current())element.open=false;draw();
 return {element,refresh:draw,destroy(){alive=false;off?.();root.removeEventListener?.('myinvest:theme-preview',draw)}};
}
const CAND_CSS='.wf-cands{margin:6px 0;padding:6px 9px;border:1px solid #344158;border-radius:9px;background:#131d30}.wf-cands>summary{font-weight:700;cursor:pointer;min-height:30px;padding:4px 0}.wf-cand-head{display:flex;flex-wrap:wrap;gap:5px;align-items:center;margin:4px 0}.wf-cand-head button{min-height:30px;padding:3px 10px;font-size:12px;border:1px solid #465775;border-radius:999px;background:#172238;color:#e7eef9}.wf-cand-head button[aria-pressed=true]{border-color:#72b5ff;background:#264365}.wf-cand-ask{min-height:40px;border:1px solid #465775;border-radius:7px;background:#172238;color:#e7eef9;cursor:pointer}.wf-cand-note{color:#b6c5d9;font-size:12px;margin:2px 0 4px}.wf-cand-list{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,330px),1fr));gap:3px 12px}.wf-cand{display:grid;grid-template-columns:minmax(0,1.3fr) minmax(0,1fr) 62px 70px;gap:6px;align-items:center;text-align:left;padding:4px 7px;min-height:32px;border:1px solid #2c3a52;border-radius:6px;background:#131d30;color:#e7eef9;font-size:12px;cursor:pointer}.wf-cand b{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:650}.wf-cand small{color:#b6c5d9;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.wf-cand .up{color:#ff8a8a;text-align:right;font-variant-numeric:tabular-nums}.wf-cand .down{color:#8ab8ff;text-align:right;font-variant-numeric:tabular-nums}.wf-cand i{display:block;height:6px;border-radius:3px;background:#5d86c4}@media(max-width:420px){.wf-cand-list{grid-template-columns:1fr}.wf-cand{min-height:44px}}@media(max-width:650px){.wf-cand-head button{min-height:44px}}';
root.InvestWorkflow=Object.freeze({candidates,select,current,clear,publish,ensure,retained,identityOf,publicOrigin,marketOrigin,compatible,holdingRows,holdings,registerThemes,search,judge,opportunity,decisionContext,scenarios,selector,registerAnalyzer(fn){analyzer=fn}});
})(window);
