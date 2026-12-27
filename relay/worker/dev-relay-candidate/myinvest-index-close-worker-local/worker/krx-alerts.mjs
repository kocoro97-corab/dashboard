// 텔레그램 알림: 관심·보유 종목의 목표가·손절가 도달, 장중 급등락, 거래대금 급증.
// 판단 재료는 서버 5분 기록(krx_tick_v1)과 일봉 지표(krx_stat2_v1)뿐이며 국내 장중 예약 실행 때만 돈다.
// 저장하는 것은 종목 코드·이름·사용자가 정한 가격 기준·보낸 시각뿐(수량·금액·계좌 정보 없음).
// 봇 토큰·대화 번호는 Worker 비밀값(TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID)으로만 받는다.
const CODE=/^[0-9][0-9A-Z]{5}$/,KST=9*3600000;
const RULES_MAX=60,MSG_LINES_MAX=12,DAY_MSG_CAP=60,TEST_GAP_MS=60000;
const DEFAULT_CFG=Object.freeze({movePct:5,surgeMult:3,repeatMin:60});
const SCHEMA=[
 'CREATE TABLE IF NOT EXISTS alert_cfg_v1 (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL)',
 'CREATE TABLE IF NOT EXISTS alert_sent_v1 (day TEXT NOT NULL, code TEXT NOT NULL, kind TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(day, code, kind)) WITHOUT ROWID',
 'CREATE TABLE IF NOT EXISTS alert_day_v1 (day TEXT PRIMARY KEY, n INTEGER NOT NULL)'];
