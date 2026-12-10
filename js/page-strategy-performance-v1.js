(function(root){
'use strict';
const PAGE=24;
const MAX_RECORDS=10000;
const SOURCE_LABEL=Object.freeze({backtest:'백테스트',paper:'모의 거래',realized:'검증된 실거래'});
const STYLE=Object.freeze({day:'단타',swing:'스윙'});
const MARKET=Object.freeze({KR:'한국',US:'미국'});
const SCOPE=Object.freeze({new:'신규 투자',holding:'보유 대응'});
const STATUS=Object.freeze({closed:'종료',open:'진행 중',unfilled:'미체결',rejected:'검증 제외'});
const PHASE=Object.freeze({
 unavailable:'검증된 전략 기록이 아직 연결되지 않았습니다.',
 loading:'검증 자료를 준비하고 있습니다. 이전 수치는 표시하지 않습니다.',
 error:'검증 자료를 확인하지 못했습니다. 이전 수치는 표시하지 않습니다.',
 stale:'기록의 표시 유효기간이 지났습니다. 이전 수치는 표시하지 않습니다.',
 auth:'로그인 상태를 확인할 수 없습니다.',
 suspended:'화면이 숨겨져 이전 검증 기록을 지웠습니다.'
});
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const format=new Intl.NumberFormat('ko-KR',{style:'percent',minimumFractionDigits:2,maximumFractionDigits:2});
const counts=new Intl.NumberFormat('ko-KR');
const stampFormat=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',timeZoneName:'short'});
const tradingDayFormat=Object.freeze(Object.fromEntries(Object.entries({KR:'Asia/Seoul',US:'America/New_York'})
 .map(([market,timeZone])=>[market,new Intl.DateTimeFormat('en-CA',{timeZone,year:'numeric',month:'2-digit',day:'2-digit'})])));
function tradingDayAt(at,market){
 const parts=Object.fromEntries(tradingDayFormat[market].formatToParts(at).map(p=>[p.type,p.value]));
 return parts.year+'-'+parts.month+'-'+parts.day;
}
const fmt=n=>Number.isFinite(n)?format.format(n):'—';
const ratio=n=>Number.isFinite(n)?n.toFixed(2)+':1':'—';
const count=n=>Number.isSafeInteger(n)&&n>=0?counts.format(n):'—';
const stamp=s=>{
 if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(s))return null;
 const t=Date.parse(s);
 if(!Number.isFinite(t)||new Date(t).toISOString()!==s.replace(/(\d{2})Z$/,(m,v)=>s.includes('.')?m:v+'.000Z'))return null;
 return t;
};
const day=s=>{
 if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;
 return stamp(s+'T00:00:00Z')!==null;
};
function snapshot(value,now){
 if(value==null)return {phase:'unavailable'};
 if(typeof value!=='object'||Array.isArray(value)||value.schemaVersion!==1||!['ready','loading','unavailable','error'].includes(value.status))return {phase:'error'};
 if(value.status!=='ready')return {phase:value.status};
 const asOf=stamp(value.asOf),expires=stamp(value.expiresAt);
 if(typeof value.source!=='string'||!own(SOURCE_LABEL,value.source)||asOf===null||expires===null||asOf>now||expires<=asOf||
    !Array.isArray(value.records)||value.records.length>MAX_RECORDS)return {phase:'error'};
 if(expires<=now)return {phase:'stale'};
 if(value.reviewPolicy===undefined&&(root.StrategyPerformanceV1?.reviewTagged(value.records)||own(value,'resultRevision')))return {phase:'error'};
 if(value.reviewPolicy!==undefined&&(!root.StrategyPerformanceV1?.validReviewPolicy(value.reviewPolicy)||value.source!=='backtest'||
    typeof value.resultRevision!=='string'||!/^[a-f0-9]{64}$/.test(value.resultRevision)))return {phase:'error'};
 return {phase:'ready',source:value.source,asOf,expires,records:value.records,
  ...(value.reviewPolicy===undefined?{}:{reviewPolicy:{...value.reviewPolicy},resultRevision:value.resultRevision})};
}
function element(tag,text,cls){
 const n=root.document.createElement(tag);
 if(text!=null)n.textContent=text;
 if(cls)n.className=cls;
 return n;
}
function pair(dl,label,value){
 const wrap=element('div');wrap.append(element('dt',label),element('dd',value));dl.append(wrap);
}
function metricPairs(dl,x){
 pair(dl,'종료 / 전체 기록',count(x.closed)+' / '+count(x.total));
 pair(dl,'승률',fmt(x.winRate));
 pair(dl,'평균 순수익률',fmt(x.avgNetReturn));
 pair(dl,'평균 이익 : 평균 손실',ratio(x.profitLossRatio));
 pair(dl,'동일 자본 기준 누적 실현수익률',fmt(x.realizedCapitalReturn));
 pair(dl,'실현 기준 최대낙폭',fmt(x.realizedMaxDrawdown));
}
// Display only the existing filtered, normalized records. These are counts, not a new backtest.
function outcomePanel(x){
 const host=section('기록 결과와 표본 구성');
 host.dataset.module='strategy-outcomes-v1';
 const closed=x.rows.filter(r=>r.status==='closed');
 const groups=[['종료',x.closed,'closed'],['진행 중',x.rows.filter(r=>r.status==='open').length,'open'],
  ['미체결',x.rows.filter(r=>r.status==='unfilled').length,'unfilled'],['검증 제외',x.rows.filter(r=>r.status==='rejected').length,'rejected']];
 function draw(label,values,total){
  host.append(element('h3',label));
  for(const [title,n,kind] of values){
   const line=element('div',null,'spv1-outcome-row');
   line.append(element('span',title),element('strong',count(n)+'건 · '+(total>0?fmt(n/total):'—')));
   const track=element('div',null,'spv1-outcome-track'),fill=element('span',null,'spv1-outcome-fill '+kind);
   track.setAttribute('aria-hidden','true');fill.setAttribute('style','width:'+(total>0?n/total*100:0)+'%');track.append(fill);
   host.append(line,track);
  }
 }
 draw('전체 검증 기록의 상태',groups,x.total);
 if(x.closed>0&&x.assessment!=='insufficient-or-incomparable'){
  const wins=x.wins,losses=closed.filter(r=>r.netReturn<0).length,flat=closed.length-wins-losses;
  draw('종료 거래의 순수익률 부호',[['이익',wins,'win'],['손실',losses,'loss'],['보합',flat,'flat']],closed.length);
 }else host.append(element('p',x.closed?'표본 부족 또는 비교 조건 불일치 · 종료 거래 성과 분포는 표시하지 않습니다.':'종료 거래 없음 · 성과 분포 미산출','spv1-muted'));
 host.append(element('p','상태 비율은 전체 검증 기록을 분모로, 종료 성과 분포는 종료 거래만 분모로 사용합니다. 실계좌 수익률·벤치마크 초과수익·장중 위험은 이 기록만으로 산출할 수 없습니다.','spv1-muted'));
 return host;
}
function section(title,tag='section',open=false){
 const out=element(tag,null,'spv1-panel');
 const heading=element(tag==='details'?'summary':'h2',title);
 out.append(heading);if(tag==='details')out.open=open;
 return out;
}
function control(parent,label,key,type){
 const wrap=element('label');const n=element(type==='select'?'select':'input');
 if(type!=='select')n.type=type;n.name=key;
 wrap.append(element('span',label),n);parent.append(wrap);return n;
}
function options(select,entries){
 const prior=select.value;select.replaceChildren();
 for(const [value,text] of entries){const o=element('option',text);o.value=value;select.append(o)}
 select.value=entries.some(([value])=>prior===value)?prior:entries[0][0];
}
function list(parent,values,draw){
 const ul=element('ul',null,'spv1-rows');
 for(const value of values){
  const card=element('li',null,'spv1-row');draw(card,value);ul.append(card);
 }
 parent.append(ul);
}
function pager(host,at,total,update){
 if(total<=PAGE)return;
 const wrap=element('div',null,'spv1-paging');
 const previous=element('button','이전'),next=element('button','다음');
 previous.type=next.type='button';
 previous.disabled=at===0;next.disabled=(at+1)*PAGE>=total;
 wrap.append(previous,element('span',count(at+1)+' / '+count(Math.ceil(total/PAGE))+'페이지'),next);
 for(const [button,offset] of [[previous,-1],[next,1]])button.addEventListener('click',()=>{
  if(!button.disabled)update(at+offset);
 });
 host.append(wrap);
}
function create(){
 let view=null,ctx=null,filters=null,inputs=null,status=null,body=null,state=null,timer=null,page=0,phase='unmounted';
 const groupPages=new Map();
 const expanded=new Map([['byStyle',true],['history',true]]);
 let provider=null,unsubscribe=null,reading=false,nextLegacyId=0,dormant=false;
 const legacyIds=new WeakMap();
 const active=()=>!!view&&ctx?.authenticated?.()===true;
 function hide(){if(view){dormant=true;bind(null);clear('suspended')}}
 function wake(){if(view&&dormant&&root.document.hidden!==true){dormant=false;loadLocal()}}
 function visibility(){if(root.document.hidden===true)hide();else wake()}
 function sessionChanged(event){
  if(!view||![null,'invest_session_token','myinvest_v2_dev:invest_session_token'].includes(event.key))return;
  const previous=provider;bind(null);clear('auth');
  try{previous?.clear?.()}catch{}
 }
 function lifecycle(add){
  const method=add?'addEventListener':'removeEventListener';
  root[method]?.('pagehide',hide);
  root[method]?.('pageshow',wake);
  root[method]?.('storage',sessionChanged);
  root.document[method]?.('visibilitychange',visibility);
 }
 function bind(next){
  if(provider===next)return;
  try{unsubscribe?.()}catch{}unsubscribe=null;provider=next;
  if(typeof next?.subscribe==='function'){
   const stop=next.subscribe(()=>{if(view&&!reading&&provider===next)render()});
   if(typeof stop==='function')unsubscribe=stop;
  }
 }
 function usable(){
  const before=state;
  if(!syncSource())return false;
  if(before!==state){paint();return false}
  return true;
 }
 function clearTimer(){if(timer!==null)root.clearTimeout(timer);timer=null}
 function clear(message){
  phase=message;state=null;clearTimer();filters.disabled=true;options(inputs.industry,[['','전체']]);
  body.replaceChildren();status.textContent=PHASE[message];
 }
 function filterResult(timing){
  if(!state)return;
  const q={};
  for(const [key,n] of Object.entries(inputs))if(n.value)q[key]=n.value;
  if((q.from&&!day(q.from))||(q.to&&!day(q.to))||(q.from&&q.to&&q.from>q.to)){
   phase='filter';status.textContent='시작일이 종료일보다 늦지 않도록 날짜를 확인하세요.';body.replaceChildren();return;
  }
  const x=root.StrategyPerformanceV1.summarize(state.records,q,state.reviewPolicy);phase='ready';
  timing?.mark('analysisCompleteMs');
  const rejected=state.rejected+x.rejected;
  status.textContent=SOURCE_LABEL[state.source]+' · 확인 기준 '+stampFormat.format(state.asOf)+
   (state.reviewPolicy?' · OHLCV 모의체결 (실체결 미검증)':'')+
   (Number.isSafeInteger(rejected)&&rejected>0?' · 형식·검증 조건에 맞지 않은 기록 '+count(rejected)+'건 제외':'');
  body.replaceChildren();
  if(!x.total){body.append(element('p','선택한 조건에 맞는 검증 기록이 없습니다.','spv1-panel'));return 'unavailable'}
  const overview=section('선택 범위 성과');
  const metrics=element('dl',null,'spv1-metrics');metricPairs(metrics,x);
  overview.append(metrics,
   element('p','승률과 평균 순수익률은 종료 거래 기준입니다. 평균 순수익률은 거래비용 차감 후 거래별 평균이며 계좌 누적수익률이 아닙니다.','spv1-muted'),
   element('p',x.realizedMaxDrawdown==null?'누적 실현수익률과 최대낙폭은 비교 가능한 동일 자본 기준 자료가 있는 경우에만 표시합니다.':'최대낙폭은 실현 손익만 사용하며 미실현 손실과 장중 낙폭을 포함하지 않습니다.','spv1-muted'));
  if(x.assessment==='insufficient-or-incomparable')overview.append(element('p','표본 부족 또는 비교 조건 불일치로 집계 성과를 표시하지 않습니다.','spv1-muted'));
  if(!x.closed)overview.append(element('p','종료된 거래가 없어 성과 수치를 산출할 수 없습니다.','spv1-muted'));
  body.append(overview,outcomePanel(x));
  for(const [key,title,dict] of [['byStyle','단타·스윙 비교',STYLE],['byStrategy','전략별 성과',null],['byMarket','시장별 성과',MARKET],['byIndustry','산업별 성과',null],['byRegime','시장 국면별 성과',{'risk-on':'강세',neutral:'중립','risk-off':'약세',unknown:'미분류'}],['byTheme','테마별 성과',null],['byRole','대장주·후발주 성과',{leader:'대장주',follower:'후발주',unknown:'미분류'}]]){
   if(!x[key]?.length)continue;
   const host=section(title,'details',expanded.get(key)===true);
   host.addEventListener('toggle',()=>{if(view&&body.contains(host))expanded.set(key,host.open)});
   const render=()=>{
    const g=x[key],at=Math.min(groupPages.get(key)||0,Math.max(0,Math.ceil(g.length/PAGE)-1));
    while(host.children.length>1)host.lastElementChild.remove();
    list(host,g.slice(at*PAGE,(at+1)*PAGE),(card,row)=>{
     const heading=element('strong',dict&&own(dict,row.key)?dict[row.key]:row.key);
     const dl=element('dl');metricPairs(dl,row);card.append(heading,dl);
    });
    pager(host,at,g.length,next=>{if(!usable())return;groupPages.set(key,next);render();host.querySelector('summary')?.focus()});
   };
   render();body.append(host);
  }
  const failure=section('실패 원인과 확인할 점');
  if(x.failures?.length){
   const render=()=>{
    const at=Math.min(groupPages.get('failure')||0,Math.max(0,Math.ceil(x.failures.length/PAGE)-1));
    while(failure.children.length>1)failure.lastElementChild.remove();
    list(failure,x.failures.slice(at*PAGE,(at+1)*PAGE),(card,f)=>card.append(element('strong',f.key),element('p',count(f.count)+'건')));
    pager(failure,at,x.failures.length,next=>{if(!usable())return;groupPages.set('failure',next);render();failure.querySelector('h2')?.focus()});
    failure.append(element('p','빈도가 높은 원인부터 체결 조건, 비용 가정, 데이터 시점을 확인하세요. 기록된 원인은 인과관계를 입증하지 않습니다.','spv1-muted'));
   };
   failure.querySelector('h2').tabIndex=-1;
   render();
  }else failure.append(element('p','이 범위에 기록된 실패 사유가 없습니다. 실패가 없었다는 뜻은 아닙니다.','spv1-muted'));
  body.append(failure);
  const history=section('날짜별 전략 기록','details',expanded.get('history')===true);
  history.addEventListener('toggle',()=>{if(view&&body.contains(history))expanded.set('history',history.open)});
  const rows=[...x.rows].sort((a,b)=>b.tradeDate.localeCompare(a.tradeDate,'en')||String(a.id).localeCompare(String(b.id),'en'));
  const renderHistory=()=>{
   page=Math.min(page,Math.max(0,Math.ceil(rows.length/PAGE)-1));
   while(history.children.length>1)history.lastElementChild.remove();
   list(history,rows.slice(page*PAGE,(page+1)*PAGE),(card,row)=>{
    card.append(element('strong',row.tradeDate+' · '+row.symbol),element('p',row.strategy+' · '+row.industry,'spv1-muted'));
    const dl=element('dl');
    pair(dl,'투자 구분',SCOPE[row.scope]);
    pair(dl,'스타일',STYLE[row.style]);
    pair(dl,'시장',MARKET[row.market]);
    pair(dl,'결과',STATUS[row.status]);
    pair(dl,'순수익률',row.status==='closed'?fmt(row.netReturn):'—');
    if(row.failureReason)pair(dl,'실패 사유',row.failureReason);
    card.append(dl);
   });
   pager(history,page,rows.length,at=>{if(!usable())return;page=at;renderHistory();history.querySelector('summary')?.focus()});
  };
  renderHistory();body.append(history);
  return rejected>0||x.assessment==='insufficient-or-incomparable'?'partial':'ready';
 }
 function paint(timing){try{return filterResult(timing)}catch{clear('error');return 'failed'}}
 function render(){if(syncSource())paint()}
 function arm(){
  clearTimer();
  if(!state)return;
  timer=root.setTimeout(()=>{
   timer=null;if(!state||!view)return;
   if(state.expires<=Date.now()){clear('stale');return;}
   render();if(state)arm();
  },Math.max(1,Math.min(2147483647,state.expires-Date.now())));
 }
 function syncSource(force=false,timing){
  if(!view||reading)return false;
  if(dormant||root.document.hidden===true){hide();return false}
  if(!active()){bind(null);clear('auth');return false}
  if(!force&&state&&state.expires<=Date.now()){clear('stale');return false}
  reading=true;
  try{
   const source=root.MYInvestStrategyPerformanceSourceV1??null,changed=provider!==source;
   bind(source);
   const raw=source?.getSnapshot?.(),next=snapshot(raw,Date.now());
   if(next.phase!=='ready'){clear(next.phase);return false;}
   timing?.mark('savedSnapshotMs');
   if(typeof root.StrategyPerformanceV1?.summarize!=='function'||typeof root.StrategyPerformanceV1?.normalize!=='function'){clear('error');return false;}
   // Publisher revisions bind exact results and policy; plain legacy providers
   // supply immutable snapshot objects. Neither may reuse invalidated data.
   if(!next.reviewPolicy&&!legacyIds.has(raw))legacyIds.set(raw,++nextLegacyId);
   if(!force&&!changed&&state&&state.source===next.source&&state.asOf===next.asOf&&state.expires===next.expires&&
      (next.reviewPolicy?state.resultRevision===next.resultRevision:!state.reviewPolicy&&state.legacyId===legacyIds.get(raw)))return true;
   const safe=root.StrategyPerformanceV1.normalize(next.records);
   const cutoff={KR:tradingDayAt(next.asOf,'KR'),US:tradingDayAt(next.asOf,'US')};
   const records=safe.rows.filter(row=>row.tradeDate<=cutoff[row.market]&&[row.signalAt,row.entryAt,row.exitAt].every(t=>{if(t===null)return true;const at=stamp(t);return at!==null&&at<=next.asOf}))
    .map(row=>({...row,capitalBasisVerified:row.capitalBasisId!==null}));
   if(next.reviewPolicy&&(records.length!==next.records.length||records.some(r=>!r.comparisonKey||r.scope!=='new'||!['closed','unfilled'].includes(r.status)))){clear('error');return false;}
   const industry=[...new Set(records.map(r=>r.industry))].sort((a,b)=>a.localeCompare(b,'ko'));
   options(inputs.industry,[['','전체'],...industry.map(x=>[x,x])]);
   state={...next,records,rejected:next.records.length-records.length,
     ...(next.reviewPolicy?{}:{legacyId:legacyIds.get(raw)})};filters.disabled=false;arm();return true;
  }catch{clear('error');return false;}
  finally{reading=false}
 }
 function loadLocal(force=true){
  const timing=root.MYInvestWebPerformance?.reportStart?.('performance','local-snapshot');
  let result='unavailable';
  try{
   if(dormant||root.document.hidden===true)result='cancelled';
   if(syncSource(force,timing)){
    result=paint(timing)??'unavailable';
    if(result==='ready'||result==='partial')timing?.mark('firstDisplayMs');
   }else if(phase==='error')result='failed';
   timing?.mark('finalDomMs');
  }finally{timing?.end(result);}
  return result;
 }
 return {
  mount(container,context){
   ctx=context;phase='mounted';view=element('section',null,'spv1');view.dataset.strategyPerformance='v1';
   const back=element('a','투자 전략으로 돌아가기');back.href='#/strategy';
   const intro=section('과거 투자전략 성과');
   intro.append(element('p','신규 투자와 보유 대응은 분리합니다. 이 화면의 과거 기록은 현재 매매 신호나 주문이 아닙니다.','spv1-muted'));
   status=element('p','검증 자료를 준비하고 있습니다.');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
   filters=element('fieldset',null,'spv1-filters');filters.disabled=true;
   filters.append(element('legend','기간과 분석 범위'));
   inputs={from:control(filters,'시작일 (거래일)','from','date'),to:control(filters,'종료일 (거래일)','to','date'),
    scope:control(filters,'전략 구분','scope','select'),style:control(filters,'투자 방식','style','select'),
    market:control(filters,'시장','market','select'),industry:control(filters,'산업','industry','select')};
   options(inputs.scope,Object.entries(SCOPE));
   options(inputs.style,[['','전체'],...Object.entries(STYLE)]);
   options(inputs.market,[['','전체'],...Object.entries(MARKET)]);
   options(inputs.industry,[['','전체']]);
   for(const n of Object.values(inputs))n.addEventListener('change',()=>{page=0;groupPages.clear();render()});
   intro.append(filters,status);
   body=element('div',null,'spv1');view.append(back,intro,body);container.replaceChildren(view);lifecycle(true);
  },
  refresh(_context,force){const result=loadLocal(force!==false);return {dataState:result==='partial'?'degraded':phase==='ready'&&result!=='unavailable'?'ready':'unavailable'}},resume:loadLocal,
  unmount(){
   lifecycle(false);clearTimer();bind(null);dormant=false;view?.remove();view=ctx=filters=inputs=status=body=state=null;
   page=0;groupPages.clear();expanded.clear();expanded.set('byStyle',true);expanded.set('history',true);phase='unmounted';
  },
  getStatus:()=>({status:phase})
 };
}
const api=Object.freeze({create,snapshot});
if(typeof module==='object'&&module.exports)module.exports=api;
else root.DashboardPages.register('performance',create);
})(globalThis);
