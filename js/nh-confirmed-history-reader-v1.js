/* Unwired, inquiry-only NH history adapter. Trusted server-side injection only.
 * No credentials, network implementation, canonical writes, or source attestation. */
(function(root){
'use strict';
const planner=typeof module==='object'&&module.exports?require('./confirmed-history-plan-v1.js'):root.MYInvestConfirmedHistoryPlanV1;
const ROUTES=Object.freeze({KR:'/krstock/quote/v1/period',US:'/gbstock/quote/v1/period'});
const fieldNames=Object.freeze(['open','high','low','close','volume']);
function scope(input,contract,binding){
 const market=input?.market,symbol=input?.symbol;
 if(!contract||!binding||binding.market!==market||binding.symbol!==symbol||binding.identityVerified!==true||binding.kind!=='equity'||
  binding.currency!==(market==='KR'?'KRW':market==='US'?'USD':null)||typeof binding.code!=='string'||
  contract.profile!==(market==='KR'?'NH-KRX-CORE':market==='US'?'NH-US-CORE':null)||
  contract.verifiedEndInclusive!==true||contract.regularSessionVerified!==true||contract.volumeUnitVerified!==true||
  contract.newestFirstVerified!==true||contract.maxavgVerified!==true||!Number.isSafeInteger(contract.maxCount)||contract.maxCount<1||contract.maxCount>400)return null;
 if(market==='KR'){
  const m=/^(\d{6})\.(KS|KQ)$/.exec(symbol);
  if(!m||m[1]!==binding.code||binding.marketClass!==(m[2]==='KS'?'1':'4'))return null;
 }else if(market==='US'){
  // Restrict to exact identity; aliases and index/FX routes need separate contracts.
  if(!/^[A-Z][A-Z0-9.-]{0,14}$/.test(symbol)||binding.code!==symbol||binding.usListingVerified!==true)return null;
 }else return null;
 return Object.freeze({market,symbol,code:binding.code,currency:binding.currency,marketClass:binding.marketClass,profile:contract.profile});
}
function requestFor(q,s){
 if(!q||!s||q.market!==s.market||q.symbol!==s.symbol||!planner.matchEndCountDates(q,q.expected)||q.count<1||q.count>400)return null;
 const end=q.end.replace(/-/g,''),count=String(q.count).padStart(4,'0');
 const input=s.market==='KR'?{market_cd:'KRX',iem_cd:s.code,mrkt_div_cls_code:s.marketClass,edate:end,array_cnt:count,maxavg:'000',gubun:'1',today_cls_code:'0',fake_tick:'0',sur_flag:'0',out1_scale_change:'2',view_main_yn:'Y'}:
  {iem_cd:s.code,end_dt:end,count,maxavg:'000',gubun:'3',xtick:'0001',today_cls:'0',market_cls:'1'};
 return Object.freeze({path:ROUTES[s.market],input:Object.freeze(input)});
}
function numeric(x){
 if(typeof x==='number')return Number.isFinite(x)?x:null;
 if(typeof x!=='string'||!/^\d+(?:\.\d+)?$/.test(x))return null;
 const n=Number(x);return Number.isFinite(n)?n:null;
}
function day(x){return typeof x==='string'&&/^\d{8}$/.test(x)?x.slice(0,4)+'-'+x.slice(4,6)+'-'+x.slice(6):null;}
function parseBar(raw,market){
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return null;
 const kr=market==='KR';
 const d=day(kr?raw.bsop_date:raw.trade_date);
 // Both dates must agree for US regular-session daily bars when supplied.
 if(!kr&&raw.bsop_date!=null&&day(raw.bsop_date)!==d)return null;
 const rawVolume=kr?raw.vol:raw.movolume;
 // Do not round decimal strings into safe integers through Number().
 if(typeof rawVolume==='string'&&!/^\d{1,16}$/.test(rawVolume))return null;
 const vals=(kr?['stck_oprc','stck_hgpr','stck_lwpr','stck_prpr','vol']:['open_prc','high','low','close_prc','movolume']).map(k=>numeric(raw[k]));
 if(!d||vals.some(x=>x===null)||vals.slice(0,4).some(x=>x<=0)||!Number.isSafeInteger(vals[4])||vals[4]<0||vals[1]<Math.max(vals[0],vals[2],vals[3])||vals[2]>Math.min(vals[0],vals[1],vals[3]))return null;
 return Object.freeze({day:d,...Object.fromEntries(fieldNames.map((k,i)=>[k,vals[i]]))});
}
function parseResponse(q,s,r){
 if(r?.http!==200)return {ok:false,reason:'NH_HTTP'};
 const b=r.body;
 if(!b||typeof b!=='object'||!/^0+$/.test(typeof b.rsp_cd==='string'?b.rsp_cd:''))return {ok:false,reason:'NH_RESPONSE'};
 const header=s.market==='KR'?(b.Output_0&&!Array.isArray(b.Output_0)?b.Output_0:null):
  (Array.isArray(b.Output_0)&&b.Output_0.length===1?b.Output_0[0]:null);
 if(!header||header.iem_cd!==s.code)return {ok:false,reason:'NH_IDENTITY'};
 const block=b.Output_1;
 if(!Array.isArray(block)||block.length!==q.count)return {ok:false,reason:'NH_WINDOW_INCOMPLETE'};
 const rows=Array.from(block,x=>parseBar(x,s.market));
 if(rows.some(x=>!x)||!planner.matchEndCountDates(q,rows.map(x=>x.day).reverse()))return {ok:false,reason:'NH_BAR_OR_WINDOW_INVALID'};
 // Continuation semantics are not independently verified for these routes.
 // An exact complete requested window is sufficient for an observation, not finality.
 return {ok:true,rows:Object.freeze(rows.reverse())};
}
async function execute(input,contract,binding,read,{signal}={}){
 let calls=0;
 const stop=(reason,status='hold')=>Object.freeze({status,reason,calls,rows:Object.freeze([]),canonical:false});
 if(signal?.aborted)return stop('CANCELLED','cancelled');
 const s=scope(input,contract,binding);
 if(!s||typeof read!=='function')return stop('UNVERIFIED_NH_CONTRACT');
 let plan;try{plan=planner.endCountPlan(input,contract)}catch{return stop('INVALID_PLAN');}
 if(plan.action!=='delta')return stop(plan.reason,plan.action);
 // Snapshot immutable request plan before any asynchronous read.
 const tasks=plan.queries.map(q=>({q,request:requestFor(q,s)}));
 if(!tasks.length||tasks.length>planner.MAX_TASKS||tasks.some(t=>!t.request))return stop('INVALID_PLAN');
 const rows=[];
 for(const {q,request} of tasks){
  if(signal?.aborted)return stop('CANCELLED','cancelled');
  let response;calls++;
  try{response=await read(request.path,request.input,signal);}catch{return stop(signal?.aborted?'CANCELLED':'NH_READ_FAILED',signal?.aborted?'cancelled':'hold');}
  if(signal?.aborted)return stop('CANCELLED','cancelled');
  let parsed;try{parsed=parseResponse(q,s,response);}catch{return stop('NH_RESPONSE');}
  if(!parsed.ok)return stop(parsed.reason);
  rows.push(...parsed.rows);
 }
 // No local digest, clock, successful request or exact window can manufacture
 // provider revision/price-basis proof. Never commit these rows to canonical history.
 return Object.freeze({status:'observation-only',reason:'REVISION_AND_BASIS_NOT_ATTESTED',calls,market:s.market,symbol:s.symbol,currency:s.currency,sourceProfile:s.profile,rows:Object.freeze(rows),canonical:false});
}
const api=Object.freeze({execute});
if(typeof module==='object'&&module.exports)module.exports=api;else root.MYInvestNhConfirmedHistoryReaderV1=api;
})(globalThis);
