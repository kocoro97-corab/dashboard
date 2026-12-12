/* System status board: answers "can I trust the numbers on screen now?" at a glance.
 * Pure projection of values already held in memory (diagnostic summary report,
 * diagnostics snapshot, shared data layer counters, route timings).
 * No network calls, storage or timers. Never renders account data or credentials. */
(function(root){
'use strict';
const QUOTE_LABELS=Object.freeze({'^KS11':'코스피','^KQ11':'코스닥','k3':'K200 선물','k4':'KQ150 선물','^GSPC':'S&P500','^IXIC':'나스닥','^DJI':'다우','^SOX':'반도체','^VIX':'VIX','^TNX':'미 10년','^IRX':'미 3개월','KRW=X':'원/달러','DX-Y.NYB':'달러지수','ES=F':'S&P 선물','NQ=F':'나스닥 선물','YM=F':'다우 선물','GC=F':'금','CL=F':'WTI','TICK':'NYSE TICK'});
const QUOTE_LEVEL=Object.freeze({RECEIPT_VALID:'ok',RECEIPT_EXPIRED:'warn',STALE_FLAG:'warn',AGE_UNKNOWN:'warn',REFRESH_FAILED:'bad',NO_MEMORY_VALUE:'none'});
const QUOTE_TEXT=Object.freeze({RECEIPT_VALID:'정상',RECEIPT_EXPIRED:'지연',STALE_FLAG:'지연 표시',AGE_UNKNOWN:'유효성 미확인',REFRESH_FAILED:'갱신 실패',NO_MEMORY_VALUE:'미수신'});
const DATASET_LABELS=Object.freeze({'themes.day':'테마 당일 집계','news.feed':'뉴스','calendar.near':'경제·실적 일정','flow.kr':'국내 수급'});
const GROUP_LEVEL=Object.freeze({REVIEW:'bad',IN_PROGRESS:'warn',OBSERVED_PARTIAL:'ok',NOT_OBSERVED:'none'});
const GROUP_TEXT=Object.freeze({REVIEW:'확인 필요',IN_PROGRESS:'진행 중',OBSERVED_PARTIAL:'관측됨',NOT_OBSERVED:'미관측'});
const LANE_LABELS=Object.freeze({public_read:'공개 시세 읽기',nh_quote:'NH 시세',krx_saved_close:'KRX 저장 종가'});
const PAGE_LABELS=Object.freeze({home:'홈',market:'글로벌 시장',leaders:'시장주도 TOP20',sectors:'산업·테마',stocks:'종목 분석',strategy:'투자 전략',news:'뉴스·이벤트',accounts:'내 계좌관리',settings:'설정',diagnostics:'검증·진단',coach:'투자코치',performance:'전략 성과'});
const SESSION_TEXT=Object.freeze({VERIFIED:'인증 확인',VERIFYING:'인증 확인 중',RESTORING:'세션 복원 중',RETRYING:'연결 재확인 중',ENDED:'세션 종료',SIGNED_OUT:'로그아웃',PASSWORD_CHANGE_REQUIRED:'비밀번호 변경 필요'});
const n=v=>Number.isFinite(v)&&v>=0?v:null;
const arr=v=>Array.isArray(v)?v:[];

function age(ms){
 if(!Number.isFinite(ms)||ms<0)return '미확인';
 const s=Math.round(ms/1000);
 if(s<60)return s+'초';
 if(s<3600)return Math.floor(s/60)+'분';
 return Math.floor(s/3600)+'시간';
}

const SOURCE_STATE=Object.freeze({active:['ok','사용 중'],standby:['none','대기'],resting:['bad','쉬는 중']});
// 조회처 관리자 스냅숏을 표시용으로만 정리한다(값·종목은 없음, 시간·성공 수치만).
function sourceRows(list){
 return arr(list).filter(k=>typeof k?.kind==='string'&&Array.isArray(k.providers)).map(k=>({kind:k.kind,label:String(k.label||k.kind),pin:typeof k.pin==='string'?k.pin:null,off:arr(k.off).filter(x=>typeof x==='string'),
  providers:k.providers.filter(p=>typeof p?.provider==='string').map(p=>{const st=SOURCE_STATE[p.state]||SOURCE_STATE.standby;return {provider:p.provider,name:String(p.name||p.provider),level:p.samples?st[0]:'none',state:st[1],
   samples:n(p.samples)??0,successRate:Number.isFinite(p.successRate)?p.successRate:null,medianMs:n(p.medianMs),p90Ms:n(p.p90Ms),score:Number.isFinite(p.score)?p.score:null,restLeftMs:n(p.restLeftMs)??0,lastReason:typeof p.lastReason==='string'?p.lastReason:null}})}));
}

// 국내 종목 분산 조회 요약 한 줄(이 탭 누적).
function dispatchLine(d){
 if(!d||typeof d!=='object')return null;const num=v=>Number.isSafeInteger(v)&&v>=0?v:0;
 const to=Object.entries(d.to||{}).filter(([,v])=>num(v)>0).map(([k,v])=>({NH:'NH',D:'다음'}[k]||k)+' '+num(v));
 return '분산 조회(이 탭): 같은 종목 합침 '+num(d.joined)+'건 · 늦거나 몰려서 넘긴 종목 '+num(d.hedged)+'건'+(to.length?' ('+to.join(' · ')+')':'')+' · 네이버 동시 최대 '+num(d.peak)+'/'+(num(d.slots)||4)+'묶음'+(num(d.queued)?' · 자리 대기 '+num(d.queued)+'회':'');
}
function model({report,snapshot,session,hubStatus,routeSummary,sources,dispatch,now=Date.now()}={}){
 const auth=report?.authenticated===true;
 const issues=arr(snapshot?.issues),checks=arr(snapshot?.checks),pages=arr(snapshot?.pages);
 const quotes=arr(report?.publicQuotes).filter(q=>Object.hasOwn(QUOTE_LABELS,q?.id)).map(q=>({
  id:q.id,label:QUOTE_LABELS[q.id],level:QUOTE_LEVEL[q.status]||'warn',text:QUOTE_TEXT[q.status]||'유효성 미확인',
  ageMs:n(q.receiptAgeMs),source:typeof q.source==='string'?q.source:null}));
 const datasets=Object.entries(hubStatus&&typeof hubStatus==='object'?hubStatus:{}).filter(([id])=>Object.hasOwn(DATASET_LABELS,id)).map(([id,s])=>{
  const requests=n(s?.requests)??0,reused=n(s?.reused)??0,failed=n(s?.failed)??0,ttl=n(s?.ttl);
  const settledAt=n(s?.settledAt),ageMs=settledAt!==null&&settledAt<=now?now-settledAt:null;
  const total=requests+reused,hitRate=total?reused/total:null;
  const fresh=s?.ok===true&&ageMs!==null&&ttl!==null&&ageMs<ttl;
  const level=s?.loading===true?'warn':s?.ok===false||(failed>0&&s?.ok!==true)?'bad':fresh?'ok':s?.ok===true?'warn':'none';
  const text=s?.loading===true?'조회 중':s?.ok===false?'최근 실패':fresh?'유효':s?.ok===true?'유효시간 지남':'미조회';
  return {id,label:DATASET_LABELS[id],requests,reused,failed,hitRate,ageMs,ttl,remainingMs:fresh?ttl-ageMs:null,level,text};
 });
 const groups=arr(report?.groups).map(g=>({id:g.id,label:g.label,level:auth?(GROUP_LEVEL[g.status]||'none'):'none',text:auth?(GROUP_TEXT[g.status]||'미관측'):'로그인 필요',
  issues:arr(g.activeIssueIndexes).length,recovered:n(g.recoveredRecords)??0}));
 const lanes=arr(report?.performance?.lanes).map(r=>({kind:r.kind,label:LANE_LABELS[r.kind]||r.kind,count:n(r.count)??0,
  errors:(n(r.httpError)??0)+(n(r.transportError)??0),cancelled:n(r.cancelled)??0,maxQueueMs:n(r.maxQueueMs),maxPhysicalMs:n(r.maxPhysicalMs)}));
 const routes=Object.entries(routeSummary&&typeof routeSummary==='object'?routeSummary:{}).filter(([page,r])=>Object.hasOwn(PAGE_LABELS,page)&&n(r?.count))
  .map(([page,r])=>({page,label:PAGE_LABELS[page],count:r.count,medianMs:n(r.medianMs),maxMs:n(r.maxMs)}));
 const LAYER={browser:'브라우저',relay:'중계',gas:'GAS',nh:'NH',storage:'저장',unknown:'구간 미확인'};
 const recent=issues.filter(r=>r?.active===true).slice(-5).reverse().map(r=>({page:PAGE_LABELS[r.page]||'공통',code:typeof r.code==='string'&&/^[A-Z0-9_:.-]{1,60}$/.test(r.code)?r.code:'코드 미확인',layer:LAYER[r.layer]||'구간 미확인',http:Number.isInteger(r.http)?r.http:null,at:n(r.at)}));
 const unvisitedPages=pages.filter(r=>r?.status==='NOT_VISITED'&&Object.hasOwn(PAGE_LABELS,r.page)).map(r=>({page:r.page,label:PAGE_LABELS[r.page]}));
 const counts={
  activeIssues:issues.filter(r=>r?.active===true).length,
  failChecks:checks.filter(r=>r?.status==='FAIL').length,
  unvisited:pages.filter(r=>r?.status==='NOT_VISITED').length,
  quoteOk:quotes.filter(q=>q.level==='ok').length,
  quoteWarn:quotes.filter(q=>q.level==='warn').length,
  quoteBad:quotes.filter(q=>q.level==='bad').length,
  quoteTotal:quotes.length
 };
 const datasetBad=datasets.some(d=>d.level==='bad'),groupBad=groups.some(g=>g.level==='bad');
 const observed=quotes.some(q=>q.level!=='none')||datasets.some(d=>d.level!=='none')||groups.some(g=>g.level!=='none');
 const level=!auth?'none':counts.activeIssues||counts.failChecks||counts.quoteBad?'bad':counts.quoteWarn||datasetBad||groupBad?'warn':observed?'ok':'none';
 const text={ok:'정상 · 화면 숫자 사용 가능',warn:'주의 · 지연·실패 항목 확인',bad:'오류 · 아래 빨간 항목 확인',none:auth?'관측 전 · 메뉴를 열면 판정':'로그인 후 판정'}[level];
 return {authenticated:auth,verdict:{level,text},session:SESSION_TEXT[session?.state]||'세션 미확인',version:typeof report?.version==='string'?report.version:null,
  generatedAt:n(report?.generatedAt)??now,counts,quotes,datasets,groups,lanes,routes,recent,unvisitedPages,sources:sourceRows(sources),dispatch:dispatchLine(dispatch)};
}

const CSS='.sb-board{display:flex;flex-direction:column;gap:8px;margin:4px 0 10px}'+
'.sb-strip{display:flex;flex-wrap:wrap;gap:6px;align-items:center;padding:6px 8px;border:1px solid #344158;border-radius:8px;background:#121b2c}'+
'.sb-verdict{font-weight:700;font-size:14px;padding:3px 10px;border-radius:999px}'+
'.sb-chip{font-size:12px;color:#c9d6e8;padding:2px 8px;border-radius:999px;background:#1b2740;white-space:nowrap}.sb-chip b{color:#fff;margin-left:3px}'+
'.sb-grid{columns:2 420px;column-gap:8px}.sb-grid>.sb-panel{break-inside:avoid;display:block;width:100%;box-sizing:border-box;margin:0 0 8px}'+'.sb-issue{display:grid;grid-template-columns:auto minmax(0,1fr);gap:6px;font-size:12px;align-items:baseline}.sb-issue>span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.sb-links{display:flex;flex-wrap:wrap;gap:4px;margin-top:4px}.sb-links a{font-size:12px;padding:1px 7px;border-radius:999px;background:#1b2740;color:#cfe3ff;text-decoration:none}'+
'.sb-rows p{margin:2px 0 0}'+
'.sb-panel{min-width:0;padding:8px;border:1px solid #344158;border-radius:8px;background:#121b2c}'+
'.sb-panel h4{margin:0 0 6px;font-size:13px;display:flex;justify-content:space-between;gap:6px}.sb-panel h4 small{font-weight:400;color:#8fa3bf;font-size:11px}'+
'.sb-tiles{display:grid;grid-template-columns:repeat(auto-fill,minmax(86px,1fr));gap:4px}'+
'.sb-tile{min-width:0;padding:4px 6px;border-radius:6px;background:#1b2740;border-left:3px solid #56647a;font-size:11px;line-height:1.3}'+
'.sb-tile b{display:block;font-size:12px;color:#fff;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.sb-tile span{color:#9fb1c9;display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'+
'.sb-ok{border-color:#2fbf71}.sb-warn{border-color:#e0a63a}.sb-bad{border-color:#ef5350}.sb-none{border-color:#56647a}'+
'.sb-verdict.sb-ok{background:#16462e;color:#9ff0c2}.sb-verdict.sb-warn{background:#4d3a12;color:#ffd98a}.sb-verdict.sb-bad{background:#4f1a1a;color:#ffb0ae}.sb-verdict.sb-none{background:#26324a;color:#c9d6e8}'+
'.sb-dot{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:5px;background:#56647a}.sb-dot.sb-ok{background:#2fbf71}.sb-dot.sb-warn{background:#e0a63a}.sb-dot.sb-bad{background:#ef5350}'+
'.sb-rows{display:flex;flex-direction:column;gap:4px;font-size:12px}'+
'.sb-row{display:grid;grid-template-columns:minmax(0,1.3fr) minmax(56px,1fr) auto;gap:6px;align-items:center}.sb-row>span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'+
'.sb-bar{height:8px;border-radius:4px;background:#1b2740;overflow:hidden}.sb-bar i{display:block;height:100%;background:#4f8ff7}.sb-bar i.sb-q{background:#8a6df0}'+
'.sb-muted{color:#8fa3bf;font-size:11px}'+
'.sb-groups{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:4px}'+
'.sb-src{width:100%;border-collapse:collapse;font-size:12px}.sb-src th,.sb-src td{padding:3px 4px;text-align:left;border-top:1px solid #243049;white-space:nowrap}.sb-src th{color:#8fa3bf;font-weight:400;font-size:11px}.sb-src td.sb-k{color:#fff;font-weight:600}.sb-src td.sb-n{text-align:right;font-variant-numeric:tabular-nums}.sb-src select{font-size:11px;background:#1b2740;color:#cfe3ff;border:1px solid #344158;border-radius:4px;padding:1px 2px;max-width:92px}.sb-srcwrap{overflow-x:auto}'+
'@media(max-width:600px){.sb-src .sb-wide{display:none}.sb-groups{grid-template-columns:repeat(2,minmax(0,1fr))}.sb-tiles{grid-template-columns:repeat(auto-fill,minmax(78px,1fr))}.sb-verdict{font-size:13px}}';

function el(doc,tag,cls,text){const e=doc.createElement(tag);if(cls)e.className=cls;if(text!==undefined&&text!==null)e.textContent=String(text);return e}
function ms(v){return v===null?'미측정':v<1000?v+'ms':(v/1000).toFixed(1)+'초'}

function render(host,m,actions){
 if(!host||!m)return;
 const doc=host.ownerDocument||root.document;if(!doc)return;
 host.replaceChildren();host.className='sb-board';host.setAttribute('aria-label','시스템 상태판');
 if(!doc.getElementById('sbBoardStyle')){const st=el(doc,'style');st.id='sbBoardStyle';st.textContent=CSS;(doc.head||host).append(st)}
 const c=m.counts,strip=el(doc,'div','sb-strip');
 const verdict=el(doc,'span','sb-verdict sb-'+m.verdict.level,m.verdict.text);verdict.setAttribute('role','status');strip.append(verdict);
 const chip=(label,value)=>{const s=el(doc,'span','sb-chip',label);s.append(el(doc,'b',null,value));strip.append(s)};
 chip('세션',m.session);
 chip('시세 정상',c.quoteOk+'/'+c.quoteTotal);
 if(c.quoteWarn)chip('지연',c.quoteWarn);
 if(c.quoteBad)chip('실패',c.quoteBad);
 chip('수집 오류',c.activeIssues);
 chip('검사 오류',c.failChecks);
 chip('미점검 메뉴',c.unvisited);
 chip('기준',new Date(m.generatedAt).toLocaleTimeString('ko-KR',{timeZone:'Asia/Seoul',hour12:false}));
 host.append(strip);

 const grid=el(doc,'div','sb-grid');
 const panel=(title,note,wide)=>{const p=el(doc,'section','sb-panel'),h=el(doc,'h4',null,title);if(note)h.append(el(doc,'small',null,note));p.append(h);(wide?host:grid).append(p);return p};

 const qp=panel('원천별 시세 신호등','수신 후 경과 · 출처',true);
 if(!m.quotes.length)qp.append(el(doc,'p','sb-muted',m.authenticated?'아직 메모리에 수신한 시세가 없습니다. 홈이나 글로벌 시장을 열면 채워집니다.':'로그인하면 표시됩니다.'));
 else{const tiles=el(doc,'div','sb-tiles');for(const q of m.quotes){const t=el(doc,'div','sb-tile sb-'+q.level);t.title=q.label+' · '+q.text+(q.source?' · '+q.source:'');t.append(el(doc,'b',null,q.label),el(doc,'span',null,q.text+(q.ageMs!==null&&q.level!=='none'?' · '+age(q.ageMs):'')),el(doc,'span',null,q.source||'출처 미확인'));tiles.append(t)}qp.append(tiles)}

 const dp=panel('공유 데이터 캐시','재사용률 · 남은 유효시간');
 if(!m.datasets.length)dp.append(el(doc,'p','sb-muted','공유 데이터 계층이 아직 준비되지 않았습니다.'));
 else{const rows=el(doc,'div','sb-rows');for(const d of m.datasets){const r=el(doc,'div','sb-row'),name=el(doc,'span');name.append(el(doc,'i','sb-dot sb-'+d.level),doc.createTextNode(d.label));
  const bar=el(doc,'div','sb-bar'),fill=el(doc,'i');fill.style.width=Math.round((d.hitRate??0)*100)+'%';bar.append(fill);bar.title='요청 '+d.requests+' · 재사용 '+d.reused+' · 실패 '+d.failed;
  r.append(name,bar,el(doc,'span','sb-muted',(d.hitRate===null?'-':Math.round(d.hitRate*100)+'%')+' · '+(d.remainingMs!==null?age(d.remainingMs)+' 남음':d.text)));rows.append(r)}
  const total=m.datasets.reduce((a,d)=>a+d.requests,0),reused=m.datasets.reduce((a,d)=>a+d.reused,0),failed=m.datasets.reduce((a,d)=>a+d.failed,0);
  rows.append(el(doc,'p','sb-muted','이 탭 합계 · 실제 조회 '+total+'건 · 재사용 '+reused+'건 · 실패 '+failed+'건'));dp.append(rows)}

 const gp=panel('기능군 상태','오류 / 회복');
 const groups=el(doc,'div','sb-groups');for(const g of m.groups){const t=el(doc,'div','sb-tile sb-'+g.level);t.append(el(doc,'b',null,g.label),el(doc,'span',null,g.text+(g.issues||g.recovered?' · '+g.issues+'/'+g.recovered:'')));groups.append(t)}
 gp.append(m.groups.length?groups:el(doc,'p','sb-muted','기능군 관측 없음'));

 const sp=panel('속도','최대 대기 / 응답 · 메뉴 전환 중앙값');
 const rows=el(doc,'div','sb-rows'),laneMax=Math.max(1,...m.lanes.map(l=>(l.maxQueueMs??0)+(l.maxPhysicalMs??0)));
 for(const l of m.lanes){const r=el(doc,'div','sb-row'),bar=el(doc,'div','sb-bar');bar.style.display='flex';
  const q=el(doc,'i','sb-q'),p=el(doc,'i');q.style.width=((l.maxQueueMs??0)/laneMax*100).toFixed(1)+'%';p.style.width=((l.maxPhysicalMs??0)/laneMax*100).toFixed(1)+'%';bar.append(q,p);
  r.append(el(doc,'span',null,l.label+' '+l.count+'건'+(l.errors?' · 오류 '+l.errors:'')),bar,el(doc,'span','sb-muted',ms(l.maxQueueMs)+' / '+ms(l.maxPhysicalMs)));rows.append(r)}
 const routeMax=Math.max(1,...m.routes.map(r=>r.medianMs??0));
 for(const rt of m.routes){const r=el(doc,'div','sb-row'),bar=el(doc,'div','sb-bar'),f=el(doc,'i');f.style.width=((rt.medianMs??0)/routeMax*100).toFixed(1)+'%';bar.append(f);
  r.append(el(doc,'span',null,rt.label+' 전환'),bar,el(doc,'span','sb-muted',ms(rt.medianMs)+' · '+rt.count+'회'));rows.append(r)}
 if(!m.lanes.length&&!m.routes.length)rows.append(el(doc,'p','sb-muted','아직 측정값이 없습니다.'));
 else rows.append(el(doc,'p','sb-muted','보라 = 브라우저 대기, 파랑 = 응답 소요. 이 탭에서 관측한 값만 표시합니다.'));
 sp.append(rows);

 const ip=panel('최근 문제 · 확인할 메뉴','이 탭 · 최근 5건');
 if(!m.recent.length)ip.append(el(doc,'p','sb-muted',m.authenticated?'최근 수집 오류 없음 · 미점검 메뉴는 정상 판정이 아닙니다.':'로그인하면 표시됩니다.'));
 for(const r of m.recent){const row=el(doc,'div','sb-issue');row.append(el(doc,'span','sb-muted',r.at?new Date(r.at).toLocaleTimeString('ko-KR',{timeZone:'Asia/Seoul',hour12:false,hour:'2-digit',minute:'2-digit'}):'--:--'),el(doc,'span',null,r.page+' · '+r.code+' · '+r.layer+(r.http?' '+r.http:'')));ip.append(row)}
 if(m.unvisitedPages.length){ip.append(el(doc,'p','sb-muted','아직 열지 않은 메뉴 · 열면 판정에 포함됩니다'));const links=el(doc,'div','sb-links');for(const u of m.unvisitedPages){const a=el(doc,'a',null,u.label);a.href='#/'+u.page;links.append(a)}ip.append(links)}
 host.append(grid);
 if(m.sources?.length){
  const sp2=panel('조회처 상태','성공률·응답속도로 자동 선택 · 이 브라우저 기준',true),wrap=el(doc,'div','sb-srcwrap'),t=el(doc,'table','sb-src'),hr=el(doc,'tr');
  for(const [h,wide] of [['데이터',0],['조회처',0],['상태',0],['성공률',0],['중앙값',0],['P90',1],['점수',1],['표본',1],['최근 실패',1],['설정',0]]){const th=el(doc,'th',wide?'sb-wide':null,h);hr.append(th)}
  const head=el(doc,'thead');head.append(hr);t.append(head);const body=el(doc,'tbody');
  for(const k of m.sources){k.providers.forEach((p,i)=>{const tr=el(doc,'tr');
   if(i===0){const td=el(doc,'td','sb-k',k.label);td.rowSpan=k.providers.length;tr.append(td)}
   const name=el(doc,'td');name.append(el(doc,'i','sb-dot sb-'+p.level),doc.createTextNode(p.name+(k.pin===p.provider?' (고정)':k.off.includes(p.provider)?' (제외)':'')));
   tr.append(name,el(doc,'td',null,p.samples?p.state+(p.restLeftMs?' '+age(p.restLeftMs):''):'측정 전'),el(doc,'td','sb-n',p.successRate===null?'-':Math.round(p.successRate*100)+'%'),
    el(doc,'td','sb-n',ms(p.medianMs)),el(doc,'td','sb-n sb-wide',ms(p.p90Ms)),el(doc,'td','sb-n sb-wide',p.score===null?'-':p.score),el(doc,'td','sb-n sb-wide',p.samples),el(doc,'td','sb-wide',p.lastReason||'-'));
   if(i===0){const td=el(doc,'td');td.rowSpan=k.providers.length;
    if(typeof actions?.setPref==='function'){const sel=el(doc,'select');sel.setAttribute('aria-label',k.label+' 조회처 설정');
     const opts=[['auto','자동'],...k.providers.map(x=>['pin:'+x.provider,x.name+' 고정']),...k.providers.map(x=>['off:'+x.provider,x.name+' 제외'])];
     for(const [v,l] of opts){const o=el(doc,'option',null,l);o.value=v;sel.append(o)}
     sel.value=k.pin?'pin:'+k.pin:k.off.length===1?'off:'+k.off[0]:'auto';
     sel.addEventListener('change',()=>{const [mode,id]=sel.value.split(':');try{actions.setPref(k.kind,mode==='pin'?{pin:id,off:[]}:mode==='off'?{pin:null,off:[id]}:{pin:null,off:[]})}catch{}});td.append(sel)}
    else td.textContent='자동';tr.append(td)}
   body.append(tr)})}
  t.append(body);wrap.append(t);sp2.append(wrap,el(doc,'p','sb-muted','연속 3회 실패한 조회처는 5분 쉬고 다른 조회처를 먼저 씁니다. 표본 10회 이상 모이면 점수(성공률 60·속도 25·신선도 15)로 순서를 정하고, 점수 차가 5점 미만이면 바꾸지 않습니다. 네이버 묶음이 평소의 2배 넘게 늦으면 남은 종목을 NH·다음에 나눠 넘기고 먼저 온 값을 씁니다.'));
  if(m.dispatch)sp2.append(el(doc,'p','sb-muted',m.dispatch));
 }
}

const api=Object.freeze({model,render,age,QUOTE_LABELS});
if(typeof module==='object'&&module.exports)module.exports=api;else root.MYInvestSystemBoardV1=api;
})(typeof globalThis!=='undefined'?globalThis:this);
