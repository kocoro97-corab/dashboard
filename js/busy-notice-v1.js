(function(root){
'use strict';
/* 서버(중계) 혼잡 안내: 저장·조회를 자동으로 다시 보내는 동안 화면 아래에 작은 알림 한 줄을 띄운다.
 * - transport가 보내는 'myinvest:relay-busy'(phase: retry·recovered·failed·end)만 듣는다. 무엇을 요청했는지는 받지 않는다.
 * - 요청을 막거나 새로 보내지 않는다. 눌러서 닫을 수 있다. */
const TEXT=Object.freeze({retry:'서버 혼잡, 다시 시도 중',recovered:'다시 연결됐습니다',failed:'서버가 붐벼 받지 못했습니다. 잠시 뒤 다시 눌러 주세요.'});
const HOLD=Object.freeze({recovered:1500,failed:6000}),STUCK_MS=45000;
function create({doc=root.document,setTimer=(f,ms)=>root.setTimeout(f,ms),clearTimer=t=>root.clearTimeout(t)}={}){
 let box=null,pending=0,timer=null;
 const hide=()=>{if(timer!==null){clearTimer(timer);timer=null}if(box)box.hidden=true};
 function show(kind,ms){
  if(!doc?.body)return;
  if(!box){box=doc.createElement('div');box.className='mi-busy-notice';box.setAttribute('role','status');box.setAttribute('aria-live','polite');
   box.style.cssText='position:fixed;left:50%;bottom:calc(72px + env(safe-area-inset-bottom,0px));transform:translateX(-50%);z-index:9998;max-width:calc(100% - 24px);padding:8px 14px;border:1px solid #d9a441;border-radius:999px;background:#2b2413;color:#ffe7b3;font-size:13px;line-height:1.4;overflow-wrap:anywhere;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.4)';
   box.title='눌러서 닫기';box.addEventListener('click',hide);doc.body.append(box)}
  if(timer!==null){clearTimer(timer);timer=null}
  box.textContent=TEXT[kind];box.dataset.kind=kind;box.hidden=false;
  timer=setTimer(()=>{timer=null;pending=0;hide()},ms);
 }
 // 같은 요청의 두 번째 재시도(attempt 2)는 이미 센 것이라 더하지 않는다.
 function on(event){
  const phase=event?.phase;
  if(phase==='retry'){if(event.attempt===1)pending++;show('retry',STUCK_MS);return}
  if(!['recovered','failed','end'].includes(phase))return;
  pending=Math.max(0,pending-1);
  if(phase==='failed'){show('failed',HOLD.failed);return}
  if(pending>0)return;
  if(phase==='recovered')show('recovered',HOLD.recovered);else if(box&&box.dataset.kind==='retry')hide();
 }
 return {on,hide,state:()=>({pending,visible:!!box&&!box.hidden,text:box?.textContent||''})};
}
const api={create,TEXT};
if(typeof module==='object'&&module.exports)module.exports=api;
else{const shared=create();root.MYInvestBusyNoticeV1=Object.freeze({...api,shared});root.addEventListener?.('myinvest:relay-busy',shared.on)}
})(typeof globalThis!=='undefined'?globalThis:this);
