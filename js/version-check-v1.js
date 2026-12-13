(function(root){
'use strict';
// 게시본 버전 확인: 로그인할 때(그리고 이미 로그인된 화면을 열 때·다시 볼 때) 게시본의
// development-only.json sourceCommit과 지금 화면이 불러온 스크립트의 dev= 값을 비교한다.
// 다르면 상단에 새로고침 버튼을 띄운다. 읽기 전용이며 자동으로 새로고침하지는 않는다.
const MIN_GAP_MS=60000,POLL_MS=5000;
function loaded(doc){
 for(const s of doc?.querySelectorAll?.('script[src*="dev="]')||[]){const m=/[?&]dev=([0-9a-f]{7,40})/.exec(s.getAttribute('src')||'');if(m)return m[1]}
 return null;
}
function same(a,b){return !!a&&!!b&&(a.startsWith(b)||b.startsWith(a))}
function token(){try{return typeof LS==='function'?LS('invest_session_token'):null}catch{return null}}
function create({doc=root.document,fetcher=(...a)=>root.fetch(...a),now=()=>Date.now(),reload=()=>root.location.reload()}={}){
 let lastAt=-Infinity,busy=false,shown=null;
 function banner(latest){
  if(shown||!doc?.body)return shown;
  const bar=doc.createElement('div');bar.className='mi-version-bar';bar.setAttribute('role','status');
  bar.style.cssText='position:fixed;left:50%;top:8px;transform:translateX(-50%);z-index:9999;display:flex;gap:10px;align-items:center;max-width:calc(100% - 16px);padding:8px 12px;border:1px solid #72b5ff;border-radius:9px;background:#172238;color:#e7eef9;font-size:14px;box-shadow:0 4px 18px rgba(0,0,0,.45)';
  const text=doc.createElement('span');text.textContent='새 버전이 게시되었습니다';
  const go=doc.createElement('button');go.type='button';go.textContent='새로고침';
  go.style.cssText='border:1px solid #72b5ff;background:#264365;color:#e7eef9;border-radius:7px;padding:6px 12px;min-height:32px;cursor:pointer';
  go.addEventListener('click',()=>reload());
  const later=doc.createElement('button');later.type='button';later.textContent='나중에';later.setAttribute('aria-label','새 버전 안내 닫기');
  later.style.cssText='border:0;background:transparent;color:#b6c5d9;padding:6px;min-height:32px;cursor:pointer';
  later.addEventListener('click',()=>{bar.remove()});
  bar.dataset.latest=latest;bar.append(text,go,later);doc.body.append(bar);shown=bar;return bar;
 }
 async function check(force=false){
  const mine=loaded(doc);if(!mine||busy||shown)return {status:shown?'shown':'skip'};
  if(!force&&now()-lastAt<MIN_GAP_MS)return {status:'recent'};
  busy=true;lastAt=now();
  try{
   const r=await fetcher('development-only.json?t='+now(),{cache:'no-store'});
   const j=r&&r.ok?await r.json():null,latest=typeof j?.sourceCommit==='string'&&/^[0-9a-f]{7,40}$/.test(j.sourceCommit)?j.sourceCommit:null;
   if(!latest)return {status:'unknown'};
   if(same(latest,mine))return {status:'current'};
   banner(latest);return {status:'outdated',latest,mine};
  }catch{return {status:'unknown'}}finally{busy=false}
 }
 return {check,loaded:()=>loaded(doc),banner:()=>shown};
}
function start(){
 const doc=root.document;if(!doc||root.MYInvestVersionCheckV1?.started)return;
 const svc=create();let had=!!token();
 if(had)void svc.check(true);
 // 로그인: 토큰이 없다가 생기면 확인한다.
 root.setInterval?.(()=>{const now=!!token();if(now&&!had)void svc.check(true);had=now},POLL_MS);
 doc.addEventListener?.('visibilitychange',()=>{if(doc.visibilityState==='visible'&&token())void svc.check()});
 api.started=true;api.shared=svc;
}
const api={create,loaded,same,start,started:false,shared:null};
if(typeof module==='object'&&module.exports)module.exports=api;
else{root.MYInvestVersionCheckV1=api;if(root.document?.readyState==='loading')root.document.addEventListener('DOMContentLoaded',start,{once:true});else start()}
})(typeof globalThis!=='undefined'?globalThis:this);
