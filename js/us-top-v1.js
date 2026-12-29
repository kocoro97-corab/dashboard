/* MY INVEST V2 — 미국 시장주도 TOP20 재료(중계 usTop: Yahoo 무료 '거래 활발 상위'·'상승 상위' 목록을 합친 최대 100종목).
 * 화면(TOP20·홈 오늘의 대장주)이 같이 쓴다. 1분 안의 재요청은 이 브라우저 안에서 다시 쓰고, 중계는 장중 5분·장 밖 1시간 저장본을 준다.
 * 전체 미국 시장 순위가 아니라 두 목록 안의 순위다. 시세·계좌 자료는 브라우저에 저장하지 않는다.
 */
(function(root){
'use strict';
const SYMBOL=/^[A-Z][A-Z0-9.\-]{0,9}$/,fin=v=>typeof v==='number'&&Number.isFinite(v);
const METRICS=Object.freeze({turnover:'거래대금',rate:'등락률',combined:'종합(등락률·거래대금)'});
const FILTERS=Object.freeze({all:'전체',up:'상승 종목',big:'거래대금 10억 달러↑',stock:'주식만(ETF 제외)',etf:'ETF만'});
const BIG_USD=1e9;
// 선정 방식 설명(화면 '선정 방식' 펼침에 그대로 쓴다).
const METHOD=Object.freeze([
 '후보: Yahoo Finance의 무료 공개 목록 두 개(거래 활발 상위 50·상승 상위 50)를 합친 종목입니다. 미국 전체 종목 순위가 아닙니다.',
 '예비 조회처: Yahoo가 두 목록을 모두 주지 않으면 네이버 해외주식 목록(나스닥·뉴욕의 시가총액 상위와 상승 상위)으로 바꿉니다. 두 곳을 섞지 않으며, 네이버로 받을 때는 평균 거래량이 없어 평소 대비를 표시하지 않습니다.',
 '거래대금: 현재가 × 오늘 거래량(달러)으로 계산합니다. 원천이 주는 값이 아니라 추정치입니다.',
 '종합: 후보 안에서 등락률 순위와 거래대금 순위를 0~1로 바꿔 평균한 점수입니다.',
 '평소 대비: 오늘 거래량 ÷ 3개월 평균 거래량. 2배 이상이면 배지로 표시합니다.',
 '갱신: 서버가 미국 정규장(뉴욕 09:30~16:00)에는 5분, 그 밖에는 1시간마다 새로 받습니다. 받지 못하면 36시간 안의 마지막 목록을 \'지난 목록\'으로 표시합니다.'
]);
function rows(v){return (Array.isArray(v?.rows)?v.rows:[]).filter(x=>x&&SYMBOL.test(x.s||'')&&fin(x.p)&&x.p>0&&fin(x.c)&&fin(x.v)).map(x=>({code:x.s,name:String(x.n||x.s),price:x.p,rate:x.c,volume:x.v,
 usd:x.p*x.v,mcap:fin(x.mc)?x.mc:null,ratio:fin(x.av)&&x.av>0?x.v/x.av:null,etf:x.t==='ETF',exchange:String(x.ex||''),at:fin(x.at)?x.at:null}))}
// 순위(순수): metric·filter는 TOP20 화면 선택값. 결과 최대 20개.
function rank(list,{metric='turnover',filter='all'}={}){
 let a=list.slice();
 if(filter==='up')a=a.filter(x=>x.rate>0);
 if(filter==='big')a=a.filter(x=>x.usd>=BIG_USD);
 if(filter==='stock')a=a.filter(x=>!x.etf);
 if(filter==='etf')a=a.filter(x=>x.etf);
 if(metric==='combined'&&a.length){
  const pct=f=>{const s=a.map(f).sort((p,q)=>p-q);return x=>{const v=f(x);let i=0;while(i<s.length&&s[i]<v)i++;return s.length>1?i/(s.length-1):1}};
  const pr=pct(x=>x.rate),pa=pct(x=>x.usd);for(const x of a)x.score=(pr(x)+pa(x))/2;
  a.sort((p,q)=>q.score-p.score||q.usd-p.usd);
 }else if(metric==='rate')a.sort((p,q)=>q.rate-p.rate||q.usd-p.usd);
 else a.sort((p,q)=>q.usd-p.usd||q.rate-p.rate);
 return a.slice(0,20);
}
// 선정 이유(순수).
function why(x,metric){
 const out=[];
 if(metric==='rate')out.push('등락률 '+(x.rate>0?'+':'')+x.rate.toFixed(2)+'%');else out.push('거래대금 '+usd(x.usd));
 if(x.ratio!==null&&x.ratio>=2)out.push('거래량 평소의 '+x.ratio.toFixed(1)+'배');
 if(x.rate>=10)out.push('+10%↑ 급등');
 if(x.usd>=BIG_USD)out.push('거래대금 10억 달러↑');
 if(x.etf)out.push('ETF');
 return out;
}
function usd(n){if(!fin(n))return '—';return n>=1e9?'$'+(n/1e9).toFixed(2)+'B':n>=1e6?'$'+Math.round(n/1e6).toLocaleString('en-US')+'M':'$'+Math.round(n).toLocaleString('en-US')}
// ---- 뉴욕 시각과 장 상태 ----
// 서버가 준 장 상태는 목록을 받은 때의 것이라 그대로 쓰지 않고, 지금 시각과 NYSE 달력, 행의 거래 시각으로 다시 본다.
let nyFormat=null;
function nyTime(t){nyFormat??=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
 const p=Object.fromEntries(nyFormat.formatToParts(new Date(t)).map(x=>[x.type,x.value]));return {day:p.year+'-'+p.month+'-'+p.day,m:Number(p.hour)*60+Number(p.minute)}}
// 그날 정규장이 끝나는 분(뉴욕). 쉬는 날은 0과 까닭. 달력에 없는 해는 평일을 여는 날로 본다.
function closing(day){
 const wd=new Date(day+'T00:00:00Z').getUTCDay();if(wd===0||wd===6)return {close:0,why:'주말'};
 let hit=null;try{hit=(root.MYInvestMarketHolidays?.list?.(Number(day.slice(0,4)))||[]).find(x=>x.date===day)||null}catch{}
 if(hit?.category==='holidayUS')return {close:0,why:String(hit.title||'').replace(/^NYSE 휴장 · /,'')||'휴장일'};
 return {close:hit?.category==='earlyUS'?780:960,why:''};
}
// 목록이 어느 거래일 값인지(행의 거래 시각 중 가장 늦은 날). 시각이 없는 예비 목록은 null.
const tradeDay=v=>(v?.rows||[]).reduce((a,x)=>{const d=x.at?nyTime(x.at).day:null;return d&&(!a||d>a)?d:a},null);
// live: 지금 정규장이고 목록도 오늘 장중 값일 때만 참.
function marketState(v,now=Date.now()){
 const n=nyTime(now),{close,why}=closing(n.day),day=tradeDay(v),got=fin(v?.at)?nyTime(v.at):null,old='(지난 정규장 값)';
 if(!close)return {live:false,text:(why==='주말'?'주말 휴장':'휴장일 · '+why)+old};
 if(n.m<570)return {live:false,text:(n.m<240?'장 마감':'장 전')+old};
 const mine=day?day===n.day:got?.day===n.day&&got.m>=570;
 if(n.m<close)return mine?{live:true,text:'정규장'}:{live:false,text:'정규장'+old};
 const name=n.m<close+240?(close<960?'조기 폐장 뒤':'장 후'):'장 마감';
 return {live:false,text:name+(!mine?old:got&&got.day===n.day&&got.m<close?'(마감 전에 받은 값)':'')};
}
const SOURCES=Object.freeze({Y:'Yahoo 공개 목록(거래 활발·상승 상위)',N:'네이버 해외주식 목록(예비 · 시가총액·상승 상위)'});
const sourceText=v=>SOURCES[v?.src]||SOURCES.Y;
const REASON=Object.freeze({BUSY:'다른 요청이 받는 중',EMPTY:'아직 받은 목록 없음',FORMAT:'원천 형식이 바뀜',NETWORK:'원천 연결 실패',TOO_LARGE:'원천 응답이 너무 큼',STORE:'서버 저장소 오류'});
function reasonText(r){const s=String(r||'');return REASON[s]||(/^HTTP_/.test(s)?'원천이 거절함('+s.slice(5)+')':'알 수 없음')}
function create({post,now=()=>Date.now()}={}){
 let memo=null,pending=null;
 const send=()=>post||(typeof extPost==='function'?extPost:root.extPost);
 async function load({force=false}={}){
  if(!force&&memo&&now()-memo.got<(memo.value.ok?60000:10000))return memo.value;
  if(pending)return pending;
  pending=(async()=>{
   const fn=send();let value,direct=false;
   // usTop은 중계에만 있다. 직접 연결(GAS)이면 답할 곳이 없으므로 요청하지 않는다.
   if(!post)try{direct=root.DashboardTransport?.isRelay?.()===false}catch{}
   if(direct)value={ok:false,message:'미국 목록은 개발 중계로 연결했을 때만 볼 수 있어요.'};
   else if(typeof fn!=='function')value={ok:false,message:'연결 준비 전'};
   else try{const d=await fn('usTop',{});
    value=d?.status==='ok'?{ok:true,rows:rows(d),at:d.at,session:d.session,stale:!!d.stale,reason:d.reason||null,lists:d.lists||[],src:d.src==='N'?'N':'Y'}:{ok:false,message:'미국 목록을 받지 못했어요 · '+reasonText(d?.reason)};
   }catch(e){const code=String(e?.code||e?.diagnostic?.code||e?.message||'');
    value={ok:false,message:/SCOPE_BLOCKED|BAD_REQUEST/.test(code)?'서버(중계)에 미국 목록 기능이 아직 배포되지 않았어요.':/AUTH/.test(code)?'로그인 후 표시돼요.':'미국 목록을 받지 못했어요 · 잠시 뒤 다시 시도해요.'}}
   value.receivedAt=now();memo={got:now(),value};return value;
  })();
  try{return await pending}finally{pending=null}
 }
 return {load,peek:()=>memo?.value||null};
}
const shared=create();
const api=Object.freeze({METRICS,FILTERS,METHOD,BIG_USD,rows,rank,why,usd,reasonText,sourceText,nyTime,closing,tradeDay,marketState,create,shared});
if(typeof module==='object'&&module.exports)module.exports=api;else root.MYInvestUsTopV1=api;
})(globalThis);
