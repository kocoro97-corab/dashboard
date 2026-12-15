(function(root){
'use strict';
/* 매매 분석 요약표(기기 보관).
 * 원장 전체를 매번 읽지 않는다. 요약(승률·손익비·월별·종목별 손익 등)은 원장이 바뀐 뒤 한 번만 계산해 기기에 둔다.
 * 서버에는 로그인 세션마다 한 번 원장 버전(revision)만 묻고, 같으면 저장된 요약을 그대로 보여 준다.
 * 이 기기에서 저장·되돌리기를 하면 버전이 바뀐 것으로 보고 다음에 볼 때 한 번 다시 계산한다.
 * 버전 값에는 사용자 구분이 섞여 있어, 다른 사용자가 로그인하면 맞지 않아 이전 요약을 보여 주지 않는다. */
const KEY='myinvest_trade_summary_v1',VERSION=1,MAX_BYTES=60000;
function create({ledger=()=>root.MYInvestTradeLedgerV1,behavior=()=>root.MYInvestTradeBehaviorV1,storage=()=>{try{return root.localStorage}catch{return null}},token=()=>{try{return typeof LS==='function'?LS('invest_session_token'):null}catch{return null}},now=()=>Date.now()}={}){
 let checked=null,pending=null,dirty=false;
 const listeners=new Set();
 function stored(){try{const v=JSON.parse(storage()?.getItem(KEY)||'null');return v&&v.version===VERSION&&typeof v.revision==='string'?v:null}catch{return null}}
 function keep(v){try{const s=JSON.stringify(v);if(s.length<=MAX_BYTES)storage()?.setItem(KEY,s)}catch{}}
 function build(all){
  const B=behavior();if(!B?.model)throw Error('분석 모듈이 없습니다.');
  const trades=Array.isArray(all?.trades)?all.trades:[];
  const by={};for(const c of ['KRW','USD']){const m=B.model(trades,c);if(m.trades)by[c]=m}
  return {version:VERSION,revision:String(all?.revision||''),total:Number(all?.total)||trades.length,truncated:all?.truncated===true,builtAt:now(),models:by};
 }
 function emit(v){for(const f of [...listeners]){try{f(v)}catch{}}}
 // 요약 얻기: 세션마다 한 번 버전 확인 → 같으면 저장본, 다르면 원장 한 번 읽어 다시 계산.
 async function get({force=false}={}){
  const t=token();if(!t)throw Error('로그인이 필요합니다.');
  const L=ledger();if(!L?.state||!L?.trades)throw Error('체결 원장 모듈이 없습니다.');
  const have=stored();
  if(!force&&!dirty&&checked===t&&have)return {...have,source:'device'};
  if(pending&&!force)return pending;
  pending=(async()=>{
   const st=await L.state();if(token()!==t)throw Error('세션이 변경됐습니다.');
   const rev=String(st?.revision||'');
   if(!force&&have&&rev&&have.revision===rev){checked=t;dirty=false;return {...have,source:'device'}}
   if(!(Number(st?.total)>0)){const empty={version:VERSION,revision:rev,total:0,truncated:false,builtAt:now(),models:{}};keep(empty);checked=t;dirty=false;emit(empty);return {...empty,source:'server'}}
   const all=await L.trades({force:true});if(token()!==t)throw Error('세션이 변경됐습니다.');
   const v=build({...all,revision:all?.revision||rev});keep(v);checked=t;dirty=false;emit(v);return {...v,source:'server'};
  })().finally(()=>{pending=null});
  return pending;
 }
 // 이 기기에서 원장이 바뀌면(저장·되돌리기) 다음에 볼 때 다시 계산한다(지금 바로 읽지는 않음).
 function invalidate(){dirty=true}
 function peek(){return stored()}
 function clear(){checked=null;dirty=false;try{storage()?.removeItem(KEY)}catch{}}
 function subscribe(f){listeners.add(f);return ()=>listeners.delete(f)}
 return {get,build,invalidate,peek,clear,subscribe};
}
const api={create,KEY};
if(typeof module==='object'&&module.exports)module.exports=api;
else{const shared=create();root.MYInvestTradeSummaryV1=Object.freeze({...api,shared});
 // 원장 모듈의 변경 알림을 받아 요약을 낡음으로 표시(모듈이 늦게 올라와도 한 번 더 시도).
 const hook=()=>{try{root.MYInvestTradeLedgerV1?.source?.subscribe?.(()=>shared.invalidate());return !!root.MYInvestTradeLedgerV1?.source?.subscribe}catch{return false}};
 if(!hook())root.document?.addEventListener?.('DOMContentLoaded',hook,{once:true});}
})(globalThis);
