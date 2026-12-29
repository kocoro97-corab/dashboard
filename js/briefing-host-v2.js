(function(root){'use strict';
const api=()=>root.MYInvestPrivateBriefingV2,legacy=()=>root.MYInvestPrivateOriginalBriefing;
let bound=null,epoch=0,cache=null;const views=new Set();
const token=()=>typeof LS==='function'?LS('invest_session_token'):null;
// Client role is only a presentation hint; the Worker independently verifies
// owner binding for every V2 request. Never broaden access based on this flag.
function available(){return legacy()?.available()===true&&root.MYINVEST_TRANSPORT_CONFIG?.privateBriefingsV2===true&&!!api()&&root.MYINVEST_SESSION_PROVISIONAL!==true&&typeof LS==='function'&&LS('invest_is_admin')==='true'&&LS('invest_password_change')!==true;}
function scope(){const cfg=root.MYINVEST_TRANSPORT_CONFIG,t=token(),endpoint=root.MYINVEST_PRIVATE_BRIEFING_RELAY?.endpoint; if(!available()||typeof t!=='string'||! /^[a-f0-9]{64}$/i.test(t)||typeof root.sessionLeftMs==='function'&&root.sessionLeftMs()<=0)return null; if(!bound||bound.t!==t||bound.cfg!==cfg||bound.transport!==root.DashboardTransport||bound.endpoint!==endpoint||bound.primary!==cfg.endpoint||bound.revision!==cfg.privateBriefingRevision){cache?.clear();bound={t,cfg,transport:root.DashboardTransport,endpoint,primary:cfg.endpoint,revision:cfg.privateBriefingRevision,id:String(++epoch)};}return bound.id;}
function clear(){bound=null;cache?.clear();for(const f of views)f();}
// Reload/navigation away: drop memory only; the approved tab copy is removed on logout/session end.
root.addEventListener('pagehide',()=>{bound=null;cache?.clear();for(const f of views)f(true);legacy()?.releaseMemory?.();});root.addEventListener('storage',e=>{if([null,'invest_session_token','myinvest_v2_dev:invest_session_token'].includes(e.key))clear();});root.addEventListener('myinvest:development-session',()=>{const state=root.DevelopmentSession?.getStatus?.().state;if(['SIGNED_OUT','ENDED','PASSWORD_CHANGE_REQUIRED'].includes(state)){clear();return;}const previous=bound?.id;if(previous&&scope()!==previous)clear();});
const safe=new Set(['PRIVATE_BRIEFING_BAD_REQUEST','PRIVATE_BRIEFING_FORBIDDEN','PRIVATE_BRIEFING_NOT_FOUND','PRIVATE_BRIEFING_ARCHIVE_UNAVAILABLE','PRIVATE_BRIEFING_READ_FAILED','PRIVATE_BRIEFING_DUPLICATE_ID','PRIVATE_BRIEFING_INTEGRITY_FAILED','PRIVATE_BRIEFING_ARCHIVE_CHANGED','PRIVATE_BRIEFING_SESSION_CHANGED','PRIVATE_BRIEFING_AUTH_REQUIRED','PRIVATE_BRIEFING_TIMEOUT','PRIVATE_BRIEFING_TOO_LARGE','RELAY_BUSY','RELAY_RATE_LIMIT','RELAY_UPSTREAM_NETWORK']);
const readError=code=>Object.assign(Error(code),{code});
async function request(input,{signal}){
  const s=scope();if(!s)throw readError('AUTH_REQUIRED');
  let response;
  try{response=await root.DashboardTransport.post({action:'privateMorningBriefing',token:token(),...input},{signal,waitForCooldown:false});}
  catch(e){if(e?.name==='TypeError'&&!e.code)throw readError('RELAY_UPSTREAM_NETWORK');throw e;}
  if(scope()!==s||signal.aborted)throw readError('SESSION_CHANGED');
  if(response.status===401||response.status===403)throw readError('AUTH_REQUIRED');
  let v;try{v=await response.json();}catch{throw readError('INVALID_RESPONSE');}
  if(v?.mustChangePassword===true)throw readError('AUTH_REQUIRED');
  if(!response.ok||v?.success!==true)throw readError(safe.has(v?.code)?v.code:'READ_FAILED');
  return v;}
// 복기: 그날 아침 정기 뉴스 글 하나만 읽는다(같은 주인 확인·같은 검증, 저장하지 않음). 그런 글이 없으면 null.
async function readRegular(date,{signal}={}){
 if(!/^\d{4}-\d\d-\d\d$/.test(String(date))||!scope())throw readError('AUTH_REQUIRED');
 const c=api().createController({scope,crypto:root.crypto,TextEncoder:root.TextEncoder,sessionLeftMs:()=>typeof root.sessionLeftMs==='function'?root.sessionLeftMs():Infinity,request});
 try{return await c.peek('regular:'+date,{signal})}finally{c.destroy?.()}
}
function mount(host,{addon,fallback}={}){let current=null,old=null,kind=null,closed=false,side=null;const d=host.ownerDocument;
 function invalidate(memoryOnly=false){current?.invalidate?.();if(!memoryOnly)legacy()?.clearSessionCache?.();}
 views.add(invalidate);
 function ensure(){if(closed)return null;const next=available()?'v2':'v1';if(current&&kind===next)return current;current?.destroy?.();old?.destroy?.();side?.destroy?.();old=null;side=null;host.replaceChildren();kind=next;
 // 원문 보기(V2)가 없으면 AI 요약은 따로 칸으로(fallback), V2면 날짜·시간 버튼 옆(addon).
 if(next==='v1'){const top=d.createElement('div'),rest=d.createElement('div');host.append(top,rest);try{side=typeof fallback==='function'?fallback(top)||null:null;}catch{side=null;}current=legacy()?.mount(rest)||null;return current;}
 const main=d.createElement('div'),details=d.createElement('details'),summary=d.createElement('summary'),history=d.createElement('div');summary.textContent='기존 날짜별 원문 보관함 (TXT 포함)';details.append(summary,history);host.append(main,details);details.addEventListener('toggle',()=>{if(details.open&&!old&&!closed){old=legacy()?.mount(history);void old?.refreshIfNeeded();}});
 cache??=api().createSessionCache();current=api().mount(main,{scope,cache,crypto:root.crypto,TextEncoder:root.TextEncoder,sessionLeftMs:()=>typeof root.sessionLeftMs==='function'?root.sessionLeftMs():Infinity,memo:()=>{const s=scope();return s?cache.aside(s):null},request},{renderOriginal:(doc,body)=>root.MYInvestPrivateBriefingViewer.render(doc,body),css:legacy()?.css,addon});return current;}
 return {refresh:()=>{const v=ensure();return v?.refreshAll?v.refreshAll():v?.refresh()},refreshIfNeeded:()=>ensure()?.refreshIfNeeded(),destroy(){closed=true;views.delete(invalidate);current?.destroy?.();old?.destroy?.();side?.destroy?.();host.replaceChildren();}};
}
root.MYInvestPrivateBriefingHost=Object.freeze({mount,available,readRegular,clearSessionCache:clear});
})(globalThis);
