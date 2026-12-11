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
// Verified snapshots only, bounded in-memory cache shared by mounts of the
// same authenticated host. Never persist or reuse across authorization scopes.
function createSessionCache({now=Date.now,ttlMs=300000}={}){
 if(typeof now!=='function'||!Number.isSafeInteger(ttlMs)||ttlMs<1||ttlMs>300000)throw err('INVALID_CACHE_POLICY');
 let bound=null,entry=null,epoch=0;
 const clone=x=>JSON.parse(JSON.stringify(x));
 const period=t=>new Date(t+7200000).toISOString().slice(0,10); // KST 07:00 publication boundary
 function clear(){epoch++;bound=null;entry=null;}
 function bind(s){if(typeof s!=='string'||!s){clear();return false;}if(bound!==s){clear();bound=s;}return true;}
 function get(s,id){if(!bind(s)||!entry)return null;const t=now();if(!Number.isFinite(t)||t<entry.at||t-entry.at>=ttlMs||period(t)!==period(entry.at)){entry=null;return null;}const v=entry.value;if(id===undefined?v.report?.id!==v.latestId&&!(v.latestId===null&&v.report===null):v.report?.id!==id)return null;return clone(v);}
 function begin(s){if(!bind(s))return null;entry=null;return ++epoch;}
 function commit(s,ticket,v){if(bound!==s||ticket!==epoch)return false;const t=now();if(!Number.isFinite(t))return false;entry={at:t,value:clone(v)};return true;}
 function reject(s,ticket){if(bound===s&&ticket===epoch)clear();}
 return Object.freeze({get,begin,commit,reject,clear});
}
const FRESH_MS=300000,DISPLAY_MS=3600000;
const transient=new Set(['READ_TIMEOUT','READ_QUEUE_FULL','READ_COOLDOWN','RELAY_BUSY','RELAY_RATE_LIMIT','RELAY_UPSTREAM_NETWORK','PRIVATE_BRIEFING_TIMEOUT']);
function createController({scope,request,crypto,TextEncoder,now=Date.now,deadlineMs=25000,cache=null,
 sessionLeftMs=()=>Infinity,setTimer=setTimeout,clearTimer=clearTimeout,onChange=()=>{}}){
 if(typeof scope!=='function'||typeof request!=='function'||!crypto?.subtle||!TextEncoder||!Number.isFinite(deadlineMs)||deadlineMs<=0||deadlineMs>25000)throw err('PORTS_REQUIRED');
 const empty=(error=null)=>({records:[],latestId:null,report:null,loading:false,error,lastVerifiedAt:null});
 const clone=x=>JSON.parse(JSON.stringify(x));
 let generation=0,active=null,bound=null,closed=false,state=empty(),displayTimer=null;
 const displayable=(s,t)=>!!s.report&&Number.isFinite(s.lastVerifiedAt)&&t>=s.lastVerifiedAt&&t<s.lastVerifiedAt+DISPLAY_MS;
 function view(t=now()){
  const displayUntil=state.report?Math.min(state.lastVerifiedAt+DISPLAY_MS,t+sessionLeftMs()):null;
  const displayed=displayable(state,t),fresh=displayed&&!state.loading&&!state.error&&t-state.lastVerifiedAt<FRESH_MS;
  return clone({...state,report:displayed?state.report:null,displayed,fresh,displayUntil:displayed?displayUntil:null,latest:fresh&&state.report.id===state.latestId});
 }
 function stopDisplayTimer(){if(displayTimer!==null){clearTimer(displayTimer);displayTimer=null;}}
 function armDisplay(){
  stopDisplayTimer();if(!state.report)return;
  const t=now(),freshUntil=state.lastVerifiedAt+FRESH_MS;
  const delay=Math.min(state.lastVerifiedAt+DISPLAY_MS-t,freshUntil>t?freshUntil-t:Infinity,sessionLeftMs());
  if(Number.isFinite(delay)){displayTimer=setTimer(observeTime,Math.max(1,delay));displayTimer?.unref?.();}
 }
 function publish(next){state=next;armDisplay();onChange(view());}
 function clear(code=null,preserveCache=false){generation++;active?.abort();active=null;bound=null;if(!preserveCache)cache?.clear();publish(empty(code));}
 function checkScope(){const s=scope();if(!s||typeof s!=='string'||sessionLeftMs()<=0||(bound!==null&&s!==bound)){clear('SESSION_CHANGED');return null;}return s;}
 function observeTime(){
  if(closed||!state.report)return;
  if(!checkScope())return;
  if(!displayable(state,now()))publish({...state,report:null,error:state.error||(!state.loading?'DISPLAY_EXPIRED':null)});
  else{armDisplay();onChange(view());}
 }
 async function refresh(id,{reuse=false}={}){
  if(closed)return {ok:false,code:'CLOSED'};
  const s=checkScope();if(!s)return {ok:false,code:'SESSION_CHANGED'};bound=s;
  if(state.report&&!displayable(state,now()))observeTime();
  const mode=id===undefined?'latest':'id';
  if(reuse&&!active){
   const saved=cache?.get(s,id);
   if(saved&&scope()===s&&(!saved.report||displayable(saved,now()))){publish({...saved,loading:false,error:null});return {ok:true,reused:true};}
  }
  if(mode==='id'&&!state.records.some(r=>r.id===id))return {ok:false,code:'NOT_FOUND'};
  active?.abort();
  const controller=new AbortController();active=controller;
  const ticket=++generation,cacheTicket=cache?.begin(s);
  const previous=mode==='latest'&&state.report?.id===state.latestId&&displayable(state,now())?state:null;
  publish({...state,report:previous?.report??null,loading:true,error:null});
  const current=()=>!closed&&ticket===generation&&scope()===s&&sessionLeftMs()>0&&!controller.signal.aborted;
  let timer,abortListener;
  const execute=async()=>{
   try{
    const cancelled=new Promise((_,reject)=>{abortListener=()=>reject(err('READ_CANCELLED'));controller.signal.addEventListener('abort',abortListener,{once:true});});
    const timeout=new Promise((_,reject)=>{timer=setTimer(()=>{reject(err('READ_TIMEOUT'));controller.abort();},deadlineMs);});
    const work=async()=>{
     const data=await request({schemaVersion:2,mode,...(id===undefined?{}:{id})},{signal:controller.signal});
     if(!current())throw err('SESSION_CHANGED');
     const next=validate(data,mode,id,now());
     if(next.report){
      const bytes=new TextEncoder().encode(next.report.content),hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
      if(bytes.length!==next.report.utf8Bytes||hash!==next.report.sha256)throw err('INTEGRITY_FAILED');
     }
     return next;
    };
    const next=await Promise.race([work(),timeout,cancelled]);if(!current())throw err('SESSION_CHANGED');
    const verified={...next,lastVerifiedAt:next.report?now():null};
    cache?.commit(s,cacheTicket,verified);publish({...verified,loading:false,error:null});return {ok:true};
   }catch(e){
    const code=e?.code||'READ_FAILED';
    if(ticket===generation){
     cache?.reject(s,cacheTicket);
     if(scope()!==s||sessionLeftMs()<=0)clear('SESSION_CHANGED');
     else if(previous&&displayable(previous,now())&&state.report===previous.report&&transient.has(code)){
      publish({...previous,loading:false,error:code});return {ok:false,code,retained:true};
     }else publish(empty(code));
    }
    return {ok:false,code};
   }finally{clearTimer(timer);controller.signal.removeEventListener('abort',abortListener);if(active===controller)active=null;}
  };
  return execute();
 }
 return {refresh,refreshIfNeeded:id=>refresh(id,{reuse:true}),observeTime,snapshot:()=>{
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
function mount(host,ports,{renderOriginal,css}={}){
 if(!host?.ownerDocument||typeof renderOriginal!=='function')throw err('PORTS_REQUIRED');
 const d=host.ownerDocument,node=(tag,t)=>{const n=d.createElement(tag);if(t!==undefined)n.textContent=t;return n};
 const panel=node('section'),title=node('h3','AI 뉴스·투자전략 원문'),button=node('button','최신 저장 원문 새로고침'),
  list=node('div'),status=node('p'),meta=node('p'),body=node('article');
 const fmt=t=>new Date(t).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})+' KST';
 let rendered=null,listKey=null,busy=false;const buttons=new Map();
 panel.className='mipr1';status.className='mipr1-status';meta.className='mipr1-meta';body.className='mipr1-reader';
 if(typeof css==='string'&&d.head&&!d.getElementById?.('mipr-reader-css')){const st=d.createElement('style');st.id='mipr-reader-css';st.textContent=css;d.head.append(st);}
 button.type='button';list.setAttribute('role','list');list.setAttribute('aria-label','날짜별 브리핑 작성 시각');status.setAttribute('role','status');
 list.setAttribute('style','display:flex;flex-direction:column;gap:6px;margin:8px 0');
 panel.append(title,button,list,status,meta,body);host.replaceChildren(panel);
 function drawList(records){
  const key=records.map(r=>r.id+'|'+r.sha256).join(',');if(key===listKey)return;listKey=key;buttons.clear();
  const rows=[];
  for(const g of groupByDate(records)){
   const row=node('div'),label=node('strong',g.date);row.setAttribute('role','listitem');row.setAttribute('style','display:flex;flex-wrap:wrap;align-items:center;gap:6px');
   row.append(label);
   for(const r of g.items){const s=slot(r),b=node('button',s.time+' '+s.label);b.type='button';b.setAttribute('title',s.hint);b.setAttribute('aria-label',g.date+' '+s.time+' '+s.label+' 브리핑 열기');
    b.setAttribute('style','padding:2px 8px;border-radius:12px;border:1px solid #37536b;background:#122034;color:#eaf3fc;cursor:pointer');
    b.addEventListener('click',()=>{if(!busy)void controller.refresh(r.id);});buttons.set(r.id,b);row.append(b);}
   rows.push(row);
  }
  list.replaceChildren(...rows);
 }
 const controller=createController({...ports,onChange:s=>{
  busy=s.loading;drawList(s.records);
  for(const [id,b] of buttons){const on=s.report?.id===id;b.disabled=s.loading;b.setAttribute('aria-pressed',on?'true':'false');
   b.setAttribute('style','padding:2px 8px;border-radius:12px;border:1px solid '+(on?'#7fb3e6':'#37536b')+';background:'+(on?'#24476b':'#122034')+';color:#eaf3fc;cursor:pointer'+(on?';font-weight:700':''));}
  button.disabled=s.loading;
  status.textContent=s.loading?(s.report?'기존 검증본 표시 · 최신 확인 중…':'비공개 원문 확인 중…'):
    s.error==='DISPLAY_EXPIRED'?'원문 표시 시간이 만료됐습니다. 날짜 옆 작성 시각을 누르거나 최신 저장 원문을 새로고침하세요.':
    s.error?(s.report?'최신 조회 실패 · 기존 검증본 표시 · 최신 확인 아님 · ':'원문 조회 실패 · ')+s.error:
    s.report?(s.fresh?'SHA-256 대조 완료 · 읽기 전용':'기존 검증 원문 · 최신 확인 아님'):(s.records.length?'날짜 옆 작성 시각을 눌러 원문을 여세요':'검증된 원문 없음');
  const r=s.report;
  if(!r){meta.textContent='';if(rendered!==null){body.replaceChildren();rendered=null;}return;}
  const sl=slot(r);
  meta.textContent='브리핑 날짜 '+r.date+' · '+sl.label+' '+sl.time+' · 생성 시각 '+(r.generatedAt?fmt(r.generatedAt):'미확인')+
   ' · 시장 관측 시각 미확인 · 저장 기록 '+fmt(r.savedAt)+' · 최근 원문 대조 '+fmt(s.lastVerifiedAt)+
   ' · 표시 만료 '+fmt(s.displayUntil)+' (세션 종료 시 즉시 제거)';
  const key=r.id+'|'+r.sha256;
  if(key!==rendered){rendered=key;try{body.replaceChildren(renderOriginal(d,r.content));}catch{body.replaceChildren(node('pre',r.content));}}
 }});
 button.addEventListener('click',()=>void controller.refresh());
 root.addEventListener?.('focus',controller.observeTime);d.addEventListener?.('visibilitychange',controller.observeTime);
 return {...controller,destroy(){root.removeEventListener?.('focus',controller.observeTime);d.removeEventListener?.('visibilitychange',controller.observeTime);controller.destroy();host.replaceChildren();}};
}
const api={createController,createSessionCache,validate,mount,groupByDate,slot};
if(typeof module==='object'&&module.exports)module.exports=api;else root.MYInvestPrivateBriefingV2=Object.freeze(api);
})(typeof globalThis!=='undefined'?globalThis:this);
