(function(root){
'use strict';
// Sector / theme V2. Read-only: reuses the existing verified Naver theme feed.
// No fabricated US rankings, multi-day returns, order routes or account writes.
const KEY='myinvest_sector_watch_v2';
const UI_KEY='myinvest_sectors_display_v3';
const make=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n};
const button=(text,fn)=>{const b=make('button',text);b.type='button';b.addEventListener('click',fn);return b};
const tableScroll=table=>{const box=make('div',undefined,'stv2-table-scroll');box.setAttribute('tabindex','0');box.setAttribute('role','region');box.setAttribute('aria-label','데이터 표 가로 스크롤');box.append(table);return box};
const valid=s=>/^(?:[0-9][0-9A-Z]{5}|[A-Z][A-Z0-9.=-]{0,14})$/.test(s);
const saved=()=>{try{const a=JSON.parse(localStorage.getItem(KEY));return Array.isArray(a)?a.filter(x=>typeof x==='string'&&valid(x)).slice(0,100):[]}catch{return []}};
const safeNumber=v=>typeof v==='number'&&Number.isFinite(v)?v:null;
const pct=v=>safeNumber(v)===null?'—':(v>=0?'+':'')+v.toFixed(2)+'%';


// Separate from theme/industry samples. This is a consumer of policy-verified
// in-memory snapshots, not an external rank fetcher, provider allowlist or writer.
const SECTOR_MOVERS=(()=>{
 const sourceNames={NH:'NH PLUG',NAVER:'Npay 증권',DAUM:'다음 금융',YAHOO:'Yahoo Finance',KRX:'한국거래소(KRX)'};
 const venues={KR:['KOSPI','KOSDAQ'],US:['NYSE','NASDAQ','NYSE_AMERICAN']};
 const labels={combined:'종합순위',change:'상승률',turnover:'거래대금',relativeVolume:'거래량 급증'};
 const types={all:'전체',stock:'일반주식',etf:'ETF',leveraged:'레버리지',inverse:'인버스',unknown:'유형 미확인'};
 const states={regular:'정규장',afterhours:'시간외',preopen:'개장 전',closed:'폐장',holiday:'휴장'};
 const dates=Object.fromEntries([['KR','Asia/Seoul'],['US','America/New_York']].map(([m,timeZone])=>
  [m,new Intl.DateTimeFormat('en-CA',{timeZone,year:'numeric',month:'2-digit',day:'2-digit'})]));
 const formatters=Object.fromEntries([['KR','Asia/Seoul'],['US','America/New_York']].map(([m,timeZone])=>
  [m,new Intl.DateTimeFormat('ko-KR',{timeZone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'})]));
 const positive=x=>typeof x==='number'&&Number.isFinite(x)&&x>0;
 const nonnegative=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0;
 const stamp=x=>Number.isSafeInteger(x)&&x>0&&x<8640000000000000;
 const code=(m,s)=>typeof s==='string'&&(m==='KR'?/^[0-9][0-9A-Z]{5}$/.test(s):/^[A-Z][A-Z0-9]{0,9}(?:[.-][A-Z0-9]{1,5})?$/.test(s));
 const localDay=(market,at)=>{const p=dates[market].formatToParts(at),get=t=>p.find(x=>x.type===t)?.value;return get('year')+'-'+get('month')+'-'+get('day')};
 const text=(s,n=96)=>typeof s==='string'?s.trim().slice(0,n):'';
 const date=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s);
 const money=new Intl.NumberFormat('ko-KR',{maximumFractionDigits:4});
 const num=v=>v===null?'—':money.format(v);
 function validated(input,market,now=Date.now()){
  const p=input?.proof,s=input?.snapshot,allowed=Object.hasOwn(venues,market)?venues[market]:null,c=s?.coverage;
  if(!allowed||p?.displayAuthorized!==true||p.market!==market||!Object.hasOwn(states,p.state)||
   !stamp(now)||!stamp(p.displayUntil)||now>=p.displayUntil||!s||s.market!==market||
   !Object.hasOwn(sourceNames,s.source)||!stamp(s.observedAt)||!stamp(s.receivedAt)||
   s.observedAt>s.receivedAt||s.receivedAt>now||!date(s.tradingDay)||localDay(market,s.observedAt)!==s.tradingDay||
   !c||!Array.isArray(c.venues)||!c.venues.length||c.venues.some(v=>!allowed.includes(v))||
   new Set(c.venues).size!==c.venues.length||!['census','ranked-prefix','partial'].includes(c.kind)||
   !Array.isArray(s.rows)||s.rows.length>30000)return null;
  const final=s.final===true;
  if(final?s.session!=='regular'||!date(p.latestCompletedDay)||s.tradingDay!==p.latestCompletedDay:
    !['regular','afterhours'].includes(s.session)||s.session!==p.state||s.tradingDay!==p.activeTradingDay)return null;
  if(s.saved===true&&!final)return null;
  if(s.source==='KRX'&&(market!=='KR'||!final||c.kind!=='ranked-prefix'||c.productScope!=='krx-equities-ex-etf-etn'||
   c.venues.length!==allowed.length||!allowed.every(v=>c.venues.includes(v))||
   !Number.isSafeInteger(c.inputCount)||c.inputCount!==c.inputByVenue?.KOSPI+c.inputByVenue?.KOSDAQ||
   !allowed.every(v=>Number.isSafeInteger(c.inputByVenue?.[v])&&c.inputByVenue[v]>0&&c.inputByVenue[v]<=6000&&
    s.rows.filter(r=>r?.venue===v).length<=c.inputByVenue[v])||
   !s.rows.length||s.rows.length>40||s.rows.some(r=>r?.type!=='stock')))return null;
  return {s,p,c,allowed,final,until:p.displayUntil};
 }
 function prepare(input,market,now=Date.now()){
  const v=validated(input,market,now);
  if(!v)return null;
  const {s,p,c,allowed,final,until}=v,currency=market==='KR'?'KRW':'USD';
  const rvolBasis=final?'closed-vs-20d':'same-slot-vs-20d';
  const rows=[],seen=new Set(),conflicts=new Set();
  for(const x of s.rows){
   if(!x||x.identityVerified!==true||!code(market,x.symbol)||!c.venues.includes(x.venue)||x.currency!==currency)continue;
   if(seen.has(x.symbol)){conflicts.add(x.symbol);continue}
   const name=text(x.name);
   if(!name)continue;
   seen.add(x.symbol);
   const type=Object.hasOwn(types,x.type)&&x.type!=='all'?x.type:'unknown';
   rows.push({symbol:x.symbol,venue:x.venue,name,currency,type,price:positive(x.price)?x.price:null,
    change:safeNumber(x.change),volume:nonnegative(x.volume)?x.volume:null,
    observedAt:stamp(x.observedAt)&&x.observedAt<=s.observedAt&&localDay(market,x.observedAt)===s.tradingDay?x.observedAt:null,
    turnover:nonnegative(x.turnover)?x.turnover:null,
    relativeVolume:s.rvolBasis===rvolBasis&&nonnegative(x.relativeVolume)?x.relativeVolume:null,
    industry:text(x.industry),themes:Array.isArray(x.themes)?[...new Set(x.themes.slice(0,5).map(t=>text(t,64)).filter(Boolean))]:[]});
  }
  const selected=rows.filter(r=>!conflicts.has(r.symbol));
  if(s.source==='KRX'&&selected.length!==s.rows.length)return null;
  const coverage=c.kind==='census'&&allowed.every(x=>c.venues.includes(x))&&
   Number.isSafeInteger(c.universeSize)&&c.universeSize>0&&
   c.universeSize===s.rows.length&&selected.length===s.rows.length;
  return {rows:selected,coverage,productScope:s.source==='KRX'?'코스피·코스닥 주권 · ETF·ETN 제외':null,
   sourceCount:s.source==='KRX'?c.inputCount:null,kind:c.kind,venues:[...c.venues],total:s.rows.length,source:sourceNames[s.source],
   observedAt:s.observedAt,receivedAt:s.receivedAt,tradingDay:s.tradingDay,state:states[p.state],session:states[s.session],final,saved:s.saved===true,until,
   rvolBasis:s.rvolBasis===rvolBasis?rvolBasis:null,delayMinutes:nonnegative(s.delayMinutes)?s.delayMinutes:null};
 }
 function scoreMap(rows,metric){
  const sorted=rows.slice().sort((a,b)=>b[metric]-a[metric]),scores=new Map();
  for(let i=0;i<sorted.length;){
   let j=i+1;while(j<sorted.length&&sorted[j][metric]===sorted[i][metric])j++;
   const score=sorted.length===1?1:1-((i+j-1)/2)/(sorted.length-1);
   while(i<j)scores.set(sorted[i++].symbol,score);
  }
  return scores;
 }
 // Each metric is ranked once per verified snapshot; category filters use
 // the same ordered projection without running price or strategy analysis.
 const rankings=new WeakMap();
 function rank(model,metric='combined',filter='all'){
  if(!model||!Object.hasOwn(labels,metric)||!Object.hasOwn(types,filter))return {rows:[],full:false,available:0,eligible:0};
  let cache=rankings.get(model);if(!cache)rankings.set(model,cache=new Map());
  if(!cache.has(metric)){
   const keys=metric==='combined'?['change','turnover','relativeVolume']:[metric];
   const valid=model.rows.filter(r=>keys.every(k=>r[k]!==null));
   const maps=metric==='combined'?keys.map(k=>scoreMap(valid,k)):null;
   const ordered=valid.filter(r=>metric==='change'||metric==='combined'?r.change>0:metric==='relativeVolume'?r.relativeVolume>1:true)
    .map(row=>({row,value:maps?maps.reduce((v,m)=>v+m.get(row.symbol),0)/maps.length:row[metric]}))
    .sort((a,b)=>b.value-a.value||a.row.symbol.localeCompare(b.row.symbol,'en')).map(x=>x.row);
   cache.set(metric,{ordered,eligible:valid.length});
  }
  const {ordered,eligible}=cache.get(metric);
  const candidates=filter==='all'?ordered:ordered.filter(r=>r.type===filter);
  return {rows:candidates.slice(0,20),full:model.coverage&&eligible===model.rows.length&&
   (filter==='all'||model.rows.every(r=>r.type!=='unknown')),available:candidates.length,eligible};
 }
 function preferredMetric(model){
  if(!model)return 'combined';
  return ['combined','change','turnover','relativeVolume'].find(key=>rank(model,key).eligible>0)??'combined';
 }
 const compact=new Intl.NumberFormat('ko-KR',{notation:'compact',maximumFractionDigits:2});
 return Object.freeze({prepare,rank,preferredMetric,labels,types,formatters,num,compact:v=>v===null?'—':compact.format(v)});

})();
root.MYInvestSectorMoversV1=SECTOR_MOVERS;
// The movers panel now lives on the 시장주도 TOP20 menu (js/page-leaders-v1.js).
root.MYInvestMountSectorMovers=(view,...args)=>{const style=document.createElement('style');style.textContent=moversCss+'.stv2-movers .stv2-muted{color:#b6c5d9;font-size:12px}';view.append(style);return mountSectorMovers(view,...args)};

const moversCss=`
.stv2-movers{border:1px solid #465775;border-radius:10px;padding:10px;margin:10px 0;min-width:0}
.stv2-movers>summary{font-weight:700;cursor:pointer;padding:6px 0}
.stv2-movers-controls{display:flex;flex-wrap:wrap;gap:6px 16px;align-items:end}
.stv2-movers-controls label{display:grid;gap:4px;min-width:0}
.stv2-movers :is(select,button,a){min-height:44px}
.stv2-movers :is(select,button){border:1px solid #465775;border-radius:7px;background:#172238;color:#e7eef9;padding:6px 8px;max-width:100%}
.stv2-movers :is(summary,select,button,a):focus-visible{outline:2px solid #9bd8ff;outline-offset:2px}
.stv2-movers-list{padding-inline-start:0;margin:8px 0;list-style:none;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.stv2-movers-row{min-width:0;padding:9px;background:#172238;border:1px solid #465775;border-radius:8px;overflow-wrap:anywhere}
.stv2-movers-row h4{margin:0;font-size:14px}.stv2-movers-row h4 button{width:100%;text-align:left;overflow-wrap:anywhere}.stv2-movers-row p{margin:6px 0}
.stv2-movers-fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:5px;margin:7px 0}
.stv2-movers-fields dt{color:#b6c5d9;font-size:11px}.stv2-movers-fields dd{margin:0;font-variant-numeric:tabular-nums}
.stv2-movers-actions{display:flex;flex-wrap:wrap;gap:5px}.stv2-movers-actions a{display:inline-flex;align-items:center}
.stv2-movers-table{table-layout:fixed;width:100%;border-collapse:collapse;margin:8px 0;text-align:left;font-variant-numeric:tabular-nums}
.stv2-movers-table :is(th,td){border-bottom:1px solid #465775;padding:5px 4px;overflow-wrap:anywhere;vertical-align:top}
.stv2-movers-table th:first-child{width:48%}.stv2-movers-table th:nth-child(2){width:20%}
.stv2-movers-table .stv2-movers-name{text-align:left;width:100%;overflow-wrap:anywhere}
.stv2-movers-table small{display:block;color:#b6c5d9}.stv2-movers-table summary{cursor:pointer;padding:7px 0}
.stv2-movers-table .stv2-movers-fields{grid-template-columns:1fr}
@media(max-width:420px){.stv2-movers-table{font-size:12px}.stv2-movers-table .stv2-movers-name{padding-inline:4px}}

@media(max-width:900px){.stv2-movers-list{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:420px){.stv2-movers-list{grid-template-columns:1fr}.stv2-movers-controls label{flex:1 0 42%}.stv2-movers-actions button{flex:1 0 auto}}
`;
function mountSectorMovers(view,ctx,readMarket,selectionMode,summaryLabel){
 const section=make('details',undefined,'stv2-movers'),controls=make('div',undefined,'stv2-movers-controls'),
  status=make('p',undefined,'stv2-muted stv2-movers-status'),explanation=make('p',undefined,'stv2-muted'),
  output=make('div',undefined,'stv2-movers-output'),links=make('div',undefined,'stv2-movers-actions');
 let active=true,market=readMarket()==='US'?'US':'KR',metric='auto',filter='all',layout='cards',last=null,renderKey=null,expiry=null;
 const format=SECTOR_MOVERS;
 const options=(label,entries,initial,change)=>{
  const wrap=make('label',label),select=make('select');select.setAttribute('aria-label',label);
  for(const [id,name] of Object.entries(entries)){const option=make('option',name);option.value=id;select.append(option)}
  select.value=initial;select.addEventListener('change',()=>{change(select.value);draw()});wrap.append(select);controls.append(wrap);
  return select;
 };
 options('주도종목 시장',{KR:'한국',US:'미국'},market,v=>{market=v;last=null});
 options('주도종목 순위',{auto:'자동 선택',...format.labels},metric,v=>{metric=v});
 options('주도종목 유형',format.types,filter,v=>{filter=v});
 options('주도종목 보기',{cards:'카드형',table:'압축 표형'},layout,v=>{layout=v});
 status.setAttribute('role','status');
 output.setAttribute('aria-label','주도종목 목록');
 section.append(make('summary',summaryLabel||'시장 주도종목 TOP 20'),controls,status,explanation,output,links);
 view.append(section);
 function wipe(){last=null;renderKey=null;output.replaceChildren();if(expiry!==null)clearTimeout(expiry);expiry=null}
 // No fetch or storage in this view. An authorized host may publish an
 // immutable already-validated record (same object until data/proof changes).
 function current(){
  if(!active||document.hidden||ctx.publicConnected?.()!==true)return null;
  if(root.MYINVEST_TRANSPORT_CONFIG?.devSession===true&&root.DevelopmentSession?.getStatus?.()?.state!=='VERIFIED')return null;
  try{return root.MYInvestApprovedMarketMovers?.peek?.(market)??null}catch{return null}
 }
 function anchor(label,url){const a=make('a',label);a.href=url;a.target='_blank';a.rel='noopener noreferrer';return a}
 function external(){
  const nodes=market==='KR'?
   [anchor('Npay 증권 국내 랭킹 ↗','https://stock.naver.com/market/stock/kr/stocklist/trading'),
    anchor('다음 금융 국내 랭킹 ↗','https://finance.daum.net/domestic/ranking')]:
   [anchor('Yahoo Finance 미국 상승률 ↗','https://finance.yahoo.com/markets/stocks/gainers/'),
    anchor('TradingView 미국 거래량 급증 ↗','https://www.tradingview.com/markets/stocks-usa/market-movers-unusual-volume/')];
  links.replaceChildren(...nodes);
 }
 function draw(){
  if(!active||!section.open)return;
  if(expiry!==null)clearTimeout(expiry);expiry=null;
  const input=current(),now=Date.now(),newData=!last||last.input!==input||now>=(last.model?.until??Infinity);
  if(newData)last={input,model:format.prepare(input,market,now),ranked:new Map()};
  const model=last.model,chosen=metric==='auto'?format.preferredMetric(model):metric,
   rankKey=chosen+':'+filter,key=market+':'+rankKey+':'+layout+':'+metric;
  if(model)expiry=setTimeout(draw,Math.min(2147483647,Math.max(1,model.until-now+1)));
  if(!newData&&renderKey===key)return;
  if(renderKey?.split(':')[0]!==market)external();
  renderKey=key;output.replaceChildren();
  if(!model){
   status.textContent='검증된 '+(market==='KR'?'한국':'미국')+' 시장 순위 미확보 · 승인된 수신 경로가 연결되기 전에는 순위를 표시하지 않습니다.';
   explanation.textContent='아래 링크는 별도 원본 화면입니다. 기존 테마 구성종목을 시장 순위로 대체하지 않습니다.';
   return;
  }
  if(!last.ranked.has(rankKey))last.ranked.set(rankKey,format.rank(model,chosen,filter));
  const result=last.ranked.get(rankKey);
  const basis=model.productScope?('확정 주권 범위 TOP 20 · '+model.productScope):result.full?'전체 수록 범위 순위':'수신 표본 내 순위 · 전체 시장 아님';
  const reference=(model.saved?'저장 확정 참고 · ':model.final?'확정 마감 참고 · ':'')+model.session;
  status.textContent=format.labels[chosen]+' · '+basis+' · '+model.venues.join(' / ')+' · '+model.source+' · '+model.state+
   ' · 자료 '+reference+' · '+model.tradingDay+' · 관측 '+format.formatters[market].format(model.observedAt)+
   ' · 수신 '+format.formatters[market].format(model.receivedAt)+(market==='KR'?' KST':' 뉴욕 현지')+' · '+(model.delayMinutes===null?'지연 여부 미확인':model.delayMinutes===0?'원천 지연 0분 표기':model.delayMinutes+'분 지연')+' · '+result.rows.length+'/'+result.available+'개';
  explanation.textContent=(model.productScope?'원천 검증 '+model.sourceCount+'개 · 순위 표시용 압축본 ':'수신 ')+model.total+'개 · 검증 '+model.rows.length+'개 · 해당 지표 확인 '+result.eligible+
   '개. '+(metric==='auto'&&chosen!=='combined'?'종합 지표 부족으로 수신 가능한 '+format.labels[chosen]+' 우선 표시. ':'')+(chosen==='combined'?'등락률·거래대금·상대거래량 백분위 동일 가중, 세 지표가 확인된 상승 종목만 표시. ':
    chosen==='relativeVolume'?'기준 대비 1배 초과 종목만 표시. ':'')+
   (model.rvolBasis==='closed-vs-20d'?'상대거래량: 완결 20거래일 평균 대비.':
    model.rvolBasis==='same-slot-vs-20d'?'상대거래량: 동일 세션·경과시간의 20거래일 평균 대비.':'비교 가능한 상대거래량 미확인.');
  if(!result.rows.length){output.append(make('p','선택 조건에 맞는 검증 자료 없음 · 누락 지표를 추정하지 않습니다.','stv2-muted'));return}
  const isTable=layout==='table',container=make(isTable?'table':'ol',undefined,isTable?'stv2-movers-table':'stv2-movers-list');
  const prominent=chosen==='relativeVolume'?'상대거래량':'거래대금';
  let rows=container;
  if(isTable){
   const top=make('thead'),head=make('tr');rows=make('tbody');
   for(const label of ['순위·종목','등락률',prominent]){const col=make('th',label);col.scope='col';head.append(col)}
   top.append(head);container.append(top,rows);
  }
  for(const [i,r] of result.rows.entries()){
   const fields=make('dl',undefined,'stv2-movers-fields'),actions=make('div',undefined,'stv2-movers-actions');
   const amount=r.turnover===null?'—':format.num(r.turnover)+' '+r.currency;
   const rvol=r.relativeVolume===null?'—':format.num(r.relativeVolume)+'배';
   for(const [label,value] of [['기준 가격',r.price===null?'—':format.num(r.price)+' '+r.currency],['등락률',pct(r.change)],
    ['거래량',r.volume===null?'—':format.num(r.volume)+' 주'],['거래대금',amount],['상대거래량',rvol],
    ['종목 관측',r.observedAt===null?'—':format.formatters[market].format(r.observedAt)],
    ['산업·테마',[r.industry,...r.themes].filter(Boolean).join(' · ')||'미확인']]){
    if(isTable&&(label==='등락률'||label===prominent))continue;
    const cell=make('div');cell.append(make('dt',label),make('dd',value));fields.append(cell);
   }
   const select=(strategy)=>{
    if(current()!==input||Date.now()>=model.until)return draw();
    const opts={name:r.name,source:'search',from:'industry',...selectionMode()};
    if(strategy){if(root.InvestWorkflow?.select?.(r.symbol,opts))root.location.hash='#/strategy'}
    else root.MYInvestStockSelection?.open?.(r.symbol,opts);
   };
   const stock=button((i+1)+'. '+r.name+' ('+r.symbol+')',()=>select(false));stock.className='stv2-movers-name';
   stock.setAttribute('aria-label','AI 종목분석 · '+r.name+' ('+r.symbol+')');
   actions.append(button('투자전략',()=>select(true)));
   const venueType=r.venue+' · '+format.types[r.type];
   if(isTable){
    const row=make('tr',undefined,'stv2-movers-compact-row'),nameCell=make('td'),details=make('details');
    details.append(make('summary','세부·투자전략'),fields,actions);
    nameCell.append(stock,make('small',venueType),details);
    const value=chosen==='relativeVolume'?rvol:(r.turnover===null?'—':format.compact(r.turnover)+' '+r.currency);
    const valueCell=make('td',value);valueCell.title=chosen==='relativeVolume'?rvol:amount;
    row.append(nameCell,make('td',pct(r.change)),valueCell);rows.append(row);
   }else{
    const row=make('li',undefined,'stv2-movers-row'),heading=make('h4');heading.append(stock);
    row.append(heading,make('p',venueType,'stv2-muted'),fields,actions);rows.append(row);
   }
  }
  output.append(container);
 }
 const scopeChanged=()=>{wipe();draw()};
 const show=()=>{if(section.open)scopeChanged()};
 const pageHidden=()=>{wipe();status.textContent='세션 검증 대기';explanation.textContent=''};
 section.addEventListener('toggle',()=>{if(section.open)draw();else{wipe();status.textContent='';explanation.textContent=''}});
 root.addEventListener?.('myinvest:sector-movers-ready',draw);
 root.addEventListener?.('myinvest:development-session',scopeChanged);
 root.addEventListener?.('pagehide',pageHidden);root.addEventListener?.('pageshow',show);
 document.addEventListener?.('visibilitychange',scopeChanged);
 return {draw,dispose(){active=false;wipe();root.removeEventListener?.('myinvest:sector-movers-ready',draw);
  root.removeEventListener?.('myinvest:development-session',scopeChanged);root.removeEventListener?.('pagehide',pageHidden);root.removeEventListener?.('pageshow',show);
  document.removeEventListener?.('visibilitychange',scopeChanged)}};
}

// ETF sector proxies are not complete US industry/theme constituent rankings.
const US_SECTORS=[['XLK','정보기술'],['XLF','금융'],['XLE','에너지'],['XLV','헬스케어'],['XLI','산업재'],['XLY','경기소비재'],['XLP','필수소비재'],['XLC','커뮤니케이션'],['XLU','유틸리티'],['XLB','소재'],['XLRE','부동산']];
const defaultMarketAt=(date=new Date())=>{const hour=Number(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Seoul',hour:'2-digit',hourCycle:'h23'}).format(date));return hour>=7&&hour<21?'KR':'US'};
const PERIODS={'1d':1,'5d':5,'20d':20,'60d':60};
const SERIES_CACHE=new Map(),EVIDENCE_VERSIONS=new WeakMap();
const ordinaryBasis=['raw','split-adjusted','total-return-adjusted'];
const historyTTL=()=>root.MYInvestDataFreshnessPolicyV1?.TTL_MS.sectorHistory??0;
const within=(at,limit,now=Date.now())=>Number.isSafeInteger(at)&&at>0&&now>=at&&now-at<limit;
const scopeMinute=new Map();
function ordinaryScope(market,now=Date.now()){
 const policy=root.MYInvestDataFreshnessPolicyV1,minute=Math.floor(now/60000),last=scopeMinute.get(market);
 if(last&&last.policy===policy&&minute===last.minute)return last.value;
 const value=policy?.observationScope(market,now)??null;
 if(value)scopeMinute.set(market,{policy,minute,value});
 return value;
}
const ret=(bars,n)=>bars.length>n&&bars.at(-1-n)>0?(bars.at(-1)/bars.at(-1-n)-1)*100:null;
// Public requests are keyed by exact Yahoo symbol within the current login.
const SERIES_PENDING=new Map();
let seriesEpoch=0,seriesRequest=0;
const readCancelled=()=>Error('READ_CANCELLED');
function retireSeries(symbol,entry){
 if(SERIES_PENDING.get(symbol)===entry)SERIES_PENDING.delete(symbol);
 entry.controller.abort();
}
function clearSeries(){
 seriesEpoch++;
 for(const [symbol,entry] of SERIES_PENDING)retireSeries(symbol,entry);
 SERIES_CACHE.clear();
}
function immutableSeries(value){
 for(const key of ['bars','times','volume','sessionDates']){
  if(Array.isArray(value[key]))Object.freeze(value[key]);
 }
 if(value.sessionProof){
  if(Array.isArray(value.sessionProof.closedDates))Object.freeze(value.sessionProof.closedDates);
  Object.freeze(value.sessionProof);
 }
 return Object.freeze(value);
}
function reuseOrCorrect(prior,next){
 if(!prior)return next;
 // Closed history and live quote have separate source clocks. A later request
 // alone cannot replace a newer observation or downgrade overlapping coverage.
 if(next.last<prior.last||next.currency!==prior.currency||next.exchange!==prior.exchange||
    next.instrumentType!==prior.instrumentType||
    (prior.sessionProof?.status==='ready'&&next.sessionProof?.status!=='ready'))return null;
 const first=next.times[0], positions=new Map(next.times.map((time,i)=>[time,i]));
 if(prior.times.some(t=>t>=first&&!positions.has(t)))return null;
 if(prior.currentPrice!==null&&(next.currentPrice===null||next.currentObservedAt<prior.currentObservedAt)){
  // Plain chart text is not an attestation for historical corrections.
  // A stale clock may accompany a clean append or gap fill, but may not
  // authorize changed overlapping close or volume, even across a new day.
  if(prior.times.some((t,i)=>{
   const j=positions.get(t);
   return j!==undefined&&(next.bars[j]!==prior.bars[i]||next.volume?.[j]!==prior.volume?.[i]);
  }))return null;
  return immutableSeries({...next,currentPrice:prior.currentPrice,currentObservedAt:prior.currentObservedAt});
 }
 return next;
}
function joinSeries(symbol,entry,signal){
 entry.subscribers++;
 return new Promise((resolve,reject)=>{
  let finished=false;
  const settle=(fn,value)=>{
   if(finished)return;
   finished=true;signal?.removeEventListener('abort',onAbort);
   entry.controller.signal.removeEventListener('abort',onAbort);
   entry.subscribers--;fn(value);
  };
  const onAbort=()=>{
   settle(reject,readCancelled());
   if(!entry.subscribers&&!entry.settled&&SERIES_PENDING.get(symbol)===entry)retireSeries(symbol,entry);
  };
  signal?.addEventListener('abort',onAbort,{once:true});
  entry.controller.signal.addEventListener('abort',onAbort,{once:true});
  if(signal?.aborted||entry.controller.signal.aborted)onAbort();
  entry.job.then(value=>settle(resolve,value),error=>settle(reject,error));
 });
}
async function series(ctx,symbol,{refresh=false,onReuse}={}){
 const signal=ctx.signal;
 if(signal?.aborted)throw readCancelled();
 const marketForSymbol=/^(?:\^KS11|\^KQ11)$|\.(?:KS|KQ)$/.test(symbol)?'KR':'US';
 const marketScope=ordinaryScope(marketForSymbol), token=typeof LS==='function'?LS('invest_session_token'):null;
 const current=()=>marketScope===ordinaryScope(marketForSymbol)&&token===(typeof LS==='function'?LS('invest_session_token'):null);
 const cached=SERIES_CACHE.get(symbol);
 let entry=SERIES_PENDING.get(symbol);
 if(entry&&entry.marketScope===marketScope&&entry.token===token&&(!refresh||entry.refresh)){
  const value=await joinSeries(symbol,entry,signal);if(!current())throw readCancelled();onReuse?.();return value;
 }
 if(!refresh&&cached&&cached.token===token&&within(cached.at,historyTTL())&&
    cached.ordinarySession&&cached.ordinarySession===marketScope){onReuse?.();return cached.value;}
 if(entry)retireSeries(symbol,entry);
 const controller=new AbortController(),request=++seriesRequest,epoch=seriesEpoch;
 entry={controller,refresh,request,epoch,marketScope,token,subscribers:0,settled:false};
 SERIES_PENDING.set(symbol,entry);
 // Providing a signal bypasses getTxt's direct-mode default timeout.
 const timeout=root.DashboardTransport?.isRelay?.()===false?root.setTimeout(()=>controller.abort(),9000):null;
 entry.job=readSeriesElastic(ctx,symbol,controller.signal,refresh).then(({value,meta,sourceAt,accept,reused})=>{
  const previous=SERIES_CACHE.get(symbol);
  if(controller.signal.aborted||!current()||epoch!==seriesEpoch||
     SERIES_PENDING.get(symbol)?.request!==request||previous?.request>request)throw readCancelled();
  // 조회처가 바뀐 경우(예: Yahoo → 네이버)는 값 비교 없이 새 결과를 쓴다(조회처마다 수정주가·소수점 처리가 다를 수 있음).
  const prior=previous?.token===token&&(SERIES_PROVIDER.get(previous.value)??'Y')===(SERIES_PROVIDER.get(value)??'Y')?previous.value:null;
  const selected=reuseOrCorrect(prior,value);
  if(!selected)throw Error('CHART_OBSERVATION_REGRESSION');
  if(previous&&root.MYInvestPublicSectorEvidenceV1&&!sameAnalysisInput(previous.value,selected))root.MYInvestPublicSectorEvidenceV1?.advance(symbol);
  EVIDENCE_VERSIONS.set(selected,root.MYInvestPublicSectorEvidenceV1?.version(symbol)??0);
  const at=sourceAt??Date.now(),market=selected.currency==='KRW'?'KR':'US';
  SERIES_CACHE.set(symbol,{at,value:selected,request,market,token,ordinarySession:ordinaryScope(market,at)});
  accept?.();
  if(reused)onReuse?.();
  root.InstrumentNames?.ingest(symbol,meta);
  return selected;
 }).finally(()=>{
  if(timeout!==null)root.clearTimeout(timeout);
  entry.settled=true;
  if(SERIES_PENDING.get(symbol)===entry)SERIES_PENDING.delete(symbol);
 });
 return joinSeries(symbol,entry,signal);
}
// 국내 일봉(기간 분석)은 조회처 관리자의 krDaily 순서대로 탄력 운영한다: 서버 저장 KRX 일봉 → Yahoo → 네이버 일봉
// (점수·연속 실패 쉼은 관리자가 판단). KRX는 서버 저장이 확인된 뒤(최근 KRX 일별 성공 기록)만, 지수는 KRX 저장 대상이 아니라 제외.
// 한 조회처가 실패·형식 오류·시간 초과면 다음 조회처로 넘어가고, 결과는 관리자에 기록한다.
const KR_DAILY_TIMEOUT_MS=6000,SERIES_PROVIDER=new WeakMap();
// NH 일봉(기간별시세)은 소유자 계좌 읽기 세션에서만 쓴다. 중계·GAS가 막으면 이 화면 세션 동안 끈다.
let nhDailyOff=false,daumDailyOff=false;
const nhDailyReady=()=>{if(nhDailyOff)return false;try{const c=root.MYINVEST_TRANSPORT_CONFIG;return c?.devSession===true&&c?.persistentRelay===true&&c?.accountReads===true&&typeof LS==='function'&&LS('invest_is_admin')==='true'&&LS('invest_password_change')!==true&&(typeof extPost==='function'||typeof root.extPost==='function')}catch{return false}};
function krDailyCode(symbol){
 if(symbol==='^KS11')return {kind:'index',code:'KOSPI',index:true};
 if(symbol==='^KQ11')return {kind:'index',code:'KOSDAQ',index:true};
 const m=/^(\d{6})\.(KS|KQ)$/.exec(symbol);return m?{kind:'stock',code:m[1],index:false}:null;
}
function krDailyValue(symbol,rows,info){
 // rows: [{day:'YYYY-MM-DD',c,v}] 오름차순. 오늘 장중 봉(16시 이전)은 확정 종가가 아니므로 뺀다.
 const kst=new Date(Date.now()+9*3600000),today=kst.toISOString().slice(0,10),afterClose=kst.getUTCHours()*60+kst.getUTCMinutes()>=16*60;
 const seen=new Set(),bars=rows.filter(r=>/^\d{4}-\d{2}-\d{2}$/.test(r.day)&&Number.isFinite(r.c)&&r.c>0&&(r.day<today||r.day===today&&afterClose)&&!seen.has(r.day)&&seen.add(r.day)).sort((a,b)=>a.day<b.day?-1:1);
 if(bars.length<2)throw Error('INSUFFICIENT_BARS');
 const times=bars.map(r=>Math.floor(Date.parse(r.day+'T15:30:00+09:00')/1000)),days=bars.map(r=>r.day);
 return immutableSeries({symbol,currentPrice:null,currentObservedAt:null,basisObservation:'unspecified',instrumentType:info.index?'INDEX':'EQUITY',
  bars:bars.map(r=>r.c),times,last:times.at(-1)*1000,volume:bars.map(r=>Number.isFinite(r.v)?r.v:null),currency:'KRW',exchange:info.index?(info.code==='KOSDAQ'?'KOSDAQ':'KOSPI'):(/\.KQ$/.test(symbol)?'KOSDAQ':'KOSPI'),
  sessionDates:days,sessionProof:{status:'ready',zone:'Asia/Seoul',closedDates:days,excludedOpenBars:rows.length-bars.length,sourceCloseDay:days.at(-1),sourceCloseClock:'15:30'}});
}
const krNum=v=>{const n=parseFloat(String(v==null?'':v).replace(/[,+\s]/g,''));return Number.isFinite(n)?n:null};
async function readKrDailyFrom(provider,ctx,symbol,info,signal,force){
 if(provider==='Y')return readSeries(ctx,symbol,signal,force);
 if(provider==='N'){
  const url=p=>'https://m.stock.naver.com/api/'+info.kind+'/'+info.code+'/price?pageSize=60&page='+p;
  const read=u=>ctx.seriesRead?ctx.seriesRead(u,{signal,dailyForce:force}):ctx.data.publicRead(u,{signal,dailyForce:force});
  const pages=await Promise.all([read(url(1)),read(url(2))]);if(signal.aborted)throw readCancelled();
  const rows=[];for(const raw of pages){const list=raw?JSON.parse(raw):null;if(!Array.isArray(list))throw Error('NAVER_DAILY_FORMAT');
   for(const d of list)rows.push({day:String(d?.localTradedAt||'').slice(0,10),c:krNum(d?.closePrice),v:krNum(d?.accumulatedTradingVolume)})}
  return {value:krDailyValue(symbol,rows,info),meta:null,sourceAt:Date.now(),reused:false,accept:null};
 }
 if(provider==='KRX'){
  const fn=typeof extPost==='function'?extPost:root.extPost;if(typeof fn!=='function')throw Error('NO_TRANSPORT');
  const shared=root.MYInvestDailySeriesV1?.shared;let list;
  if(shared)list=await shared.get(info.code,{days:130,force:!!force});
  else{const d=await fn('krxStockSeries',{codes:[info.code],days:130});list=d?.success===true?d.series?.[info.code]:null}
  if(signal.aborted)throw readCancelled();if(!Array.isArray(list)||!list.length)throw Error('KRX_SERIES_EMPTY');
  const rows=list.filter(Array.isArray).map(b=>({day:String(b[0]),c:Number(b[4]),v:null}));
  return {value:krDailyValue(symbol,rows,info),meta:null,sourceAt:Date.now(),reused:false,accept:null};
 }
 if(provider==='D'){
  const read=u=>ctx.seriesRead?ctx.seriesRead(u,{signal,dailyForce:force}):ctx.data.publicRead(u,{signal,dailyForce:force});
  let raw;try{raw=await read('https://finance.daum.net/api/charts/A'+info.code+'/days?limit=130&adjusted=true')}catch(e){if(/URL_DENIED/.test(String(e?.diagnostic?.code||e?.code||e?.message||'')))daumDailyOff=true;throw e}if(signal.aborted)throw readCancelled();
  const j=raw?JSON.parse(raw):null,list=Array.isArray(j?.data)?j.data:Array.isArray(j)?j:null;if(!list)throw Error('DAUM_DAILY_FORMAT');
  if(list.some(d=>d?.symbolCode&&String(d.symbolCode)!=='A'+info.code))throw Error('DAUM_DAILY_MISMATCH');
  const rows=list.map(d=>({day:String(d?.date||d?.tradeDate||'').replace(/^(\d{4})(\d{2})(\d{2})$/,'$1-$2-$3').slice(0,10),c:krNum(d?.tradePrice),v:krNum(d?.candleAccTradeVolume)}));
  return {value:krDailyValue(symbol,rows,info),meta:null,sourceAt:Date.now(),reused:false,accept:null};
 }
 if(provider==='NH'){
  const fn=typeof extPost==='function'?extPost:root.extPost;if(typeof fn!=='function')throw Error('NO_TRANSPORT');
  let d;try{d=await fn('nhStockDaily',{codes:[info.code],days:130})}catch(e){const code=String(e?.diagnostic?.code||e?.code||e?.message||'');if(/BLOCKED|DISABLED|NOT_ALLOWED|UNKNOWN_ACTION|OWNER_ONLY|SCOPE/.test(code))nhDailyOff=true;throw e}
  if(signal.aborted)throw readCancelled();
  if(d?.success!==true&&/DISABLED|OWNER_ONLY/.test(String(d?.code||'')))nhDailyOff=true;
  const list=d?.success===true?d.series?.[info.code]:null;if(!Array.isArray(list)||!list.length)throw Error('NH_SERIES_EMPTY');
  const rows=list.filter(Array.isArray).map(b=>({day:String(b[0]),c:Number(b[4]),v:null}));
  return {value:krDailyValue(symbol,rows,info),meta:null,sourceAt:Date.now(),reused:false,accept:null};
 }
 throw Error('UNKNOWN_PROVIDER');
}
// 기간 분석 미리보기 서버 사본: 다른 기기·저장소를 비운 브라우저에서도 같은 날 결과를 바로 그린다.
// 형식·서명 검사는 브라우저 저장본과 같은 decode를 거친다.
async function serverPreviewRead(criteria){
 try{const P=root.MYInvestSectorPublicPreviewV1,fn=relayPost(),key=P?.key?.(criteria);if(!fn||!key)return null;
  const r=await fn('sectorPreviewRead',{key});return typeof r?.wire==='string'?await P.decode(r.wire,criteria,Date.now()):null}catch{return null}
}
async function serverPreviewSave(value,criteria){
 try{const P=root.MYInvestSectorPublicPreviewV1,fn=relayPost();if(!fn||!P?.encode)return;
  const e=await P.encode(value,criteria);if(e?.key&&e.wire)await fn('sectorPreviewSave',{key:e.key,wire:e.wire,received:Math.round(e.received)})}catch{}
}
// 서버 저장 일봉(KRX 우선 + 조회처 일봉). 여러 종목 요청을 잠깐 모아 20종목씩 한 번에 읽는다.
// 최근 확정 영업일까지 있으면 외부 조회 없이 쓰고, 없으면 외부에서 받아 빠진 날만 서버로 보낸다.
const STORED_NEED_BARS=61,STORED_BATCH_MS=25,STORED_SAVE_MS=3000,STORED_CHECK_KEY='myinvest_kr_daily_checked_v1';
const storedQueue=new Map(),saveQueue=new Map();let storedTimer=0,saveTimer=0,storedOff=false;
function relayPost(){const fn=typeof extPost==='function'?extPost:root.extPost;const c=root.MYINVEST_TRANSPORT_CONFIG;
 return typeof fn==='function'&&c?.devSession===true&&c?.persistentRelay===true&&c?.publicMarket===true?fn:null}
function kstParts(t=Date.now()){const k=new Date(t+9*3600000);return {day:k.toISOString().slice(0,10),min:k.getUTCHours()*60+k.getUTCMinutes()}}
// 확정 종가가 있어야 할 마지막 평일(16시 이후면 오늘). 휴장일은 알 수 없으므로 아래 확인 기록으로 보완한다.
function expectedKrDay(t=Date.now()){const {day,min}=kstParts(t);let d=day;const w=x=>new Date(x+'T00:00:00Z').getUTCDay();
 if(min<16*60||w(d)===0||w(d)===6){do{d=new Date(Date.parse(d+'T00:00:00Z')-86400000).toISOString().slice(0,10)}while(w(d)===0||w(d)===6)}
 return d}
function checkedMemo(){try{const m=JSON.parse(root.localStorage?.getItem(STORED_CHECK_KEY)||'null');return m&&m.day===expectedKrDay()&&m.codes&&typeof m.codes==='object'?m:{day:expectedKrDay(),codes:{}}}catch{return {day:expectedKrDay(),codes:{}}}}
function rememberChecked(code,lastDay){try{const m=checkedMemo();m.codes[code]=lastDay;const keys=Object.keys(m.codes);if(keys.length>600)delete m.codes[keys[0]];root.localStorage?.setItem(STORED_CHECK_KEY,JSON.stringify(m))}catch{}}
function storedDaily(code){
 if(storedOff||!relayPost())return Promise.resolve(null);
 // 같은 종목 일봉은 종목 미리보기 등 다른 화면과 공용 일봉 저장소 하나로 읽는다.
 const shared=root.MYInvestDailySeriesV1?.shared;if(shared)return shared.get(code,{days:130}).then(l=>l&&l.length?l:null,()=>null);
 let hit=storedQueue.get(code);if(hit)return hit.promise;
 let resolve;const promise=new Promise(r=>{resolve=r});storedQueue.set(code,{promise,resolve});
 if(!storedTimer)storedTimer=setTimeout(flushStored,STORED_BATCH_MS);
 return promise;
}
async function flushStored(){
 storedTimer=0;const batch=[...storedQueue.entries()];storedQueue.clear();const fn=relayPost();
 for(let i=0;i<batch.length;i+=20){const part=batch.slice(i,i+20);
  void (async()=>{let d=null;
   try{d=fn?await fn('krxStockSeries',{codes:part.map(([c])=>c),days:130}):null}catch(e){if(/SCOPE_BLOCKED|BAD_REQUEST|AUTH/.test(String(e?.diagnostic?.code||e?.code||e?.message||'')))storedOff=true}
   for(const [code,{resolve}] of part){const list=d?.success===true&&Array.isArray(d.series?.[code])?d.series[code]:null;resolve(list&&list.length?list:null)}
  })();
 }
}
function storedFresh(code,list){
 if(!Array.isArray(list)||list.length<STORED_NEED_BARS)return false;
 const last=String(list.at(-1)?.[0]||''),want=expectedKrDay();
 if(last>=want)return true;
 // 휴장일 등으로 외부에서도 더 새 봉이 없었던 것이 오늘 확인됐으면 저장본을 그대로 쓴다.
 const seen=checkedMemo().codes[code];return typeof seen==='string'&&seen<=last;
}
function queueDailySave(code,provider,value,storedDays){
 const src={Y:'Y',NH:'NH',N:'N',D:'D'}[provider];if(!src||!relayPost())return;
 const dates=value?.sessionDates,bars=value?.bars;if(!Array.isArray(dates)||!Array.isArray(bars)||dates.length!==bars.length)return;
 const {day:today,min}=kstParts(),have=new Set(storedDays||[]),out=[];
 for(let i=0;i<dates.length;i++){const d=dates[i],c=Math.round(Number(bars[i]));
  if(typeof d!=='string'||have.has(d)||!(c>0)||d>today||d===today&&min<16*60)continue;out.push([d,null,null,null,c,null])}
 if(!out.length)return;
 saveQueue.set(code,{src,bars:out.slice(-260)});
 if(saveTimer)clearTimeout(saveTimer);saveTimer=setTimeout(flushSaves,STORED_SAVE_MS);
}
// 외부에서 받은 확정 일봉을 공용 일봉 저장소에도 넣어 둔다. 종목 미리보기 등 다른 화면이 같은 종목을 열면
// 서버 저장(몇 초 뒤)을 기다리거나 외부에 다시 묻지 않고 같은 일봉으로 같은 기간 수치를 본다.
function shareDaily(code,provider,value){
 const shared=root.MYInvestDailySeriesV1?.shared,src={Y:'Y',NH:'NH',N:'N',D:'D'}[provider];if(!shared?.put||!src)return;
 const dates=value?.sessionDates,bars=value?.bars;if(!Array.isArray(dates)||!Array.isArray(bars)||dates.length!==bars.length)return;
 const {day:today,min}=kstParts(),rows=[];
 for(let i=0;i<dates.length;i++){const d=dates[i],c=Number(bars[i]);if(typeof d!=='string'||!(c>0)||d>today||d===today&&min<16*60)continue;rows.push([d,null,null,null,c,null,null,src])}
 try{if(rows.length)shared.put(code,rows.slice(-260))}catch{}
}
async function flushSaves(){
 saveTimer=0;const fn=relayPost();const items=[...saveQueue.entries()].map(([code,x])=>({code,src:x.src,bars:x.bars}));saveQueue.clear();if(!fn)return;
 let part=[],rows=0;const send=async list=>{try{const r=await fn('dailyBarSave',{items:list});if(r?.code==='DAILY_BAR_BUDGET')return false}catch{}return true};
 for(const item of items){
  if(part.length>=20||rows+item.bars.length>2000){if(!await send(part))return;part=[];rows=0}
  part.push(item);rows+=item.bars.length;
 }
 if(part.length)await send(part);
}
async function readSeriesElastic(ctx,symbol,signal,force=false){
 const info=krDailyCode(symbol),manager=root.MYInvestSourceManagerV1?.shared;
 if(!info||!manager)return readSeries(ctx,symbol,signal,force);
 // 시험용 고정: 고정한 조회처만 부르고 다른 곳으로 넘기지 않는다(실패 이유가 그대로 보이게). 저장본도 건너뛴다.
 const pin=(()=>{try{return manager.snapshot().find(x=>x.kind==='krDaily')?.pin||null}catch{return null}})();
 // 1) 서버 저장 일봉: 최근 확정 영업일까지 있으면 그대로 쓴다(외부 조회 없음).
 let stored=null;
 if(!info.index&&!pin){
  stored=await storedDaily(info.code).catch(()=>null);if(signal.aborted)throw readCancelled();
  if(stored&&storedFresh(info.code,stored)){
   try{const value=krDailyValue(symbol,stored.filter(Array.isArray).map(b=>({day:String(b[0]),c:Number(b[4]),v:null})),info);const lastSrc=String(stored.at(-1)?.[7]||'');SERIES_PROVIDER.set(value,['N','D','Y','NH'].includes(lastSrc)?lastSrc:'S');return {value,meta:null,sourceAt:Date.now(),reused:false,accept:null}}catch{}
  }
 }
 const storedDays=stored?stored.map(b=>String(b?.[0]||'')):[];
 // 서버 KRX 일봉은 최근 KRX 일별 조회 성공(하루 이내)이 있어야 시도한다(승인 전·저장 전에는 헛호출하지 않음).
 const krxStored=!info.index&&(()=>{try{const k=manager.snapshot().find(x=>x.kind==='krDaily')?.providers.find(x=>x.provider==='KRX');return Number.isFinite(k?.lastOk)&&Date.now()-k.lastOk<86400000}catch{return false}})();
 const why=p=>p==='KRX'&&!krxStored?'KRX 저장 일봉 없음(승인·저장 전)':p==='NH'&&info.index?'NH 일봉은 지수 미지원':p==='NH'&&!nhDailyReady()?(nhDailyOff?'NH 일봉 서버 허용 안 됨':'NH 일봉은 소유자 계좌 읽기 세션에서만'):
  p==='D'&&info.index?'다음 일봉은 지수 미지원':p==='D'&&(daumDailyOff||root.MYINVEST_TRANSPORT_CONFIG?.publicMarket!==true)?'다음 일봉 중계 허용 안 됨':'';
 if(pin){const reason=why(pin);if(reason){try{manager.record('krDaily',pin,{ok:false,ms:0,reason:'unavailable'})}catch{}throw Error('고정 조회처 '+pin+' · '+reason)}}
 const order=pin?[pin]:manager.order('krDaily').filter(p=>!why(p));
 let lastError=null;
 for(const provider of order){
  if(signal.aborted)throw readCancelled();
  const child=new AbortController(),stop=()=>child.abort();signal.addEventListener('abort',stop,{once:true});
  const timer=setTimeout(()=>child.abort(),KR_DAILY_TIMEOUT_MS),t0=Date.now();
  try{
   const out=await Promise.race([readKrDailyFrom(provider,ctx,symbol,info,child.signal,force),new Promise((_,reject)=>child.signal.addEventListener('abort',()=>reject(Error('KR_DAILY_TIMEOUT')),{once:true}))]);
   try{manager.record('krDaily',provider,{ok:true,ms:Date.now()-t0})}catch{}
   if(out.value)SERIES_PROVIDER.set(out.value,provider);
   // 2) 외부에서 받은 확정 일봉 중 서버에 없는 날만 보낸다(종목별로 모아 몇 초 뒤 한 번에).
   if(!info.index&&out.value&&provider!=='KRX'){queueDailySave(info.code,provider,out.value,storedDays);shareDaily(info.code,provider,out.value);const last=out.value.sessionDates?.at?.(-1);if(typeof last==='string')rememberChecked(info.code,last)}
   return out;
  }catch(error){
   if(signal.aborted)throw error;
   const msg=String(error?.message||'');lastError=error;
   try{manager.record('krDaily',provider,{ok:false,ms:Date.now()-t0,reason:/TIMEOUT/.test(msg)?'timeout':/FORMAT|INVALID|MISMATCH|INSUFFICIENT/.test(msg)?'format':/EMPTY/.test(msg)?'empty':'network'})}catch{}
  }finally{clearTimeout(timer);signal.removeEventListener('abort',stop)}
 }
 throw lastError||Error('PUBLIC_DATA_UNAVAILABLE');
}
async function readSeries(ctx,symbol,signal,force=false){
 // Reuse the existing permitted history route; 1y covers 60 trading-day windows.
 const url='https://query1.finance.yahoo.com/v8/finance/chart/'+encodeURIComponent(symbol)+'?interval=1d&range=1y';
 const receipts=root.MYInvestPublicOhlcvReceiptsV1,scope=receipts?.begin();
 const shared=!force&&scope?receipts.read(url):null;
 const raw=shared?.raw??await (ctx.seriesRead?ctx.seriesRead(url,{signal,dailyForce:force}):ctx.data.publicRead(url,{signal,dailyForce:force}));if(signal.aborted)throw readCancelled();if(!raw)throw Error('PUBLIC_DATA_UNAVAILABLE');
 const result=JSON.parse(raw)?.chart?.result?.[0],q=result?.indicators?.quote?.[0],times=result?.timestamp;
 if(!result||!q||!Array.isArray(times)||result.meta?.symbol!==symbol)throw Error('INVALID_CHART_IDENTITY');
 const domestic=['^KS11','^KQ11'].includes(symbol)||/\.(KS|KQ)$/.test(symbol),currency=result.meta?.currency,exchange=String(result.meta?.exchangeName||'');
 if(currency!==(domestic?'KRW':'USD'))throw Error('CHART_CURRENCY_MISMATCH');
 if(domestic&&!((/\.KQ$/.test(symbol)||symbol==='^KQ11')?/^(KOE|KOSDAQ)$/i:/^(KSC|KOSPI|KRX|SEOUL)$/i).test(exchange))throw Error('CHART_EXCHANGE_MISMATCH');
 let previous=0;const now=Date.now()/1000;
 for(const t of times){if(!Number.isSafeInteger(t)||t<=previous||t>now+300)throw Error('INVALID_CHART_TIME');previous=t}
 const proof=root.MYInvestExchangeSessionProof?.infer({
  market:domestic?'KR':'US',meta:result.meta,timestamps:times,now:Date.now()});
 const proven=proof?.status==='ready',closed=proven?new Set(proof.closedDates):null;
 // Preserve legacy source behavior when Yahoo omits verifiable session
 // metadata, but strict rotation adapters will reject such observations.
 const regular=result.meta?.currentTradingPeriod?.regular;
 const activeDay=Number.isFinite(regular?.start)&&Number.isFinite(regular?.end)&&now<regular.end?
  new Date(regular.start*1000).toISOString().slice(0,10):null;
 const bars=times.map((t,i)=>({t,c:q.close?.[i],v:q.volume?.[i],
  sessionDay:proven?proof.dates[i]:null})).filter(x=>Number.isFinite(x.c)&&x.c>0&&
  (proven?closed.has(x.sessionDay):(!activeDay||new Date(x.t*1000).toISOString().slice(0,10)!==activeDay)));
 if(bars.length<2)throw Error('INSUFFICIENT_BARS');
 const quoteTime=result.meta?.regularMarketTime,currentObservedAt=Number.isFinite(quoteTime)&&quoteTime>0&&quoteTime<=now+300?quoteTime*1000:null;
 const value=immutableSeries({symbol,currentPrice:currentObservedAt&&Number.isFinite(result.meta?.regularMarketPrice)&&result.meta.regularMarketPrice>0?result.meta.regularMarketPrice:null,currentObservedAt,basisObservation:ordinaryBasis.includes(result.meta?.priceBasis)?result.meta.priceBasis:'unspecified',instrumentType:result.meta?.instrumentType,bars:bars.map(x=>x.c),times:bars.map(x=>x.t),last:bars.at(-1).t*1000,volume:bars.map(x=>x.v),currency,exchange,
  sessionDates:proven?bars.map(x=>x.sessionDay):null,
  sessionProof:proven?{status:'ready',zone:proof.zone,closedDates:bars.map(x=>x.sessionDay),excludedOpenBars:proof.openDates.length,sourceCloseDay:proof.sourceCloseDay,sourceCloseClock:proof.sourceCloseClock}:{status:'unavailable',reason:proof?.reason||'원천 거래일 확인 불가'}});
 const sourceAt=shared?.at??Date.now();
 return {value,meta:result.meta,sourceAt,reused:shared!=null,accept:!shared&&scope?()=>receipts.remember(url,raw,scope,sourceAt):null};
}
function seriesDay(value,i){
 if(value?.sessionProof?.status==='ready')
  return value.sessionDates?.[i]||null;
 const t=value?.times?.[i];
 return Number.isSafeInteger(t)?new Date(t*1000).toISOString().slice(0,10):null;
}
function comparableWindow(value,benchmark,n){return value.times.length>n&&
 [value.times.length-1,value.times.length-1-n].every((i,k)=>
  seriesDay(value,i)===seriesDay(benchmark,benchmark.times.length-1-k*n))}

// Compare actual observations on the benchmark calendar. A missing latest index
// close must not discard every constituent or invent an index close.
// Validated series are replaced, not mutated, when a fresh source response
// arrives. Weakly key both identities so the alignment does not retain old bars.
const STANDARD_WINDOWS=Object.freeze([1,5,20,60]),ALIGNED_BY_PAIR=new WeakMap();
function alignedWindows(value,benchmark,windows=STANDARD_WINDOWS){
 const pending=new Set(windows),out=Object.create(null);
 for(const n of pending)out[n]=null;
 const last=benchmark.times.length-1;
 if(last<1||!pending.size)return out;
 const max=Math.min(last,Math.max(...pending));
 const positions=new Map(value.times.map((_,i)=>[seriesDay(value,i),i]));
 const newest=seriesDay(benchmark,last),latest=newest?positions.get(newest):undefined;
 if(latest===undefined)return out;
 const close=value.bars[latest],volume=value.volume?.[latest],asof=benchmark.times[last]*1000;
 for(let n=1;n<=max;n++){
  const day=seriesDay(benchmark,last-n),index=day?positions.get(day):undefined;
  // A gap invalidates this and all longer windows, not a resolved shorter one.
  if(index===undefined)break;
  if(!pending.has(n))continue;
  const prior=value.bars[index],benchmarkPrior=benchmark.bars.at(-1-n);
  if(!(prior>0)||!(benchmarkPrior>0))continue;
  const calculate=()=>{
   const change=(close/prior-1)*100,base=(benchmark.bars.at(-1)/benchmarkPrior-1)*100;
   return {change,relative:change-base};
  };
  const math=globalThis.MYInvestPublicTechnicalIndicatorsV1?.alignedClose(value,benchmark,n,
   [newest,day,close,prior,benchmark.bars.at(-1),benchmarkPrior],calculate)??calculate();
  out[n]=Object.freeze({...math,asof,close,volume});
 }
 return out;
}
function alignedWindow(value,benchmark,n){
 if(!STANDARD_WINDOWS.includes(n))return alignedWindows(value,benchmark,[n])[n];
 let byBenchmark=ALIGNED_BY_PAIR.get(value);
 if(!byBenchmark){byBenchmark=new WeakMap();ALIGNED_BY_PAIR.set(value,byBenchmark)}
 let pack=byBenchmark.get(benchmark);
 if(!pack){pack=alignedWindows(value,benchmark);byBenchmark.set(benchmark,pack)}
 return pack[n];
}
// Quadrant input: 5- and 20-day relatives from already verified, date-aligned windows only.
function quadrantEntries(data,useThemes){
 const Q=root.MYInvestSectorQuadrantV1,bench=data?.benchmarkSeries,src=(useThemes?data?.themes:data?.rows)||[];
 if(!Q||!bench)return {list:[],missing:src.length};
 const rel=(entry,days)=>{
  if(Array.isArray(entry?.sample)&&entry.sample.length)return Q.mean(entry.sample.map(s=>Number.isFinite(s?.relativeByPeriod?.[days])?s.relativeByPeriod[days]:s?.v?alignedWindow(s.v,bench,days)?.relative??null:null));
  return entry?.v?alignedWindow(entry.v,bench,days)?.relative??null:null;
 };
 let list=[];try{list=Q.points(src.map(e=>({id:e.symbol??e.name,name:e.name,x:rel(e,20),y:rel(e,5)})))}catch{list=[]}
 return {list,missing:src.length-list.length};
}
function quadrantFocus(container,name){
 const row=[...(container?.querySelectorAll?.('.stv2-table tr')||[])].find(tr=>(tr.firstElementChild?.textContent||'').startsWith(name));
 if(!row)return;row.scrollIntoView?.({block:'center'});row.style.outline='2px solid #9bc8ff';setTimeout(()=>{row.style.outline=''},1600);
}
function ordinaryQuoteFresh(value,now=Date.now()){
 const at=value.currentObservedAt,ttl=root.MYInvestDataFreshnessPolicyV1?.TTL_MS.quotes??0;
 return typeof at==='number'&&now>=at&&now-at<ttl;
}
function sameAnalysisInput(a,b){
 const array=(left,right,nullable=false)=>Array.isArray(left)&&Array.isArray(right)&&left.length===right.length&&
  left.every((x,i)=>nullable?(x??null)===(right[i]??null):x===right[i]);
 return Boolean(a&&b&&a.symbol===b.symbol&&a.currency===b.currency&&a.exchange===b.exchange&&
  a.instrumentType===b.instrumentType&&a.basisObservation===b.basisObservation&&a.sessionProof?.status===b.sessionProof?.status&&
  a.sessionProof?.zone===b.sessionProof?.zone&&a.sessionProof?.sourceCloseDay===b.sessionProof?.sourceCloseDay&&
  a.sessionProof?.sourceCloseClock===b.sessionProof?.sourceCloseClock&&array(a.times,b.times)&&array(a.bars,b.bars)&&
  array(a.volume,b.volume,true)&&(a.sessionProof?.status!=='ready'||array(a.sessionDates,b.sessionDates)));
}

let US_UNIVERSE=null,US_UNIVERSE_PENDING=null;
async function usUniverse({onReuse}={}){
 if(US_UNIVERSE){onReuse?.();return US_UNIVERSE}if(US_UNIVERSE_PENDING){const value=await US_UNIVERSE_PENDING;onReuse?.();return value;}
 US_UNIVERSE_PENDING=(async()=>{const response=await fetch('data/us-theme-instruments.json',{cache:'no-cache'});if(!response.ok)throw Error('US_UNIVERSE_UNAVAILABLE');const doc=await response.json();
 if(doc.schemaVersion!==1||doc.scope!=='ISSUER_THEMATIC_EQUITY_SAMPLES'||!Array.isArray(doc.themes)||!doc.themes.length)throw Error('INVALID_US_UNIVERSE');
 const ids=new Set();for(const t of doc.themes){if(!/^[A-Z0-9]{2,12}$/.test(t.id)||ids.has(t.id)||typeof t.name!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(t.asOf)||!Number.isFinite(Date.parse(t.asOf))||Date.parse(t.asOf)>Date.now()||!t.source?.startsWith('https://assets.ark-funds.com/fund-documents/')||!Array.isArray(t.instruments)||t.instruments.length<2)throw Error('INVALID_US_THEME');ids.add(t.id);const seen=new Set();for(const r of t.instruments){if(!/^[A-Z][A-Z0-9.-]{0,14}$/.test(r.symbol)||seen.has(r.symbol)||r.currency!=='USD'||r.instrumentType!=='EQUITY'||typeof r.name!=='string'||!r.name||typeof r.exchange!=='string')throw Error('INVALID_US_MEMBER');seen.add(r.symbol)}}
 US_UNIVERSE=doc;return doc})();try{return await US_UNIVERSE_PENDING}finally{US_UNIVERSE_PENDING=null}
}

async function poolLimited(items,limit,fn){let index=0;await Promise.all(Array.from({length:Math.min(limit,items.length)},async()=>{while(index<items.length){const item=items[index++];await fn(item)}}))}

function create(){
 const needsKrTheme=()=>category==='theme'&&['KR','MIX'].includes(market);
 const legacy=DashboardPages.legacy({ids:['themesSection'],refresh:(ctx,force)=>needsKrTheme()&&!themeDayCache()?ctx.sectors(force):undefined});
 let ctxRef=null,unsubscribe=null,legacyHolder=null,view,summary,list,notice,watchArea,market='KR',period='1d',mode='day',watch=saved(),active=false,loading=false,loadError='',analytics=new Map(),analysisBusy=false,analysisError='',analysisKey='',analysisVersion=0,selectionTimer=null,priorPreview=null,detailVersion=0,detailController=null,category='theme',industryRows=[],industryReceived=null,krMembers=new Map(),industryBusy=false,industryError='',marketTimer=null,manualMarket=false;
 let headerView=null,overviewView=null,detailSelection=null,lastNoticeError=null;
 const sameView=(prior,next)=>prior!==null&&prior.length===next.length&&next.every((value,i)=>Object.is(value,prior[i]));
 function leaveDetail(){
  if(detailSelection===null&&!detailController)return;
  detailController?.abort();detailController=null;detailSelection=null;detailVersion++;overviewView=null;
 }
 function showOverview(){leaveDetail();draw()}
 const marketJobs=new Map(),marketErrors=new Map();
 let savedThemeDay=null,savedIndustryDay=null,industryRead=null;
 const dayTTL=()=>root.MYInvestDataFreshnessPolicyV1?.TTL_MS.industryDay??0;
 const krDay=()=>market==='KR'&&period==='1d'&&mode==='day';
 const dayCache=()=>krDay()&&ctxRef?.development?.()===true&&ctxRef.authenticated?.()===true&&
  ctxRef.publicConnected?.()===true?root.MYInvestFinalPublicSeriesIdbV1:null;
 const themeDayCache=()=>category==='theme'?dayCache():null;
 const themeSaved=()=>!!(krDay()&&savedThemeDay&&(typeof THM_AT==='undefined'||THM_AT<=savedThemeDay.received));
 const themeAt=()=>themeSaved()?savedThemeDay.received:(typeof THM_AT!=='undefined'?THM_AT:null);
 const dayFresh=record=>root.MYInvestSectorPublicPreviewV1?.krDayFresh(record,ordinaryScope('KR'))===true;
 const dayRecord=(group,data)=>({kind:'naver-ordinary-day-v1',group,session:ordinaryScope('KR',data.startedAt),
  startedAt:data.startedAt,received:data.received,rows:data.rows});
 const dayLabel='브라우저에 저장된 네이버 수신 자료 · 관측시각 미확인 · 확정/정정 자료 아님';
 const krDaySelection=()=>category==='industry'?industryRead:themeSaved()?savedThemeDay:
  (typeof THM_COMPLETE_READ!=='undefined'&&THM_COMPLETE_READ?dayRecord('theme',THM_COMPLETE_READ):null);
 function resumeKrDay(event){
  // This is a return to the same visible overview, not a periodic poll.
  // Let the normal login gate act first; do not revive an expired session.
  if(!active||!dayCache()||document.hidden||(event.type==='pageshow'&&!event.persisted)||
     (typeof sessionLeftMs==='function'&&sessionLeftMs()<=0))return;
  if(!list.querySelector(category==='industry'?'.stv2-industries':'.stv2-ranks'))return;
  const record=krDaySelection();
  if(!record||dayFresh(record)||loading||industryBusy)return;
  const mark=summary.querySelector('.stv2-kr-day-receipt');
  if(mark){mark.textContent='이전 수신 자료 · 유효시간 지남 · 갱신 확인 중';mark.hidden=false}
  if(category==='industry')void loadIndustries(record.session!==ordinaryScope('KR'));
  else void reload({resume:false});
 }

 const css='.stv2-map[data-view=list] .stv2-map-grid,.stv2-map[data-view=list] .stv2-map-weighted,.stv2-map[data-view=list] .stv2-map-more,.stv2-map[data-view=map] .stv2-map-generic,.stv2-map[data-view=map] .stv2-map-listslot,.stv2-map[data-view=list]:has(.stv2-map-listslot>*) .stv2-map-generic{display:none}.stv2-map-listslot{margin-top:8px}.stv2-map-listslot>h3{display:none}.stv2-map-generic{list-style:none;margin:8px 0 0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:6px;counter-reset:r}.stv2-map-generic li{counter-increment:r;min-width:0}.stv2-map-generic button{width:100%;display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:2px 8px;align-items:baseline;text-align:left;padding:7px 9px}.stv2-map-generic button::before{content:counter(r);color:#8fa3bf;font-size:12px}.stv2-map-generic strong{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.stv2-map-generic small{grid-column:2/4;color:#9fb1c9;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.stv2-map-generic button[aria-pressed=true]{outline:2px solid #f2c94c}.stv2-notes{margin:10px 0;font-size:12px;color:#9fb1c9}.stv2-notes summary{cursor:pointer;color:#c9d6e8}.stv2-notes p{margin:4px 0}.stv2-map{margin:12px 0;padding:12px;border:1px solid #465775;border-radius:10px;min-width:0;background:#131d30;color:#e7eef9}.stv2-map-status,.stv2-map-missing{padding:8px 10px;border:1px solid #465775;border-radius:6px;overflow-wrap:anywhere}.stv2-map-missing{margin:6px 0}.stv2-map-missing button{padding:7px 10px}.stv2-map-plot{display:block;width:100%;max-width:640px;margin:8px 0;background:#172238;border-radius:6px}.stv2-map-plot rect,.stv2-map-plot circle{fill:#465775;stroke:#172238;stroke-width:1;vector-effect:non-scaling-stroke}.stv2-map-plot rect[data-selected=true]{stroke:#f9f4bd;stroke-width:2}.stv2-map-plot [data-tone^=up]{fill:#87343d}.stv2-map-plot [data-tone^=down]{fill:#274c83}.stv2-map-plot .stv2-map-zone{fill:#253652;stroke:#374c68}.stv2-map-plot text{fill:#fff;font-size:10px;pointer-events:none}.stv2-map-axis{stroke:#d8e6ff;stroke-width:1;fill:none}.stv2-map-key{font-size:13px;line-height:1.5;padding-inline-start:2em;columns:2}.stv2-map-key li{break-inside:avoid;overflow-wrap:anywhere}@media(max-width:420px){.stv2-map-key{columns:1}.stv2-map-controls .stv2-tabs{gap:4px}.stv2-map-controls .stv2-tabs button{padding-inline:8px}}.stv2-map h3,.stv2-map h4{margin:0 0 6px}.stv2-map-controls{display:flex;flex-wrap:wrap;gap:8px 18px}.stv2-map-controls .stv2-tabs{margin:3px 0}.stv2-map button{min-height:44px;max-width:100%}.stv2-map button:focus-visible{outline:2px solid #9bd8ff;outline-offset:2px}.stv2-map-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:5px}.stv2-map-tile{display:grid;gap:3px;align-content:center;text-align:left;min-height:64px!important;min-width:0;padding:6px;border:1px solid #627389;border-radius:6px;color:#fff;background:#303f56;overflow-wrap:anywhere}.stv2-map-tile[aria-pressed=true]{box-shadow:inset 0 0 0 2px #f9f4bd}.stv2-map-tile[data-tone=up]{background:#63323a;border-color:var(--red,#ff4d4d)}.stv2-map-tile[data-tone=up-strong]{background:#87343d;border-color:var(--red,#ff4d4d)}.stv2-map-tile[data-tone=down]{background:#23416c;border-color:var(--blue,#4d94ff)}.stv2-map-tile[data-tone=down-strong]{background:#274c83;border-color:var(--blue,#4d94ff)}.stv2-map-tile[data-tone=amount]{background:#233d5b}.stv2-map-tile[data-tone=amount-strong]{background:#2d5780}.stv2-map-leaders,.stv2-map-rotation{margin-top:12px}.stv2-rank-fold{margin:8px 0;border:1px solid #465775;border-radius:8px;padding:4px 10px}.stv2-rank-fold>summary{cursor:pointer;padding:6px 0;font-weight:600}.stv2-map-leaders{margin:8px 0;border:1px solid #5d86c4;border-radius:8px;padding:8px 10px;background:#172238}.stv2-map-leaders h4{margin:0 0 4px}.stv2-map-leaders a{color:#9bd8ff}.stv2-map-leaders button.stv2-map-open{background:#2a4a7a;font-weight:700}.stv2-map-leaders button{background:#264365;color:#fff;border:1px solid #465775;border-radius:7px;padding:6px 9px;margin:0 5px 5px 0;overflow-wrap:anywhere}.stv2-map-quadrants{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:5px}.stv2-map-quadrants>div{padding:7px;background:#202e47;border-radius:6px;overflow-wrap:anywhere;min-width:0}.stv2-map-quadrants p{margin:5px 0;font-size:12px}@media(max-width:720px){.stv2-map-grid{grid-template-columns:repeat(3,minmax(0,1fr))}}@media(max-width:420px){.stv2-map{padding:8px}.stv2-map-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.stv2-map-controls{gap:5px}.stv2-map-tile{font-size:12px}}.stv2{margin-bottom:18px}.stv2-heading{display:flex;gap:8px;align-items:center;justify-content:space-between}.stv2-heading h2{margin:0;min-width:0}.stv2-heading>button{flex-shrink:0}.stv2-toolbar>.stv2-refresh{margin-left:auto;flex-shrink:0}.stv2-industry-head{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}.stv2-industry-head h3{margin:0}.stv2-mixed{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.stv2-mixed>section{background:#172238;border:1px solid #344158;border-radius:9px;padding:11px;min-width:0}.stv2-mixed button{display:block;text-align:left;width:100%;margin:6px 0}.stv2-period-label{font-size:12px;color:#b6c5d9}.stv2-toolbar{display:flex;gap:7px;align-items:center;flex-wrap:wrap;margin:10px 0}.stv2-toolbar .stv2-tabs{margin:0}.stv2-mode-line{display:flex;align-items:center;gap:6px;flex-wrap:nowrap;max-width:100%;overflow-x:auto;overscroll-behavior-x:contain}.stv2-mode-line .stv2-tabs{display:flex;flex-wrap:nowrap;white-space:nowrap;flex-shrink:0}.stv2-swing-periods{display:inline-flex;flex:0 0 auto;align-items:center;gap:6px}.stv2-region{padding:7px 11px;border:1px solid #72b5ff;border-radius:7px;background:#264365;color:#e7eef9}.stv2-etfs{margin-top:12px}.stv2-status p{overflow-wrap:anywhere}.stv2 button{cursor:pointer}.stv2-tabs{display:flex;flex-wrap:wrap;gap:7px;margin:10px 0}.stv2-tabs button{padding:7px 11px;border:1px solid #465775;border-radius:7px;background:#172238;color:#e7eef9}.stv2-tabs button[aria-pressed="true"]{border-color:#72b5ff;background:#264365}.stv2-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.stv2-card{padding:13px;background:#172238;border:1px solid #344158;border-radius:10px;min-width:0;color:#e7eef9}.stv2-muted{color:#b6c5d9;font-size:12px}.stv2-row{display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap}.stv2-row input{min-width:140px;max-width:100%}.stv2-table-scroll{width:100%;max-width:100%;overflow-x:auto;overscroll-behavior-x:contain}.stv2-table{width:100%;border-collapse:collapse}.stv2-table-scroll .stv2-table{min-width:max-content}.stv2-table td,.stv2-table th{padding:7px;border-bottom:1px solid #344158;text-align:left}.stv2-table button{color:#e7eef9;background:#264365;border:0;border-radius:5px;padding:5px}.stv2-status{padding:10px;border:1px solid #465775;border-radius:8px}.stv2-card:focus-visible{outline:2px solid #72b5ff}@media(max-width:650px){.stv2-mixed{grid-template-columns:1fr}}@media(max-width:550px){.stv2-grid{grid-template-columns:1fr}.stv2-table{font-size:12px}}.stv2-map-filter{min-width:0}.stv2-map-filter>strong{display:block}.stv2-map-rotation-details>summary{cursor:pointer;padding:10px 0;min-height:24px}.stv2-map-rotation-details>summary:focus-visible{outline:2px solid #9bd8ff}@media(max-width:420px){.stv2-map-filter{width:100%}.stv2-map-filter .stv2-tabs button{flex:1 0 auto}.stv2-map-leaders button{display:block;width:100%;text-align:left}}.stv2 .stv2-map-grid{grid-template-columns:repeat(auto-fill,minmax(112px,1fr));gap:4px}.stv2 .stv2-map-tile{min-height:44px!important;padding:4px 6px;font-size:12px;gap:1px}.stv2 .stv2-map-tile strong{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.stv2-breadth{display:grid;gap:4px;margin:6px 0}.stv2-breadth-bar{display:flex;height:22px;border-radius:5px;overflow:hidden;background:#303f56}.stv2-breadth-bar span{display:flex;align-items:center;justify-content:center;font-size:11px;color:#fff;min-width:0;overflow:hidden;white-space:nowrap}.stv2-breadth-bins{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:3px;align-items:end;height:46px}.stv2-breadth-bins i{display:block;border-radius:3px 3px 0 0;min-height:2px}.stv2-breadth-labels{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:3px;font-size:10px;color:#b6c5d9;text-align:center}@media(max-width:420px){.stv2 .stv2-map-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}';
 function saveDisplay(){try{localStorage.setItem(UI_KEY,JSON.stringify({market:manualMarket?market:null,mode,period,category}))}catch{}}
 function restoreDisplay(){try{const state=JSON.parse(localStorage.getItem(UI_KEY)||'null');if(!state||typeof state!=='object')return;if(['KR','US','MIX'].includes(state.market)){market=state.market;manualMarket=true}if(['day','swing'].includes(state.mode))mode=state.mode;if(['theme','industry'].includes(state.category))category=state.category;period=mode==='swing'&&['5d','20d','60d'].includes(state.period)?state.period:'1d'}catch{}}
 // An obsolete selection must not block the newest one. The shared transport
 // keeps actual Worker leases until the in-flight network request settles.
 function supersedeAnalytics(resetMap=true){
  if(resetMap)mapPeriod=null;
  mapSelection=null;
  leaveDetail();
  if(selectionTimer!==null){clearTimeout(selectionTimer);selectionTimer=null}
  analysisVersion++;
  for(const job of marketJobs.values())job.controller.abort();
  marketJobs.clear();marketErrors.clear();
  analysisBusy=false;
  analysisKey='';
  analysisError='';priorPreview=null;
 }
 // A short trailing-edge delay merges rapid UI changes into one last-choice
 // read. Manual refresh and initial mounting remain immediate.
 function scheduleAnalytics(){
  if(selectionTimer!==null)clearTimeout(selectionTimer);
  selectionTimer=setTimeout(()=>{selectionTimer=null;if(active)void loadAnalytics()},160);
 }
 function chooseMarket(next){if(!['KR','US','MIX'].includes(next))return false;if(next!==market)supersedeAnalytics();manualMarket=true;market=next;analysisError='';saveDisplay();draw();if((next==='KR'||next==='MIX')&&category==='theme'&&!data().length)void reload();scheduleAnalytics();return false}
 function tabs(parent,options,get,set){const box=make('div',undefined,'stv2-tabs');options.forEach(([value,label])=>{const b=button(label,()=>{const next=set(value);if(next!==false)draw()});b.setAttribute('aria-pressed',String(get()===value));box.append(b)});parent.append(box)}
 function previewReady(){
   if(active&&market==='KR'&&category==='theme'&&period==='1d'&&mode==='day'){draw()}
 }
 function data(){if(themeSaved())return savedThemeDay.rows;return typeof THM!=='undefined'&&Array.isArray(THM)?THM:[]}
 function holdings(){const codes=new Set();let snap;try{snap=ctxRef?.snapshot()}catch{return codes}if(!snap||!Array.isArray(snap.details)||!Array.isArray(snap.result?.rows)||snap.details.length!==snap.result.rows.length)return codes;for(let i=0;i<snap.details.length;i++){const d=snap.details[i],a=snap.result.rows[i],code=String(d?.code||'').trim();if(!/^[0-9][0-9A-Z]{5}$/.test(code)||d.market!=='domestic'||d.currency!=='KRW'||d.draft||!a?.identity||a.issues?.includes('IDENTITY_UNKNOWN')||!Number.isFinite(d.quantity)||d.quantity<=0)continue;codes.add(code)}return codes}
 function themeRows(t){const reuse=root.MYInvestKrThemePresentationV1;if(reuse)return reuse.rows(t);return Array.isArray(t.rows)?t.rows.filter(r=>r&&/^[0-9][0-9A-Z]{5}$/.test(String(r.code))):[]}
 function themeSelectionStamp(list){
  return JSON.stringify(list.slice(0,6).map(t=>[String(t.no),themeRows(t).slice()
   .sort((a,b)=>(safeNumber(b.val)||0)-(safeNumber(a.val)||0)).slice(0,5).map(r=>r.code)]));
 }
 function nameFor(code){const id=String(code||'').trim().toUpperCase(),reuse=root.MYInvestKrThemePresentationV1;if(reuse){const publicName=reuse.name(data(),id);if(publicName)return publicName}else for(const t of data()){for(const row of themeRows(t)){if(String(row.code).trim().toUpperCase()===id&&typeof row.name==='string'&&row.name.trim()&&row.name.trim()!==id)return row.name.trim()}}let snap;try{snap=ctxRef?.snapshot()}catch{}if(Array.isArray(snap?.details)){const h=snap.details.find(x=>String(x?.code||'').trim().toUpperCase()===id&&!x.draft&&typeof x.name==='string'&&x.name.trim()&&x.name.trim()!==id);if(h)return h.name.trim()}return null}
 function displayName(code){const name=nameFor(code);return name?name+' ('+code+')':code+' · 종목명 미확인'}
 function ranking(){const reuse=root.MYInvestKrThemePresentationV1;if(reuse)return reuse.rank(data());return data().filter(t=>t&&t.name&&safeNumber(t.sc)!==null&&safeNumber(t.rate)!==null).slice().sort((a,b)=>b.sc-a.sc||b.rate-a.rate)}
 function metrics(t){const reuse=root.MYInvestKrThemePresentationV1;if(reuse)return reuse.breadth(t);const rows=themeRows(t),priced=rows.filter(r=>safeNumber(r.rate)!==null),up=priced.filter(r=>r.rate>0).length,down=priced.filter(r=>r.rate<0).length,flat=priced.length-up-down,turnover=rows.filter(r=>safeNumber(r.val)!==null).reduce((sum,r)=>sum+r.val,0),coverage=rows.filter(r=>safeNumber(r.val)!==null).length;return {count:rows.length,priced:priced.length,up,down,flat,breadth:priced.length?up/priced.length*100:null,turnover:coverage?turnover:null,coverage}}
 function leaderRows(t){const reuse=root.MYInvestKrThemePresentationV1;if(reuse)return reuse.leaders(t);return themeRows(t).filter(r=>safeNumber(r.rate)!==null).slice().sort((a,b)=>(safeNumber(b.val)||0)-(safeNumber(a.val)||0)||b.rate-a.rate)}
 function dashboard(){const items=ranking();if(!items.length)return;const panel=make('section',undefined,'stv2-overview'),title=make('h3','당일 주도 테마 · 관측 요약');panel.append(title,make('p','네이버 수신 후보 '+items.length+'개 · 관측시각 미확인 · 수신 '+(themeAt()?new Date(themeAt()).toLocaleString('ko-KR'):'미확인')+' · 기간: 당일만','stv2-muted'));const cards=make('div',undefined,'stv2-grid');for(const t of items.slice(0,4)){const m=metrics(t),c=button('',()=>detail(t));c.className='stv2-card';c.style.textAlign='left';c.append(make('strong',t.name),make('p','테마 등락률 '+pct(t.rate)+' · 강도 '+Math.round(t.sc)+'/100'),make('p','구성종목 상승 '+m.up+' / 하락 '+m.down+' / 보합 '+m.flat+' · 등락 확인 '+m.priced+'/'+m.count,'stv2-muted'),make('p','상승비율 '+(m.breadth===null?'미확인':m.breadth.toFixed(1)+'%')+' · 구성종목 거래대금 '+(m.turnover===null?'미확인':m.turnover.toLocaleString('ko-KR'))+' (원천 단위 확인 필요)','stv2-muted'));cards.append(c)}const all=items.flatMap(t=>leaderRows(t).slice(0,5).map(r=>({...r,theme:t.name}))),seen=new Set(),leaders=all.sort((a,b)=>(safeNumber(b.val)||0)-(safeNumber(a.val)||0)).filter(r=>{if(seen.has(r.code))return false;seen.add(r.code);return true}).slice(0,8);panel.append(make('h3','거래대금 상위 관심후보 · 수신 테마 구성종목'));if(leaders.length){const table=make('table',undefined,'stv2-table'),header=make('tr');['종목명 (코드)','테마','등락률','거래대금','분석'].forEach(x=>header.append(make('th',x)));table.append(header);for(const r of leaders){const tr=make('tr');tr.append(make('td',displayName(r.code)),make('td',r.theme),make('td',pct(r.rate)),make('td',safeNumber(r.val)===null?'미확인':r.val.toLocaleString('ko-KR')));const td=make('td');td.append(button('종목분석',()=>{if(window.MYInvestStockSelection)window.MYInvestStockSelection.open(r.code,{peek:false,name:nameFor(r.code)||'',theme:r.theme,mode,period,source:'theme',rank:themeSaved()?null:ranking().findIndex(t=>t.name===r.theme)+1,strength:themeSaved()?null:(ranking().find(t=>t.name===r.theme)?.sc??null),themeReturn:themeSaved()?null:(ranking().find(t=>t.name===r.theme)?.rate??null)});else notice.textContent='종목분석 연결을 확인하세요.'}));tr.append(td);table.append(tr)}panel.append(tableScroll(table))}panel.append(make('p','거래대금 상위 관심후보는 수신된 테마의 구성종목 일부를 대상으로 하며, 가격 상승 또는 초과수익이 확인된 주도주라는 뜻은 아닙니다. 전체 시장 순위·기관/외국인 순매수·실시간 AI 추천이 아니고 중복 종목은 제거했습니다.','stv2-muted'));list.append(panel)}
 async function reload({force=false,resume=true}={}){
  if(loading||!active||!ctxRef)return;
  const release=root.MYInvestForegroundRead?.()||(()=>{}),epoch=analysisVersion;
  const priorData=data(),cache=themeDayCache(),ctx=ctxRef,session=ordinaryScope('KR');
  const current=()=>active&&ctxRef===ctx&&epoch===analysisVersion&&ctx.authenticated?.()===true;
  const timing=market==='KR'&&category==='theme'&&period==='1d'&&mode==='day'?
    root.MYInvestWebPerformance?.dataStart('themes','KR','day',{period:1,existingValid:data().length>0}):null;
  if(timing?.analysisId!=null){view.dataset.analysisRun=String(timing.analysisId);view.dataset.analysisStage='started'}
  loading=true;loadError='';notice.textContent='국내 테마 원천 데이터 새로고침 중…';
  let ok=false,outcome='failed';
  try{
   const read=typeof THM_COMPLETE_READ==='undefined'?null:THM_COMPLETE_READ;
   if(cache&&!force&&typeof THM_STATUS!=='undefined'&&THM_STATUS?.kind!=='partial'&&!(read&&dayFresh(dayRecord('theme',read)))){
    const stored=await cache.readKrDay('theme',session).catch(()=>null);
    if(!current())return;
    if(dayFresh(stored)){savedThemeDay=stored;view.dataset.krDaySource='storage';ok=true;outcome='ready';return}
   }
   const status=await ctx.sectors(force||!!(cache&&read&&!dayFresh(dayRecord('theme',read))),cache?{maxAge:dayTTL(),scopeKey:session}:undefined);
   if(status==='partial'){
    loadError='테마 구성종목 일부 수신 실패 · '+(priorData.length?'이전 수신 순위를 유지합니다.':'종합 순위를 표시하지 않습니다.');
    outcome='partial';return;
   }
   if(status==='ready'&&current()&&!themeSaved()&&priorData.length&&
      themeSelectionStamp(priorData)!==themeSelectionStamp(data()))
    root.MYInvestPublicSectorEvidenceV1?.sourceScopeChanged('KR','theme');
   if(cache&&current()){
    const fresh=typeof THM_COMPLETE_READ==='undefined'?null:THM_COMPLETE_READ;
    if(data()!==priorData||fresh){savedThemeDay=null;view.dataset.krDaySource='provider'}
    if(fresh){
     const record=dayRecord('theme',fresh);
     if(dayFresh(record))void cache.rememberKrDay(record,'theme').catch(()=>{});
    }
   }
   ok=true;outcome='ready';
  }
  catch{outcome=priorData.length?'stale':'failed';loadError='테마 데이터 수신 실패 · '+(priorData.length?'이전 수신 자료 유지':'중계와 네이버 원천 상태를 확인하세요.')}
  finally{
   loading=false;
   if(active&&epoch===analysisVersion)timing?.complete();
   if(active)draw();
   if(active&&epoch===analysisVersion&&timing){
    if(ok&&data()!==priorData&&data().length)timing.first();
    if(timing.analysisId!=null){view.dataset.analysisRun=String(timing.analysisId);view.dataset.analysisStage='final'}
    timing.finalDom();
   }
   if(active&&epoch===analysisVersion&&krDay()&&category==='theme'&&view.dataset)view.dataset.krDayOutcome=outcome;
   timing?.end(!active||epoch!==analysisVersion?'cancelled':outcome);
   if(active&&resume&&!(krDay()&&category==='theme'))void loadAnalytics();
   release();
  }
 }

 function keyFor(which=market){return which+':'+period+':'+mode+':'+category}
 async function loadAnalytics(force=false,requestedMarket=market,requestedAt){
   if(requestedMarket==='MIX'){await Promise.allSettled([loadAnalytics(force,'US',requestedAt),loadAnalytics(force,'KR',requestedAt)]);return}
   const market=requestedMarket;
  if(!active||!ctxRef||!ctxRef.publicConnected?.()||marketJobs.has(market)||(market==='KR'&&loading))return;
  if(market==='KR'&&period==='1d'&&mode==='day'){
   if(category==='industry'&&(!industryRows.length||(krDay()&&dayCache()&&!dayFresh(industryRead))))void loadIndustries(force);
   if(category==='theme'&&krDay()&&themeDayCache()&&!force&&!loading&&!dayFresh(savedThemeDay)){
    const read=typeof THM_COMPLETE_READ==='undefined'?null:THM_COMPLETE_READ;
    if(!read||!dayFresh(dayRecord('theme',read)))void reload({resume:false});
   }
   return;
  }
  if(market==='KR'&&category==='theme'&&savedThemeDay){
   const scope=ctxRef,version=analysisVersion;await reload({force:true,resume:false});
   if(!active||ctxRef!==scope||version!==analysisVersion||marketJobs.has(market))return;
   const source=typeof THM_COMPLETE_READ!=='undefined'?THM_COMPLETE_READ:null;
   if(typeof THM_STATUS!=='undefined'&&THM_STATUS?.kind!=='ready'||!source||!dayFresh(dayRecord('theme',source))){
    analysisError='국내 스윙 구성종목 미확인 · 현재 원천 조회를 다시 시도하세요.';draw();return;
   }
   savedThemeDay=null;
  }
  if(market==='KR'&&category==='industry'&&savedIndustryDay){savedIndustryDay=null;industryRows=[];industryReceived=null;industryRead=null}
  const key=keyFor(market),viewKey=keyFor(),cached=analytics.get(key);
  const ttlKey=period==='1d'?'industryDay':'swing'+PERIODS[period];
  const ttl=root.MYInvestDataFreshnessPolicyV1?.TTL_MS[ttlKey]??0;
  const unchanged=cached?.inputs instanceof Map&&[...cached.inputs].every(([symbol,old])=>{
   const latest=SERIES_CACHE.get(symbol);
   return latest?sameAnalysisInput(latest.value,old):cached.restoredCount>0;
  })&&within(cached.oldestRead,historyTTL())&&ordinaryScope(market)===cached.session;
  if(!force&&cached?.terminalStatus==='ready'&&unchanged&&within(cached.received,ttl))return;
  analysisBusy=true;analysisError='';analysisKey=key;marketErrors.delete(market);
  const generation=analysisVersion,controller=new AbortController(),job={controller,startedAt:Date.now()};
  marketJobs.set(market,job);
  const current=()=>active&&generation===analysisVersion&&marketJobs.get(market)===job&&keyFor(market)===key&&!controller.signal.aborted;
  const fail=message=>{marketErrors.set(market,message);if(viewKey===key)analysisError=message};
  const release=root.MYInvestForegroundRead?.()||(()=>{});
  const existing=analytics.get(key),hasRows=x=>Boolean(x?.rows?.length||x?.themes?.length);
  const timing=root.MYInvestWebPerformance?.dataStart(category==='industry'?'sectors':'themes',market,mode,
   {period:PERIODS[period],existingValid:hasRows(existing),requestedAt});
  let outcome='failed',hasNewOutput=false,scheduledDeferral=false,stage='setup',reason=null;
  const visible=()=>current()&&keyFor()===viewKey;
  const panelMeter=()=>visible()&&detailSelection===null&&(viewKey===key||market==='US');
  const stamp=stage=>{if(panelMeter()&&timing?.analysisId!=null){
   view.dataset.analysisRun=String(timing.analysisId);view.dataset.analysisStage=stage;
  }};
  stamp('started');
  const previewCriteria={market,group:category,period};
  const previewStore=ctxRef.development?.()===true?root.MYInvestFinalPublicSeriesIdbV1:null;
  const closedPolicy=root.MYInvestSectorClosedPreviewV1;
  // In MIX, a proven US close changes only the US lane. Korean data still
  // has to follow its own ordinary path, regardless of the US calendar.
  const closed=!force&&previewStore&&market==='US'?closedPolicy?.session(market):null;
  if(viewKey===key&&!closed&&!force&&!hasRows(existing)&&previewStore)void previewStore.readPreview(previewCriteria).then(record=>record||serverPreviewRead(previewCriteria)).then(record=>{
   if(record&&visible()&&!priorPreview?.deferred&&!hasRows(analytics.get(key))){
    priorPreview={key,record};draw();
   }
  }).catch(()=>{});
  const scope=ctxRef,context=Object.create(scope),fallbackReads=Object.create(null),reasonBySymbol=new Map();
  context.signal=controller.signal;
  context.seriesRead=(url,options)=>{
   const symbol=decodeURIComponent(new URL(url).pathname.split('/').at(-1));
   // This counter is physical chart actions started by this run, not joined
   // subscribers or actual upstream invocations (recorded by the relay).
   const reason=reasonBySymbol.get(symbol)||'cold-or-unavailable';
   fallbackReads[reason]=(fallbackReads[reason]||0)+1;
   return scope.data.publicRead(url,{...options,throwReadError:true});
  };
  context.data={...scope.data,publicRead:url=>scope.data.publicRead(url,{signal:controller.signal})};
  // Themes overlap. Force at most one physical read per exact symbol in
  // this refresh, even once the symbol's global pending job has completed.
  const inputs=new Map(),readTimes=new Map(),inputVersions=new Map(),batch=new Map();
  const session=ordinaryScope(market),restored=new Map(),loadedPairs=new Map();
  let restoredCount=0,mathematicsReused=0;
  const chart=symbol=>{
   if(batch.has(symbol))return batch.get(symbol);
   const p=(async()=>{
    const saved=restored.get(symbol),now=Date.now(),memory=SERIES_CACHE.get(symbol);
    // Prefer a newer live result; keep the actual original receipt timestamp.
    if(!force&&saved&&now>=saved.readAt&&now-saved.readAt<historyTTL()&&(!memory||memory.at<saved.readAt||(memory.at===saved.readAt&&memory.ordinarySession===session&&memory.restored===true))){
     if(controller.signal.aborted)throw readCancelled();
     const source=saved.series,quoteFresh=ordinaryQuoteFresh(source,now);
     const value=immutableSeries({...source,currentPrice:quoteFresh?source.currentPrice:null,
      currentObservedAt:quoteFresh?source.currentObservedAt:null});
     if(!SERIES_PENDING.has(symbol)&&current())
      SERIES_CACHE.set(symbol,{at:saved.readAt,value,request:seriesRequest,ordinarySession:session,market,restored:true});
     inputs.set(symbol,value);inputVersions.set(symbol,EVIDENCE_VERSIONS.get(value)??root.MYInvestPublicSectorEvidenceV1?.version(symbol)??0);readTimes.set(symbol,saved.readAt);restoredCount++;root.MYInvestWebPerformance?.dataUse?.('sector','restore_hit');return value;
    }
    reasonBySymbol.set(symbol,force?'manual-no-verified-delta':
     (saved||memory||loadedPairs.has(symbol)?'stale-no-verified-delta':'cold-or-unavailable'));
    const value=await series(context,symbol,{refresh:force});
    inputs.set(symbol,value);inputVersions.set(symbol,EVIDENCE_VERSIONS.get(value)??root.MYInvestPublicSectorEvidenceV1?.version(symbol)??0);readTimes.set(symbol,SERIES_CACHE.get(symbol)?.at??0);return value;
   })();
   batch.set(symbol,p);return p;
  };
  function comparison(value,benchmark,n){
   // A disk pack is reusable only for the exact verified inputs seen in this
   // execution (fresh ordinary retention or independently refreshed network).
   let byBench=ALIGNED_BY_PAIR.get(value);
   if(!byBench){byBench=new WeakMap();ALIGNED_BY_PAIR.set(value,byBench)}
   let pair=loadedPairs.get(value.symbol);
   if(!pair){
    const oldValue=existing?.inputs?.get(value.symbol),oldBenchmark=existing?.benchmarkSeries;
    const prior=oldValue&&oldBenchmark&&ALIGNED_BY_PAIR.get(oldValue)?.get(oldBenchmark);
    if(prior)pair={value:oldValue,benchmark:oldBenchmark,windows:STANDARD_WINDOWS.map(days=>prior[days])};
   }
   if(!byBench.has(benchmark)&&pair&&sameAnalysisInput(value,pair.value)&&sameAnalysisInput(benchmark,pair.benchmark)){
    const pack=Object.fromEntries(STANDARD_WINDOWS.map((days,i)=>[days,pair.windows[i]&&Object.freeze(pair.windows[i])]));
    byBench.set(benchmark,Object.freeze(pack));mathematicsReused++;root.MYInvestWebPerformance?.dataUse?.('sector','unchanged_analysis');
   }
   return alignedWindow(value,benchmark,n);
  };
  try{
   draw();
   if(market==='KR'&&category==='theme'&&!ranking().length){
    stage='membership';
    await reload({resume:false});
    if(!current())return;
    if(!ranking().length)throw Error('MEMBERSHIP_UNAVAILABLE');
   }
   stage='benchmark';
   if(closed){
    const displayed=await previewStore.readPreview(previewCriteria,{closedDisplay:true}).catch(()=>null);
    if(!current())return;
    if(closedPolicy.matches(displayed,closed)){
     // Deliberately do not register old data as current strategy context.
     root.MYInvestWebPerformance?.dataUse?.('sector','dated_reference');
     priorPreview={key,record:displayed,deferred:true};scheduledDeferral=true;outcome='stale';
     if(view?.dataset)view.dataset.sectorClosedReuse='dated-existing';
     return;
    }
    // Preserve the normal dated-preview UX while a real validation runs; the
    // extended off-hours lookup does not extend an ordinary display's TTL.
    if(viewKey===key&&displayed&&within(displayed.received,ttl)&&visible()&&!hasRows(analytics.get(key))){
     priorPreview={key,record:displayed};draw();
    }
   }
   if(panelMeter()&&view?.dataset)delete view.dataset.sectorClosedReuse;
   if(priorPreview?.key===key&&priorPreview.deferred)priorPreview={...priorPreview,deferred:false};
   const ordinary=previewStore?.readGeneralSector?.(previewCriteria).catch(()=>null);
   const n=PERIODS[period],benchmarkSymbol=market==='US'?'SPY':'^KS11';
   const benchmarkJob=ordinary?(async()=>{
    const saved=await ordinary;
    let needsRecovery=true;
    if(saved&&saved.session===session&&!controller.signal.aborted){
     const now=Date.now(),savedIndex=new Map(saved.series.map(r=>[r.series.symbol,r]));
     for(const [symbol,row] of savedIndex)restored.set(symbol,row);
     for(const pair of saved.pairs)loadedPairs.set(pair.symbol,{windows:pair.windows,
      value:savedIndex.get(pair.symbol).series,benchmark:savedIndex.get(pair.reference).series});
     needsRecovery=saved.series.some(r=>now<r.readAt||now-r.readAt>=historyTTL());
    }
    if(!force&&needsRecovery&&!controller.signal.aborted){
     const recovery=await previewStore.readSectorRecovery?.(previewCriteria).catch(()=>null);
     if(recovery?.session===session&&!controller.signal.aborted){
      for(const row of recovery.series){
       const current=restored.get(row.series.symbol);
       if(!current||current.readAt<row.readAt)restored.set(row.series.symbol,row);
      }
     }
    }
    return chart(benchmarkSymbol);
   })():chart(benchmarkSymbol);
   const industryJob=market==='KR'&&category==='industry'&&!industryRows.length?loadIndustries(force):undefined;
   const codesJob=market==='KR'&&(typeof EXT_MASTER==='undefined'||!EXT_MASTER)&&typeof loadExternalMaster==='function'?loadExternalMaster():undefined;
   let usUniverseUnavailable=false;
   const universeJob=market==='US'&&category==='theme'?usUniverse().catch(()=>{usUniverseUnavailable=true;return {themes:[]}}):undefined;
   const [benchmark]=await Promise.all([benchmarkJob,industryJob,codesJob]);
   if(market==='KR'&&category==='industry'&&!industryRows.length)throw Error('INDUSTRY_UNAVAILABLE');
   const base=ret(benchmark.bars,n);
   if(base===null)throw Error('BENCHMARK_HISTORY_MISSING');
   if(!current())return;
   stage='constituents';
   const rows=[],failures=[],themes=[];
   // Publish each independently validated sample as it completes. A partial
   // panel is explicitly non-final and is never exported to strategy rankings.
   function publishPartial(newOutput=true){
     if(!current())return;
     if(!rows.length&&!themes.length&&hasRows(existing))return; // Keep verified old data until actual replacements.
     analytics.set(key,{category,benchmarkSeries:benchmark,rows:rows.slice().sort((a,b)=>b.relative-a.relative),
       benchmark:base,benchmarkSymbol,received:Date.now(),period,market,failures:failures.slice(),
       themes:themes.slice().sort((a,b)=>b.relative-a.relative),asof:benchmark.last,strictRotation:null,partial:true});
     draw();if(newOutput&&panelMeter()&&(rows.length||themes.length)){hasNewOutput=true;stamp('new-value');timing?.first()}
   }
   publishPartial();
   if(market==='US'){
    // The US theme view must not download eleven sector ETF series hidden
    // behind a collapsed reference. They remain available in industry mode.
    if(category==='industry'){
     // Retry only failed ETF inputs when the already verified series and
     // benchmark are identical and still within this analysis window's TTL.
     if(!force&&existing?.terminalStatus==='partial'&&existing.benchmarkSeries===benchmark&&
        within(existing.received,ttl)){
      for(const row of existing.rows){
       if(SERIES_CACHE.get(row.symbol)?.value!==row.v)continue;
       rows.push(row);inputs.set(row.symbol,row.v);
       readTimes.set(row.symbol,SERIES_CACHE.get(row.symbol)?.at??0);
       inputVersions.set(row.symbol,EVIDENCE_VERSIONS.get(row.v)??root.MYInvestPublicSectorEvidenceV1?.version(row.symbol)??0);
      }
      if(rows.length)publishPartial(false);
     }
     const kept=new Set(rows.map(row=>row.symbol));
     await poolLimited(US_SECTORS.filter(([symbol])=>!kept.has(symbol)),3,async ([symbol,name])=>{try{if(!current())return;const v=await chart(symbol);const aligned=comparison(v,benchmark,n);if(v.instrumentType!=='ETF'){failures.push({symbol,reason:'ETF_IDENTITY_MISMATCH'});return}if(aligned&&v.currency==='USD'){rows.push({symbol,name,...aligned,coverage:'ETF',v});hasNewOutput=true;if(rows.length===1)publishPartial()}else failures.push({symbol,reason:v.bars.length<=n?'INSUFFICIENT_HISTORY':'DATE_MISMATCH'})}catch{failures.push({symbol,reason:'SERIES_UNAVAILABLE'})}});
    }
    const universe=universeJob?await universeJob:{themes:[]};
    if(usUniverseUnavailable)failures.push({symbol:'US_THEMES',reason:'UNIVERSE_UNAVAILABLE'});
    await poolLimited(universe.themes,2,async t=>{
     if(!current())return;const sample=[];
     await poolLimited(t.instruments,2,async stock=>{if(!current())return;try{const v=await chart(stock.symbol);if(v.instrumentType!=='EQUITY'||v.exchange!==stock.exchange)throw Error('IDENTITY_MISMATCH');const aligned=comparison(v,benchmark,n);if(aligned)sample.push({symbol:stock.symbol,name:stock.name,...aligned,currentPrice:ordinaryQuoteFresh(v)?v.currentPrice:null,currentObservedAt:ordinaryQuoteFresh(v)?v.currentObservedAt:null,returns:Object.fromEntries([1,5,20,60].map(days=>[days,comparison(v,benchmark,days)?.change??null])),relativeByPeriod:Object.fromEntries([1,5,20,60].map(days=>[days,comparison(v,benchmark,days)?.relative??null]))});else failures.push({symbol:stock.symbol,reason:'DATE_MISMATCH'})}catch{failures.push({symbol:stock.symbol,reason:'SERIES_UNAVAILABLE'})}});
     const quality=root.SectorInsights.sampleBreadth(sample,t.instruments.length);
      if(quality.rankable){const change=sample.reduce((a,x)=>a+x.change,0)/sample.length;themes.push({...t,sample,change,relative:change-base,asof:benchmark.last,quality})}
      else failures.push({symbol:t.id,reason:'SAMPLE_COVERAGE_INSUFFICIENT'});
      publishPartial();
    });
   }else{
    const themes=(category==='industry'?industryRows:ranking()).slice(0,6);
    await poolLimited(themes,2,async t=>{
     if(!current())return;
     let memberRows;
     try{
      if(category==='industry'){
       const group=String(t.no),prior=krMembers.get(group),age=Date.now()-(prior?.receivedAt??0);
       const ttl=root.MYInvestDataFreshnessPolicyV1?.TTL_MS.industryDay??0;
       const membership=!force&&prior&&age>=0&&age<ttl?prior:await root.IndustryData.read(context,t.no,force);
       if(!current())return;
       const selected=list=>list.slice().sort((a,b)=>(safeNumber(b.val)||0)-(safeNumber(a.val)||0)).slice(0,5).map(r=>r.code);
       if(prior&&JSON.stringify(selected(prior.rows))!==JSON.stringify(selected(membership.rows)))
        root.MYInvestPublicSectorEvidenceV1?.sourceScopeChanged('KR','industry');
       krMembers.set(group,membership);memberRows=membership.rows;rememberMapIndustry(t,membership);
      }else memberRows=themeRows(t);
     }catch{failures.push({symbol:String(t.no),reason:'MEMBERSHIP_UNAVAILABLE'});return}
     const stocks=memberRows.slice().sort((a,b)=>(safeNumber(b.val)||0)-(safeNumber(a.val)||0)).slice(0,5),results=[];
     await poolLimited(stocks,2,async stock=>{
      if(!current())return;
      const listing=typeof EXT_MASTER!=='undefined'?EXT_MASTER?.byCode?.get(stock.code):null;const suffix=listing?.market==='KOSPI'?'.KS':listing?.market==='KOSDAQ'?'.KQ':null;if(!suffix){failures.push({symbol:stock.code,reason:'IDENTITY_UNKNOWN'});return;}
      for(const verifiedSuffix of [suffix]){try{const v=await chart(stock.code+verifiedSuffix);if(v.currency!=='KRW'||!(/KSC|KOE|KOSPI|KOSDAQ|KRX|SEOUL/i.test(v.exchange||'')))continue;const aligned=comparison(v,benchmark,n);if(aligned){results.push({...aligned,symbol:stock.code,name:stock.name,v});break}else failures.push({symbol:stock.code,reason:v.bars.length<=n?'INSUFFICIENT_HISTORY':'DATE_MISMATCH'})}catch{failures.push({symbol:stock.code,reason:'SERIES_UNAVAILABLE'})}}
     });
     const quality=root.SectorInsights.sampleBreadth(results,stocks.length);
     if(quality.rankable){const change=results.reduce((a,x)=>a+x.change,0)/results.length;rows.push({symbol:String(t.no),name:t.name,change,relative:change-base,asof:Math.min(...results.map(x=>x.asof)),coverage:quality.observed+'/'+quality.expected+'개 구성종목 동일가중 표본',sample:results,quality})}
     else failures.push({symbol:String(t.no),reason:'SAMPLE_COVERAGE_INSUFFICIENT'});
     publishPartial();
    });
   }
   if(!current())return;
   outcome=rows.length||themes.length?failures.length?'partial':'ready':'failed';
   if(outcome==='failed')reason='NO_VERIFIED_SAMPLE';
   if(outcome==='ready'&&restoredCount===0){
   if(category==='industry')root.InvestWorkflow?.registerThemes(rows.map((r,i)=>({kind:'industry',proxy:market==='US'?'ETF':null,market,name:r.name,rank:i+1,themeReturn:r.change,relativeStrength:r.relative,themeReceivedAt:Date.now(),observedAt:r.asof,benchmark:benchmarkSymbol,dataScope:market==='US'?'us_sector_etf':'kr_industry_sample',coveragePct:r.quality?.coverage==null?null:r.quality.coverage*100,stocks:r.v?[{symbol:r.symbol,name:r.name,market,stockReturn:r.change,stockRelativeStrength:r.relative}]:(r.sample||[]).map(x=>({symbol:x.symbol,name:x.name,market,stockReturn:x.change,stockRelativeStrength:x.relative}))})));else root.InvestWorkflow?.registerThemes(market==='US'?themes.sort((a,b)=>b.relative-a.relative).map((t,i)=>({name:t.name,market:'US',rank:i+1,strength:null,themeReturn:t.change,relativeStrength:t.relative,themeReceivedAt:Date.now(),observedAt:t.asof,benchmark:'SPY',dataScope:'us_theme_sample',coveragePct:t.quality?.coverage==null?null:t.quality.coverage*100,stocks:t.sample.map(r=>({symbol:r.symbol,name:r.name,market:'US',stockReturn:r.change,stockRelativeStrength:r.relative}))})):ranking().map((t,i)=>({name:t.name,market:'KR',rank:i+1,strength:t.sc,themeReturn:t.rate,themeReceivedAt:typeof THM_AT!=='undefined'?THM_AT:null,benchmark:'^KS11',dataScope:'kr_theme_daily',stocks:themeRows(t).map(r=>({symbol:r.code,name:r.name,market:'KR',stockReturn:safeNumber(r.rate)}))})));
   }
   const strictRotation=restoredCount===0&&market==='US'&&root.MYInvestSectorCacheRotationBridge?.evaluate?
    root.MYInvestSectorCacheRotationBridge.evaluate({market,benchmark,rows,
     nowDay:root.MYInvestExchangeSessionProof?.localDay(Date.now(),'America/New_York')}):null;
   if(rows.length||themes.length||!hasRows(existing))analytics.set(key,{category,benchmarkSeries:benchmark,rows:rows.sort((a,b)=>b.relative-a.relative),benchmark:base,benchmarkSymbol,received:Date.now(),period,market,failures,themes:themes.sort((a,b)=>b.relative-a.relative),asof:benchmark.last,strictRotation,
    terminalStatus:outcome,inputs,session,restoredCount,mathematicsReused,oldestRead:Math.min(...readTimes.values())});
   let durableEvidence=null;
   if(outcome==='ready'&&previewStore&&visible()){
    const data=analytics.get(key);
    const evidence={status:'ready',market,group:category,period,
     formula:root.MYInvestSectorPublicPreviewV1?.FORMULA,observedAt:data.asof,inputsReceivedAt:data.oldestRead,
     analysisAt:data.received,session,benchmark:benchmarkSymbol,inputVersions:Object.fromEntries(inputVersions),rows:(market==='US'&&category==='theme'?data.themes:data.rows)
      .map(row=>({name:row.name,change:row.change,relative:row.relative,
       members:row.v?[row.symbol]:(row.sample||[]).map(x=>x.symbol)}))};
    if(root.MYInvestPublicSectorEvidenceV1?.publish(evidence))durableEvidence=evidence;
   }
   let ordinaryWrite=Promise.resolve();
   if(outcome==='ready'&&previewStore&&visible()&&restoredCount<inputs.size){
    const packs=[];
    for(const [symbol,value] of inputs){
     const pack=ALIGNED_BY_PAIR.get(value)?.get(benchmark);
     if(symbol!==benchmarkSymbol&&pack)packs.push({symbol,reference:benchmarkSymbol,
      windows:STANDARD_WINDOWS.map(days=>pack[days])});
    }
    const ordinaryData={kind:'ordinary-app-validated',market,group:category,
     formula:root.MYInvestSectorPublicPreviewV1?.FORMULA,at:Date.now(),session,
     series:[...inputs].map(([symbol,series])=>({series,readAt:readTimes.get(symbol)})),pairs:packs};
    ordinaryWrite=previewStore.rememberGeneralSector?.(ordinaryData,previewCriteria).catch(()=>{})??Promise.resolve();
   }
   if(outcome==='partial'&&previewStore&&visible()&&restoredCount<inputs.size){
    // Persist only public inputs actually validated on successful rows, not
    // the partial analysis or a fallback strategy proof. A complete cohort
    // stays independent and takes precedence while fresh.
    const accepted=new Set([benchmarkSymbol]);
    for(const row of rows){
     if(row.v)accepted.add(row.v.symbol);
     for(const stock of row.sample||[])if(stock.v)accepted.add(stock.v.symbol);
    }
    for(const theme of themes)for(const stock of theme.sample)accepted.add(stock.symbol);
    const series=[...inputs].filter(([symbol])=>accepted.has(symbol)).map(([symbol,series])=>({series,readAt:readTimes.get(symbol)}));
    if(series.length>=2)void previewStore.rememberSectorRecovery?.({
     kind:'ordinary-app-validated',market,group:category,formula:root.MYInvestSectorPublicPreviewV1?.FORMULA,
     at:Date.now(),session,series
    },previewCriteria).catch(()=>{});
   }
   if(durableEvidence){
    const cohort=analytics.get(key),token=typeof LS==='function'?LS('invest_session_token'):null;
    const cohortActive=()=>active&&generation===analysisVersion&&analytics.get(key)===cohort&&
     keyFor(market)===key&&(typeof LS!=='function'||token===LS('invest_session_token'));
    const snapshots=[...inputs].map(([symbol,series])=>({series,readAt:readTimes.get(symbol)}));
    void ordinaryWrite.then(async()=>{
     const result=await previewStore.rememberSectorEvidence(previewCriteria,durableEvidence,snapshots,job.startedAt);
     if(result?.status!=='stored'||!cohortActive())return;
     const hash=await root.MYInvestSectorPublicPreviewV1?.evidenceBinding?.(snapshots);
     const tradingDay=root.MYInvestExchangeSessionProof?.localDay(durableEvidence.observedAt,market==='KR'?'Asia/Seoul':'America/New_York');
     if(cohortActive())cohort.contextOrigin=root.InvestWorkflow?.publicOrigin?.({
      kind:'sector-analysis',tradingDay,sourceContentHash:hash,analysisVersion:durableEvidence.formula
     });
    }).catch(()=>{});
   }
   if(outcome==='ready'&&previewStore&&visible()){
    const result=analytics.get(key),observed=result?.asof;
    const publicRows=(market==='US'&&category==='theme'?themes:rows)
     .map(({name,change,relative})=>({name,change,relative}));
    const proof=benchmark.sessionProof,closeDay=proof?.sourceCloseDay,clock=proof?.sourceCloseClock;
    const observation=market==='US'&&closeDay&&inputs.size>1&&restoredCount===0&&[...inputs.values()]
     .every(x=>x.sessionProof?.sourceCloseDay===closeDay&&x.sessionProof?.sourceCloseClock===clock&&x.sessionDates?.at(-1)===closeDay)?
      {day:closeDay,clock}:null;
    const remember=(criteria,projected)=>{const value={
     kind:'prior-public-only',...criteria,rows:projected,observed,received:result.received,observation
    };void serverPreviewSave(value,criteria);return previewStore.rememberPreview(value,criteria).catch(()=>{})};
    void remember(previewCriteria,publicRows);
    // A proven common US close lets us keep the other already-computed
    // horizons as dated display-only snapshots. Never infer a missing window
    // or extend this shortcut to unverified closes, mixed views, or strategy.
    if(observation&&viewKey===key){
     const sources=category==='theme'?themes:rows;
     for(const [targetPeriod,days] of Object.entries(PERIODS)){
      if(targetPeriod===period)continue;
      const targetBase=ret(benchmark.bars,days);
      if(targetBase===null||!Number.isFinite(targetBase))continue;
      const projected=[];
      for(const row of sources){
       if(category==='theme'){
        if(!row.sample.length||row.sample.length!==row.instruments.length)break;
        const values=row.sample.map(stock=>stock.returns[days]);
        if(!values.every(Number.isFinite))break;
        const change=values.reduce((a,b)=>a+b,0)/values.length;
        if(!Number.isFinite(change)||!Number.isFinite(change-targetBase))break;
        projected.push({name:row.name,change,relative:change-targetBase});
       }else{
        const aligned=ALIGNED_BY_PAIR.get(row.v)?.get(benchmark)?.[days];
        if(!aligned||aligned.asof!==observed||!Number.isFinite(aligned.change)||!Number.isFinite(aligned.relative))break;
        projected.push({name:row.name,change:aligned.change,relative:aligned.relative});
       }
      }
      if(projected.length&&projected.length===sources.length)
       void remember({...previewCriteria,period:targetPeriod},projected.sort((a,b)=>b.relative-a.relative));
     }
    }
   }
   if(outcome==='failed'&&visible()&&hasRows(existing)){
    analytics.set(key,{...existing,terminalStatus:'stale'});fail('새 분석 결과 없음 · 기존 검증 결과를 표시합니다.');
   }
  }catch(e){if(current()){
   outcome='failed';reason=e?.code||e?.message;
   if(hasRows(existing))analytics.set(key,{...existing,terminalStatus:'stale'});
   fail('시계열 수신 또는 검증 실패 · 일부 결과가 보이면 최종 순위가 아닙니다.');
  }}
  finally{
   const valid=current(),canStamp=panelMeter();
   if(marketJobs.get(market)===job){marketJobs.delete(market);analysisBusy=marketJobs.size>0}
   if(valid){
    if(outcome==='ready'||outcome==='partial')timing?.complete();draw();
    if(canStamp){
     view.dataset.restoredSeries=String(restoredCount);
     view.dataset.reusedPairs=String(mathematicsReused);
     view.dataset.chartFallbackReads=JSON.stringify(fallbackReads);
     if((outcome==='ready'||outcome==='partial')&&(hasNewOutput||market==='KR'))timing?.first();
     if(timing?.analysisId!=null){view.dataset.analysisRun=String(timing.analysisId);view.dataset.analysisStage='final'}
     timing?.finalDom();
    }
   }
   if(valid&&!scheduledDeferral&&outcome!=='ready')root.MYInvestPublicSectorEvidenceV1?.fail(previewCriteria);
   timing?.end(!valid?'cancelled':outcome,{stage,reason});
   release();
  }
 }
 function analyticsView(){
  const key=keyFor(),data=analytics.get(key);
  if(market==='KR'&&category==='industry'){const titleBar=make('div',undefined,'stv2-industry-head'),refresh=button(industryBusy||analysisBusy?'갱신 중…':'국내 섹터 갱신',refreshCurrent);refresh.disabled=industryBusy||analysisBusy;titleBar.append(make('h3','국내 산업 구성종목 표본 분석'),refresh);list.append(titleBar)}
  if(analysisBusy)list.append(make('p',(analysisKey===key?'실제 일봉 데이터 분석 중…':'이전 요청 정리 후 선택 화면 자료 조회 중…')+' 다른 화면은 계속 이용할 수 있습니다.','stv2-status'));
  if(analysisError)list.append(make('p',analysisError,'stv2-status'));
  if(data?.terminalStatus==='partial')list.append(make('p','일부 자료 확인 실패 · 검증된 결과만 표시 · 신규 전략 근거 미반영','stv2-status'));
  if(data?.terminalStatus==='stale')list.append(make('p','기존 검증 결과 · 최신 확인 필요','stv2-status'));
  if(data?.partial)list.append(make('p','검증된 일부 표본 먼저 표시 · 남은 시계열 조회 중/미완료 · 순위 확정 전, 투자전략 근거 미반영','stv2-status'));
  if((priorPreview?.deferred||(!data?.rows?.length&&!data?.themes?.length))&&priorPreview?.key===key){
   const record=priorPreview.record,section=make('section',undefined,'stv2-saved-preview');
   section.append(make('p',priorPreview.deferred?'최근 관측 마감 자료 · 휴장/정규장 외 자동 조회 보류 · 정정 여부 미확인 · 투자전략에 미반영':
    '이전 저장 결과 · 최신 확인 전 · 투자전략에 미반영','stv2-status'),
    make('p','관측 '+new Date(record.observed).toLocaleDateString('ko-KR'),'stv2-muted'));
   for(const r of record.rows)section.append(make('p',r.name+' · '+pct(r.change)+' / 기준 대비 '+pct(r.relative)));
   list.append(section);
   if(priorPreview.deferred)return;
  }
  if(data?.restoredCount>0)list.append(make('p',
   '일반 조회 저장자료 재사용 · 거래소 확정·정정 승인 아님 · 최초 조회 '+new Date(data.oldestRead).toLocaleString('ko-KR'),
   'stv2-ordinary-cache'));
  if(view?.dataset?.sectorResume==='stale'&&data&&analysisBusy)list.append(make('p','이전 수신 분석 · 유효시간 재확인 중','stv2-status'));
  if(!data){if(!analysisBusy)list.append(button('실제 시계열 조회',()=>void loadAnalytics(true)));return}
  const n=PERIODS[period],label=market==='US'?'미국 11개 섹터 ETF 상대강도':(category==='industry'?'국내 산업 구성종목 표본 분석':'국내 상위 테마 구성종목 표본 분석');
  if(market==='US'&&category==='theme'){
   list.append(make('p','기간 '+PERIODS[period]+'거래일 · SPY 기준 '+pct(data.benchmark)+' · 공통 관측일 '+new Date(data.asof).toLocaleDateString('ko-KR')+' · 검증된 확정 종가 가격수익률 (분배금 제외)','stv2-muted'));
   renderUSThemes(data);
   if(mode==='swing'){const q=quadrantEntries(data,true),host=make('div');list.append(host);root.MYInvestSectorQuadrantV1?.render(host,q.list,{benchmark:'SPY',missing:q.missing,onSelect:p=>quadrantFocus(list,p.name)})}
   const sectorReference=make('details',undefined,'stv2-etfs');
   sectorReference.append(make('summary','참고: 미국 11개 섹터 ETF 상대강도는 산업 메뉴에서 요청 시 조회'));
   sectorReference.append(make('p','현재 테마 분석에서는 숨겨진 ETF 11개를 자동 조회하지 않습니다. 필요하면 산업 분석으로 전환해 검증된 SPY 대비 섹터 ETF 상대강도를 확인하세요.','stv2-muted'),
    button('미국 산업 ETF 분석 열기',()=>{supersedeAnalytics();category='industry';saveDisplay();draw();scheduleAnalytics()}));
   list.append(sectorReference,make('p','개별 미국 테마 일반종목 표본은 미국 섹터 ETF 대리지표와 구분됩니다. 숨겨진 ETF를 자동 조회하지 않으며, 상세 섹터 검증은 산업 분석에서 제공합니다.','stv2-muted'));
   if(root.DevelopmentDiagnostics){root.DevelopmentDiagnostics.quality('sectors',data.failures||[],data);if(data.failures?.length)list.append(make('p','일부 자료 제외 · 검증·진단에서 상세 확인','stv2-status'))}
   else if(data.failures?.length)list.append(make('p','일부 자료 수신/검증 실패 · 이번 테마 표본에 포함하지 않았습니다.','stv2-status'));
   if(mode==='swing')list.append(make('p','스윙 관찰: 상대강도와 기간 수익률만 표시. 실적·기관수급·진입/손절 검증 전 매수 추천이 아닙니다.','stv2-muted'));
   return;
  }
  const target=list;
  if(!(market==='KR'&&category==='industry'))target.append(make('h3',label));target.append(make('p','기간 '+n+'거래일 · 기준 '+data.benchmarkSymbol+' '+pct(data.benchmark)+' · 수신 '+new Date(data.received).toLocaleString('ko-KR')+' · 공통 관측일 '+new Date(data.asof).toLocaleDateString('ko-KR')+' · 관측 종가 가격수익률 (배당·분배금 제외, 실시간 아님)','stv2-muted'));
  if(mode==='swing'){const q=quadrantEntries(data,false),host=make('div');target.append(host);root.MYInvestSectorQuadrantV1?.render(host,q.list,{benchmark:data.benchmarkSymbol||'기준 지수',missing:q.missing,onSelect:p=>quadrantFocus(target,p.name)})}
  const table=make('table',undefined,'stv2-table'),head=make('tr');['섹터/테마','기간 수익률','기준 대비','데이터 범위','관측일'].forEach(x=>head.append(make('th',x)));table.append(head);
  for(const row of data.rows){const tr=make('tr');tr.append((()=>{const cell=make('td');if(market==='US'&&category==='industry')cell.append(button(row.name+' ('+row.symbol+') · ETF 대리지표',()=>root.MYInvestStockSelection?.open(row.symbol,{name:row.name,industry:row.name,source:'industry',mode,contextOrigin:data.contextOrigin,relativeStrength:row.relative,stockRelativeStrength:row.relative,stockReturn:row.change,themeReturn:row.change,themeReceivedAt:data.received,observedAt:row.asof,dataScope:'us_sector_etf',benchmark:'SPY',period})));else cell.textContent=row.name+' ('+row.symbol+')';return cell})(),make('td',pct(row.change)),make('td',pct(row.relative)),make('td',row.coverage),make('td',new Date(row.asof).toLocaleDateString('ko-KR')));table.append(tr)}
  // 기간 수익률 표가 이 화면의 순위 목록이다. 지도와 겹치지 않게 지도의 '순위 목록' 보기 안에 둔다.
  (mapListSlot?.isConnected?mapListSlot:target).append(tableScroll(table));if(category==='industry')renderInsights(data,target);
  if(market==='US'){
   const proof=make('details',undefined,'stv2-verified-rotation');
   proof.append(make('summary','확정 일봉 기반 산업 1·5·20·60일 상대강도 근거'));
   const strict=data.strictRotation;
   if(strict?.status==='descriptive'){
    const table=make('table',undefined,'stv2-table'),head=make('tr');
    ['섹터 ETF','1일','5일','20일','60일','5일 상대강도','20일 상대강도','로테이션'].forEach(x=>head.append(make('th',x)));
    table.append(head);
    for(const row of strict.candidates.filter(x=>x.status==='descriptive')){
     const tr=make('tr');tr.append(make('td',row.name+' ('+row.id+')'));
     for(const n of [1,5,20,60])tr.append(make('td',pct(row.periods[n+'d']?.returnPct??null)));
     tr.append(make('td',pct(row.periods['5d']?.relativePp??null)),
      make('td',pct(row.periods['20d']?.relativePp??null)),
      make('td',row.rotation?.label||'검증된 데이터 부족'));
     table.append(tr);
    }
    proof.append(tableScroll(table),make('p','동일 미국 거래일의 SPY 대비 종가 가격수익률 차이입니다. ETF 대용지표이며 시장 전체 산업 순위·자금유입·매수 신호가 아닙니다.','stv2-muted'));
   }else proof.append(make('p',strict?.reason||'거래소 현지 날짜·마감봉·종가 자료 검증 전까지 판단 보류','stv2-muted'));
   target.append(proof);
  }
  if(market==='US')target.append(make('p','검증 수신 '+data.rows.length+'/'+US_SECTORS.length+'개 ETF','stv2-muted'));
  if(root.DevelopmentDiagnostics){root.DevelopmentDiagnostics.quality('sectors',data.failures||[],data);if(data.failures?.length)list.append(make('p','일부 자료 제외 · 검증·진단에서 상세 확인','stv2-status'))}
  else if(data.failures?.length){const excluded=[...new Map(data.failures.map(x=>[x.symbol,x])).values()],box=make('details',undefined,'stv2-status');box.append(make('summary','일부 종목 '+excluded.length+'개 제외 · 상세 보기'),make('p',excluded.map(x=>x.symbol+' ('+x.reason+')').join(', '),'stv2-muted'));list.append(box)}
  if(!data.rows.length)list.append(make('p','검증된 시계열 결과가 없습니다. 원천 연결을 확인하세요.','stv2-status'));
  target.append(make('p',market==='US'?'ETF 가격 기반 섹터 대리지표입니다. 개별 미국 테마·구성종목·실제 자금유입 순위가 아닙니다.':'네이버 상위 테마의 일부 구성종목만 사용한 동일가중 표본입니다. 전체 테마 수익률 또는 확정 스윙 순위가 아닙니다.','stv2-muted'));
  if(mode==='swing')list.append(make('p','스윙 관찰: 상대강도와 기간 수익률만 표시. 실적·기관수급·진입/손절 검증 전 매수 추천이 아닙니다.','stv2-muted'));
 }

 function openStock(stock,theme,direct=false){const data=analytics.get(keyFor()),entry=data?.themes?.find(x=>x.name===theme);if(root.MYInvestStockSelection)root.MYInvestStockSelection.open(stock.symbol,{...(direct?{peek:false}:{}),name:stock.name,theme,mode,source:'theme',contextOrigin:data?.contextOrigin,themeReturn:entry?.change??null,relativeStrength:entry?.relative??null,stockReturn:stock.change,stockRelativeStrength:stock.relative,rank:entry?data.themes.indexOf(entry)+1:null,themeReceivedAt:data?.received||null,observedAt:entry?.asof||null,benchmark:'SPY',dataScope:'us_theme_sample',coveragePct:entry?.quality?.coverage==null?null:entry.quality.coverage*100,period})}
 function renderUSThemes(data){
  (mapListSlot?.isConnected?mapListSlot:list).append(make('h3','미국 일반종목 테마 · 검증 표본'));list.append(make('p','운용사 공개 구성자료의 미국 상장 일반종목 표본 · 종가 가격수익률 동일가중 · 검증된 구성종목 60% 미만은 순위 보류 · 전체 미국 시장 순위 아님','stv2-muted'));
  const cards=make('div',undefined,'stv2-grid stv2-us-themes'),slot=mapListSlot?.isConnected?mapListSlot:list;
  for(const [i,t] of (data.themes||[]).entries()){const card=button('',()=>usDetail(t));card.className='stv2-card';card.style.textAlign='left';const up=t.sample.filter(x=>x.change>0).length,down=t.sample.filter(x=>x.change<0).length;card.append(make('strong',(data.partial?'잠정 '+(i+1)+'번째 · ':(i+1)+'위 · ')+t.name),make('p',PERIODS[period]+'일 표본 수익률 '+pct(t.change)+' · SPY 대비 '+pct(t.relative)),make('p','상승 '+up+' / 하락 '+down+' · 상승비율 '+(t.quality?.breadth==null?'미확인':t.quality.breadth.toFixed(1)+'%')+' · 확인 '+t.sample.length+'/'+t.instruments.length+'종목','stv2-muted'),make('p',t.sample.slice().sort((a,b)=>b.change-a.change).slice(0,3).map(x=>root.InstrumentNames?.label(x.symbol,x.name)||x.name+' ('+x.symbol+')').join(' · '),'stv2-muted'),make('p','구성 기준 '+t.asOf+(Date.now()-Date.parse(t.asOf)>7*86400000?' · 구성자료 7일 초과, 최신성 확인 필요':'')+' · 관측 '+new Date(t.asof).toLocaleDateString('ko-KR'),'stv2-muted'));cards.append(card)}
  slot.append(cards);if(!data.themes?.length)list.append(make('p',data.partial?'미국 테마의 검증된 구성종목 표본 조회 중…':'검증된 미국 일반종목 테마 자료가 없습니다. 새로고침 후 연결 상태를 확인하세요.','stv2-status'));
  list.append(make('p','순위는 표본 충족률 60% 이상인 테마 간 비교에 한정됩니다. 구성목록 기준일과 공식 출처를 확인하세요. 시세 새로고침과 구성자료 갱신은 별개이며 ETF 가격은 테마 수익률로 사용하지 않습니다.','stv2-muted'));
 }
 function usDetail(t){
  detailSelection=keyFor();overviewView=null;
  detailController?.abort();const controller=new AbortController();detailController=controller;
  const version=++detailVersion,scope=ctxRef;
  const current=()=>active&&!controller.signal.aborted&&version===detailVersion&&ctxRef===scope;
  list.replaceChildren();list.append(button('← 테마 순위로',showOverview),make('h3',t.name),make('p','구성 기준 '+t.asOf+' · 일반종목 '+t.sample.length+'/'+t.instruments.length+'개 표본 · 상승비율 '+(t.quality?.breadth==null?'미확인':t.quality.breadth.toFixed(1)+'%')+' · 공통 거래일 종가의 가격수익률 (배당 제외)','stv2-muted'));
  const link=make('a','공식 구성종목 출처');link.href=t.source;link.target='_blank';link.rel='noopener noreferrer';list.append(link);
  const table=make('table',undefined,'stv2-table stv2-us-members'),head=make('tr');['일반 종목','선택기간 수익률','SPY 대비','관측일','분석','원천 현재가','1일','5일','20일','60일','거래량','거래대금','구분','보유','1일 SPY 대비','5일 SPY 대비','20일 SPY 대비','60일 SPY 대비'].forEach(x=>head.append(make('th',x)));table.append(head);
  const instruments=new Map(t.instruments.map(x=>[x.symbol,x]));
  for(const stock of t.sample.slice().sort((a,b)=>b.change-a.change)){
   const tr=make('tr'),td=make('td'),quoteCell=make('td'),value=make('span');
   const caption=(price,observed)=>price.toLocaleString('ko-KR')+' / '+
    new Date(observed).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})+' KST · Yahoo 정규장 관측';
   let observed=Number.isFinite(stock.currentPrice)&&ordinaryQuoteFresh(stock)?
    {price:stock.currentPrice,at:stock.currentObservedAt}:null;
   value.textContent=observed?caption(observed.price,observed.at):'현재 관측값 미확인';
   const identity=instruments.get(stock.symbol);
   const retry=button('시세만 조회',async()=>{
    if(!current()||retry.disabled||identity?.instrumentType!=='EQUITY'||identity.currency!=='USD'||
       !/^[A-Z][A-Z0-9.-]{0,14}$/.test(stock.symbol)||!scope.publicConnected?.())return;
    retry.disabled=true;
    const endForeground=root.MYInvestForegroundRead?.()||(()=>{});
    value.textContent='정규장 관측값 확인 중…';
    try{
     const url='https://query1.finance.yahoo.com/v8/finance/chart/'+encodeURIComponent(stock.symbol)+'?interval=1d&range=1d';
     const raw=await scope.data.publicRead(url,{signal:controller.signal});
     if(!current())return;
     const chart=JSON.parse(raw)?.chart,meta=chart?.result?.[0]?.meta;
     const price=meta?.regularMarketPrice,at=meta?.regularMarketTime*1000;
     if(chart?.error||meta?.symbol!==stock.symbol||meta.currency!==identity.currency||
        meta.exchangeName!==identity.exchange||meta.instrumentType!=='EQUITY'||
        !Number.isFinite(price)||price<=0||!Number.isSafeInteger(at)||at<=0||
        !ordinaryQuoteFresh({currentObservedAt:at})||observed&&at<observed.at)
      throw Error('UNVERIFIED_QUOTE');
     // View-local observation only. No series mutation, ranking or strategy update.
     observed={price,at};value.textContent=caption(price,at);
    }catch{if(current())value.textContent='현재 관측값 미확인'+
     (observed?' · 이전 관측 '+caption(observed.price,observed.at):'')}
    finally{if(current())retry.disabled=false;endForeground()}
   });
   retry.setAttribute('aria-label',stock.symbol+' 시세만 조회');
   quoteCell.append(value,document.createTextNode(' '),retry);
   td.append(button('종목분석',()=>openStock(stock,t.name,true)));
   tr.append((()=>{const td=make('td');td.append(button(root.InstrumentNames?.label(stock.symbol,stock.name)||stock.name+' ('+stock.symbol+')',()=>openStock(stock,t.name)));return td})(),
    make('td',pct(stock.change)),make('td',pct(stock.relative)),make('td',new Date(stock.asof).toLocaleDateString('ko-KR')),td,quoteCell,
    make('td',pct(stock.returns?.[1])),make('td',pct(stock.returns?.[5])),make('td',pct(stock.returns?.[20])),make('td',pct(stock.returns?.[60])),
    make('td',Number.isFinite(stock.volume)?stock.volume.toLocaleString('ko-KR'):'미확인'),make('td','미확인'),make('td',root.SectorInsights.leaderClass(stock)),
    make('td',root.InvestWorkflow?.holdings(ctxRef,{symbol:stock.symbol}).length?'보유':'미확인'),...[1,5,20,60].map(n=>make('td',pct(stock.relativeByPeriod?.[n]??null))));
   table.append(tr);
  }
  list.append(tableScroll(table));
 }

 function observedLabel(value){const at=Date.parse(value);if(!Number.isFinite(at))return String(value);const kst=n=>new Date(n+9*3600000).toISOString(),a=kst(at);return a.slice(0,10)===kst(Date.now()).slice(0,10)?a.slice(11,19):a.slice(5,7)+'.'+a.slice(8,10)+' '+a.slice(11,16)}
 function detail(t){
  detailSelection=keyFor();overviewView=null;
  detailController?.abort();detailController=new AbortController();
  const version=++detailVersion;list.replaceChildren();list.append(button('← 테마 순위로',showOverview),make('h3',t.name),make('p','네이버 국내 '+(category==='industry'?'산업':'테마')+' 시세 · 기간 수익률 Yahoo 일봉 / 코스피 공통 관측일 · 수신 '+((received=>received?new Date(received).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}):'미확인')(category==='industry'?(t.receivedAt??industryReceived):themeAt())),'stv2-muted'));
  const rows=themeRows(t).slice().sort((a,b)=>(safeNumber(b.val)||0)-(safeNumber(a.val)||0)),table=make('table',undefined,'stv2-table stv2-kr-members'),head=make('tr');
  ['종목','현재가 / 관측','등락률','1일','5일','20일','60일','선택기간 코스피 대비','거래량','거래대금','구분','보유','1일 코스피 대비','5일 코스피 대비','20일 코스피 대비','60일 코스피 대비'].forEach(x=>head.append(make('th',x)));table.append(head);list.append(tableScroll(table));
  const fields=new Map();for(const [position,r] of rows.entries()){
   const tr=make('tr'),name=button(nameFor(r.code)?displayName(r.code):r.name+' ('+r.code+')',()=>root.MYInvestStockSelection?.open(r.code,{name:nameFor(r.code)||r.name||'',theme:category==='theme'?t.name:'',industry:category==='industry'?t.name:'',mode,period,source:category==='industry'?'industry':'theme',rank:(themeSaved()||savedIndustryDay)?null:(category==='industry'?industryRows.findIndex(x=>String(x.no)===String(t.no)):ranking().findIndex(x=>x===t))+1,strength:(themeSaved()||savedIndustryDay)?null:(t.sc??null),themeReturn:(themeSaved()||savedIndustryDay)?null:t.rate,themeReceivedAt:(themeSaved()||savedIndustryDay)?null:(category==='industry'?industryReceived:themeAt()),dataScope:category==='industry'?'kr_industry_sample':'kr_theme_daily',benchmark:'^KS11',coveragePct:t.quality?.coverage==null?null:t.quality.coverage*100})),td=make('td');td.append(name);
   const returns=[1,5,20,60].map(()=>make('td','미확인')),relative=make('td','미확인'),volume=make('td','미확인'),relativeWindows=[1,5,20,60].map(()=>make('td','미확인'));tr.append(td,make('td',safeNumber(r.price)!==null&&r.observedAt?Number(r.price).toLocaleString('ko-KR')+' / '+observedLabel(r.observedAt):'미확인'),make('td',pct(r.rate)),...returns,relative,volume,make('td',safeNumber(r.val)===null?'미확인':Number(r.val).toLocaleString('ko-KR')),make('td',position===0?'거래대금 선두':'거래대금 후순위'),make('td',root.InvestWorkflow?.holdings(ctxRef,{symbol:r.code}).length?'보유':'미확인'),...relativeWindows);table.append(tr);fields.set(r.code,{returns,relative,volume,relativeWindows});
  }
  if(!rows.length){list.append(make('p','검증된 구성종목 데이터가 없습니다.'));return}
  const progress=make('p','구성종목 기간 수익률 조회 중…','stv2-muted');list.append(progress);const scope=ctxRef,context={signal:detailController.signal,seriesRead:(url,options)=>scope.data.publicRead(url,options)};
  void (async()=>{let done=0,failed=0;try{if(typeof loadExternalMaster==='function')await loadExternalMaster();const benchmark=await series(context,'^KS11');await poolLimited(rows,3,async r=>{if(!active||version!==detailVersion)return;try{const master=typeof EXT_MASTER!=='undefined'?EXT_MASTER?.byCode?.get(r.code):null;if(!master||!['KOSPI','KOSDAQ'].includes(master.market))throw Error('IDENTITY_UNAVAILABLE');const value=await series(context,r.code+(master.market==='KOSDAQ'?'.KQ':'.KS'));if(!active||version!==detailVersion)return;const target=fields.get(r.code);[1,5,20,60].forEach((days,i)=>{const aligned=alignedWindow(value,benchmark,days);target.returns[i].textContent=pct(aligned?.change??null);target.relativeWindows[i].textContent=pct(aligned?.relative??null)});const aligned=alignedWindow(value,benchmark,PERIODS[period]);target.relative.textContent=pct(aligned?.relative??null);target.volume.textContent=Number.isFinite(aligned?.volume)?aligned.volume.toLocaleString('ko-KR'):'미확인';done++}catch{failed++}})}catch{failed=rows.length}if(active&&version===detailVersion)progress.textContent='기간 자료 확인 '+done+'/'+rows.length+'종목 · 미확인 '+failed+' · 표본 순위이며 전체 시장 주도 확정 아님';})();
 }
 function watchDraw(){watchArea.replaceChildren();const h=make('h3','내 보유·관심종목 연계'),form=make('form'),input=make('input'),add=button('관심종목 추가',()=>{});input.placeholder='국내 6자리 코드 / 미국 티커';input.setAttribute('aria-label','관심종목 코드');add.type='submit';form.append(input,add);form.addEventListener('submit',e=>{e.preventDefault();const id=input.value.trim().toUpperCase();if(!valid(id)){notice.textContent='국내 6자리 코드 또는 영문 티커를 입력하세요.';return}if(!watch.includes(id))watch.push(id);watch=watch.slice(0,100);try{localStorage.setItem(KEY,JSON.stringify(watch))}catch{}input.value='';draw()});watchArea.append(h,form);
 const owned=holdings(),all=[...new Set([...owned,...watch])];if(!all.length){watchArea.append(make('p','연결된 보유종목 또는 직접 등록한 관심종목이 없습니다.','stv2-muted'));return}
 const tbl=make('table',undefined,'stv2-table'),hdr=make('tr');['종목명 (코드)','구분','국내 주도 테마','관리'].forEach(x=>hdr.append(make('th',x)));tbl.append(hdr);all.forEach(code=>{const related=(root.MYInvestKrThemePresentationV1?.related(data(),code)??ranking().filter(t=>themeRows(t).some(r=>r.code===code))).map(t=>t.name);const tr=make('tr');tr.append(make('td',displayName(code)),make('td',owned.has(code)?'보유'+(watch.includes(code)?'·관심':''):'관심'),make('td',related.length?related.join(', '):'현재 수신된 상위 테마에서 미확인'));const td=make('td');td.append(button('AI 분석',()=>{if(window.MYInvestStockSelection)window.MYInvestStockSelection.open(code,{peek:false,mode,name:nameFor(code)||''})}));if(watch.includes(code))td.append(button('삭제',()=>{watch=watch.filter(x=>x!==code);try{localStorage.setItem(KEY,JSON.stringify(watch))}catch{}draw()}));tr.append(td);tbl.append(tr)});watchArea.append(tbl,make('p','보유 여부는 현재 화면의 기존 계좌 데이터에 한정됩니다. 관심종목은 이 브라우저에만 저장되며, 종목명·상장 여부를 추정하지 않습니다.','stv2-muted'))}
 function renderMixed(){
  const container=make('div',undefined,'stv2-mixed'),kr=make('section'),us=make('section');
  const currentPeriod=PERIODS[period]||1;
  kr.append(make('h3','🇰🇷 한국 · '+(category==='industry'?'산업':'테마')));
  const krRows=category==='industry'?industryRows:ranking();
  const krCount=category==='industry'?industryRows.length:ranking().length;
  kr.append(make('p','수신 확인 '+krCount+'개 · '+(mode==='day'?'당일 등락/강도':'선택 '+currentPeriod+'거래일 분석은 국가별 상세 화면에서 확인'),'stv2-muted'));
  if(!krRows.length)kr.append(make('p','한국 자료 미수신 · 국내 화면에서 갱신 가능','stv2-status'));
  for(const item of krRows.slice(0,8)){
   const name=item.name,rate=item.rate;
   kr.append(button(name+' · '+pct(rate),()=>{chooseMarket('KR');if(category==='industry')void industryDetail(item);else detail(item)}));
  }
  us.append(make('h3','🇺🇸 미국 · '+(category==='industry'?'섹터 ETF 대리지표':'일반종목 테마 표본')));
  const usKey=keyFor('US'),usData=analytics.get(usKey);
  const prior=priorPreview?.key===usKey&&priorPreview.deferred?priorPreview.record:null;
  if(prior){
   us.append(make('p','미국 관측 마감 자료 · '+prior.observation.day+' · '+currentPeriod+'거래일 · 정정 여부 미확인 · 투자전략에 미반영','stv2-status stv2-us-dated'));
   for(const row of prior.rows.slice(0,8))
    us.append(make('p',row.name+' · '+pct(row.change)+' / SPY 대비 '+pct(row.relative),'stv2-muted'));
  }else if(!usData)us.append(make('p',marketJobs.has('US')?'미국 시계열 확인 중…':'미국 실제 시계열 미수신 · 조회 대기','stv2-status'));
  else{
   us.append(make('p','SPY 대비 '+currentPeriod+'거래일 · 기준일 '+new Date(usData.asof).toLocaleDateString('ko-KR')+' · 종가 기준','stv2-muted'));
   const rows=category==='theme'&&usData.themes?.length?usData.themes:usData.rows;
   if(!rows?.length)us.append(make('p','검증된 미국 표본 없음 · 수신 누락 또는 검증 실패','stv2-status'));
   for(const item of (rows||[]).slice(0,8))us.append(button(item.name+' · '+pct(item.change)+' / SPY 대비 '+pct(item.relative),()=>{chooseMarket('US');if(category==='theme'&&item.instruments)usDetail(item);else if(category==='industry'&&item.symbol)root.MYInvestStockSelection?.open(item.symbol,{name:item.name,industry:item.name,source:'industry',mode,relativeStrength:item.relative,themeReturn:item.change,themeReceivedAt:usData?.received||null,period})}));
  }
  if(marketErrors.has('US'))us.append(make('p',marketErrors.get('US'),'stv2-status'));
  if(marketErrors.has('KR'))kr.append(make('p',marketErrors.get('KR'),'stv2-status'));
  container.append(kr,us);list.append(make('p','혼합 비교는 국가별 독립 자료를 병렬 표시하며 한국·미국을 합산한 단일 시장 순위가 아닙니다. 관측 거래일과 기준지수가 다릅니다.','stv2-muted'),container);
 }
 function refreshCurrent(){
  if(loading||industryBusy||analysisBusy)return;
  leaveDetail();
  const requestedAt=root.performance?.now?.();
  const selection=market,version=analysisVersion,group=category;
  void (async()=>{
    const us=selection==='MIX'?loadAnalytics(true,'US',requestedAt):null;
    if((selection==='KR'||selection==='MIX')&&group==='theme')await reload({force:true,resume:false});
    if((selection==='KR'||selection==='MIX')&&group==='industry')await loadIndustries(true);
    if(active&&version===analysisVersion)await loadAnalytics(true,selection==='MIX'?'KR':selection,requestedAt);
    await us;
  })();
 }
 // Dashboard broadcasts can be unrelated to sector data. Compare the
 // presentation's source revisions before rebuilding or touching detail work.
 function overviewState(selection){
  const krTheme=(market==='KR'||market==='MIX')&&category==='theme';
  const krIndustry=(market==='KR'||market==='MIX')&&category==='industry';
  const themeRowsNow=krTheme&&(themeSaved()?savedThemeDay.rows:(typeof THM!=='undefined'?THM:null));
  const holdingNames=[];
  if(krTheme&&market==='KR'&&themeRowsNow?.length){
   try{
    const snap=ctxRef?.snapshot();
    for(const [i,row] of (snap?.details||[]).entries()){
     if(row.draft)continue;
     const item=snap.result?.rows?.[i];
     holdingNames.push([row.code,row.name,row.market,row.currency,Number.isFinite(row.quantity)&&row.quantity>0,!!item?.identity,!!item?.issues?.includes('IDENTITY_UNKNOWN')]);
    }
   }catch{}
  }
  const current=analytics.get(selection),peer=category==='industry'&&market!=='MIX'?
   [...analytics.values()].filter(x=>x.category==='industry'&&x.market!==market).at(-1):null;
  const us=market==='MIX'?analytics.get(keyFor('US')):null;
  const themeLabels=market==='US'&&category==='theme'?JSON.stringify((current?.themes||[]).map(t=>[
   Date.now()-Date.parse(t.asOf)>7*86400000,
   ...t.sample.slice().sort((a,b)=>b.change-a.change).slice(0,3).map(x=>root.InstrumentNames?.label(x.symbol,x.name)||null)
  ])):null;
  return [selection,current,peer,us,analysisBusy,analysisError,analysisKey,priorPreview,
   market==='MIX'&&marketJobs.has('US'),market==='MIX'&&marketErrors.get('US'),market==='MIX'&&marketErrors.get('KR'),
   krIndustry&&industryRows,krIndustry&&industryReceived,krIndustry&&industryBusy,krIndustry&&industryError,
   krIndustry&&savedIndustryDay,krTheme&&themeRowsNow,krTheme&&themeAt(),krTheme&&themeSaved(),
   krTheme&&typeof THM_STATUS!=='undefined'&&THM_STATUS,krTheme&&typeof THM_PREVIEW!=='undefined'&&THM_PREVIEW,
   JSON.stringify(holdingNames),watch,view.dataset?.sectorResume,themeLabels,
   STANDARD_WINDOWS.map(n=>mapFreshHorizon(current,n)).join(','),
   krIndustry?industryRows.map(r=>mapIndustryAmount(r)?.at||0).join(','):null];
 }
 function draw(){
  if(!active)return;
  const selection=keyFor(),record=krDay()&&dayCache()?krDaySelection():null,dayIsFresh=record?dayFresh(record):null;
  if(detailSelection!==null&&detailSelection!==selection)leaveDetail();
  const observed=market==='US'?analytics.get(selection)?.received:market==='MIX'?analytics.get(keyFor('US'))?.received:(category==='industry'?industryReceived:themeAt());
  const headState=[selection,loading||industryBusy||analysisBusy,observed,dayIsFresh];
  if(!sameView(headerView,headState)){
   headerView=headState;summary.replaceChildren();
   renderHeader(observed,dayIsFresh);
  }
  if(lastNoticeError!==loadError){lastNoticeError=loadError;notice.textContent=loadError}
  if(detailSelection!==null)return;
  const state=overviewState(selection);
  if(sameView(overviewView,state))return;
  overviewView=state;list.replaceChildren();
  renderOverview();
 }
 function renderHeader(observed,dayIsFresh){
  // 메뉴 이름은 상단 메뉴에 있으므로 화면 제목은 두지 않는다. 새로고침은 도구 줄 끝에 둔다.
  let refresh=null;
  if(!(market==='KR'&&category==='industry')){
   refresh=button(loading||industryBusy||analysisBusy?'갱신 중…':'새로고침',refreshCurrent);
   refresh.disabled=loading||industryBusy||analysisBusy;
   refresh.setAttribute('aria-label','현재 시장 섹터·테마 새로고침');refresh.className='stv2-refresh';
  }
  const controls=make('div',undefined,'stv2-toolbar');
  const scope=button(category==='theme'?'분석: 테마 → 산업':'분석: 산업 → 테마',()=>{supersedeAnalytics();category=category==='theme'?'industry':'theme';saveDisplay();draw();scheduleAnalytics()});
  scope.setAttribute('aria-label','분석 범위 전환: 현재 '+(category==='theme'?'테마':'산업'));controls.append(scope);
  tabs(controls,[['KR','한국'],['US','미국'],['MIX','한국+미국']],()=>market,chooseMarket);
  const modeLine=make('div',undefined,'stv2-mode-line');
  tabs(modeLine,[['day','단타'],['swing','스윙']],()=>mode,v=>{
   if(mode!==v){supersedeAnalytics(false);mode=v;period=v==='swing'?'5d':'1d'}
   saveDisplay();scheduleAnalytics();
  });
  if(mode==='swing'){
   const periods=make('div',undefined,'stv2-swing-periods');
   tabs(periods,[['5d','5일'],['20d','20일'],['60d','60일']],()=>period,v=>{if(period!==v)supersedeAnalytics(false);period=v;saveDisplay();scheduleAnalytics()});
   modeLine.append(periods);
  }
  controls.append(modeLine);
  if(refresh)controls.append(refresh);
  summary.append(controls);
  const stamp=observed?new Date(observed).toLocaleString('ko-KR'):'미수신';
  summary.append(make('p','수신 기준: '+stamp+' · '+(market==='KR'?'국내 네이버 원천':market==='US'?'미국 운용사 공개 구성자료 / Yahoo 종가':'한국 네이버 / 미국 시계열 분리 수신')+' · '+(mode==='day'?'단타: 1일 관찰':'스윙: '+(PERIODS[period]||5)+'거래일 종가 분석'),'stv2-muted'));
  if(dayIsFresh!==null){
   const ageHint=make('p','이전 수신 자료 · 유효시간 지남','stv2-kr-day-receipt stv2-muted');
   ageHint.hidden=dayIsFresh;summary.append(ageHint);
  }
 }
 // Visualization state is local to this page. Changing its controls must
 // never schedule analytics, read a provider, or publish a new strategy rank.
 let mapPeriod=null,mapMetric='change',mapSelection=null,mapLayout='equal',mapShowAll=false;
 let mapView='map',mapListSlot=null;const mapNotes=[];
 const mapLabels={change:'등락률',relative:'상대강도',turnover:'거래대금'};
 const mapScale=(key,v,peak)=>v===null?'unknown':key==='turnover'?(peak>0&&v/peak>=0.5?'amount-strong':'amount'):
  v===0?'flat':(v>0?'up':'down')+(Math.abs(v)>=2?'-strong':'');
 const mapValue=(key,v)=>v===null?'미확인':key==='turnover'?v.toLocaleString('ko-KR'):
  (v>0?'+':'')+v.toFixed(2)+(key==='relative'?'%p':'%');
 const validAmount=x=>Number.isFinite(x)&&x>=0;
 // Only the existing exact domestic industry member feed has a documented
 // raw KRW field here. Theme aliases, volume and persisted summaries cannot
 // size tiles; a full, unique, same-day sample with a current receipt can.
 const mapIndustryProof=new Map(),mapProjections=new WeakMap();
 const mapKstFormat=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'});
 const mapKstDay=time=>mapKstFormat.format(time);
 const mapKstClock=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
 const mapClockRange=(first,last)=>mapKstClock.format(first)+(first===last?'':'–'+mapKstClock.format(last));
 const mapObservationSkew=()=>root.MYInvestDataFreshnessPolicyV1?.TTL_MS?.quotes??0;
 function rememberMapIndustry(group,result){
  if(!group||!result)return;
  const id=String(group.no),now=Date.now(),rows=result.rows;
  const previous=mapIndustryProof.get(id);
  if(previous&&!previous.reasons&&Number.isFinite(result.receivedAt)&&result.receivedAt<previous.at)return;
  mapIndustryProof.delete(id);
  const expected='https://m.stock.naver.com/api/stocks/industry/'+id+'?page=1&pageSize=100';
  const receivedAt=result.receivedAt,scope=Number.isSafeInteger(receivedAt)&&receivedAt>0?ordinaryScope('KR',receivedAt):null,skew=mapObservationSkew();
  const reasons=new Set(),hasRows=Array.isArray(rows)&&rows.length>0;
  const reject=()=>{mapIndustryProof.set(id,{at:receivedAt,scope,reasons:[...reasons]})};
  if(!/^\d{1,6}$/.test(id)||result.source!==expected||result.fullyParsed!==true||
   !hasRows||rows.length!==result.total||rows.length!==group.count||new Set(rows.map(r=>r.code)).size!==rows.length||
   rows.some(r=>!/^[0-9][0-9A-Z]{5}$/.test(r.code)||!['KOSPI','KOSDAQ'].includes(r.market)))reasons.add('sample');
  if(!within(receivedAt,dayTTL(),now))reasons.add('freshness');
  if(!hasRows||rows.some(r=>!Number.isSafeInteger(r.val)||r.val<0||!r.observedAt))reasons.add('missing');
  // Receipt time is not a proxy for the source observation. Offset-free
  // timestamps could be interpreted in the browser's local timezone.
  const times=(hasRows?rows:[]).map(r=>typeof r.observedAt==='string'&&/(?:Z|[+-]\d{2}:\d{2})$/i.test(r.observedAt)?Date.parse(r.observedAt):NaN);
  if(times.some(t=>!Number.isSafeInteger(t)||t<=0))reasons.add('missing');
  const observed=times.filter(t=>Number.isSafeInteger(t)&&t>0);
  const firstObservedAt=Math.min(...observed),lastObservedAt=Math.max(...observed);
  if(!scope||!(skew>0)||observed.some(t=>t>receivedAt||ordinaryScope('KR',t)!==scope)||
   lastObservedAt-firstObservedAt>skew)reasons.add('timing');
  if(observed.some(t=>t<=receivedAt&&!within(t,dayTTL(),receivedAt)))reasons.add('freshness');
  if(reasons.size){reject();return}
  const value=rows.reduce((sum,r)=>sum+r.val,0);
  if(!Number.isSafeInteger(value)||value<=0){reasons.add('missing');reject();return}
  mapIndustryProof.set(id,{at:receivedAt,firstObservedAt,lastObservedAt,day:mapKstDay(receivedAt),scope,value,count:rows.length,rows});
 }
 function mapIndustryAmount(row,now=Date.now()){
  const proof=mapIndustryProof.get(String(row.no));
  return ctxRef?.authenticated?.()===true&&!savedIndustryDay&&!proof?.reasons&&proof?.count===row.count&&proof.day===mapKstDay(now)&&
   proof.scope===ordinaryScope('KR',now)&&within(proof.at,dayTTL(),now)&&within(proof.firstObservedAt,dayTTL(),now)?proof:null;
 }
 function mapFreshHorizon(current,days){
  const p=root.MYInvestDataFreshnessPolicyV1;
  if(!current||!p||current.session!==ordinaryScope(market)||p.ageExpired(current.oldestRead,historyTTL()))return false;
  const ttl=n=>p.TTL_MS[n===1?'industryDay':'swing'+n];
  // An alternate horizon cannot extend the source analysis' display life.
  return !p.ageExpired(current.received,Math.min(ttl(PERIODS[current.period]),ttl(days)));
 }
 function mapVerification(snapshot,days,metric){
  const current=snapshot.current,groups=snapshot.history.map(r=>({row:r,windows:days.map(n=>r.windows[n])}));
  const available=groups.filter(({windows})=>windows.every(w=>metric==='turnover'?false:
   metric===undefined?Number.isFinite(w?.relative):Number.isFinite(w?.[metric])));
  const comparable=available.filter(({windows})=>windows.every(w=>w.aligned&&w.asof===current?.asof));
  const complete=comparable.filter(({windows})=>windows.every(w=>w.complete));
  const fresh=days.every(n=>mapFreshHorizon(current,n));
  const day=current?.benchmarkSeries?seriesDay(current.benchmarkSeries,current.benchmarkSeries.times.length-1):null;
  const count=groups.length,sourcePartial=current?.partial||current?.terminalStatus==='partial';
  const state=!available.length?'자료 미확보':current.restoredCount?'저장 참고자료':
   sourcePartial||complete.length<count?'부분 분석':
    fresh&&day&&current?.terminalStatus==='ready'?'최신 검증자료':'이전 분석 · 최신성 미확인';
  return {state,fresh,count,available:available.length,comparable,complete,day};
 }
 function mapTimeCohort(rows){
  const eligible=rows.filter(r=>r.verifiedAmount),skew=mapObservationSkew();
  if(!eligible.length||!(skew>0))return [];
  const latest=Math.max(...eligible.map(r=>r.verifiedAmount.lastObservedAt));
  return eligible.filter(r=>latest-r.verifiedAmount.firstObservedAt<=skew)
   .sort((a,b)=>b.verifiedAmount.value-a.verifiedAmount.value);
 }
 function mapSvg(name,attrs={},value){
  const el=document.createElementNS('http://www.w3.org/2000/svg',name);
  for(const [key,v] of Object.entries(attrs))el.setAttribute(key,String(v));
  if(value!==undefined)el.textContent=value;
  return el;
 }
 function mapFallbackReasons(useLive,day,rows,weighted){
  if(market!=='KR'||category!=='industry'||day!==1)
   return ['비례 면적은 국내 산업 지도 1일 자료에만 지원됩니다'];
  if(!useLive)
   return ['자료 부족: 기존 국내 산업 당일 수신자료 없음','비교 가능한 검증 업종 0개 / 최소 2개'];
  if(ctxRef?.authenticated?.()!==true||savedIndustryDay)
   return ['현재 표시 가능한 당일 검증자료 없음','비교 가능한 검증 업종 0개 / 최소 2개'];
  const now=Date.now(),scope=ordinaryScope('KR',now),reasons=new Set();
  for(const group of industryRows){
   if(safeNumber(group.rate)===null)continue;
   const proof=mapIndustryProof.get(String(group.no));
   if(!proof){reasons.add('missing');continue}
   if(proof.scope!==scope){reasons.add('timing');continue}
   if(!within(proof.at,dayTTL(),now)){reasons.add('freshness');continue}
   if(proof.reasons){proof.reasons.forEach(reason=>reasons.add(reason));continue}
   if(proof.count!==group.count)reasons.add('sample');
   if(!within(proof.firstObservedAt,dayTTL(),now))reasons.add('freshness');
  }
  if(rows.filter(r=>r.verifiedAmount).length>weighted.length)reasons.add('timing');
  const labels={missing:'자료 부족: 기존 구성종목 거래대금 또는 원천 관측시각 미확보',
   sample:'표본 검증 실패: 출처 또는 전체 구성종목 범위 불일치',
   timing:'관측시각 불일치: 동일 세션·관측 편차 기준 미충족',
   freshness:'최신성 기준 미충족: 기존 관측 또는 수신자료 만료'};
  return [...Object.keys(labels).filter(reason=>reasons.has(reason)).map(reason=>labels[reason]),
   '비교 가능한 검증 업종 '+weighted.length+'개 / 최소 2개'];
 }
 function mapTreemap(rows,selected){
  const svg=mapSvg('svg',{viewBox:'0 0 320 176',class:'stv2-map-plot stv2-map-weighted','aria-hidden':'true'});
  // Split the longer side around half the weight. Partition areas, not
  // widths plus fixed padding, so every eligible amount keeps its ratio.
  function split(items,x,y,w,h){
   if(items.length===1){
    const r=items[0],box=mapSvg('rect',{x,y,width:w,height:h,'data-tone':mapScale('change',r.change),
     'data-weight':r.verifiedAmount.value,'data-selected':String(r===selected)});
    box.append(mapSvg('title',{},r.name+' · '+won(r.verifiedAmount.value)));
    svg.append(box);
    if(w>=27&&h>=18)svg.append(mapSvg('text',{x:x+w/2,y:y+h/2,'text-anchor':'middle','dominant-baseline':'central'},String(rows.indexOf(r)+1)));
    return;
   }
   const sum=items.reduce((s,r)=>s+r.verifiedAmount.value,0);
   let left=items[0].verifiedAmount.value,i=1;
   while(i<items.length-1&&Math.abs(left+items[i].verifiedAmount.value-sum/2)<Math.abs(left-sum/2))left+=items[i++].verifiedAmount.value;
   const fraction=left/sum;
   if(w>=h){split(items.slice(0,i),x,y,w*fraction,h);split(items.slice(i),x+w*fraction,y,w*(1-fraction),h)}
   else{split(items.slice(0,i),x,y,w,h*fraction);split(items.slice(i),x,y+h*fraction,w,h*(1-fraction))}
  }
  split(rows,0,0,320,176);
  return svg;
 }
 const won=value=>value.toLocaleString('ko-KR')+'원';
 function appendRotationPlot(box,all){
  const verified=all.filter(r=>Number.isFinite(r.x)&&Number.isFinite(r.y));
  if(!verified.length)return;
  const maxX=Math.max(1,...verified.map(r=>Math.abs(r.x))),maxY=Math.max(1,...verified.map(r=>Math.abs(r.y)));
  const svg=mapSvg('svg',{viewBox:'0 0 320 192',class:'stv2-map-plot stv2-map-scatter',role:'img','aria-label':'산업별 20일·5일 초과수익률 분포. 아래 데이터 목록 제공'});
  for(const [x,y] of [[24,23],[160,23],[24,95],[160,95]])
   svg.append(mapSvg('rect',{x,y,width:136,height:72,class:'stv2-map-zone'}));
  svg.append(mapSvg('path',{d:'M 24 95 H 296 M 160 23 V 167',class:'stv2-map-axis'}),
   mapSvg('text',{x:22,y:15},'5일 (%p) ↑'),mapSvg('text',{x:227,y:186},'20일 (%p) →'),
   mapSvg('text',{x:152,y:107},'0'));
  const legend=make('ol',undefined,'stv2-map-key');
  for(const [i,r] of verified.entries()){
   const px=160+127*r.x/maxX,py=95-63*r.y/maxY;
   const point=mapSvg('circle',{cx:px,cy:py,r:8,'data-tone':mapScale('change',r.y)});
   point.append(mapSvg('title',{},r.name+' · 20일 '+mapValue('relative',r.x)+' / 5일 '+mapValue('relative',r.y)));
   svg.append(point,mapSvg('text',{x:px,y:py,'text-anchor':'middle','dominant-baseline':'central'},String(i+1)));
   legend.append(make('li',r.name+' · 20일 '+mapValue('relative',r.x)+' / 5일 '+mapValue('relative',r.y)));
  }
  box.append(svg,legend);
 }

 const loadedWindow=(row,data,n)=>row.v?ALIGNED_BY_PAIR.get(row.v)?.get(data.benchmarkSeries)?.[n]:
  (row.returns&&row.relativeByPeriod?{change:row.returns[n],relative:row.relativeByPeriod[n],asof:row.asof}:null);
 const average=(items,key)=>items.length&&items.every(x=>Number.isFinite(x?.[key]))?
  items.reduce((s,x)=>s+x[key],0)/items.length:null;
 function mapBreadth(){
  // Rise/fall distribution of the full received theme list (no extra read).
  const list=market==='KR'&&krDay()&&typeof THM_LIST!=='undefined'&&Array.isArray(THM_LIST?.all)?THM_LIST.all:[];
  if(list.length<20)return null;
  const rates=list.map(t=>safeNumber(t.rate)).filter(x=>x!==null),n=rates.length;
  if(!n)return null;
  const up=rates.filter(x=>x>0).length,down=rates.filter(x=>x<0).length,flat=n-up-down;
  const edges=[-Infinity,-3,-1,0,0,1,3,Infinity],labels=['≤-3%','-3~-1','-1~0','0','0~1','1~3','≥3%'];
  const bins=labels.map((_,i)=>rates.filter(x=>i===3?x===0:i<3?x>edges[i]&&x<=edges[i+1]&&x<0:x>0&&x>edges[i]&&x<=edges[i+1]).length);
  const colors=['#274c83','#2f5d9c','#3d6aa8','#5b6b80','#a3474f','#b43a44','#d32f3d'];
  const box=make('div',undefined,'stv2-breadth');box.setAttribute('aria-label','테마 등락 분포');
  const bar=make('div',undefined,'stv2-breadth-bar');
  for(const [count,color,label] of [[up,'#a3474f','상승 '],[flat,'#5b6b80','보합 '],[down,'#2f5d9c','하락 ']]){
   if(!count)continue;const seg=make('span',label+count);seg.style.width=(count/n*100).toFixed(2)+'%';seg.style.background=color;bar.append(seg);
  }
  const peak=Math.max(...bins,1),hist=make('div',undefined,'stv2-breadth-bins'),axis=make('div',undefined,'stv2-breadth-labels');
  bins.forEach((c,i)=>{const b=make('i');b.style.height=Math.round(c/peak*100)+'%';b.style.background=colors[i];b.title=labels[i]+' '+c+'개';hist.append(b);axis.append(make('span',labels[i]+' '+c))});
  box.append(make('p','전체 테마 '+n+'개 · 상승 '+up+' ('+Math.round(up/n*100)+'%) · 하락 '+down+(THM_LIST.verified?'':' · 목록 일부')+' · 네이버 테마 목록 · 실시간 아님','stv2-muted'),bar,hist,axis);
  return box;
 }
 function mapSnapshots(){
  const dayRows=krDay()?(category==='theme'?ranking():industryRows):[];
  const live=dayRows.filter(x=>safeNumber(x.rate)!==null).map((row,i)=>{
   const verifiedAmount=category==='industry'?mapIndustryAmount(row):null;
   const members=(category==='theme'?themeRows(row):verifiedAmount?.rows||[]).map(x=>({
    symbol:String(x.code),name:x.name,change:safeNumber(x.rate),relative:null,
    turnover:validAmount(x.val)?x.val:null}));
   return {id:'day:'+i,name:row.name,change:row.rate,relative:null,members,verifiedAmount,
    turnover:verifiedAmount?verifiedAmount.value:members.length&&members.every(x=>x.turnover!==null)?members.reduce((s,x)=>s+x.turnover,0):null};
  });
  // Full public theme list (already received, no extra read): fills 1-day
  // change tiles for themes outside the detailed candidate set.
  const list=category==='theme'&&market==='KR'&&krDay()&&typeof THM_LIST!=='undefined'&&Array.isArray(THM_LIST?.all)?THM_LIST.all:[];
  if(list.length){
   const seen=new Set(live.map(x=>x.name));
   list.forEach((t,i)=>{if(!seen.has(t.name)&&safeNumber(t.rate)!==null)live.push({id:'list:'+t.no,name:t.name,change:t.rate,relative:null,members:[],verifiedAmount:null,turnover:null,listOnly:true})});
  }
  const current=analytics.get(keyFor());
  // Use only the same market/category's currently displayed analysis. Never
  // substitute an older unrelated period, a closed preview, or a stale rank.
  const usable=current&&!(priorPreview?.key===keyFor()&&priorPreview.deferred);
  const rows=usable?(market==='US'&&category==='theme'?current.themes:current.rows)||[]:[];
  const history=(usable&&mapProjections.get(current))||rows.map((row,i)=>{
   const sample=row.v?[row]:(row.sample||[]);
   const expected=row.v?1:(row.quality?.expected??sample.length);
   const windows=Object.fromEntries(STANDARD_WINDOWS.map(n=>{
    const members=sample.map(x=>{
     const w=loadedWindow(x,current,n);
     return {symbol:x.symbol,name:x.name,change:safeNumber(w?.change),relative:safeNumber(w?.relative),asof:w?.asof,turnover:null,proxy:x===row&&!!row.v};
    });
    const same=current.period===n+'d';
    const change=same?safeNumber(row.change):average(members,'change');
    const relative=same?safeNumber(row.relative):average(members,'relative');
    const aligned=Number.isSafeInteger(row.asof)&&row.asof===current.asof&&members.length>0&&
     change!==null&&relative!==null&&members.every(x=>x.asof===current.asof&&x.change!==null&&x.relative!==null);
    return [n,{members,change,relative,turnover:null,asof:row.asof,aligned,complete:aligned&&members.length===expected}];
   }));
   return {id:'history:'+String(row.symbol??row.id??i),name:row.name,windows};
  });
  if(usable&&!mapProjections.has(current))mapProjections.set(current,history);
  const preview=priorPreview?.key===keyFor()?priorPreview.record:null;
  const saved=preview?.rows?.map((row,i)=>({id:'saved:'+i,name:row.name,change:safeNumber(row.change),
   relative:safeNumber(row.relative),turnover:null,members:[]}))||[];
  return {live,history,current,saved,preview};
 }
 function mapContextCurrent(snapshot,live){
  if(ctxRef?.development?.()===true&&ctxRef?.authenticated?.()!==true)return false;
  if(live)return krDay()&&category==='theme'&&!themeSaved()&&dayFresh(krDaySelection())&&
   (typeof THM_STATUS==='undefined'||THM_STATUS?.kind==='ready');
  return mapPeriod===period&&snapshot.current===analytics.get(keyFor())&&
   mapVerification(snapshot,[PERIODS[period]],'relative').state==='최신 검증자료';
 }
 function renderMarketMap(){
  const section=make('section',undefined,'stv2-map');
  section.setAttribute('aria-label','산업·테마 시장 지도');
  // 기간은 위 도구 줄(단타 1일 · 스윙 5·20·60일) 하나로 고른다. 지도는 그 기간을 그대로 따른다.
  // 지도와 순위 목록은 같은 자료의 두 보기라 전환 버튼으로 하나만 보여 준다(12/14 사용자 결정).
  section.append(make('h3',(category==='theme'?'테마':'산업')+' 시장 지도'));
  mapNotes.length=0;mapNotes.push('지도: 색상·면적·보기 전환은 다시 조회하지 않고 기존 분석자료만 사용합니다. 기간은 위 단타(1일)·스윙(5·20·60일) 선택을 따릅니다.');
  mapPeriod=period;
  const controls=make('div',undefined,'stv2-map-controls'),content=make('div');
  const rotationHost=make('div');
  mapListSlot=make('div',undefined,'stv2-map-listslot');
  section.setAttribute('data-view',mapView);
  section.append(controls,content,mapListSlot,rotationHost);list.append(section);
  let rotationKey=null,rotationView=null;
  const filters=[];
  function mapButtons(label,options,get,set){
   const row=make('div',undefined,'stv2-tabs');row.setAttribute('role','group');row.setAttribute('aria-label',label);
   options.forEach(([id,caption])=>{const b=button(caption,()=>{set(id);drawMap()});filters.push([b,id,get]);row.append(b)});
   const group=make('div',undefined,'stv2-map-filter');
   group.append(make('strong',{'지도 보기':'보기','지도 지표':'표시 지표','지도 면적':'타일 면적'}[label],'stv2-muted'),row);
   controls.append(group);
  }
  mapButtons('지도 보기',[['map','지도'],['list','순위 목록']],()=>mapView,v=>{mapView=v;section.setAttribute('data-view',v)});
  mapButtons('지도 지표',Object.entries(mapLabels),()=>mapMetric,v=>{mapMetric=v});
  mapButtons('지도 면적',[['equal','동일 크기'],['turnover','거래대금 비례']],()=>mapLayout,v=>{mapLayout=v});
  function drawMap(focusGroup=false){
   // 화면을 연 뒤 첫 지도 그리기에서만 '처음 열림'으로 본다(이후 모드·시장 전환은 자동 실행 대상 아님).
   mapPeriod=period;
   const snapshot=mapSnapshots();
   for(const [b,id,get] of filters)b.setAttribute('aria-pressed',String(id===get()));
   content.replaceChildren();
   const day=PERIODS[mapPeriod],useLive=day===1&&snapshot.live.length>0&&mapMetric!=='relative';
   const historic=snapshot.history.map(x=>({...x,...x.windows[day]}));
   const useSaved=!useLive&&!historic.length&&mapPeriod===period&&snapshot.saved.length>0;
   const rows=useLive?snapshot.live:useSaved?snapshot.saved:historic;
   const proof=mapVerification(snapshot,[day],mapMetric);
   const state=useLive?(themeSaved()||savedIndustryDay?'저장 참고자료':
    (category==='theme'&&typeof THM_STATUS!=='undefined'&&THM_STATUS?.kind==='partial')||
    (category==='industry'&&industryError.includes('일부 수신'))?'부분 분석':
    '당일 수신 · 관측시각 미확인'):useSaved?'저장 참고자료':proof.state;
   const hint=useLive?'네이버 · 국내 '+(category==='industry'?'산업 목록 및 기존 구성종목 수신분':'테마 및 수신 구성종목 표본')+' · 확정 종가 아님':
    useSaved?'관측 '+new Date(snapshot.preview.observed).toLocaleDateString('ko-KR')+' · 최신성·정정 미확인 · 투자전략 근거 제외':
    snapshot.history.length?(proof.day||'기준 거래일 미확인')+' · '+(snapshot.current.benchmarkSymbol||'기준지수')+
     ' 대비 · '+day+'일 표시 '+proof.available+'/'+proof.count+' · 완전 표본 '+proof.complete.length+'/'+proof.count+
     (proof.available&&!proof.fresh?' · 최신성 미확인':''):
    '지도 전환은 추가 조회하지 않습니다.';
   const breadth=day===1&&category==='theme'?mapBreadth():null;
   const status=make('p',undefined,'stv2-map-status');
   status.append(make('strong',state),make('span',' · '+hint));content.append(status);if(breadth)content.append(breadth);
   if(mapMetric==='turnover')content.append(make('p',useLive?
    category==='industry'?'네이버 산업 원천 Raw(원) · 전체 구성 수와 단위가 확인된 기존 수신분만 합산 · 5·20·60일 누적액 아님':
    '네이버 국내 테마의 수신 구성종목 값 합계 · 원천 단위 미확인 · 시장 전체 거래대금 또는 면적 산정에 사용하지 않음':
    '선택 기간의 검증된 거래대금 없음 · 거래량으로 대체하지 않습니다.','stv2-muted'));
   else content.append(make('p','빨강 상승·초과 / 파랑 하락·미달 / 회색 보합·미확인 · 부호와 수치 병기','stv2-muted'));
   if(!rows.some(r=>safeNumber(r[mapMetric])!==null)){
    const missing=make('div',undefined,'stv2-map-missing');
    missing.append(make('strong',day+'일 '+mapLabels[mapMetric]+' 자료 미확보'));
    if(mapMetric==='turnover'||useSaved||priorPreview?.deferred)
     missing.append(make('p','현재 지도에서 새 원천을 조회하지 않습니다. 기존 시장·단타·스윙 분석에서 확보된 자료만 표시합니다.','stv2-muted'));
    else{
     const action=button(day+'일 분석 실행',()=>{
      if(!active||!section.isConnected||analysisBusy||loading||industryBusy)return;
      const term=mapPeriod,analysisTerm=market==='KR'&&day===1&&mapMetric==='relative'?'5d':term;
      const nextMode=analysisTerm==='1d'?'day':'swing';
      if(mode!==nextMode||period!==analysisTerm){supersedeAnalytics(false);mode=nextMode;period=analysisTerm;mapPeriod=term;saveDisplay();draw()}
      scheduleAnalytics();
     });
     action.disabled=analysisBusy||loading||industryBusy;
     // 지도는 위에서 고른 분석 기간을 그대로 따르므로 자동 실행하지 않는다. 분석이 끝나면 다시 그린다.
     const failed=marketErrors.get(market)||(analysisKey===keyFor()?analysisError:'');
     missing.append(make('p',analysisBusy||loading||industryBusy?day+'일 분석 자료를 받는 중입니다…':failed?'분석 실패 · '+failed+' · 아래 버튼으로 다시 시도하세요.':market==='KR'&&day===1&&mapMetric==='relative'?'국내 당일 수신값에 기준 대비가 없습니다. 스윙 분석이 확보한 공통 일봉으로 확인합니다.':'이 기간 분석 자료가 아직 없습니다. 아래 버튼으로 실행하세요.','stv2-muted'),action);
    }
    content.append(missing);
   }
   const grid=make('div',undefined,'stv2-map-grid');
   grid.setAttribute('role','group');grid.setAttribute('aria-label','산업·테마 히트맵');
   const ordered=rows.slice().sort((a,b)=>(safeNumber(b[mapMetric])??-Infinity)-(safeNumber(a[mapMetric])??-Infinity));
   let selected=ordered.find(r=>r.id===mapSelection)||ordered.find(r=>safeNumber(r[mapMetric])!==null)||ordered[0];
   const weighted=day===1&&useLive?mapTimeCohort(rows):[];
   const hasTreemap=mapLayout==='turnover'&&weighted.length>=2;
   if(mapLayout==='turnover'){
    content.append(make('p',hasTreemap?
      '면적: 네이버 산업 Raw(원) · 동일 KST 날짜, 전체 구성 수가 대조된 '+weighted.length+'/'+rows.length+'개 업종 · 면적 제외 '+(rows.length-weighted.length)+'개 · 색: 등락률':
      '면적 비례 기준 미충족 · 동일 크기로 표시','stv2-muted'));
    if(!hasTreemap){
     const reasons=make('ul',undefined,'stv2-map-weight-reasons stv2-muted');
     reasons.setAttribute('aria-label','동일 크기 전환 사유');
     for(const reason of mapFallbackReasons(useLive,day,rows,weighted))reasons.append(make('li',reason));
     content.append(reasons);
    }
    if(hasTreemap){
     const proofs=weighted.map(r=>r.verifiedAmount),receipts=proofs.map(r=>r.at);
     content.append(make('p','KST '+proofs[0].day+' · 원천 관측 '+
      mapClockRange(Math.min(...proofs.map(r=>r.firstObservedAt)),Math.max(...proofs.map(r=>r.lastObservedAt)))+
      ' · 조회 응답 수신 '+mapClockRange(Math.min(...receipts),Math.max(...receipts))+
      ' · 동일 세션, 관측 편차 '+mapObservationSkew()/1000+'초 이내','stv2-muted stv2-map-time-proof'),
      mapTreemap(weighted,selected));
    }
   }
   const peak=mapMetric==='turnover'?ordered[0]?.turnover:0;
   // Long full-list maps show both ends first; the rest stays one tap away.
   const capped=!hasTreemap&&!mapShowAll&&ordered.length>60;
   const shown=capped?[...new Set([...ordered.slice(0,36),...ordered.slice(-18),selected].filter(Boolean))]:ordered;
   for(const row of shown){
    const v=safeNumber(row[mapMetric]),b=button('',()=>{mapSelection=row.id;drawMap(true)});
    b.className='stv2-map-tile';b.setAttribute('data-tone',mapScale(mapMetric,v,peak));
    b.setAttribute('aria-pressed',String(selected===row));
    const n=hasTreemap?weighted.indexOf(row):-1;
    b.append(make('strong',(n>=0?(n+1)+'. ':'')+row.name),
     make('span',mapMetric==='turnover'&&row.verifiedAmount?won(v):mapValue(mapMetric,v)));
    if(hasTreemap)b.append(make('small',n>=0?won(row.verifiedAmount.value)+' · '+row.verifiedAmount.count+'종목':'면적 제외'));
    grid.append(b);
   }
   if(ordered.length)content.append(grid);
   // 순위 목록 보기: 같은 행을 값 순서대로. 상세 순위(미국 표본 카드·기간 수익률 표)가 있으면 그것이 목록 보기다.
   if(ordered.length){
    const ranked=make('ol',undefined,'stv2-map-generic');ranked.setAttribute('aria-label','순위 목록');
    for(const row of ordered){
     const v=safeNumber(row[mapMetric]),item=make('li'),b=button('',()=>{mapSelection=row.id;drawMap(true)});
     b.setAttribute('aria-pressed',String(selected===row));b.setAttribute('data-tone',mapScale(mapMetric,v,peak));
     const top=(row.members||[]).filter(x=>!x.proxy&&safeNumber(x.change)!==null).sort((a,b)=>b.change-a.change).slice(0,2).map(x=>x.name||x.symbol);
     b.append(make('strong',row.name),make('span',mapMetric==='turnover'&&row.verifiedAmount?won(v):mapValue(mapMetric,v)));
     if(top.length)b.append(make('small',top.join(' · ')));
     item.append(b);ranked.append(item);
    }
    content.append(ranked);
   }
   if(capped){const more=button('전체 '+ordered.length+'개 테마 보기 (상위 36 · 하위 18 표시 중)',()=>{mapShowAll=true;drawMap()});more.className='stv2-map-more';content.append(more)}
   if(focusGroup)grid.querySelector('[aria-pressed="true"]')?.focus({preventScroll:true});
   if(selected){
    const candidates=(selected.members||[]).filter(x=>!x.proxy&&valid(String(x.symbol))&&selected.change!==null&&x.change>0&&
     (useLive||x.relative>0)).sort((a,b)=>useLive?
      (b.turnover??-1)-(a.turnover??-1)||b.change-a.change:b.relative-a.relative||b.change-a.change).slice(0,5);
    const leaders=make('div',undefined,'stv2-map-leaders');
    leaders.append(make('h4',selected.name+' · '+(useLive?'당일 상승 관심후보':'기간 상대강세 후보')),
     make('p',useLive?'양의 등락률 · 거래대금 확인된 종목 우선':'기간 수익률과 기준 대비가 모두 양수인 검증 표본 · 매수 신호 아님','stv2-muted'));
    const theme=market==='KR'&&category==='theme'?ranking().find(x=>x.name===selected.name):null;
    if(theme){const m=metrics(theme),owned=holdings(),rank=ranking().indexOf(theme)+1,mine=themeRows(theme).filter(r=>owned.has(r.code)||watch.includes(r.code));leaders.append(make('p',(rank>0?rank+'위 · ':'')+'당일 테마 강도 '+(safeNumber(theme.sc)===null?'미확인':Math.round(theme.sc)+'/100')+' · 상승 '+m.up+' / 하락 '+m.down+' / 보합 '+m.flat+' · 상승비율 '+(m.breadth===null?'미확인':m.breadth.toFixed(1)+'%')+(mine.length?' · 내 종목 연계: '+mine.map(r=>displayName(r.code)).join(', '):''),'stv2-map-theme-stats'))}
    for(const x of candidates){
     const b=button((x.name||x.symbol)+' ('+x.symbol+') · '+mapValue('change',x.change),()=>{
      if(!active||!section.isConnected)return;
      // With a different display window, old/missing/partial evidence, only
      // hand off the symbol. The existing workflow resolves current context.
      const trusted=mapContextCurrent(snapshot,useLive);
      const source=category==='industry'?'industry':'theme';
      root.MYInvestStockSelection?.open(x.symbol,{name:x.name||'',mode,period,
       ...(trusted?{source,[source]:selected.name,themeReturn:selected.change,
        relativeStrength:selected.relative,contextOrigin:useLive?null:snapshot.current.contextOrigin,stockReturn:x.change,stockRelativeStrength:x.relative,
        themeReceivedAt:useLive?themeAt():snapshot.current.received,
        observedAt:useLive?null:snapshot.current.asof,
        benchmark:useLive?'^KS11':snapshot.current.benchmarkSymbol,
        dataScope:useLive?'kr_theme_daily':market==='US'?'us_theme_sample':'kr_industry_sample'}:{source:'search',from:'industry'})});
     });
     leaders.append(b);
    }
    // A tile click must visibly answer: open the full member table when the
    // theme has received members, or say why a list-only theme has none.
    const usTheme=market==='US'&&category==='theme'?analytics.get(keyFor())?.themes?.find(x=>x.name===selected.name):null;
    if(usTheme){const open=button('구성종목 전체 보기 ('+usTheme.sample.length+'개) →',()=>{if(!active)return;usDetail(usTheme);list.scrollIntoView?.({block:'start',behavior:'smooth'})});open.className='stv2-map-open';leaders.append(open)}
    if(theme&&themeRows(theme).length){const open=button('구성종목 전체 보기 ('+themeRows(theme).length+'개) →',()=>{if(!active)return;detail(theme);list.scrollIntoView?.({block:'start',behavior:'smooth'})});open.className='stv2-map-open';leaders.append(open)}
    if(selected.listOnly){
     leaders.append(make('p','전체 테마 목록에서만 받은 테마라 구성종목을 아직 받지 않았습니다. 상위 테마만 구성종목을 수신합니다.','stv2-muted'));
     const no=String(selected.id).slice(5);if(/^\d+$/.test(no)){const a=make('a','네이버 테마 구성종목 보기 ↗');a.href='https://finance.naver.com/sise/sise_group_detail.naver?type=theme&no='+no;a.target='_blank';a.rel='noopener noreferrer';leaders.append(a)}
    }else if(!candidates.length)leaders.append(make('p','조건을 충족한 구성종목 자료 없음 · ETF 자체를 주도종목으로 분류하지 않습니다.','stv2-muted'));
    if(grid.parentNode===content&&typeof content.insertBefore==='function')content.insertBefore(leaders,grid);else content.append(leaders);
    if(focusGroup===true)leaders.scrollIntoView?.({block:'nearest'});
   }
   if(category==='industry'){
    const rotation=mapVerification(snapshot,[5,20]);
    const all=rotation.comparable.map(({row,windows})=>({name:row.name,x:windows[1].relative,y:windows[0].relative}));
    // Reassess freshness on every interaction, but do not rebuild this
    // independent 5/20-day plot when period, metric or tile selection changes.
    const nextKey=JSON.stringify([rotation.state,rotation.day,snapshot.current?.benchmarkSymbol,
     rotation.count,rotation.complete.length,rotation.fresh,market,all]);
    if(rotationView&&nextKey===rotationKey)return;
    const detailsOpen=rotationView?.querySelector('details')?.open===true;
    const box=make('div',undefined,'stv2-map-rotation');
    rotationView=box;rotationKey=nextKey;
    box.append(make('h4','산업 로테이션 매트릭스'),make('p','가로: 20일 기준 대비 · 세로: 5일 기준 대비 · 사분면은 비교용이며 자금유입/전환 확정 아님','stv2-muted'));
    const quadrants=make('div',undefined,'stv2-map-quadrants');
    const meta=make('p',undefined,'stv2-map-rotation-proof');
    meta.append(make('strong',all.length?rotation.state:'자료 미확보'),make('span',
     ' · 기준 거래일 '+(rotation.day||'미확인')+' · '+(snapshot.current?.benchmarkSymbol||'기준지수 미확인')+
     ' · 5일·20일 동시 검증 표본 '+all.length+'/'+rotation.count+'개 '+(market==='US'?'섹터 ETF':'국내 업종 구성종목 표본')+
     ' · 완전 표본 '+rotation.complete.length+'/'+rotation.count+
     (all.length&&!rotation.fresh?' · 최신성 미확인':'')));
    box.append(meta);
    appendRotationPlot(box,all);
    for(const [label,signX,signY] of [['단기 개선',-1,1],['단·중기 우위',1,1],['단·중기 열위',-1,-1],['단기 둔화',1,-1]]){
     const cell=make('div');cell.append(make('strong',label));
     const items=all.filter(r=>Math.sign(r.x)===signX&&Math.sign(r.y)===signY);
     for(const r of items)cell.append(make('p',r.name+' · 20일 '+mapValue('relative',r.x)+' / 5일 '+mapValue('relative',r.y)));
     if(!items.length)cell.append(make('p','—','stv2-muted'));
     quadrants.append(cell);
    }
    const omitted=all.filter(r=>!r.x||!r.y).length;
    const details=make('details',undefined,'stv2-map-rotation-details');
    details.open=detailsOpen;details.append(make('summary','사분면별 목록'),quadrants);
    if(all.length)box.append(details);
    box.append(make('p',all.length?'미확인 또는 0 경계 '+omitted+'개 · 사분면 제외 (검증된 0은 그래프 축에 표시)':'기존 5일·20일 비교 자료 없음 · 자동 조회하지 않습니다.','stv2-muted'));
    rotationHost.replaceChildren(box);
   }
  }
  drawMap();
 }
 function renderOverview(){
  if(market==='MIX'){renderMixed();return}
  renderMarketMap();
  if(krDay()){
   const restored=category==='industry'?savedIndustryDay:themeSaved();
   if(!restored&&view.dataset?.krDaySource==='storage')delete view.dataset.krDaySource;
   if(restored){view.dataset.krDaySource='storage';list.append(make('p',dayLabel,'stv2-kr-day-cache stv2-muted'))}
   if(category==='industry')renderIndustryRanks();else{renderRanks();dashboard()}
  }
  else {analyticsView();if(market==='KR'&&period==='1d'){list.append(make('p','참고: 아래는 당일 테마 목록이며 스윙 확정 순위가 아닙니다.','stv2-muted'));renderRanks()}}
  gatherNotes();
 }
 // 흩어진 기준·주의 문구를 맨 아래 '자료 기준·주의' 하나로 모은다. 상태(오류·부분) 문구는 그대로 둔다.
 function gatherNotes(){
  const kids=[...(list.children||[])],cls=e=>' '+String(e.className||'')+' ';
  const moved=kids.filter(e=>String(e.tagName).toUpperCase()==='P'&&cls(e).includes(' stv2-muted ')&&!cls(e).includes(' stv2-kr-day-cache '));
  const hint=kids.find(e=>cls(e).includes(' stv2-ranks '));
  const etfs=kids.find(e=>cls(e).includes(' stv2-etfs '));
  if(!moved.length&&!mapNotes.length&&!hint&&!etfs)return;
  const box=make('details',undefined,'stv2-notes');box.append(make('summary','자료 기준·주의'));
  for(const t of mapNotes.splice(0))box.append(make('p',t));
  if(hint){box.append(...[...(hint.childNodes||hint.children||[])]);hint.remove?.()}
  box.append(...moved);if(etfs)box.append(etfs);
  list.append(box);
 }
 async function loadIndustries(force=false){if(!active||industryBusy)return;if(industryRows.length&&!force&&(!dayCache()||dayFresh(industryRead)))return;const cfg=root.MYINVEST_TRANSPORT_CONFIG||{};if(ctxRef.development()&&cfg.publicIndustries!==true){industryError='국내 산업 API 중계 미반영 · 기존 테마 기능은 유지됩니다.';if(active)draw();return}const version=analysisVersion,current=()=>active&&version===analysisVersion&&market==='KR'&&category==='industry'&&mode==='day';
  const timing=current()?root.MYInvestWebPerformance?.dataStart('sectors','KR','day',{period:1,existingValid:industryRows.length>0}):null;
  const stamp=stage=>{if(current()&&timing?.analysisId!=null){view.dataset.analysisRun=String(timing.analysisId);view.dataset.analysisStage=stage}};
  stamp('started');let updated=false,outcome='failed';
  const cache=current()?dayCache():null,ctx=ctxRef,session=ordinaryScope('KR');
  industryBusy=true;industryError='';
  try{
   if(cache&&!force){
    const stored=await cache.readKrDay('industry',session).catch(()=>null);
    if(!current()||ctxRef!==ctx||!ctx.authenticated())return;
    if(dayFresh(stored)){
     industryRows=[...stored.rows];industryReceived=stored.received;industryRead=savedIndustryDay=stored;updated=true;outcome='ready';return;
    }
   }
   const result=await root.IndustryData.read(ctx,null,force,{maxAge:cache?dayTTL():undefined});
   if(!active||ctxRef!==ctx||cache&&(!current()||!ctx.authenticated()))return;
   if(!result.rows.length)throw Error('INDUSTRY_EMPTY');
   if(cache&&(!result.fullyParsed||result.total!==result.rows.length)){
    industryError='국내 산업 목록 일부 수신 · '+(industryRows.length?'이전 수신 자료 유지':'수신 범위만 표시');
    if(!industryRows.length){industryRows=result.rows.slice().sort((a,b)=>(b.rate??-Infinity)-(a.rate??-Infinity));industryReceived=result.receivedAt}
    outcome='partial';return;
   }
   const next=result.rows.slice().sort((a,b)=>(b.rate??-Infinity)-(a.rate??-Infinity));
   const selected=list=>list.slice(0,6).map(x=>x.no).join(',');
   if(industryRows.length&&selected(industryRows)!==selected(next))
    root.MYInvestPublicSectorEvidenceV1?.sourceScopeChanged('KR','industry');
   industryRows=next;industryReceived=result.receivedAt;savedIndustryDay=null;updated=true;outcome='ready';
   if(cache){
    const record=dayRecord('industry',{startedAt:result.startedAt,received:result.receivedAt,rows:industryRows});
    industryRead=record;view.dataset.krDaySource='provider';
    if(result.fullyParsed&&result.total===industryRows.length&&dayFresh(record))
     void cache.rememberKrDay(record,'industry').catch(()=>{});
   }
  }catch{outcome=industryRows.length?'stale':'failed';if(active)industryError='국내 산업 자료 미수신 · '+(industryRows.length?'이전 수신 자료 유지':'중계 지원 여부 확인')}

  finally{
   if(current())timing?.complete();
   industryBusy=false;if(active&&category==='industry')draw();
   if(current()){if(updated)timing?.first();if(view.dataset)view.dataset.krDayOutcome=outcome;stamp('final');timing?.finalDom()}
   timing?.end(!current()?'cancelled':outcome);
  }}
 function renderIndustryRanks(){const head=make('div',undefined,'stv2-industry-head'),refresh=button(industryBusy?'갱신 중…':'국내 섹터 갱신',()=>{leaveDetail();void loadIndustries(true)});refresh.disabled=industryBusy;head.append(make('h3','국내 산업 · 네이버 업종 분류'),refresh);list.append(head,make('p','공식 업종별 당일 등락과 상승비율 · 관측시각 미확인 · 수신 '+(industryReceived?new Date(industryReceived).toLocaleString('ko-KR'):'미수신'),'stv2-muted'));if(industryError)list.append(make('p',industryError,'stv2-status'));if(industryBusy)list.append(make('p','산업 자료 조회 중…'));if(!industryRows.length){if(!industryBusy&&!industryError)void loadIndustries();return}const table=make('table',undefined,'stv2-table stv2-industries'),header=make('tr');['산업','등락률','상승/하락','상승비율','구성종목'].forEach(x=>header.append(make('th',x)));table.append(header);for(const group of industryRows){const tr=make('tr'),cell=make('td');cell.append(button(group.name,()=>void industryDetail(group)));tr.append(cell,make('td',pct(group.rate)),make('td',(group.up??'미확인')+' / '+(group.down??'미확인')),make('td',pct(group.breadth)),make('td',String(group.count??'미확인')));table.append(tr)}list.append(table)}
 async function industryDetail(group){leaveDetail();detailSelection=keyFor();overviewView=null;const version=++detailVersion;list.replaceChildren(make('p','산업 구성종목 조회 중…'));try{const result=await root.IndustryData.read(ctxRef,group.no);if(!active||version!==detailVersion||category!=='industry')return;rememberMapIndustry(group,result);detail({...group,rows:result.rows,receivedAt:result.receivedAt});const ex=result.excluded,why=ex?[ex.otherMarket?'코스피·코스닥 외 '+ex.otherMarket+'종목':'',ex.duplicate?'중복 '+ex.duplicate+'행':''].filter(Boolean):[];list.append(make('p','구성종목 '+result.rows.length+'/'+result.total+(why.length?' · 제외: '+why.join(', '):'')+' · 거래대금: 원천 Raw 원 단위 · 기간 수익률은 검증된 상장 종목만 사용','stv2-muted'));if(!savedIndustryDay)root.InvestWorkflow?.registerThemes([{kind:'industry',market:'KR',name:group.name,themeReturn:group.rate,themeReceivedAt:result.receivedAt,stocks:result.rows.map(r=>({symbol:r.code,name:r.name,market:'KR'}))}])}catch{if(active&&version===detailVersion)list.replaceChildren(button('← 산업 목록',showOverview),make('p','산업 구성종목 미수신 · 오류 식별 정보 확인'))}}
 const industryBaskets=new WeakMap(),industryAggregates=new WeakMap();
 function insightSeries(row){
  if(row.v)return row.v;
  if(industryBaskets.has(row))return industryBaskets.get(row);
  const value=root.SectorInsights.basket((row.sample||[]).map(x=>x.v).filter(Boolean));
  if(value){for(const arr of [value.times,value.bars,value.volume])Object.freeze(arr);Object.freeze(value)}
  industryBaskets.set(row,value);return value;
 }
 function industryMetrics(row,benchmark){
  if(row.v)return root.SectorInsights.metrics(row.v,benchmark);
  const prior=industryAggregates.get(row);
  if(prior?.benchmark===benchmark)return prior.result;
  const result=root.SectorInsights.summarize((row.sample||[]).map(x=>x.v).filter(Boolean),benchmark);
  industryAggregates.set(row,{benchmark,result});return result;
 }
 function renderInsights(data,target){const box=make('details',undefined,'stv2-insights');box.append(make('summary','산업 모멘텀·로테이션 · 실제 종가 표본'));const table=make('table',undefined,'stv2-table'),head=make('tr');['산업/대리지표','1일','5일','20일','60일','5일 기준 대비','20일 기준 대비','거래량 변화','표본 상승비율','표본 확인','로테이션','1일 기준 대비','60일 기준 대비'].forEach(x=>head.append(make('th',x)));table.append(head);for(const row of data.rows){const m=industryMetrics(row,data.benchmarkSeries),tr=make('tr');tr.append(make('td',row.name),...[1,5,20,60].map(n=>make('td',pct(m.windows[n]?.change??null))),make('td',pct(m.windows[5]?.relative??null)),make('td',pct(m.windows[20]?.relative??null)),make('td',pct(m.volumeChange)),make('td',row.v?'ETF 단일':row.quality?.breadth==null?'미확인':row.quality.breadth.toFixed(1)+'%'),make('td',row.v?'ETF 가격':row.quality?row.quality.observed+'/'+row.quality.expected:'미확인'),make('td',m.rotation),make('td',pct(m.windows[1]?.relative??null)),make('td',pct(m.windows[60]?.relative??null)));table.append(tr)}box.append(tableScroll(table),make('p','로테이션: 5·20일 초과수익률의 변화 관찰 규칙이며 확정 전환 신호가 아닙니다. 거래량은 직전 20봉 평균 대비. 한국 상승비율은 검증된 고정 표본에 한정되고 미국은 섹터 ETF 대리지표이므로 실제 자금유입이 아닙니다.','stv2-muted'));const other=[...analytics.values()].filter(x=>x.category==='industry'&&x.market!==data.market).at(-1);if(other){const correlation=make('table',undefined,'stv2-table'),head=make('tr');['현재 산업','다른 국가 산업','일별 수익률 상관','관측 수'].forEach(x=>head.append(make('th',x)));correlation.append(head);let count=0;for(const row of data.rows.slice(0,6))for(const peer of other.rows.slice(0,6)){const result=root.SectorInsights.correlation(insightSeries(row),insightSeries(peer));if(!result)continue;const tr=make('tr');tr.append(make('td',row.name),make('td',peer.name),make('td',result.value.toFixed(3)),make('td',String(result.count)));correlation.append(tr);count++}box.append(make('h4','한국·미국 수신 산업의 통계적 동행'),correlation,make('p',count?'같은 UTC 거래일의 실제 종가 수익률, 최대 60쌍/최소 20쌍. 시차·통화·표본 차이로 인과관계나 산업 분류 일치로 해석하지 않습니다.':'공통 관측일 또는 변동 표본 부족','stv2-muted'))}else box.append(make('p','다른 국가의 산업 화면도 조회하면 공통 거래일 상관관계를 계산합니다.','stv2-muted'));target.append(box)}
 function renderRanks(){const items=ranking();if(!themeSaved()&&(typeof THM_STATUS==='undefined'||THM_STATUS?.kind==='ready'))root.InvestWorkflow?.registerThemes(items.map((t,i)=>({name:t.name,market:'KR',rank:i+1,strength:t.sc,themeReturn:t.rate,themeReceivedAt:typeof THM_AT!=='undefined'?THM_AT:null,stocks:themeRows(t).map(r=>({symbol:r.code,name:r.name,market:'KR'}))})));const cards=make('div',undefined,'stv2-grid stv2-ranks');if(!items.length){
    const preview=typeof THM_STATUS!=='undefined'&&THM_STATUS?.kind==='partial'?THM_STATUS.rows:typeof THM_PREVIEW!=='undefined'&&Array.isArray(THM_PREVIEW)?THM_PREVIEW:[];
    if(preview.length){
      list.append(make('p','공개 테마 목록 먼저 수신 · 구성종목/거래대금·종합점수 미확인 · 확정 순위 아님','stv2-status'));
      const early=make('div',undefined,'stv2-grid');
      for(const t of preview.slice(0,12)){
        const row=make('div',undefined,'stv2-card');
        row.append(make('strong',t.name),make('p','테마 등락률 '+pct(t.rate)+' · 상세 구성종목 조회 중','stv2-muted'));
        early.append(row);
      }
      list.append(early);
    }else list.append(make('p','검증된 국내 테마 데이터 미수신 · 연결 상태 확인 또는 갱신을 선택하세요.','stv2-status'));
    return;
  }
 const owned=holdings();
 // Theme list = the map above (user 12/12: removed the duplicate rank cards).
 // Strength, breadth and my-stock links moved into the map selection panel.
 const mark=make('div',undefined,'stv2-ranks');mark.append(make('p','지도에서 테마를 누르면 강도·상승비율·내 종목 연계와 구성종목을 볼 수 있습니다. 순위는 기존 수신 후보 내 상대점수이며 전체 시장의 확정 순위가 아닙니다. 순매수액·기관/외국인 수급·뉴스는 미반영입니다.','stv2-muted'));list.append(mark)}
 let moversPanel=null;
 function mount(container,ctx){active=true;ctxRef=ctx;headerView=overviewView=lastNoticeError=null;detailSelection=null;manualMarket=false;market=defaultMarketAt();period='1d';mode='day';category='theme';restoreDisplay();mapPeriod=period;mapMetric='change';mapSelection=null;mapLayout='equal';mapShowAll=false;mapIndustryProof.clear();unsubscribe=ctx.subscribe?.(()=>{if(active)draw()});root.addEventListener?.('myinvest:theme-preview',previewReady);root.addEventListener?.('pageshow',resumeKrDay);document.addEventListener?.('visibilitychange',resumeKrDay);view=make('section',undefined,'stv2');const style=make('style');style.textContent=css+moversCss;view.append(style);summary=make('div');list=make('div');notice=make('p',undefined,'stv2-muted');watchArea=make('div');view.append(summary,notice);
 view.append(list);
 // 선정·분석 방식 설명(접힌 상태). 문구는 js/method-note-v1.js.
 {const how=root.MYInvestMethodNoteV1?.make?.(document,'sectors');if(how)view.append(how)}
 const evidenceDetails=make('details');evidenceDetails.className='stv2-event-evidence';evidenceDetails.style.margin='12px 0';
 evidenceDetails.append(make('summary','시장·산업 분석에 활용할 주요 공식 발표일 근거 펼치기'));
 const evidenceBody=make('div',undefined,'stv2-muted');evidenceBody.style.padding='10px';evidenceDetails.append(evidenceBody);view.append(evidenceDetails);
 const renderEvidence=()=>{
  evidenceBody.replaceChildren();
  const result=root.MYInvestEventContext?.assessment({mode:mode==='day'?'day':'swing'});
  if(!result){evidenceBody.append(make('p','이벤트 근거 모듈 미연결'));return}
  evidenceBody.append(make('p',result.label+' · '+result.basis));
  if(!result.events.length)evidenceBody.append(make('p','검증된 발표 일정 없음 · 출처별 수집 상태 확인'));
  for(const event of result.events.slice(0,12)){
   const row=make('div'),anchor=make('a','근거 ↗');anchor.href=event.sourceUrl;anchor.target='_blank';anchor.rel='noopener noreferrer';
   row.append(make('span',event.date+' · '+event.title+' · '+event.source+' · '),anchor);evidenceBody.append(row);
  }
 };
 evidenceDetails.addEventListener('toggle',()=>{
  if(!evidenceDetails.open)return;renderEvidence();
  root.MYInvestEventContext?.refreshAll().then(()=>{if(active&&evidenceDetails.isConnected&&evidenceDetails.open)renderEvidence()}).catch(()=>{});
 });
 legacy.mount(container,ctx);const content=container.querySelector(':scope > .page-content');if(content){legacyHolder=make('div');legacyHolder.hidden=true;content.replaceWith(legacyHolder);legacyHolder.append(content)}container.prepend(view);draw();if((market==='KR'||market==='MIX')&&category==='theme'&&!data().length&&!loading&&ctx.publicConnected?.()&&!themeDayCache())void reload();if(!themeDayCache())void loadAnalytics();const checkMarket=()=>{if(!active)return;moversPanel?.draw();const next=defaultMarketAt();if(!manualMarket&&next!==market){supersedeAnalytics();market=next;draw();if(market==='KR'&&!data().length&&ctxRef?.publicConnected?.())void reload();scheduleAnalytics()}marketTimer=setTimeout(checkMarket,60000-Date.now()%60000+5)};marketTimer=setTimeout(checkMarket,60000-Date.now()%60000+5)}
 async function resumeSwing(){
  if(!active||mode!=='swing'||detailSelection!==null||!ctxRef?.publicConnected?.())return;
  const p=root.MYInvestDataFreshnessPolicyV1;
  const markets=market==='MIX'?['US','KR']:[market];
  const needed=markets.filter(id=>{
   const r=analytics.get(keyFor(id));
   if(marketJobs.has(id))return false;
   if(!r&&marketErrors.has(id))return true;  // e.g., initial benchmark failed before any output
   if(priorPreview?.key===keyFor(id)&&priorPreview.deferred){
    const policy=root.MYInvestSectorClosedPreviewV1;
    return !within(priorPreview.record.received,root.MYInvestSectorPublicPreviewV1?.CLOSED_DISPLAY_TTL)||
      !policy?.matches(priorPreview.record,policy.session(id));
   }
   return r&&(!p||p.ageExpired(r.oldestRead,historyTTL())||
     p.ageExpired(r.received,p.TTL_MS['swing'+PERIODS[period]])||r.session!==ordinaryScope(id)||r.terminalStatus!=='ready');
  });
  if(!needed.length)return;
  if(view?.dataset)view.dataset.sectorResume='stale';
  return Promise.allSettled(needed.map(id=>loadAnalytics(false,id))).finally(()=>{
   if(view?.dataset)delete view.dataset.sectorResume;
  });
 }
 return {mount,resume:resumeSwing,refresh:async(ctx,force)=>{
   // Explicit refresh replaces any in-progress analysis; it must not silently
   // return from the analysisBusy guard or revive an earlier partial result.
   if(force)supersedeAnalytics(false);
   if(themeDayCache()){await reload({force:!!force,resume:false});return}
   await legacy.refresh(ctx,force);
   if(active){draw();void loadAnalytics(force)}
  },unmount:()=>{active=false;moversPanel?.dispose();moversPanel=null;mapIndustryProof.clear();headerView=overviewView=null;if(savedIndustryDay){industryRows=[];industryReceived=null;industryRead=null}savedIndustryDay=savedThemeDay=null;detailController?.abort();detailController=null;supersedeAnalytics();if(marketTimer!==null){clearTimeout(marketTimer);marketTimer=null}manualMarket=false;analysisVersion++;detailVersion++;analysisBusy=false;root.removeEventListener?.('myinvest:theme-preview',previewReady);root.removeEventListener?.('pageshow',resumeKrDay);document.removeEventListener?.('visibilitychange',resumeKrDay);unsubscribe?.();unsubscribe=null;ctxRef=null;view?.remove();legacy.unmount();legacyHolder?.remove();legacyHolder=null},getStatus:()=>({status:active?'ready':'unmounted',market,period,mode,category})};
}
DashboardPages.register('sectors',create);
root.MYInvestSectorWarm=Object.freeze({
 async benchmark(ctx,market,signal,onReuse){
  if(signal?.aborted||!['KR','US'].includes(market))throw readCancelled();
  if(root.MYInvestSectorClosedPreviewV1?.session(market))return 'skipped';
  const scope={signal,seriesRead:(url,options)=>ctx.data.publicRead(url,options)};
  const value=await series(scope,market==='KR'?'^KS11':'SPY',{onReuse});
  return Array.isArray(value?.bars)&&value.bars.length>0;
 },
 async inputs(ctx,market,signal,onReuse){
  if(signal?.aborted)throw readCancelled();
  if(market==='US')return !!(await usUniverse({onReuse}));
  if(market==='KR'&&root.MYINVEST_TRANSPORT_CONFIG?.publicIndustries===true){
   const value=await root.IndustryData.read(ctx,null,false,{signal,onReuse});
   return Array.isArray(value?.rows)&&value.rows.length>0?(value.fullyParsed===true?true:'partial'):false;
  }
  return 'skipped';
 },
 clear(){clearSeries();root.MYInvestPublicSectorEvidenceV1?.clear();root.MYInvestKrThemePresentationV1?.clear();root.MYInvestSectorCacheRotationBridge?.clear();root.MYInvestSectorRotation?.clear();root.MYInvestSectorPublicPreviewV1?.clearGeneralMemo()}
});
})(window);
