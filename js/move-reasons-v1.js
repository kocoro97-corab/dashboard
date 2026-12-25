/* MY INVEST V2 — '왜 움직였나': 종목 분석 차트에서 크게 움직인 날을 고르고, 그날 나온 공시와 뉴스를 나란히 보여 준다.
 * 같은 날 나온 자료일 뿐 움직임의 원인이라고 말하지 않는다. 자료는 중계(moveReasons)가 DART·SEC·Google 뉴스에서 읽는다.
 * 보유 여부와 상관없이 종목코드·종목명·날짜만 보내고, 계좌·수량·평단은 보내지 않는다. 브라우저에 저장하지 않는다.
 */
(function(root){
'use strict';
const RULE=Object.freeze({MAX:6,MIN_PCT:3,TIMES:2,BACK_DAYS:120,GAP_DAYS:15});
const DAY=/^\d{4}-\d\d-\d\d$/,fin=v=>typeof v==='number'&&Number.isFinite(v);
const kstDay=ms=>new Date(ms+9*3600000).toISOString().slice(0,10);
// 크게 움직인 날(순수): 하루 등락이 3% 이상이면서 이 구간 평균 등락폭의 2배 이상. 큰 순서로 최대 6일, 돌려줄 때는 최근 날짜부터.
// before: 첫 봉의 직전 봉(없으면 첫 봉은 판단하지 않음).
function pickDays(rows,before=null){
 const all=(before?[before]:[]).concat(Array.isArray(rows)?rows:[]),moves=[];
 for(let i=1;i<all.length;i++){const a=all[i-1],b=all[i];if(!fin(a?.c)||a.c<=0||!fin(b?.c)||!DAY.test(a.day||'')||!DAY.test(b.day||'')||!(a.day<b.day))continue;moves.push({day:b.day,prev:a.day,pct:(b.c/a.c-1)*100,...(b.prov?{prov:true}:{})})}
 if(moves.length<5)return [];
 const usual=moves.reduce((n,m)=>n+Math.abs(m.pct),0)/moves.length,line=Math.max(RULE.MIN_PCT,usual*RULE.TIMES);
 return moves.filter(m=>Math.abs(m.pct)>=line).sort((a,b)=>Math.abs(b.pct)-Math.abs(a.pct)||(a.day<b.day?1:-1)).slice(0,RULE.MAX).sort((a,b)=>a.day<b.day?1:-1);
}
const pctText=n=>(n>0?'+':'')+n.toFixed(1)+'%',dayText=d=>Number(d.slice(5,7))+'/'+Number(d.slice(8));
const markText=m=>dayText(m.day)+(m.prov?'(잠정)':'')+' '+pctText(m.pct)+' '+(m.pct>0?'크게 오른 날':'크게 내린 날')+', 누르면 그날 공시와 뉴스';
// 뉴스 검색에 쓸 이름. 미국 종목은 '- Common Stock', 'Inc.' 같은 꼬리를 뗀다. 쓸 수 없는 글자가 있으면 빼고, 너무 짧으면 종목코드.
function searchName(name,symbol,market){
 let s=String(name||'').replace(/\s+/g,' ').trim();
 if(market==='US'&&!/[가-힣]/.test(s)){
  s=s.replace(/\s[-–]\s.*$/,'').replace(/\s*\((?:The|DE|New)\)\s*/gi,' ').replace(/,/g,' ').replace(/\b(?:Class|Series)\s+[A-Z]\b.*$/i,'').replace(/\b(?:Common|Ordinary|American Depositary)\s+(?:Stock|Shares?).*$/i,'').replace(/\s+/g,' ').trim();
  for(let p='';p!==s;){p=s;s=s.replace(/\s+(?:Inc|Incorporated|Corp|Corporation|Co|Company|Ltd|Limited|PLC|N\.?V|S\.?A|Holdings?|Group|and|&)\.?$/i,'').trim()}
 }
 // 우선주(코드 끝이 0이 아님)는 공시처럼 보통주 이름으로 찾는다. '가상전자우' '가상증권2우B' '가상건설3우(전환)'
 if(market==='KR'&&!/0$/.test(String(symbol))){const base=s.replace(/\s*\d?우(?:[BC]|선주)?(?:\(전환\))?$/,'').trim();if(base.length>=2)s=base}
 s=s.replace(/[^0-9A-Za-z가-힣 .&'()\-·+]/g,' ').replace(/\s+/g,' ').replace(/^[^0-9A-Za-z가-힣]+/,'').trim().slice(0,40).trim();
 return s.length>=2?s:String(symbol).length>=2?String(symbol):null;
}
const WHY=Object.freeze({KEY_MISSING:'DART 인증키를 아직 넣지 않아 공시는 확인하지 못했어요',KEY_INVALID:'DART 인증키가 맞지 않아 공시는 확인하지 못했어요',KEY_BLOCKED:'DART가 이 서버의 접속을 허용하지 않아 공시는 확인하지 못했어요',QUOTA:'DART 하루 조회 한도를 넘어 공시는 잠시 뒤 다시 확인해요',
 CONTACT_MISSING:'미국 공시(SEC)는 접속 연락처를 정하기 전이라 아직 조회하지 않아요',NO_COMPANY:'공시를 내는 회사로 찾지 못했어요(ETF 등)',TIMEOUT:'시간 안에 받지 못했어요',NETWORK:'연결하지 못했어요',FORMAT:'자료 형식이 바뀌어 읽지 못했어요',TOO_LARGE:'자료가 너무 커서 읽지 못했어요',REDIRECT:'자료 주소가 바뀌어 읽지 못했어요'});
const whyText=s=>Object.hasOwn(WHY,String(s))?WHY[s]:/^HTTP_(?:403|429|503)$/.test(s)?'잠시 막혀 있어요(약 10분 뒤 다시 시도)':/^HTTP_/.test(s)?'원천이 응답하지 않았어요('+String(s).slice(5)+')':'확인하지 못했어요';
const failed=s=>s!=='ok'&&s!=='NO_COMPANY';
// 한 날의 공시·뉴스 한 줄(순수). 둘 다 확인했는데 없을 때만 '확인된 이유 없음'이라고 한다.
// 이전에 받은 자료(stale)나 일부만 읽은 공시(discPart)가 비어 있는 것은 '없음'이 아니라 '확인하지 못함'이다.
function summary(d,discState,discStale=false){
 const disc=d.disclosures,news=d.news,discOff=failed(discState)||discStale||d.discPart===true,newsOff=d.newsState!=='ok'||d.newsStale===true;
 const lines={disclosure:disc.length?disc[0].t+(disc.length+(d.more||0)>1?' 외 '+(disc.length+(d.more||0)-1)+'건':''):discOff?'확인하지 못함':'없음',
  news:news.length?news[0].t+(news.length>1?' 외 '+(news.length-1)+'건':''):newsOff?'확인하지 못함':'없음'};
 return {...lines,none:!disc.length&&!news.length&&!discOff&&!newsOff};
}
// 응답 검사: 링크는 정해 둔 곳만, 나머지는 글자로만 쓴다.
const HOSTS=Object.freeze({disclosure:['dart.fss.or.kr','www.sec.gov'],news:['news.google.com']});
function safeUrl(u,kind){try{const x=new URL(String(u));return x.protocol==='https:'&&!x.username&&!x.port&&HOSTS[kind].includes(x.hostname)?x.href:null}catch{return null}}
const str=(v,n)=>typeof v==='string'?v.replace(/[\u0000-\u001f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g,' ').trim().slice(0,n):'';
function clean(v){
 if(v?.status!=='ok'||!Array.isArray(v.days))return null;
 const days=new Map();
 for(const d of v.days){if(!DAY.test(d?.day||''))continue;
  const disclosures=(Array.isArray(d.disclosures)?d.disclosures:[]).filter(r=>r&&DAY.test(r.d||'')&&str(r.t,1)).slice(0,6).map(r=>({d:r.d,t:str(r.t,140),u:safeUrl(r.u,'disclosure')}));
  const news=(Array.isArray(d.news)?d.news:[]).filter(r=>r&&str(r.t,1)).slice(0,4).map(r=>({t:str(r.t,140),s:str(r.s,20),at:fin(r.at)?r.at:null,u:safeUrl(r.u,'news')}));
  days.set(d.day,{day:d.day,disclosures,news,more:Number.isSafeInteger(d.more)&&d.more>0?d.more:0,newsState:str(d.newsState,20)||'NETWORK',newsStale:d.newsStale===true,discPart:d.discPart===true});
 }
 return {disclosure:{state:str(v.disclosure?.state,20)||'NETWORK',stale:v.disclosure?.stale===true,base:/^[0-9A-Z]{6}$/.test(v.disclosure?.base||'')?v.disclosure.base:null},days};
}
// 거래가 오래 멈췄다 다시 열린 날은 그날 앞 15일부터만 찾는다(중계가 받는 최대 폭).
const fromDay=d=>{const min=new Date(Date.parse(d.day)-RULE.GAP_DAYS*86400000).toISOString().slice(0,10);return d.prev<min?min:d.prev};
function create({post,now=()=>Date.now()}={}){
 const memo=new Map(),pending=new Map();
 async function read({symbol,market,name,days},{force=false}={}){
  const back=new Date(Date.parse(kstDay(now()))-RULE.BACK_DAYS*86400000).toISOString().slice(0,10),want=days.map(d=>[fromDay(d),d.day]).filter(d=>d[0]>=back).slice(0,RULE.MAX);
  if(!want.length)return {ok:false,message:'차트 자료가 오래되어 공시·뉴스를 조회하지 않았어요.'};
  if(root.DashboardTransport?.isRelay?.()===false)return {ok:false,message:'공시·뉴스는 개발 중계로 연결했을 때만 볼 수 있어요.'};
  if(!name)return {ok:false,message:'종목 이름을 확인하지 못해 조회하지 않았어요.'};
  const body={symbol,market,name,days:want},key=JSON.stringify(body),hit=memo.get(key);
  if(!force&&hit&&now()-hit.at<(hit.full?10*60000:60000))return hit.value;
  if(pending.has(key))return pending.get(key);
  const job=(async()=>{
   let value,full=false;
   try{const d=await (post||(typeof extPost==='function'?extPost:root.extPost))('moveReasons',body),v=clean(d);
    if(v){value={ok:true,...v};full=!failed(v.disclosure.state)&&!v.disclosure.stale&&[...v.days.values()].every(x=>x.newsState==='ok'&&!x.newsStale)}
    else value={ok:false,message:'공시·뉴스를 받지 못했어요. 잠시 뒤 다시 확인해 주세요.'};
   }catch(e){const c=String(e?.diagnostic?.code||e?.code||e?.message||'');value={ok:false,message:/SCOPE_BLOCKED/.test(c)?'서버(중계)에 이 기능이 아직 배포되지 않았어요.':/BAD_REQUEST/.test(c)?'이 종목의 조회 내용을 서버(중계)가 받아들이지 않아 공시·뉴스를 확인하지 못했어요.':/AUTH/.test(c)?'로그인 확인이 필요해요.':'공시·뉴스를 받지 못했어요. 잠시 뒤 다시 확인해 주세요.'}}
   if(memo.size>40)memo.clear();memo.set(key,{at:now(),value,full});return value;
  })().finally(()=>pending.delete(key));
  pending.set(key,job);return job;
 }
 return Object.freeze({read,clear(){memo.clear()}});
}
const shared=create();
const CSS='.mvr{margin-top:10px}.mvr h4{margin:0 0 2px;font-size:14px}.mvr-day{border-top:1px solid #94a3b833}.mvr-day>summary{cursor:pointer;padding:9px 2px;min-height:44px;box-sizing:border-box;display:grid;grid-template-columns:78px minmax(0,1fr);gap:2px 10px;list-style:none}.mvr-day>summary::-webkit-details-marker{display:none}.mvr-date{font-weight:700;font-variant-numeric:tabular-nums}.mvr-date b{display:block;font-size:15px}.mvr-date.up b{color:#ef4444}.mvr-date.down b{color:#3b82f6}.mvr-line{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px}.mvr-line i{font-style:normal;opacity:.7;margin-right:6px}.mvr-day[data-on="1"]{background:#94a3b81f}.mvr-body{padding:0 2px 10px}.mvr-body p{margin:6px 0 2px;font-size:12px;opacity:.8}.mvr-body ul{margin:0;padding-left:18px}.mvr-body li{margin:4px 0;font-size:13px;overflow-wrap:anywhere}.mvr-body small{opacity:.7}.mvr-note{font-size:12px;opacity:.75;margin:4px 0}.mvr button{min-height:40px}';
// 칸 그리기. symbol·name·days는 종목 분석이 이미 받아 둔 차트에서 온다. reader는 시험용으로 바꿔 끼울 수 있다.
const OLD='이전에 받은 자료에는 없어요. 새로 확인하지 못했어요.';
function panel(doc,{symbol,market,name,reader=shared,opened:before=[]}={}){
 const node=(t,x,c)=>{const e=doc.createElement(t);if(x!==undefined)e.textContent=x;if(c)e.className=c;return e};
 const box=node('section',undefined,'mvr'),style=node('style',CSS),state=node('p','','mvr-note'),list=node('div'),foot=node('p','','mvr-note');
 box.dataset.module='move-reasons-v1';state.setAttribute('aria-live','polite');
 box.append(style,node('h4','왜 움직였나'),node('p','그날(직전 거래일 마감 뒤부터) 나온 공시와 뉴스를 나란히 보여 줍니다. 움직임의 원인으로 확인된 것은 아닙니다.','mvr-note'),state,list,foot);
 const asName=searchName(name,symbol,market);let alive=true,serial=0,days=[],result=null,picked=null;const rows=new Map();
 const stamp=ms=>{const d=new Date(ms+9*3600000).toISOString();return Number(d.slice(5,7))+'/'+Number(d.slice(8,10))+' '+d.slice(11,16)};
 function links(items,kind,text){const ul=node('ul');for(const r of items){const li=node('li');if(r.u){const a=node('a',r.t);a.href=r.u;a.target='_blank';a.rel='noopener noreferrer';li.append(a)}else li.append(node('span',r.t));li.append(node('small',' '+text(r)));ul.append(li)}return ul}
 const openDays=()=>[...rows].filter(([,e])=>e.open).map(([d])=>d);
 function draw(){
  const opened=new Set(rows.size?openDays():before);rows.clear();
  const v=result?.ok?result:null;
  list.replaceChildren(...days.map(m=>{
   const item=node('details',undefined,'mvr-day'),sum=node('summary'),date=node('span',dayText(m.day)+(m.prov?' 잠정':''),'mvr-date '+(m.pct>0?'up':'down')),text=node('span'),d=v?.days.get(m.day);
   item.dataset.day=m.day;item.open=opened.has(m.day);if(picked===m.day)item.dataset.on='1';
   date.append(node('b',pctText(m.pct)));sum.append(date,text);item.append(sum);rows.set(m.day,item);
   const line=(k,t)=>{const s=node('span',undefined,'mvr-line');s.append(node('i',k),node('span',t));text.append(s)};
   if(!d){const t=result?'확인하지 못함':'확인 중';line('공시',t);line('뉴스',t);return item}
   const s=summary(d,v.disclosure.state,v.disclosure.stale);
   if(s.none)line('','확인된 이유 없음');else{line('공시',s.disclosure);line('뉴스',s.news)}
   const body=node('div',undefined,'mvr-body');
   body.append(node('p','공시'+(v.disclosure.base?' (보통주 '+v.disclosure.base+' 회사 기준)':'')));
   if(d.disclosures.length){body.append(links(d.disclosures,'disclosure',r=>dayText(r.d)+(r.d<m.day?' 접수(움직인 날 전)':' 접수')));if(d.more)body.append(node('p','이 밖에 '+d.more+'건이 더 있어요.'));if(d.discPart)body.append(node('p','공시가 많은 회사라 이 날 것은 일부만 읽었어요.'))}
   else body.append(node('p',v.disclosure.state!=='ok'?whyText(v.disclosure.state)+'.':d.discPart?'공시가 많은 회사라 이 날까지 읽지 못했어요.':v.disclosure.stale?OLD:'이 날 확인된 공시가 없어요.'));
   body.append(node('p','뉴스'+(market==='KR'&&v.disclosure.base&&asName!==name?' (찾은 이름: 보통주 '+asName+')':'')));
   if(d.news.length)body.append(links(d.news,'news',r=>[r.s,r.at===null?'':stamp(r.at)].filter(Boolean).join(' · ')));
   else body.append(node('p',d.newsState==='ok'?d.newsStale?OLD:'제목에 종목 이름이 들어간 뉴스를 찾지 못했어요.':'뉴스는 '+whyText(d.newsState)+'.'));
   item.append(body);return item;
  }));
  const notes=[];
  if(v){if(failed(v.disclosure.state))notes.push(whyText(v.disclosure.state)+'.');if(v.disclosure.stale)notes.push('공시는 이전에 받은 자료예요.');if([...v.days.values()].some(d=>d.newsState!=='ok'))notes.push('일부 뉴스를 받지 못했어요.');if([...v.days.values()].some(d=>d.newsStale))notes.push('일부 뉴스는 이전에 받은 자료예요.')}
  else if(result)notes.push(result.message);else if(days.length)notes.push('공시와 뉴스를 확인하고 있어요.');
  state.textContent=notes.join(' ');state.hidden=!notes.length;
  const retry=result&&(!v||notes.length>0&&(failed(v.disclosure.state)&&!['KEY_MISSING','KEY_INVALID','CONTACT_MISSING'].includes(v.disclosure.state)||v.disclosure.stale||[...v.days.values()].some(d=>d.newsState!=='ok'||d.newsStale)));
  if(retry){const b=node('button','다시 확인');b.type='button';b.addEventListener('click',()=>{void load(true)});list.append(b)}
  foot.textContent=days.length?'고른 기준: 하루 3% 이상이면서 이 기간 평균 등락폭의 2배 이상인 날(최대 '+RULE.MAX+'일). 출처: '+(market==='KR'?'DART 전자공시':'미국 SEC')+', Google 뉴스 검색.':'이 기간에는 평소보다 크게 움직인 날(하루 3% 이상이면서 평균 등락폭의 2배 이상)이 없어요.';
 }
 async function load(force=false){
  if(!alive||!days.length)return;const n=++serial;if(force){result=null;draw()}
  const v=await reader.read({symbol,market,name:asName,days},{force});
  if(!alive||n!==serial)return;result=v;draw();
 }
 return Object.freeze({element:box,symbol,opened:openDays,
  // 차트가 정해진 뒤 한 번 부른다(잠정 봉이 붙으면 그 뒤).
  show(next){if(!alive)return Promise.resolve();days=next.slice();result=null;draw();return load()},
  mark(next){if(!alive)return;days=next.slice();result=null;draw()},
  pick(day){picked=day;for(const [d,e] of rows){const on=d===day;if(on){e.open=true;e.dataset.on='1'}else delete e.dataset.on}const e=rows.get(day);if(e){e.scrollIntoView?.({block:'nearest',behavior:'smooth'});e.children[0]?.focus?.({preventScroll:true})}},
  destroy(){alive=false;serial++}});
}
const api=Object.freeze({RULE,pickDays,markText,searchName,summary,whyText,clean,create,shared,panel});
if(typeof module==='object'&&module.exports)module.exports=api;
root.MYInvestMoveReasonsV1=api;
})(typeof globalThis!=='undefined'?globalThis:this);
