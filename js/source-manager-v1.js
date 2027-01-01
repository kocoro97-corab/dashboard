(function(root){
'use strict';
/* 조회처 관리자 v1. Records how each data source answers (latency, validated
 * success, freshness) per data kind, scores them, and tells callers which
 * source to try first. Callers keep their own requests and validation; this
 * module never fetches. Only timing/outcome numbers are kept (no quotes, codes
 * or account data), in memory plus a small localStorage summary. */
const STATS_KEY='myinvest_source_stats_v1',PREFS_KEY='myinvest_source_prefs_v1';
const WINDOW=50,MIN_SAMPLES=10,HYSTERESIS=5,FAILS_TO_REST=3,REST_MS=5*60000,SLOW_MS=3000,FRESH_MS=2*60000;
const KINDS=Object.freeze({
 krIndex:{label:'국내 지수',providers:['N','Y']},
 krStock:{label:'국내 종목',providers:['N','NH','D','Y']},
 worldIndex:{label:'해외 지수',providers:['N','Y']},
 macro:{label:'환율·금리·원자재',providers:['N','Y']},
 krClose:{label:'국내 지수 마감',providers:['KRX','N','Y']},
 krDaily:{label:'국내 종목 일별',providers:['KRX','Y','NH','N','D']},
 usStock:{label:'미국 종목',providers:['Y','N','NH']},
 usDaily:{label:'미국 종목 일별',providers:['Y','N','NH']}
});
const NAMES=Object.freeze({N:'네이버',Y:'Yahoo',D:'다음',NH:'NH',KRX:'KRX'});
const REASONS=Object.freeze({timeout:'시간 초과',format:'형식 오류',invalid:'값 검증 실패',empty:'값 없음',network:'통신 실패',busy:'중계 대기',unavailable:'호출 조건 미충족'});
function storage(){try{return root.localStorage||null}catch{return null}}
function load(key){try{const t=storage()?.getItem(key);const v=t?JSON.parse(t):null;return v&&typeof v==='object'&&!Array.isArray(v)?v:null}catch{return null}}
function save(key,value){try{storage()?.setItem(key,JSON.stringify(value))}catch{}}
const median=a=>{if(!a.length)return null;const s=[...a].sort((x,y)=>x-y),m=s.length>>1;return s.length%2?s[m]:Math.round((s[m-1]+s[m])/2)};
const pct=(a,p)=>{if(!a.length)return null;const s=[...a].sort((x,y)=>x-y);return s[Math.min(s.length-1,Math.ceil(p*s.length)-1)]};
function create({now=()=>Date.now(),persist=true}={}){
 const stats=new Map(),listeners=new Set();let prefs=(persist&&load(PREFS_KEY))||{},saveTimer=null,current=new Map();
 const key=(kind,provider)=>kind+':'+provider;
 function entry(kind,provider){const k=key(kind,provider);let e=stats.get(k);if(!e){e={samples:[],fails:0,restUntil:0,lastOk:null,lastFail:null,lastReason:null};stats.set(k,e)}return e}
 // Restore only bounded numeric summaries.
 if(persist){const saved=load(STATS_KEY);if(saved)for(const [k,v] of Object.entries(saved)){const [kind,provider]=k.split(':');if(!KINDS[kind]||!KINDS[kind].providers.includes(provider)||!Array.isArray(v?.s))continue;
  const e=entry(kind,provider);e.samples=v.s.filter(x=>Array.isArray(x)&&x.length===3&&Number.isFinite(x[0])&&(x[1]===0||x[1]===1)&&Number.isFinite(x[2])).slice(-WINDOW).map(([ms,ok,at])=>({ms,ok:!!ok,at}));
  e.fails=Number.isSafeInteger(v.f)&&v.f>=0?Math.min(v.f,99):0;e.restUntil=Number.isFinite(v.r)?v.r:0;e.lastOk=Number.isFinite(v.o)?v.o:null;e.lastFail=Number.isFinite(v.x)?v.x:null;e.lastReason=typeof v.w==='string'&&Object.hasOwn(REASONS,v.w)?v.w:null}}
 function persistSoon(){if(!persist||saveTimer)return;saveTimer=setTimeout(()=>{saveTimer=null;const out={};for(const [k,e] of stats)out[k]={s:e.samples.map(x=>[x.ms,x.ok?1:0,x.at]),f:e.fails,r:e.restUntil,o:e.lastOk,x:e.lastFail,w:e.lastReason};save(STATS_KEY,out)},1000)}
 function notify(){for(const f of [...listeners]){try{f()}catch{}}}
 /* outcome: {ok, ms, reason?, observedAt?}. Relay busy (429/503) is not the source's fault: ignored. */
 function record(kind,provider,{ok,ms,reason,observedAt}={}){
  if(!KINDS[kind]?.providers.includes(provider)||reason==='busy')return;
  const t=now(),e=entry(kind,provider),dur=Number.isFinite(ms)&&ms>=0?Math.min(Math.round(ms),120000):null;
  let good=ok===true;
  e.samples.push({ms:dur??SLOW_MS*2,ok:good,at:t,stale:good&&kind!=='krClose'&&kind!=='krDaily'&&kind!=='usDaily'&&kind!=='usStock'&&Number.isFinite(observedAt)&&isSession(t)&&t-observedAt>FRESH_MS});if(e.samples.length>WINDOW)e.samples.splice(0,e.samples.length-WINDOW);
  if(good){e.fails=0;e.lastOk=t;e.restUntil=0}else{e.fails++;e.lastFail=t;e.lastReason=Object.hasOwn(REASONS,reason)?reason:'network';if(e.fails>=FAILS_TO_REST)e.restUntil=t+REST_MS}
  persistSoon();notify();
 }
 // Wrap a read: measures time, lets the caller judge validity of the result.
 async function measure(kind,provider,run,valid=v=>v!=null){
  const t0=now();
  try{const v=await run();const ok=!!valid(v);record(kind,provider,{ok,ms:now()-t0,reason:ok?undefined:'empty'});return v}
  catch(error){const busy=/RELAY_BUSY|RELAY_RATE|429|503/.test(String(error?.code||error?.message||''));const aborted=error?.name==='AbortError';if(!aborted)record(kind,provider,{ok:false,ms:now()-t0,reason:busy?'busy':'network'});throw error}
 }
 function isSession(t){if(root.MYInvestMarketRestV1?.off?.('KR',t))return false;const k=new Date(t+9*3600000),d=k.getUTCDay(),m=k.getUTCHours()*60+k.getUTCMinutes();return d>0&&d<6&&m>=540&&m<=930}
 function score(kind,provider){
  const e=stats.get(key(kind,provider));if(!e||!e.samples.length)return null;
  const s=e.samples,okRate=s.filter(x=>x.ok).length/s.length,med=median(s.filter(x=>x.ok).map(x=>x.ms))??SLOW_MS*2;
  const speed=Math.max(0,Math.min(1,1-(med-300)/(SLOW_MS*2-300))),fresh=s.filter(x=>x.ok).length?1-s.filter(x=>x.ok&&x.stale).length/s.filter(x=>x.ok).length:0;
  return Math.round(okRate*60+speed*25+fresh*15);
 }
 function resting(kind,provider,t=now()){const e=stats.get(key(kind,provider));return !!e&&e.restUntil>t}
 /* Providers in the order to try. Pinned first, excluded removed, resting moved
  * last (still tried when nothing else answers). Scores reorder only with enough
  * samples and a clear margin, so the choice does not flap. */
 function order(kind){
  const def=KINDS[kind]?.providers;if(!def)return [];
  const p=prefs[kind]||{},off=new Set(Array.isArray(p.off)?p.off:[]);
  let list=def.filter(x=>!off.has(x));if(!list.length)list=[...def];
  const t=now(),enough=x=>(stats.get(key(kind,x))?.samples.length||0)>=MIN_SAMPLES;
  let ranked=[...list];
  if(list.every(enough)){
   const sc=Object.fromEntries(list.map(x=>[x,score(kind,x)??0]));
   ranked.sort((a,b)=>sc[b]-sc[a]||def.indexOf(a)-def.indexOf(b));
   const prev=current.get(kind);
   if(prev&&ranked[0]!==prev&&list.includes(prev)&&sc[ranked[0]]-sc[prev]<HYSTERESIS)ranked=[prev,...ranked.filter(x=>x!==prev)];
  }
  if(p.pin&&list.includes(p.pin))ranked=[p.pin,...ranked.filter(x=>x!==p.pin)];
  ranked=[...ranked.filter(x=>!resting(kind,x,t)),...ranked.filter(x=>resting(kind,x,t))];
  current.set(kind,ranked[0]);return ranked;
 }
 const first=kind=>order(kind)[0]||null;
 // true when `provider` should be skipped this time because a better one is first.
 const skip=(kind,provider)=>{const o=order(kind);return o.length>1&&o[0]!==provider&&o.indexOf(provider)>0};
 function setPref(kind,{pin,off}={}){
  if(!KINDS[kind])return false;const def=KINDS[kind].providers,next={};
  if(pin!==undefined)next.pin=pin&&def.includes(pin)?pin:null;else if(prefs[kind]?.pin)next.pin=prefs[kind].pin;
  const o=off!==undefined?off:prefs[kind]?.off;if(Array.isArray(o))next.off=o.filter(x=>def.includes(x)&&x!==next.pin).slice(0,def.length-1);
  prefs={...prefs,[kind]:next};if(persist)save(PREFS_KEY,prefs);current.delete(kind);notify();return true;
 }
 function snapshot(){
  const t=now();
  return Object.entries(KINDS).map(([kind,k])=>{const o=order(kind);return {kind,label:k.label,pin:prefs[kind]?.pin||null,off:[...(prefs[kind]?.off||[])],providers:k.providers.map(provider=>{
   const e=stats.get(key(kind,provider)),s=e?.samples||[],okMs=s.filter(x=>x.ok).map(x=>x.ms);
   return {provider,name:NAMES[provider]||provider,state:resting(kind,provider,t)?'resting':o[0]===provider?'active':'standby',restLeftMs:resting(kind,provider,t)?e.restUntil-t:0,
    samples:s.length,successRate:s.length?s.filter(x=>x.ok).length/s.length:null,medianMs:median(okMs),p90Ms:pct(okMs,0.9),score:score(kind,provider),
    lastOk:e?.lastOk??null,lastFail:e?.lastFail??null,lastReason:e?.lastReason?REASONS[e.lastReason]:null}})}});
 }
 function reset(){stats.clear();current.clear();if(persist)try{storage()?.removeItem(STATS_KEY)}catch{};notify()}
 return Object.freeze({record,measure,order,first,skip,score,setPref,snapshot,reset,subscribe(f){if(typeof f!=='function')return()=>{};listeners.add(f);return()=>listeners.delete(f)},KINDS,NAMES});
}
const api={create,KINDS,NAMES,STATS_KEY,PREFS_KEY,WINDOW,MIN_SAMPLES,REST_MS,SLOW_MS};
if(typeof module==='object'&&module.exports)module.exports=api;
else{root.MYInvestSourceManagerV1=Object.freeze({...api,shared:create()})}
})(globalThis);