const price=v=>v===null||v===undefined||Number.isSafeInteger(v)&&v>0&&v<=1e9;
// 연결 확인용 원인 구분: missing(이름으로 등록 안 됨) · format(형식 다름, 공백·줄바꿈 포함 등). 값은 돌려주지 않는다.
export function telegramProblem(env){
 const t=env?.TELEGRAM_BOT_TOKEN,c=env?.TELEGRAM_CHAT_ID;
 if(typeof t!=='string'||!t)return 'token-missing';if(typeof c!=='string'||!c)return 'chat-missing';
 if(!/^\d{5,12}:[A-Za-z0-9_-]{30,60}$/.test(t))return 'token-format';if(!/^-?\d{1,20}$/.test(c))return 'chat-format';
 return null;
}
export function storeProblem(e){
 const m=String(e?.message||e||'');
 return /limit|exceed|quota|too many/i.test(m)?'store-limit':/no such table|schema/i.test(m)?'store-schema':/ALERT_CONFIG/.test(m)?'store-missing':'store-error';
}
export function validTelegram(env){
 return typeof env?.TELEGRAM_BOT_TOKEN==='string'&&/^\d{5,12}:[A-Za-z0-9_-]{30,60}$/.test(env.TELEGRAM_BOT_TOKEN)&&
  typeof env?.TELEGRAM_CHAT_ID==='string'&&/^-?\d{1,20}$/.test(env.TELEGRAM_CHAT_ID);
}
// 화면이 보낸 규칙 검사. [{code,name,target,stop,move,surge,hold}]
export function cleanRules(input){
 if(!Array.isArray(input)||input.length>RULES_MAX)return null;
 const out=[],seen=new Set();
 for(const r of input){
  if(!r||typeof r!=='object'||!CODE.test(r.code||'')||seen.has(r.code))return null;
  if(!price(r.target)||!price(r.stop))return null;
  const name=typeof r.name==='string'?r.name.replace(/[\u0000-\u001f<>]/g,'').slice(0,30):'';
  seen.add(r.code);out.push({code:r.code,name,target:r.target??null,stop:r.stop??null,move:r.move!==false,surge:r.surge!==false,hold:r.hold===true});
 }
 return out;
}
export function cleanCfg(c){
 if(c===undefined)return {...DEFAULT_CFG};
 const n=(v,lo,hi)=>typeof v==='number'&&Number.isFinite(v)&&v>=lo&&v<=hi;
 if(!c||typeof c!=='object'||!n(c.movePct,1,30)||!n(c.surgeMult,1,20)||!Number.isInteger(c.repeatMin)||!n(c.repeatMin,5,1440))return null;
 return {movePct:c.movePct,surgeMult:c.surgeMult,repeatMin:c.repeatMin};
}
// 순수 판정: 규칙·기록 한 건 → 알림 종류 목록.
export function judge(rule,tick,stat,cfg,{elapsed=1}={}){
 const out=[];if(!tick||!(tick.price>0))return out;
 if(rule.target&&tick.price>=rule.target)out.push(['target','목표가 '+rule.target.toLocaleString('ko-KR')+' 도달']);
 if(rule.stop&&tick.price<=rule.stop)out.push(['stop','손절가 '+rule.stop.toLocaleString('ko-KR')+' 이탈']);
 if(rule.move&&Number.isFinite(tick.rate)&&Math.abs(tick.rate)>=cfg.movePct)out.push([tick.rate>0?'up':'down',(tick.rate>0?'급등 ':'급락 ')+(tick.rate>0?'+':'')+tick.rate.toFixed(2)+'%']);
 const base=Number(stat?.v20);
 if(rule.surge&&base>0&&Number.isFinite(tick.value)&&tick.value>=base*cfg.surgeMult*Math.max(0.1,Math.min(1,elapsed)))
  out.push(['surge','거래대금 급증 '+(tick.value/(base*Math.max(0.1,Math.min(1,elapsed)))).toFixed(1)+'배(20일 평균 시간 환산)']);
 return out;
}
// 텔레그램 한 통. 토큰·대화 번호는 비밀값에서만 읽고, 돌려주는 것은 상태 번호와 정리한 설명뿐이다.
export async function sendTelegram(env,text,fetchImpl=globalThis.fetch){
 const r=await fetchImpl('https://api.telegram.org/bot'+env.TELEGRAM_BOT_TOKEN+'/sendMessage',{method:'POST',redirect:'manual',signal:AbortSignal.timeout(6000),
  headers:{'Content-Type':'application/json'},body:JSON.stringify({chat_id:env.TELEGRAM_CHAT_ID,text,disable_web_page_preview:true})});
 let desc='';if(r.status!==200)try{const j=JSON.parse((await r.text()).slice(0,2000));desc=String(j?.description||'').replace(/[^\x20-\x7e]/g,'').replace(/\d{6,}/g,'#').slice(0,100)}catch{}
 return {http:r.status,desc};
}
export function createAlerts({db,fetchImpl=globalThis.fetch,now=Date.now}={}){
 if(typeof db?.prepare!=='function'||typeof db?.batch!=='function')throw TypeError('ALERT_CONFIG');
 let ready=null;
 const ensure=()=>ready??=db.batch(SCHEMA.map(s=>db.prepare(s))).catch(e=>{ready=null;throw e});
 async function readAll(){
  // 표가 이미 있으면 읽기만 한다(만들기 문은 쓰기로 셈 → D1 하루 쓰기 한도를 넘긴 날에도 읽기는 되게).
  const q=()=>db.prepare("SELECT key,value FROM alert_cfg_v1 WHERE key IN ('rules','cfg','test')").all();
  let r;try{r=await q()}catch(e){if(!/no such table/i.test(String(e?.message||e)))throw e;await ensure();r=await q()}
  const m=new Map((r?.results||[]).map(x=>[x.key,x.value]));
  const parse=(k,d)=>{try{return m.has(k)?JSON.parse(m.get(k)):d}catch{return d}};
  return {rules:parse('rules',[]),cfg:{...DEFAULT_CFG,...parse('cfg',{})},testAt:Number(parse('test',0))||0};
 }
 async function save(rules,cfg){
  const r=cleanRules(rules),c=cleanCfg(cfg);if(!r||!c)return {status:'invalid'};
  await ensure();const t=now();
  await db.batch([db.prepare("INSERT INTO alert_cfg_v1 (key,value,updated_at) VALUES ('rules',?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at").bind(JSON.stringify(r),t),
   db.prepare("INSERT INTO alert_cfg_v1 (key,value,updated_at) VALUES ('cfg',?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at").bind(JSON.stringify(c),t)]);
  return {status:'ok',rules:r,cfg:c};
 }
 async function codes(){try{return (await readAll()).rules.map(x=>x.code)}catch{return []}}
 async function send(env,text){
  lastSend=await sendTelegram(env,text,fetchImpl);
  return lastSend.http===200;
 }
 let lastSend=null,lastTestAt=0;
 // 연결 확인 메시지(1분에 한 번).
 async function test(env){
  const problem=telegramProblem(env);if(problem)return {status:'unset',reason:problem};
  let s={testAt:lastTestAt};try{s=await readAll()}catch{}
  const t=now();if(t-Math.max(s.testAt,lastTestAt)<TEST_GAP_MS)return {status:'busy',reason:'busy'};lastTestAt=t;
  // 1분 간격 기록은 실패해도 연결 확인은 보낸다(쓰기 한도·일시 오류로 확인 자체가 막히지 않게).
  try{await db.prepare("INSERT INTO alert_cfg_v1 (key,value,updated_at) VALUES ('test',?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at").bind(String(t),t).run()}catch{}
  let ok=false,net=false;lastSend=null;try{ok=await send(env,'MY INVEST 알림 연결 확인 · 장중 조건이 맞으면 이 대화로 알려 드립니다.')}catch{net=true}
  return ok?{status:'ok',reason:'sent'}:{status:'failed',reason:net?'network':'telegram',http:lastSend?.http??null,desc:lastSend?.desc||''};
 }
 // 장중 예약 실행 한 번(수집 직후). slot: {day,t:'HHMM'}
 async function evaluate(env,slot){
  if(!validTelegram(env)||!slot)return {status:'unset'};
  const {rules,cfg}=await readAll();if(!rules.length)return {status:'none'};
  const list=rules.map(r=>r.code),marks=list.map(()=>'?').join(',');
  const [tk,st]=await db.batch([
   db.prepare(`SELECT code,price,rate,value FROM krx_tick_v1 WHERE day=? AND t=? AND code IN (${marks})`).bind(slot.day,slot.t,...list),
   db.prepare(`SELECT code,v20 FROM krx_stat2_v1 WHERE code IN (${marks})`).bind(...list)]).catch(()=>[null,null]);
  const ticks=new Map((tk?.results||[]).map(x=>[x.code,x])),stats=new Map((st?.results||[]).map(x=>[x.code,x]));
  const m=Number(slot.t.slice(0,2))*60+Number(slot.t.slice(2)),elapsed=(m-540+5)/390;
  const sent=await db.prepare('SELECT code,kind,at FROM alert_sent_v1 WHERE day=?').bind(slot.day).all();
  const last=new Map((sent?.results||[]).map(x=>[x.code+'|'+x.kind,x.at])),t=now(),gap=cfg.repeatMin*60000;
  const lines=[],marksOut=[];
  for(const r of rules){
   for(const [kind,text] of judge(r,ticks.get(r.code),stats.get(r.code),cfg,{elapsed})){
    const k=r.code+'|'+kind;if(last.has(k)&&t-last.get(k)<gap)continue;
    if(lines.length>=MSG_LINES_MAX)break;
    const tick=ticks.get(r.code);lines.push((r.hold?'[보유] ':'[관심] ')+(r.name||r.code)+'('+r.code+') '+tick.price.toLocaleString('ko-KR')+'원 · '+text);marksOut.push([r.code,kind]);
   }
  }
  if(!lines.length)return {status:'quiet'};
  const day=await db.prepare('INSERT INTO alert_day_v1 (day,n) VALUES (?,1) ON CONFLICT(day) DO UPDATE SET n=n+1 RETURNING n').bind(slot.day).first();
  if(!day||day.n>DAY_MSG_CAP)return {status:'budget'};
  let ok=false;try{ok=await send(env,'MY INVEST 장중 알림 '+slot.t.slice(0,2)+':'+slot.t.slice(2)+'\n'+lines.join('\n'))}catch{}
  if(!ok)return {status:'failed'};
  await db.batch(marksOut.map(([c,k])=>db.prepare('INSERT INTO alert_sent_v1 (day,code,kind,at) VALUES (?,?,?,?) ON CONFLICT(day,code,kind) DO UPDATE SET at=excluded.at').bind(slot.day,c,k,t)));
  // 7일 넘은 발송 기록 정리(그날 첫 발송 때).
  if(day.n===1)await db.batch([db.prepare('DELETE FROM alert_sent_v1 WHERE day<?').bind(new Date(t+KST-7*86400000).toISOString().slice(0,10)),db.prepare('DELETE FROM alert_day_v1 WHERE day<?').bind(new Date(t+KST-30*86400000).toISOString().slice(0,10))]);
  return {status:'sent',lines:lines.length};
 }
 return Object.freeze({readAll,save,codes,test,evaluate});
}
