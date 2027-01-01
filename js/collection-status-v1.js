// 서버 자동 수집 상태(진단 화면): 과거 일봉·ETF 채우기 진행, 오늘 D1 쓰기·KRX 호출, 마지막 예약 실행.
// 중계 krxBackfillStatus 한 번만 부른다(열 때·단추를 누를 때). 시세 값은 받지도 보이지도 않는다.
(function(root){
'use strict';
const STALE_MS=45*60000;// 실행 기록은 30분마다만 다시 쓰므로 45분 넘게 없으면 멈춤 의심.
const LABELS={ok:'장중 5분 흐름 저장',backfill:'과거 일봉 하루치 저장','etf-backfill':'ETF 하루치 저장',complete:'채우기 완료',
 waiting:'새 자료 공개 대기',holiday:'휴장일이라 쉬는 중',blocked:'네이버 접속이 막힘 · 5분 뒤 다시',budget:'오늘 채우기 한도 도달','backfill-empty':'자료 없음 · 2시간 뒤 다시 확인','backfill-not-published':'아직 공개 전',
 'backfill-budget':'오늘 KRX 호출 한도 도달','backfill-key-denied':'KRX 키 거부','backfill-upstream':'KRX 응답 실패','backfill-invalid':'KRX 자료 형식 이상'};
const isDay=v=>typeof v==='string'&&/^20\d\d-\d\d-\d\d$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
const count=(v,max=1e9)=>Number.isSafeInteger(v)&&v>=0&&v<=max?v:null;
const stamp=(v,now)=>Number.isSafeInteger(v)&&v>0&&v<=now+600000?v:null;
const word=v=>typeof v==='string'&&/^[a-z][a-z0-9-]{0,40}$/.test(v)?v:null;
const label=s=>s?LABELS[s]||('기타 상태 '+s):'미확인';
const time=v=>v?new Date(v).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',hour12:false,month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}):'미확인';
const num=v=>v===null?'미확인':v.toLocaleString('ko-KR');
// 응답을 이름 붙은 값만 남겨 옮긴다(다른 필드는 버림).
function project(r,now=Date.now()){
 if(!r||r.success!==true)return null;
 const stock={days:count(r.storedDays,10000),keep:count(r.keepDays,10000),oldest:isDay(r.oldest)?r.oldest:null,latest:isDay(r.latest)?r.latest:null,
  writes:count(r.todayRows),cap:count(r.rowCap),unit:r.rowUnit==='d1-writes'?'d1-writes':'rows'};
 const e=r.etf&&typeof r.etf==='object'?r.etf:null;
 const etf=e?{days:count(e.days,10000),keep:count(e.keepDays,10000),latest:isDay(e.latest)?e.latest:null,oldest:isDay(e.oldest)?e.oldest:null,
  skipped:Array.isArray(e.skipped)?e.skipped.filter(isDay).slice(0,20):[],key:['ok','denied'].includes(e.key)?e.key:'unknown'}:null;
 const s=r.runs?.store,p=r.runs?.pending;
 const store=s?{status:word(s.v?.status),day:isDay(s.v?.day)?s.v.day:null,at:stamp(s.at,now),okAt:stamp(s.okAt,now)}:null;
 const pending=p&&isDay(p.v)?{day:p.v,at:stamp(p.at,now)}:null;
 const calls={krx:count(r.calls?.krx,100000),etf:count(r.calls?.etf,100000)};
 const warnings=[];
 if(!store||!store.at)warnings.push('자동 실행 기록이 아직 없습니다. 중계 새 배포 뒤 5분 안에 생깁니다.');
 else if(now-store.at>STALE_MS)warnings.push('마지막 자동 실행 기록이 '+Math.round((now-store.at)/60000)+'분 전입니다. 서버 하루 쓰기 한도(매일 09시 초기화)에 닿았거나 예약 실행이 멈췄을 수 있습니다.');
 if(stock.writes!==null&&stock.cap&&stock.writes>=stock.cap)warnings.push('오늘 과거 일봉 채우기 한도를 다 썼습니다. 다음 날 09시 뒤 이어서 채웁니다.');
 if(etf?.key==='denied')warnings.push('KRX가 ETF 조회를 거부했습니다. 키 이용신청 상태 확인이 필요합니다.');
 if(etf?.skipped.length)warnings.push('ETF를 받지 못한 날 '+etf.skipped.length+'일: '+etf.skipped.join(', '));
 return {stock,etf,store,pending,calls,warnings};
}
function rows(v){
 const out=[];
 const st=v.stock;
 out.push(['국내 일봉',(st.days===null?'미확인':st.days+'/'+(st.keep??250)+'영업일')+(st.oldest&&st.latest?' ('+st.oldest+' ~ '+st.latest+')':'')]);
 out.push(['오늘 채우기 D1 쓰기',num(st.writes)+' / '+num(st.cap)+(st.unit==='d1-writes'?'':' 행')]);
 if(v.etf)out.push(['ETF 일별',(v.etf.days===null?'미확인':v.etf.days+'/'+(v.etf.keep??250)+'일')+(v.etf.latest?' (최신 '+v.etf.latest+')':'')]);
 out.push(['마지막 자동 실행',v.store?time(v.store.at)+' · '+label(v.store.status)+(v.store.day?' · '+v.store.day:''):'미확인']);
 out.push(['마지막 정상 실행',v.store?time(v.store.okAt):'미확인']);
 if(v.pending)out.push(['미뤄 둔 날',v.pending.day+' ('+time(v.pending.at)+' 확인, 2시간 뒤 다시)']);
 out.push(['오늘 KRX 호출','주식 '+num(v.calls.krx)+'/72 · ETF '+num(v.calls.etf)+'/24']);
 return out;
}
function mount(host,{post,now=()=>Date.now()}={}){
 if(!host||!root.document)return null;
 const doc=root.document,n=(tag,text,cls)=>{const e=doc.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e};
 const send=()=>post||(typeof extPost==='function'?extPost:(typeof root.extPost==='function'?root.extPost:null));
 const btn=n('button','수집 상태 새로고침'),status=n('p','열면 한 번 조회합니다.','dv-muted'),body=n('div');btn.type='button';status.setAttribute('role','status');
 host.append(btn,status,body);
 let alive=true,busy=false;
 async function load(){
  if(busy||!alive)return;const fn=send();
  if(typeof fn!=='function'){status.textContent='중계 연결 미확인 · 로그인 뒤 다시 시도';return}
  busy=true;btn.disabled=true;status.textContent='조회 중…';
  try{
   const v=project(await fn('krxBackfillStatus',{}),now());
   if(!alive)return;body.replaceChildren();
   if(!v){status.textContent='수집 상태를 받지 못했습니다(저장된 일봉 없음 또는 권한 없음).';return}
   const t=n('table');for(const [k,x] of rows(v)){const tr=n('tr');tr.append(n('th',k),n('td',x));t.append(tr)}
   body.append(t);for(const w of v.warnings)body.append(n('p',w,'dv-warn'));
   status.textContent='조회 '+time(now());
  }catch{if(alive)status.textContent='수집 상태 조회 실패 · 잠시 뒤 다시 시도'}
  finally{busy=false;btn.disabled=false}
 }
 btn.addEventListener('click',load);
 return {load,destroy(){alive=false}};
}
const api=Object.freeze({mount,project,rows});
root.MYInvestCollectionStatusV1=api;
if(typeof module==='object'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
