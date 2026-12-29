(function(root){
'use strict';
// Browser-compatible review candidate; injected transport and Web Crypto only.
// Host must negotiate v2 capability and supply an authenticated, no-store route.
const day=s=>typeof s==='string'&&/^20\d{2}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
const rid=s=>typeof s==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(s);
const utc=s=>typeof s==='string'&&/^20\d{2}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,6})?Z$/.test(s)&&day(s.slice(0,10))&&Number.isFinite(Date.parse(s));
const kst=s=>new Date(Date.parse(s)+32400000).toISOString().slice(0,10);
const err=c=>Object.assign(Error(c),{code:c});
const fields=['id','date','kind','generatedAt','status','savedAt','utf8Bytes','sha256','partCount'];
function meta(r,now){if(!r||!day(r.date)||r.status!=='VERIFIED'||!utc(r.savedAt)||kst(r.savedAt)!==r.date||Date.parse(r.savedAt)>now+300000||!Number.isInteger(r.utf8Bytes)||r.utf8Bytes<1||r.utf8Bytes>280000||!Number.isInteger(r.partCount)||r.partCount<1||r.partCount>12||typeof r.sha256!=='string'||!/^[a-f0-9]{64}$/.test(r.sha256))throw err('INVALID_RESPONSE');if(r.kind==='regular'?r.id!==`regular:${r.date}`||r.generatedAt!==null:!['intraday','pre_us'].includes(r.kind)||!rid(r.id)||!utc(r.generatedAt)||kst(r.generatedAt)!==r.date||Date.parse(r.generatedAt)>Date.parse(r.savedAt))throw err('INVALID_RESPONSE');return Object.fromEntries(fields.map(k=>[k,r[k]]));}
function validate(v,mode,id,now){if(!v||v.success!==true||v.schemaVersion!==2||v.private!==true||v.cacheable!==false||!Array.isArray(v.records)||v.records.length>90)throw err('INVALID_RESPONSE');const records=v.records.map(r=>meta(r,now));if(new Set(records.map(r=>r.id)).size!==records.length||v.latestId!==(records[0]?.id??null))throw err('INVALID_RESPONSE');const sorted=[...records].sort((a,b)=>b.date.localeCompare(a.date)||Date.parse(b.generatedAt||b.date+'T07:00:00+09:00')-Date.parse(a.generatedAt||a.date+'T07:00:00+09:00')||a.id.localeCompare(b.id));if(JSON.stringify(records)!==JSON.stringify(sorted))throw err('INVALID_RESPONSE');let report=null;if(mode==='list'){if(v.report!==null)throw err('INVALID_RESPONSE');}else if(v.report){const r=v.report,m=meta(r,now),expected=records.find(x=>x.id===(mode==='latest'?v.latestId:id));if(!expected||JSON.stringify(m)!==JSON.stringify(expected)||typeof r.content!=='string'||r.content.length<1||r.content.length>280000||r.format!=='verbatim-text'||r.origin!=='scheduled-task-archive-unverified')throw err('INVALID_RESPONSE');report={...m,content:r.content,format:r.format,origin:r.origin};}else if(mode==='id'||records.length)throw err('INVALID_RESPONSE');return {records,latestId:v.latestId,report};}
// 한 번 대조한 원문은 로그인(같은 세션 범위)이 이어지는 동안 메모리에만 둔다. 기기에 저장하지 않고, 로그아웃·세션 종료·계정이나
// 연결 변경 때 모두 버린다. 서버에 다시 묻는 때는 마지막 확인에서 30분이 지났거나 아침 7시(KST)를 넘겼을 때뿐이다(due).
const RECHECK_MS=1800000,RETRY_MS=600000,ASK_GAP_MS=60000,KEEP_BODIES=12;
const period=t=>new Date(t+7200000).toISOString().slice(0,10); // KST 07:00 publication boundary
// 다시 물을 때인가. 실패한 뒤 10분, 답을 못 받고 메뉴를 떠난 뒤 1분은 쉰다(메뉴를 열 때마다 되풀이해 묻지 않게).
const recheckDue=({at,failedAt,askedAt},t)=>{const recent=(x,ms)=>Number.isFinite(x)&&t>=x&&t-x<ms;return !current(at,t)&&!recent(failedAt,RETRY_MS)&&!recent(askedAt,ASK_GAP_MS)};
const current=(at,t)=>Number.isFinite(at)&&t>=at&&t-at<RECHECK_MS&&period(t)===period(at);
function createSessionCache({now=Date.now}={}){
 if(typeof now!=='function')throw err('INVALID_CACHE_POLICY');
 let bound=null,index=null,side=null,epoch=0,askedAt=null,failed=null;const bodies=new Map();
 const clone=x=>JSON.parse(JSON.stringify(x));
 function clear(){epoch++;bound=null;index=null;side=null;askedAt=null;failed=null;bodies.clear();}
 function bind(s){if(typeof s!=='string'||!s){clear();return false;}if(bound!==s){clear();bound=s;}return true;}
 // 목록의 기록(글 길이·SHA-256·저장 시각)과 똑같은 원문만 쓴다. 기기 시계가 뒤로 갔으면 모두 버린다.
 const same=(r,m)=>!!r&&!!m&&fields.every(k=>r[k]===m[k]);
 function get(s,id){
  if(!bind(s)||!index)return null;
  const t=now();if(!Number.isFinite(t)||t<index.at||[...bodies.values()].some(b=>t<b.at)){clear();bound=s;return null;}
  const want=id===undefined?index.latestId:id,base={records:index.records,latestId:index.latestId,checkedAt:index.at,failed:failed&&failed.at>=index.at&&t-failed.at<RETRY_MS?failed.code:null};
  if(want===null)return clone({...base,report:null,lastVerifiedAt:null});
  const body=bodies.get(want);if(!body||!same(body.report,index.records.find(r=>r.id===want)))return null;
  return clone({...base,report:body.report,lastVerifiedAt:body.at});
 }
 const due=s=>bind(s)&&!!index&&recheckDue({at:index.at,failedAt:failed?.at,askedAt},now());
 function begin(s){if(!bind(s))return null;askedAt=now();return ++epoch;}
 function commit(s,ticket,v){
  if(bound!==s||ticket!==epoch)return false;const t=now();if(!Number.isFinite(t))return false;
  index={at:t,records:clone(v.records),latestId:v.latestId};failed=null;askedAt=null;
  if(v.report){bodies.delete(v.report.id);bodies.set(v.report.id,{at:t,report:clone(v.report)});}
  for(const [id,b] of bodies)if(!same(b.report,index.records.find(r=>r.id===id)))bodies.delete(id);
  while(bodies.size>KEEP_BODIES)bodies.delete(bodies.keys().next().value);
  return true;
 }
 // 잠깐의 혼잡·끊김이면 보관본을 두고 실패한 때만 적는다. 그 밖의 답(권한 거절·원문 바뀜·대조 실패)은 reject로 모두 버린다.
 function defer(s,ticket,code){if(bound===s&&ticket===epoch){failed={at:now(),code};askedAt=null;}}
 function reject(s,ticket){if(bound===s&&ticket===epoch)clear();}
 // 같은 세션 범위에 묶인 빈 자리 하나(AI 뉴스가 쓴다). 범위가 바뀌거나 지워지면 새것이 된다.
 function aside(s){return bind(s)?(side??={}):null;}
 return Object.freeze({get,due,begin,commit,defer,reject,aside,clear});
}
const transient=new Set(['READ_TIMEOUT','READ_QUEUE_FULL','READ_COOLDOWN','RELAY_BUSY','RELAY_RATE_LIMIT','RELAY_UPSTREAM_NETWORK','PRIVATE_BRIEFING_TIMEOUT']);
function createController({scope,request,crypto,TextEncoder,now=Date.now,deadlineMs=25000,cache=null,
 sessionLeftMs=()=>Infinity,setTimer=setTimeout,clearTimer=clearTimeout,onChange=()=>{},onStale=()=>{}}){
 if(typeof scope!=='function'||typeof request!=='function'||!crypto?.subtle||!TextEncoder||!Number.isFinite(deadlineMs)||deadlineMs<=0||deadlineMs>25000)throw err('PORTS_REQUIRED');
 const empty=(error=null)=>({records:[],latestId:null,report:null,loading:false,checking:false,error,lastVerifiedAt:null,checkedAt:null});
 const clone=x=>JSON.parse(JSON.stringify(x));
 let generation=0,active=null,running=null,bound=null,closed=false,state=empty(),displayTimer=null;
 const displayable=(s,t)=>!!s.report&&Number.isFinite(s.lastVerifiedAt)&&t>=s.lastVerifiedAt&&sessionLeftMs()>0;
 function view(t=now()){
  const until=t+sessionLeftMs(),displayUntil=state.report&&Number.isFinite(until)?until:null; // 표시 끝은 로그인이 끝나는 때뿐이다
  const displayed=displayable(state,t),fresh=displayed&&!state.loading&&!state.error&&current(state.checkedAt,t);
  return clone({...state,report:displayed?state.report:null,displayed,fresh,displayUntil:displayed?displayUntil:null,latest:fresh&&state.report.id===state.latestId});
 }
 function stopDisplayTimer(){if(displayTimer!==null){clearTimer(displayTimer);displayTimer=null;}}
 function armDisplay(){
  stopDisplayTimer();if(!state.report)return;
  const t=now(),freshUntil=state.checkedAt+RECHECK_MS;
  // 뒤에서 확인하다 잠깐 실패했으면 쉬는 시간이 지난 뒤 다시 확인하도록 건다(화면을 켜 둔 채 멈추지 않게).
  const delay=Math.min(freshUntil>t?freshUntil-t:state.error&&!state.checking&&!state.loading?RETRY_MS:Infinity,sessionLeftMs());
  if(Number.isFinite(delay)){displayTimer=setTimer(()=>{observeTime();onStale();},Math.min(2147483647,Math.max(1,delay)));displayTimer?.unref?.();}
 }
 function publish(next){state=next;armDisplay();onChange(view());}
 function clear(code=null,preserveCache=false){generation++;active?.abort();active=null;running=null;bound=null;if(!preserveCache)cache?.clear();publish(empty(code));}
 function checkScope(){const s=scope();if(!s||typeof s!=='string'||sessionLeftMs()<=0||(bound!==null&&s!==bound)){clear('SESSION_CHANGED');return null;}return s;}
 function observeTime(){
  if(closed||!state.report)return;
  if(!checkScope())return;
  if(!displayable(state,now()))publish({...state,report:null,error:state.error||(!state.loading?'CLOCK_CHANGED':null)});
  else{armDisplay();onChange(view());}
 }
 // 화면을 켜 둔 채 30분(또는 아침 7시)이 지났으면 보이는 것은 그대로 두고 뒤에서 한 번 확인한다. 권한이 없어졌으면 그때 원문을 치운다.
 function recheck(){
  if(closed||active||!state.report||bound===null||!checkScope()||!cache?.due(bound)||!cache.get(bound,state.report.id))return null;
  return refresh(state.report.id,{reuse:true});
 }
 async function verify(r){
  const bytes=new TextEncoder().encode(r.content),hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
  if(bytes.length!==r.utf8Bytes||hash!==r.sha256)throw err('INTEGRITY_FAILED');
 }
 // 화면은 그대로 두고 한 건의 글만 읽는다(같은 검증·같은 세션 확인, 저장하지 않음). 그런 원문이 없으면 null.
 async function peek(id,{signal=new AbortController().signal}={}){
  if(closed)throw err('CLOSED');
  const s=scope();if(!s||typeof s!=='string'||sessionLeftMs()<=0||(bound!==null&&s!==bound))throw err('SESSION_CHANGED');
  if(state.report?.id===id&&displayable(state,now()))return state.report.content;
  let data;try{data=await request({schemaVersion:2,mode:'id',id},{signal});}catch(e){if(['PRIVATE_BRIEFING_NOT_FOUND','NOT_FOUND'].includes(e?.code))return null;throw e;}
  if(closed||scope()!==s||sessionLeftMs()<=0||signal.aborted)throw err('SESSION_CHANGED');
  const {report}=validate(data,'id',id,now());await verify(report);
  if(closed||scope()!==s)throw err('SESSION_CHANGED');return report.content;
 }
 async function refresh(id,{reuse=false}={}){
  if(closed)return {ok:false,code:'CLOSED'};
  const s=checkScope();if(!s)return {ok:false,code:'SESSION_CHANGED'};bound=s;
  if(state.report&&!displayable(state,now()))observeTime();
  const mode=id===undefined?'latest':'id';let quiet=false;
  if(reuse){
   if(active&&running?.id===id)return running.work; // 같은 것을 이미 묻는 중이면 끊고 다시 묻지 않는다
   const saved=cache?.get(s,id);
   if(saved&&scope()===s&&(!saved.report||displayable(saved,now()))){
    const {failed,...kept}=saved;generation++;active?.abort();active=null;running=null;
    publish({...kept,loading:false,checking:false,error:failed});
    if(!cache.due(s))return {ok:true,reused:true};
    quiet=true; // 보이는 것은 그대로 두고 뒤에서 한 번 확인한다
   }
  }
  if(mode==='id'&&!state.records.some(r=>r.id===id))return {ok:false,code:'NOT_FOUND'};
  active?.abort();
  const controller=new AbortController();active=controller;
  const ticket=++generation,cacheTicket=cache?.begin(s);
  const previous=quiet||mode==='latest'&&state.report?.id===state.latestId&&displayable(state,now())?state:null;
  publish({...state,report:previous?.report??null,loading:!quiet,checking:quiet,error:null});
  const valid=()=>!closed&&ticket===generation&&scope()===s&&sessionLeftMs()>0&&!controller.signal.aborted;
  let timer,abortListener;
  const execute=async()=>{
   try{
    const cancelled=new Promise((_,reject)=>{abortListener=()=>reject(err('READ_CANCELLED'));controller.signal.addEventListener('abort',abortListener,{once:true});});
    const timeout=new Promise((_,reject)=>{timer=setTimer(()=>{reject(err('READ_TIMEOUT'));controller.abort();},deadlineMs);});
    const work=async()=>{
     const data=await request({schemaVersion:2,mode,...(id===undefined?{}:{id})},{signal:controller.signal});
     if(!valid())throw err('SESSION_CHANGED');
     const next=validate(data,mode,id,now());
     if(next.report)await verify(next.report);
     return next;
    };
    const next=await Promise.race([work(),timeout,cancelled]);if(!valid())throw err('SESSION_CHANGED');
    const at=now(),verified={...next,lastVerifiedAt:next.report?at:null,checkedAt:at};
    cache?.commit(s,cacheTicket,verified);publish({...verified,loading:false,checking:false,error:null});return quiet?{ok:true,reused:true,checked:true}:{ok:true};
   }catch(e){
    const code=e?.code||'READ_FAILED';
    if(ticket===generation){
     if(transient.has(code))cache?.defer(s,cacheTicket,code);else cache?.reject(s,cacheTicket);
     if(scope()!==s||sessionLeftMs()<=0)clear('SESSION_CHANGED');
     else if(previous&&(!previous.report||displayable(previous,now()))&&state.report===previous.report&&transient.has(code)){
      publish({...previous,loading:false,checking:false,error:code});return {ok:false,code,retained:true};
     }else publish(empty(code));
    }
    return {ok:false,code};
   }finally{clearTimer(timer);controller.signal.removeEventListener('abort',abortListener);if(active===controller){active=null;running=null;}}
  };
  const work=execute();if(active===controller)running={id,work};return work;
 }
 return {refresh,peek,recheck,refreshIfNeeded:id=>refresh(id,{reuse:true}),observeTime,snapshot:()=>{
  if(bound!==null&&!checkScope())return view();
  if(state.report&&!displayable(state,now()))observeTime();
  return view();
 },invalidate:()=>clear('SESSION_CHANGED'),destroy:()=>{const keep=bound!==null&&scope()===bound;closed=true;clear(null,keep);}};
}
// Date rows, each followed by the briefings' writing times; a time opens that briefing.
const timeKst=t=>new Date(t).toLocaleTimeString('ko-KR',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit',hour12:false});
function slot(r){return r.kind==='regular'?{at:r.savedAt,time:timeKst(r.savedAt),label:'정기',hint:'정기 브리핑 · 저장 시각 기준 (생성 시각 기록 없음)'}:
 {at:r.generatedAt,time:timeKst(r.generatedAt),label:r.kind==='intraday'?'장중':'미국장 전',hint:(r.kind==='intraday'?'장중':'미국장 전')+' 브리핑 · 작성 시각'};}
function groupByDate(records){const days=[];for(const r of records){let g=days.at(-1);if(!g||g.date!==r.date){g={date:r.date,items:[]};days.push(g);}g.items.push(r);}
 for(const g of days)g.items.sort((a,b)=>Date.parse(slot(a).at)-Date.parse(slot(b).at)||a.id.localeCompare(b.id));return days;}
function mount(host,ports,{renderOriginal,css,addon}={}){
 if(!host?.ownerDocument||typeof renderOriginal!=='function')throw err('PORTS_REQUIRED');
 const d=host.ownerDocument,node=(tag,t)=>{const n=d.createElement(tag);if(t!==undefined)n.textContent=t;return n};
 const panel=node('section'),title=node('h3','AI 뉴스·투자전략 원문'),button=node('button','최신 저장 원문 새로고침'),
  list=node('div'),status=node('p'),meta=node('p'),body=node('article');
 const fmt=t=>new Date(t).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})+' KST';
 const checked=s=>'마지막 확인 '+(Number.isFinite(s.checkedAt)?new Date(s.checkedAt).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}):'없음');
 let rendered=null,listKey=null,busy=false,days=[],openDate=null,state=null,aiView=null,aiItems=[],openAi=null,extra=null;const buttons=new Map();
 panel.className='mipr1';status.className='mipr1-status';meta.className='mipr1-meta';body.className='mipr1-reader';
 if(typeof css==='string'&&d.head&&!d.getElementById?.('mipr-reader-css')){const st=d.createElement('style');st.id='mipr-reader-css';st.textContent=css;d.head.append(st);}
 // Compact picker: a date button and a time button, each opening a popup list.
 const dateBtn=node('button'),timeBtn=node('button'),datePop=node('div'),timePop=node('div'),bar=node('div');
 button.type='button';dateBtn.type='button';timeBtn.type='button';status.setAttribute('role','status');
 // Small screens: refresh, date and time share one line; long metadata folds to one line.
 title.setAttribute('style','margin:0 0 6px;font-size:1.05em');button.textContent='↻ 최신';button.setAttribute('aria-label','최신 저장 원문 새로고침');button.setAttribute('title','최신 저장 원문 새로고침');
 const chip='min-height:34px;padding:4px 10px;border-radius:7px;white-space:nowrap';button.setAttribute('style',chip+';flex:none');dateBtn.setAttribute('style',chip);timeBtn.setAttribute('style',chip);
 list.setAttribute('style','display:block;flex:0 1 auto;min-width:0');status.setAttribute('style','margin:6px 0;font-size:13px');
 let metaOpen=false;const metaStyle=()=>meta.setAttribute('style','cursor:pointer;margin:2px 0 8px;'+(metaOpen?'':'white-space:nowrap;overflow:hidden;text-overflow:ellipsis'));metaStyle();
 meta.setAttribute('title','눌러서 저장·대조 정보 펼치기/접기');meta.addEventListener('click',()=>{metaOpen=!metaOpen;metaStyle();});
 list.setAttribute('aria-label','브리핑 날짜·작성 시각 선택');
 bar.setAttribute('style','display:inline-flex;flex-wrap:wrap;gap:6px;align-items:center');
 const pop='position:absolute;z-index:20;top:100%;left:0;margin-top:4px;min-width:min(200px,calc(100vw - 32px));max-width:calc(100vw - 32px);max-height:min(320px,60vh);overflow-y:auto;flex-direction:column;gap:4px;padding:8px;border:1px solid #476680;border-radius:8px;background:#0f1a2a;box-shadow:0 8px 24px #0008';
 function closePops(){datePop.hidden=true;timePop.hidden=true;dateBtn.setAttribute('aria-expanded','false');timeBtn.setAttribute('aria-expanded','false');}
 function openPop(btn,popup){popup.hidden=false;btn.setAttribute('aria-expanded','true');}
 for(const [btn,popup,label] of [[dateBtn,datePop,'저장된 날짜'],[timeBtn,timePop,'이 날짜의 브리핑 작성 시각']]){
  btn.setAttribute('aria-haspopup','listbox');popup.setAttribute('role','listbox');popup.setAttribute('aria-label',label);popup.setAttribute('style',pop+(popup===timePop?';left:auto;right:0':''));
  btn.addEventListener('click',()=>{if(busy)return;const willOpen=popup.hidden;closePops();if(willOpen)openPop(btn,popup);});
 }
 closePops();
 const onKey=e=>{if(e?.key==='Escape')closePops();};d.addEventListener?.('keydown',onKey);
 const wrapDate=node('span'),wrapTime=node('span');for(const w of [wrapDate,wrapTime])w.setAttribute('style','position:relative;display:inline-block');
 wrapDate.append(dateBtn,datePop);wrapTime.append(timeBtn,timePop);bar.append(wrapDate,wrapTime);list.append(bar);
 // 다른 곳을 누르면 열린 날짜·시간 목록을 닫는다.
 const unwatch=root.MYInvestOutsideCloseV1?.watch({inside:[wrapDate,wrapTime],isOpen:()=>!datePop.hidden||!timePop.hidden,close:closePops});
 // 최신·날짜·시간·AI 생성은 한 줄(위쪽 맞춤). 안내(AI 생성 결과·오류)는 그 아래 전체 폭 줄이라 문구가 길어도 버튼이 밀리지 않는다.
 const row=node('div'),under=node('div');row.setAttribute('style','display:flex;gap:6px;align-items:flex-start');row.append(button,list);
 panel.append(title,row,under,status,meta,body);host.replaceChildren(panel);
 const option=(text,on,pick,hint,ai=false)=>{const o=node('button',text);o.type='button';o.setAttribute('role','option');o.setAttribute('aria-selected',on?'true':'false');if(hint)o.setAttribute('title',hint);
  o.setAttribute('style','display:block;width:100%;text-align:left;padding:6px 10px;border-radius:6px;border:1px solid '+(on?'#7fb3e6':'transparent')+';background:'+(on?'#24476b':'transparent')+';color:#eaf3fc;cursor:pointer');
  o.addEventListener('click',()=>{if(!busy){if(!ai){extra?.cancelOpen?.();leaveAi();}pick();}});return o;};
 // 날짜 목록: 저장된 브리핑 날짜에 만든 AI 뉴스(90일 보관)의 날짜를 더한다. 시간 목록은 둘을 시각 순으로 섞는다.
 const aiDay=t=>kst(new Date(t).toISOString());
 const shownDate=()=>openDate||(aiView?.at?aiDay(aiView.at):null)||state?.report?.date||days[0]?.date||aiItems[0]?.date||null;
 function allDays(){
  const map=new Map(days.map(g=>[g.date,{date:g.date,items:g.items,ai:[]}]));
  for(const x of aiItems){if(!map.has(x.date))map.set(x.date,{date:x.date,items:[],ai:[]});map.get(x.date).ai.push(x);}
  return [...map.values()].sort((a,b)=>b.date.localeCompare(a.date));
 }
 function setAiItems(items,open){aiItems=(Array.isArray(items)?items:[]).map(x=>({at:x.at,label:String(x.label||'AI').slice(0,20),date:aiDay(x.at)}));openAi=typeof open==='function'?open:null;draw();}
 function draw(){
  const date=shownDate(),list=allDays(),g=list.find(x=>x.date===date),cur=aiView?null:state?.report?.id,r=g?.items.find(x=>x.id===cur),sl=r?slot(r):null,count=g?g.items.length+g.ai.length:0;
  dateBtn.textContent='날짜 '+(date||'-')+' ▾';dateBtn.disabled=busy||!list.length;
  timeBtn.textContent='시간 '+(aiView&&(!aiView.at||aiDay(aiView.at)===date)?aiView.label:sl?sl.time+' '+sl.label:(g?count+'건 중 선택':'-'))+' ▾';timeBtn.disabled=busy||!g;
  datePop.replaceChildren(...list.map(x=>option(x.date+' · '+(x.items.length?x.items.length+'건':'')+(x.ai.length?(x.items.length?' + ':'')+'AI '+x.ai.length+'건':''),x.date===date,()=>pickDate(x.date),undefined,true)));
  buttons.clear();
  const rows=[...(g?g.items:[]).map(x=>{const v=slot(x),o=option(v.time+' '+v.label,x.id===cur,()=>{closePops();void controller.refreshIfNeeded(x.id);},v.hint);buttons.set(x.id,o);return [Date.parse(v.at),o];}),
   ...(g?g.ai:[]).map(x=>[x.at,option(timeKst(x.at)+' '+x.label,aiView?.at===x.at,()=>{closePops();void openAi?.(x.at);},'AI가 만든 뉴스 · 생성 시각 (90일 보관)',true)])];
  timePop.replaceChildren(...rows.sort((a,b)=>a[0]-b[0]).map(x=>x[1]));
 }
 // AI 요약은 기존 뉴스 창(원문 자리)에 글자로만 띄운다. 날짜·시간·새로고침을 누르면 원문으로 돌아간다.
 function showAi(v){if(!v||typeof v.text!=='string')return;aiView={label:typeof v.label==='string'?v.label.slice(0,20):'AI 요약',at:Number.isFinite(v.at)?v.at:null};openDate=null;closePops();
  status.textContent='AI 요약 표시 중 · 날짜나 시간을 누르면 브리핑 원문으로 돌아갑니다';meta.textContent=String(v.meta||'');
  let shown=null;if(typeof v.render==='function'){try{shown=v.render(d);}catch{shown=null;}}
  if(!shown){shown=node('div',v.text);shown.setAttribute('style','white-space:pre-wrap;line-height:1.6');}body.replaceChildren(shown);rendered=null;draw();}
 function leaveAi(){if(!aiView)return;aiView=null;if(state)paint(state);else{body.replaceChildren();meta.textContent='';draw();}}
 function pickDate(date){
  closePops();const g=allDays().find(x=>x.date===date);if(!g)return;
  if(g.items.length+g.ai.length===1){openDate=null;extra?.cancelOpen?.();if(g.ai.length){void openAi?.(g.ai[0].at);return;}leaveAi();void controller.refreshIfNeeded(g.items[0].id);return;}
  openDate=date;draw();openPop(timeBtn,timePop);
 }
 function paint(s){
  state=s;busy=s.loading;
  const lk=s.records.map(r=>r.id+'|'+r.sha256).join(',');if(lk!==listKey){listKey=lk;days=groupByDate(s.records);}
  if(s.report&&openDate===s.report.date)openDate=null;
  // AI 뉴스 창에는 보유 종목 표시가 있을 수 있어, 세션이 끝나거나 바뀌면 원문과 똑같이 바로 치운다.
  const ended=!s.report&&['SESSION_CHANGED','AUTH_REQUIRED'].includes(s.error);if(ended)extra?.forget?.();
  if(aiView&&ended){extra?.cancelOpen?.();aiView=null;rendered=null;body.replaceChildren();}
  draw();
  button.disabled=s.loading;
  if(aiView)return;
  status.textContent=s.loading?(s.report?'받아 둔 원문 표시 · 새 원문 확인 중…':'비공개 원문 확인 중…'):
    s.checking?'받아 둔 원문 표시 · 뒤에서 새 원문 확인 중 · '+checked(s):
    s.error==='CLOCK_CHANGED'?'기기 시각이 바뀌어 원문을 치웠습니다. ↻ 최신을 눌러 주세요.':
    s.error?(s.report?'새 원문을 확인하지 못해 받아 둔 원문을 표시 · '+checked(s)+' · ':'원문 조회 실패 · ')+s.error:
    s.report?(s.fresh?'SHA-256 대조 완료 · 읽기 전용 · ':'받아 둔 원문 · 새 원문이 있을 수 있음 · ')+checked(s):(s.records.length?'날짜와 시간을 선택해 원문을 여세요':'검증된 원문 없음');
  const r=s.report;
  if(!r){meta.textContent='';if(rendered!==null){body.replaceChildren();rendered=null;}return;}
  const sl=slot(r);
  meta.textContent='브리핑 날짜 '+r.date+' · '+sl.label+' '+sl.time+' · 생성 시각 '+(r.generatedAt?fmt(r.generatedAt):'미확인')+
   ' · 시장 관측 시각 미확인 · 저장 기록 '+fmt(r.savedAt)+' · 최근 원문 대조 '+fmt(s.lastVerifiedAt)+
   ' · 로그인 동안만 보관(로그아웃·세션 종료 시 즉시 제거)';
  const key=r.id+'|'+r.sha256;
  if(key!==rendered){rendered=key;try{body.replaceChildren(renderOriginal(d,r.content));}catch{body.replaceChildren(node('pre',r.content));}}
 }
 const controller=createController({...ports,onChange:paint,onStale:()=>lookAgain()});
 const lookAgain=()=>{if(d.visibilityState==='hidden'||host.isConnected===false)return;void controller.recheck();void extra?.check?.();},seen=()=>{controller.observeTime();lookAgain();};
 button.addEventListener('click',()=>{extra?.cancelOpen?.();openDate=null;leaveAi();void controller.refresh();void extra?.refresh?.();});
 if(typeof addon==='function'){try{extra=addon({doc:d,bar,under,show:showAi,chip,archive:setAiItems,hide:leaveAi,memo:ports.memo,due:recheckDue,regular:(date,o)=>controller.peek('regular:'+date,o)})||null;}catch{extra=null;}}
 root.addEventListener?.('focus',seen);d.addEventListener?.('visibilitychange',seen);
 return {...controller,refreshAll(){void extra?.refresh?.();return controller.refresh();},destroy(){root.removeEventListener?.('focus',seen);d.removeEventListener?.('visibilitychange',seen);d.removeEventListener?.('keydown',onKey);unwatch?.();try{extra?.destroy?.();}catch{}controller.destroy();host.replaceChildren();}};
}
const api={createController,createSessionCache,validate,mount,groupByDate,slot};
if(typeof module==='object'&&module.exports)module.exports=api;else root.MYInvestPrivateBriefingV2=Object.freeze(api);
})(typeof globalThis!=='undefined'?globalThis:this);
