// '내 종목 소식': 보유 종목의 공시·뉴스를 5분 예약 실행 때 모아 종목별로 쌓고, 위험 공시는 텔레그램으로 한 번만 알린다.
// - 주인이 화면에서 켰을 때만 종목코드·이름·찾을 이름을 저장한다. 수량·평단·금액·계좌는 받지도 저장하지도 않는다. 끄면 모두 지운다.
// - 목록에서 빠진 국내 종목은 모아 둔 소식을 바로 지우고, 언제부터 갖고 있었는지(코드·날짜)만 7일 남긴다. 계좌를 못 읽어 잠깐 빠졌다 돌아온 종목의 그 사이 위험 공시를 알리기 위해서다.
// - 저장은 이 기능만 쓰는 별도 Durable Object(my-stock-news-v1)다. D1에는 쓰지 않고, 알림 글을 만들 때 손절가·현재가만 읽는다.
// - 공시는 시장 전체의 '하루 목록'을 받아 보유 종목만 남긴다. DART에는 어떤 종목을 가졌는지 드러나지 않는다. 뉴스 검색에는 종목 이름이 들어간다(계정 정보 없음).
// - Google이 서버를 막은 동안에는, 주인이 화면을 열었을 때(fill) 로그인 확인을 마친 중계가 사용자의 구글 스크립트로 대신 읽어 넣는다.
//   예약 실행에는 로그인 정보가 없어 그 길을 쓰지 못한다.
// - 받지 못한 것은 '없음'으로 적지 않는다. 다 읽지 못한 날은 다 읽을 때까지 다시 읽는다.
import {plainText,wordsOf} from './ai-market-brief.mjs';
import {DART_HEADERS,DART_STATUS,MOVE,addDays,askOf,blocked,codeOf,compact,dartKey,dayMs,detailOf,discRank,fail,feedOf,flat,gasWhy,get,json,kstDay,newsUrl,pickNews,riskOf,searchNews,stockOnly} from './move-reasons.mjs';
import {createAlerts,sendTelegram,telegramProblem} from './krx-alerts.mjs';

export const NEWS_OBJECT='my-stock-news-v1';
export const LIMITS=Object.freeze({STOCKS:80,NAMES:4,NAME_LEN:40,BACK_DAYS:14,PAGES_RUN:18,PAGES_AT_ONCE:3,PAGE_BYTES:3e6,DISC_KEEP:120,DISC_DAYS:200,NEWS_KEEP:60,NEWS_GROUP:40,NEWS_DAYS:90,NEWS_PER_RUN:2,NEWS_GAP_MS:45*60000,NEWS_FIRST_DAYS:14,NEWS_BACK_DAYS:3,GAS_PER_FILL:3,
 REST_MS:10*60000,QUOTA_REST_MS:60*60000,RUN_MS:20000,ALERT_LINES:8,ALERT_DAY:30,ALERT_TRIES:8,ALERT_DAYS:7,NIGHT_FROM:23,NIGHT_TO:7,OUT_DAYS:60,SHOW_DISC:12,SHOW_NEWS:8,SHOW_DAYS:30,RISK_DAYS:90});
const KR=/^[0-9][0-9A-Z]{5}$/,US=/^[A-Z][A-Z.]{0,7}$/,NAME=/^[^\u0000-\u001f"<>\\]+$/;
const text=(v,min,max)=>typeof v==='string'&&v===v.trim()&&v.length>=min&&v.length<=max&&NAME.test(v);
// 화면이 보낸 요청 검사(중계와 객체가 같은 규칙을 쓴다). 정해 둔 것 말고 다른 값(수량·금액 등)이 섞이면 통째로 거절한다.
export function newsShape(v){
 if(!v||typeof v!=='object'||Array.isArray(v))return null;const keys=Object.keys(v).sort().join('|');
 if(v.op==='read'||v.op==='off'||v.op==='fill')return keys==='op'?{op:v.op}:null;
 if(v.op==='one')return keys==='code|op'&&typeof v.code==='string'&&(KR.test(v.code)||US.test(v.code))?{op:'one',code:v.code}:null;
 if(v.op!=='save'||keys!=='alert|list|op'||typeof v.alert!=='boolean'||!Array.isArray(v.list)||!v.list.length||v.list.length>LIMITS.STOCKS)return null;
 const seen=new Set(),list=[];
 for(const x of v.list){
  if(!x||typeof x!=='object'||Object.keys(x).sort().join('|')!=='code|etf|market|name|names'||typeof x.etf!=='boolean'||!['KR','US'].includes(x.market)||typeof x.code!=='string'||!(x.market==='KR'?KR:US).test(x.code)||seen.has(x.code)||!text(x.name,1,LIMITS.NAME_LEN))return null;
  if(!Array.isArray(x.names)||!x.names.length||x.names.length>LIMITS.NAMES||new Set(x.names).size!==x.names.length||!x.names.every(n=>text(n,2,LIMITS.NAME_LEN)))return null;
  seen.add(x.code);list.push({code:x.code,name:x.name,market:x.market,etf:x.etf,names:x.names.slice()});
 }
 return {op:'save',alert:v.alert,list};
}
// 우선주의 공시는 보통주(끝자리 0) 회사 이름으로 나온다.
const baseOf=c=>/0$/.test(c)?c:c.slice(0,5)+'0';
export const discLink=no=>'https://dart.fss.or.kr/dsaf001/main.do?rcpNo='+no;
// 하루치 시장 전체 공시 목록 한 쪽(순수). 상장 종목코드가 있는 줄만 남긴다.
export function dayRows(j){
 const st=String(j?.status??'');if(st==='013')return {rows:[],pages:0,total:0};
 if(st!=='000')throw fail(DART_STATUS[st]||(/^\d{3}$/.test(st)?'SOURCE_'+st:'FORMAT'));
 const total=Number(j.total_count),pages=Number(j.total_page);if(!Array.isArray(j.list)||!Number.isSafeInteger(total)||!Number.isSafeInteger(pages)||total<0||pages<1)throw fail('FORMAT');
 const rows=[];let read=0;for(const r of j.list){
  const no=String(r?.rcept_no??''),d=String(r?.rcept_dt??'').replace(/^(\d{4})(\d\d)(\d\d)$/,'$1-$2-$3'),t=plainText(String(r?.report_nm??''),90),code=String(r?.stock_code??'').trim();
  if(!/^\d{14}$/.test(no)||!Number.isFinite(dayMs(d))||!t)continue;read++;if(KR.test(code))rows.push({code,no,d,t});
 }
 if(j.list.length&&!read)throw fail('FORMAT');
 return {rows,pages,total};
}
// 글자를 다듬을 때 [기재정정]의 대괄호가 둥근 괄호로 바뀌므로 둘 다 본다.
const FIX=/^(?:[\[(](?:기재|첨부|발행조건)?(?:정정|추가|변경|확정|연장결정|연장)[^\])]*[\])]\s*)+/;
const same=t=>t.replace(FIX,'').replace(/\s/g,'');
// 제목 속 금액·비율·수량(순수). '1조2000억'과 '1.2조'는 같은 값으로 읽는다. '7만전자'처럼 단위 없는 '만'은 금액으로 보지 않는다.
const SCALE={조:1e12,억:1e8,만:1e4,천:1e3,백:100},UNIT='원|달러|유로|엔(?![가-힣])|위안|%p?|퍼센트|주(?!년|간|차|가|주|식)|명(?!품)|척|톤|배(?!당|터|임)|분기|상(?![장승한반위향금])|공장',AMOUNT=new RegExp('(\\d[\\d,]*(?:\\.\\d+)?)((?:조|억|만|천|백)*)\\s?('+UNIT+')?','g');
// '1천200억', '3백50억'처럼 천·백을 붙여 쓴 수는 먼저 '1200억', '350억'으로 고쳐 읽는다.
const MIXED=new RegExp('(?<![\\d.,])(?:(\\d)천)?(?:(\\d)백)?(\\d{1,3})?(?=\\s?(?:조|억|만|'+UNIT+'))','g');
const plainNumber=(m,a,b,c)=>!(a&&(b||c)||b&&c)||b&&c?.length>2?m:String((a||0)*1000+(b||0)*100+Number(c||0));
export function amountsOf(title){
 title=String(title).replace(MIXED,plainNumber);
 const out=new Map(),put=(k,v)=>(out.get(k)||out.set(k,[]).get(k)).push(v);let cur=null;
 const flush=()=>{if(cur){const u=cur.unit||(cur.top>=1e8?'원':null);if(u)put(u==='퍼센트'||u==='%p'?'%':u,cur.v)}cur=null};
 for(const m of title.matchAll(AMOUNT)){
  const scale=[...m[2]].reduce((a,c)=>a*SCALE[c],1),v=Number(m[1].replace(/,/g,''))*scale,unit=m[3]||null,joined=cur&&!cur.unit&&m.index-cur.end<=1&&cur.top>scale&&cur.top>=1e4&&!/^(?:%|퍼센트|분기|상|공장|배)/.test(unit||'');
  if(joined){cur.v+=v;cur.unit=unit}else{flush();cur={v,top:scale,unit}}cur.end=m.index+m[0].length;
 }
 flush();for(const m of title.matchAll(/\$\s?(\d[\d,]*(?:\.\d+)?)\s?(trillion|billion|million|bn|[TBMK])?\b/gi))put('달러',Number(m[1].replace(/,/g,''))*({t:1e12,b:1e9,m:1e6,k:1e3}[(m[2]||'')[0]?.toLowerCase()]||1));
 return out;
}
// 같은 값인지: 어림한 표기(1198억과 1200억, 3.4%와 3%)는 같은 값으로 본다.
const near=(k,a,b)=>k==='%'?a===b||(Number.isInteger(a)||Number.isInteger(b))&&Math.abs(a-b)<.5:Math.abs(a-b)<=Math.max(a,b)*.01;
// 있고 없음이 다르면 다른 소식인 말, 방향이 서로 다르면 다른 소식인 말.
const TURN=[/해지|취소|철회|무산|파기|백지화|불발|결렬|좌초|포기|cancel|terminat|scrap|withdraw/i,/실패|탈락|부결|기각|반려|거절|거부|불허|불승인|미승인|fail|reject/i,/중단|정지|보류|연기(?!금)|지연|halt|suspend|delay/i,/해제|재개|해소|resum/i,/부인|사실무근|해명|반박|den(?:y|ies|ied)/i];
const SIDES=[[/급증|급등|상승|상향|증가|흑자|호조|최대(?!주주)|신고가|상한가|강세|늘어|늘었|늘린|확대|올라|올랐|개선|반등|증액|폭등|surge|jump|soar|\brise|gain|rall|raise|upgrade/i,/급감|급락|하락|하향|감소|적자|부진|최저|신저가|하한가|약세|줄어|줄었|줄인|축소|악화|폭락|감액|쇼크|plunge|drop|\bfall|slump|tumble|\bcut|downgrade/i],[/이익/,/손실/],[/매수/,/매도/],[/승소/,/패소/],[/유죄/,/무죄/],[/찬성/,/반대/],[/상회|웃돌|\bbeat/i,/하회|밑돌|\bmiss/i]];
// 같은 날 같은 방향의 주가 기사는 쓴 시각에 따라 등락률만 다르다('장중 5% 급등', '7% 급등'). 실적·지분처럼 다른 비율일 수 있는 말이 있으면 비율을 그대로 비교한다.
const PRICE=[/급등|상승|강세|폭등|반등|오름세|올라|올랐|뛰어|뛰었|상한가|↑|surge|jump|soar|\brise|gain|rall/i,/급락|하락|약세|폭락|내림세|내려|내렸|떨어|하한가|↓|plunge|drop|\bfall|slump|tumble/i];
const OTHER=/이익|영업익|순익|\beps\b|값|고정가|판가|운임|지수|코스피|코스닥|나스닥|다우|\d\s?(?:거래)?일\s?(?:간|째|연속|새|만에)|손실|매출|실적|수출|수입|판매|수주|주문|지분|배당|점유|비중|목표|금리|관세|가격|단가|원가|요금|생산|가동|수율|임금|연봉|성장|할인|환율|전년|전분기|올해|연초|분기|한\s?달|개월|일주일|이번\s?주|주간|공모가|earning|profit|revenue|sales|stake|dividend|target|price|tariff|margin|growth|year|month|week|quarter/i;
const sameMove=(a,b)=>!OTHER.test(a)&&!OTHER.test(b)&&PRICE.some((r,i)=>r.test(a)&&r.test(b)&&!PRICE[1-i].test(a)&&!PRICE[1-i].test(b));
// 비율을 뺀 낱말이 모두 같은지.
const onlyRate=(a,b)=>{const f=m=>[...m.keys()].filter(k=>!k.endsWith('%')).sort().join(' ');return f(a)===f(b)};
// 낱말이 많이 겹쳐도 뜻이 갈리거나 금액이 다른 두 제목인지(순수). sameDay는 두 기사가 한국 날짜로 같은 날 나왔는지.
export function clash(a,b,sameDay=false){
 if(TURN.some(r=>r.test(a)!==r.test(b)))return true;
 for(const s of SIDES){const [x,y]=[a,b].map(t=>s.map(r=>+r.test(t)).join(''));if(x!=='00'&&y!=='00'&&x!==y)return true}
 const x=amountsOf(a),y=amountsOf(b),move=sameDay&&sameMove(a,b);for(const [k,v] of x)if(y.has(k)&&!(move&&k==='%')&&!v.some(p=>y.get(k).some(q=>near(k,p,q))))return true;
 return false;
}
// 같은 사건 기사 묶기(순수): 제목이 같거나, 이틀 안에 나온 두 제목의 뜻 있는 낱말이 종목 이름을 빼고도 6할 넘게 겹치면 한 줄로 두고 건수만 센다.
// 낱말이 적은 '장중 5% 급등' 같은 제목은 같은 날 등락률만 다를 때 묶는다.
// 뜻이 갈리는 말이나 금액이 다르면 묶지 않는다. 그 목록이 다 막지는 못하므로, 묶인 줄에는 가장 나중 기사(l)도 남겨 함께 보여 준다.
export function mergeNews(old,fresh,names){
 const own=new Set(names.flatMap(n=>[...wordsOf(n).keys()]));
 const words=t=>{const m=wordsOf(t);for(const k of [...m.keys()])if(own.has(k)||names.some(n=>n.toLowerCase()===k))m.delete(k);return m};
 const out=old.map(x=>({...x})),bag=out.map(x=>words(x.t)),keys=new Map(out.map(x=>[flat(x.t).slice(0,40),x])),apart=(o,x)=>clash(o.t,x.t,kstDay(o.at)===kstDay(x.at));let changed=false;
 for(const x of fresh.slice().sort((a,b)=>a.at-b.at)){
  const k=flat(x.t).slice(0,40),twin=keys.get(k);if(twin&&!clash(twin.t,x.t)||out.some(o=>o.u===x.u||o.l?.u===x.u||(o.k||[]).includes(k)))continue;
  const w=words(x.t),sum=[...w.values()].reduce((a,b)=>a+b,0);let hit=null;
  for(let i=0;i<out.length&&!hit;i++){if(Math.abs(out[i].at-x.at)>2*86400000)continue;let s=0,o=0;for(const [q,n] of bag[i]){o+=n;if(w.has(q))s+=n}if((s>=2&&s/Math.max(1,Math.min(sum,o))>=.6||s>=1&&onlyRate(bag[i],w)&&kstDay(out[i].at)===kstDay(x.at)&&sameMove(out[i].t,x.t))&&!apart(out[i],x)&&!(out[i].l&&apart(out[i].l,x)))hit=out[i]}
  // 묶인 기사는 열쇠만 남겨 다음에 또 세지 않는다. 열쇠가 가득 차면 더 세지 않고 가장 나중 기사만 바꾼다.
  if(hit){
   if((hit.k||[]).length<LIMITS.NEWS_GROUP){hit.n=(hit.n||1)+1;hit.k=[...(hit.k||[]),k];changed=true}
   if(x.at>(hit.l||hit).at){hit.l={t:x.t,s:x.s,at:x.at,u:x.u};changed=true}continue;
  }
  changed=true;const row={t:x.t,s:x.s,at:x.at,u:x.u};out.push(row);bag.push(w);keys.set(k,row);
 }
 return {rows:out.sort((a,b)=>b.at-a.at),changed};
}
// 밤(한국시간 23시~다음 날 7시 전)이면 알림을 다시 보내기 시작하는 시각, 낮이면 null(순수).
export function nightEnd(at){const kst=at+9*3600000,hour=new Date(kst).getUTCHours();return hour>=LIMITS.NIGHT_TO&&hour<LIMITS.NIGHT_FROM?null:(Math.floor(kst/86400000)+(hour>=LIMITS.NIGHT_FROM?1:0))*86400000+(LIMITS.NIGHT_TO-9)*3600000}
const won=n=>Math.round(n).toLocaleString('ko-KR')+'원';
const md=d=>Number(d.slice(5,7))+'/'+Number(d.slice(8,10));
// 알림 글(순수). 손절가는 알림 설정에 직접 정해 둔 값만 쓴다. 평단은 서버에 없으므로 나머지는 앱의 손절 점검으로 안내한다.
export function alertText(items,{more=0,again=false}={}){
 const lines=items.map(x=>{
  const s=x.stop,p=x.price,stop=!s?null:p?p<=s?'현재 '+won(p)+' · 손절가 '+won(s)+' 아래':'현재 '+won(p)+' · 손절가 '+won(s)+'까지 '+((p-s)/p*100).toFixed(1)+'%':'손절가 '+won(s)+' (현재가 확인 못 함)';
  return '['+x.z+'] '+x.names.join(', ')+' · '+md(x.d)+' 접수\n'+x.t+(stop?'\n'+stop:p?'\n현재 '+won(p)+' · 정한 손절가 없음':'')+'\n'+discLink(x.no);
 });
 return (again?'[다시 보냄] ':'')+'MY INVEST 위험 공시 '+items.length+'건\n\n'+lines.join('\n\n')+(more?'\n\n그 밖에 '+more+'건은 이어서 보냅니다.':'')+'\n\n앱 홈의 조회 자산 칸에서 손절 점검을 확인하세요. 공시 제목만 보고 고른 것이라 내용은 원문에서 확인해야 합니다.';
}

export async function myNewsOp({storage,env={},input,lock={},fetchImpl=fetch,now=Date.now}){
 const cut=x=>addDays(kstDay(now()),-x),hold=()=>storage.get('hold'),recent=h=>Object.entries(h?.left||{}).filter(([,x])=>x.d>=cut(LIMITS.ALERT_DAYS));
 if(input?.op==='run')return lock.run??=run().finally(()=>{lock.run=null});
 // 아래 둘은 중계만 부른다(newsShape가 화면에서 온 요청을 막음).
 if(input?.op==='ask')return askGas();
 if(input?.op==='feed')return feedGas(input);
 const q=newsShape(input);if(!q||q.op==='fill')return {status:'invalid'};
 if(q.op==='off'){const keys=[...(await storage.list({prefix:''})).keys()];for(let i=0;i<keys.length;i+=100)await storage.delete(keys.slice(i,i+100));return {status:'ok',on:false}}
 if(q.op==='save')return save(q);
 return show(q.op==='one'?q.code:null);

 async function save({list,alert}){
  const was=await hold(),day=kstDay(now()),old=new Map((was?.list||[]).map(x=>[x.code,x])),left=recent(was),kept=new Map(left),next=list.map(x=>({...x,since:(old.get(x.code)||kept.get(x.code))?.since||day}));
  // 새 종목이 있으면 지난 두 주를 다시 훑어 그 종목의 공시를 채운다(이미 받은 것은 접수번호로 걸러진다).
  const fresh=next.some(x=>x.market==='KR'&&!x.etf&&!old.has(x.code)),gone=[...old.keys()].filter(c=>!next.some(x=>x.code===c));
  // 잠깐 빠졌다 돌아온 종목은 처음 넣은 날을 잇는다. 정말 판 종목은 돌아오지 않으므로 알리지 않고, 7일이 지나면 지운다.
  const away=[...left,...gone.map(c=>old.get(c)).filter(x=>x.market==='KR'&&!x.etf).map(x=>[x.code,{since:x.since,d:day}])].filter(([c])=>!next.some(x=>x.code===c)).slice(-LIMITS.STOCKS);
  // 밤에 알림을 껐다가 그 밤 안에 다시 켜면(자정을 넘어도) 모아 둔 것을 이어서 보낸다.
  const paused=was?.alert?{since:was.alertSince,at:now()}:was?.paused,night=nightEnd(now()),resume=!was?.alert&&paused&&night!==null&&nightEnd(paused.at)===night?paused.since:day;
  const value={at:now(),gen:(was?.gen||0)+1,start:was?.start||now(),alert,alertSince:alert?(was?.alert?was.alertSince:resume):null,list:next,...(away.length?{left:Object.fromEntries(away)}:{}),...(!alert&&paused?{paused}:{})};
  await Promise.all([storage.put('hold',value),...(fresh?[storage.delete('days')]:[]),...(gone.length?[storage.delete(gone.map(c=>'feed:'+c))]:[])]);
  return show(null);
 }
 async function show(code){
  const h=await hold();if(!h)return {status:'ok',on:false,telegram:telegramProblem(env)===null,dart:dartKey(env)?'ok':dartKey(env)===null?'KEY_MISSING':'KEY_INVALID'};
  const [days,disc,news,out,feeds]=await Promise.all([storage.get('days'),storage.get('disc'),storage.get('news'),storage.get('out'),storage.list({prefix:'feed:'})]),key=dartKey(env),today=kstDay(now()),all=Object.values(out||{}),held=new Set(h.list.map(x=>x.code));
  const from=cut(LIMITS.SHOW_DAYS),risky=cut(LIMITS.RISK_DAYS),waiting=[];for(let i=0;i<=LIMITS.BACK_DAYS;i++)if(!days?.[addDays(today,-i)]?.done)waiting.push(addDays(today,-i));
  const stocks=h.list.filter(x=>!code||x.code===code).map(x=>{
   const f=feeds.get('feed:'+x.code)||{},d=f.d||[],n=f.n||[],sd=code?d:d.filter(r=>r.d>=from||r.z&&r.d>=risky).slice(0,LIMITS.SHOW_DISC),sn=code?n:n.filter(r=>r.at>=dayMs(from)-9*3600000).slice(0,LIMITS.SHOW_NEWS);
   return {code:x.code,name:x.name,market:x.market,etf:x.etf,names:x.names,since:x.since,news:{at:f.nat||null,state:f.nat&&!f.nw?'ok':f.nw||'WAIT',...(stockOnly(x.names,x.market)?{stockOnly:true}:{})},
    d:sd.map(r=>({no:r.no,d:r.d,t:r.t,r:r.r,...(r.z?{z:r.z,...(out?.[r.no]?{a:out[r.no].st}:{})}:{})})),n:sn.map(({t,s,at,u,l,n:c})=>({t,s,at,u,...(MOVE.test(t)||l&&MOVE.test(l.t)?{m:1}:{}),...(c>1?{n:c}:{}),...(l?{l}:{})})),more:d.length-sd.length+n.length-sn.length};
  });
  return {status:'ok',on:true,at:now(),saved:h.at,start:h.start,alert:h.alert,telegram:telegramProblem(env)===null,
   // 오늘 목록을 끝까지 읽은 적이 있어야 '없음'이라고 할 수 있다. wait: 아직 다 읽지 못한 날 수.
   disclosure:{state:key===null?'KEY_MISSING':key===false?'KEY_INVALID':disc?.why||(days?.[today]?.okAt?'ok':'WAIT'),okAt:days?.[today]?.okAt||disc?.okAt||null,...(disc?.why&&disc.detail?{detail:disc.detail}:{}),wait:waiting.filter(d=>d!==today).length,from:cut(LIMITS.BACK_DAYS)},
   news:{state:news?.why&&news.until>now()?news.why:'ok',...(news?.detail&&news.until>now()?{detail:news.detail}:{})},alerts:{pending:all.filter(x=>(x.st==='pending'||x.st==='sending')&&x.codes.some(c=>held.has(c))).length,failed:all.filter(x=>x.st==='failed').length,until:h.alert?nightEnd(now()):null},stocks};
 }

 // ── 5분 예약 실행 ──
 async function run(){
  const h=await hold();if(!h)return {status:'off'};
  const gone=recent(h);if(gone.length<Object.keys(h.left||{}).length){h.left=Object.fromEntries(gone);await storage.put('hold',h)}
  const end=now()+LIMITS.RUN_MS,left=()=>end-now(),out={status:'ok'};
  // 도는 사이에 끄거나 목록을 바꿨으면 옛 목록으로 쓰거나 보내지 않는다.
  const live=async()=>(await hold())?.gen===h.gen;
  out.disc=await disclosures(h,left,live);out.alert=await alerts(h,live);out.news=await newsRound(h,left,live);
  return out;
 }
 async function disclosures(h,left,live){
  const key=dartKey(env);if(!key)return key===null?'KEY_MISSING':'KEY_INVALID';
  const codes=new Map();for(const x of h.list)if(x.market==='KR'&&!x.etf){const b=baseOf(x.code);for(const c of new Set([b,x.code]))(codes.get(c)||codes.set(c,[]).get(c)).push(x.code)}
  if(!codes.size)return 'none';
  const state=await storage.get('disc')||{};if(state.until>now()&&!(state.why==='REDIRECT'&&state.detail===undefined))return state.why;
  // 밤과 주말에는 새 공시가 거의 없어 30분에 한 번만 본다. 마지막 확인 뒤 25분이 지났는지로 정해 예약이 밀려도 빠지지 않는다.
  const kst=new Date(now()+9*3600000),hour=kst.getUTCHours(),quiet=hour<7||hour>=21||[0,6].includes(kst.getUTCDay()),today=kstDay(now());
  let days=await storage.get('days')||{},pages=0;
  const url=(d,n)=>'https://opendart.fss.or.kr/api/list.json?crtfc_key='+key+'&bgn_de='+compact(d)+'&end_de='+compact(d)+'&sort=date&sort_mth=desc&page_count=100&page_no='+n;
  const page=async(d,n)=>{pages++;return dayRows(json(await get(fetchImpl,url(d,n),{headers:DART_HEADERS,max:LIMITS.PAGE_BYTES,ms:left()-2500})))};
  const keep=async(d,rows,next)=>{
   if(!await live())return false;const by=new Map();for(const r of rows)for(const c of codes.get(r.code)||[])(by.get(c)||by.set(c,[]).get(c)).push(r);
   const writes=[];for(const [c,list] of by){
    const f=await storage.get('feed:'+c)||{},had=new Set((f.d||[]).map(r=>r.no)),add=[];for(const r of list)if(!had.has(r.no)){had.add(r.no);const z=riskOf(r.t);add.push({no:r.no,d:r.d,t:r.t,r:discRank(r.t),...(z?{z}:{})})}
    if(add.length)writes.push(['feed:'+c,{...f,d:[...add,...(f.d||[])].filter(r=>r.d>=cut(LIMITS.DISC_DAYS)).sort((a,b)=>a.d<b.d?1:a.d>b.d?-1:a.no<b.no?1:-1).slice(0,LIMITS.DISC_KEEP)}]);
   }
   // 위의 읽기 사이에 끄기가 끼어들었을 수 있어 쓰기 바로 앞에서 다시 본다.
   if(!await live())return false;days={...days,[d]:next};await Promise.all([...writes.map(([k,v])=>storage.put(k,v)),storage.put('days',days)]);return true;
  };
  // 하루를 끝까지 읽는다. 쪽이 많으면 다음 실행에서 이어 읽고, 읽는 사이 건수가 늘었으면 다시 읽는다.
  const readDay=async d=>{
   const was=days[d]||{},first=await page(d,1),over=today>d;
   // 건수가 그대로면 첫 쪽만 남기고 넘어간다. 그래도 한 시간에 한 번은 끝까지 다시 읽는다.
   if(!was.next&&was.total===first.total&&now()-(was.full||0)<3600000&&!over)return keep(d,first.rows,{total:first.total,okAt:now(),full:was.full});
   let from=was.next&&was.next<=first.pages?was.next:2,start=was.next?was.start:first.total,sat=was.next?was.sat:now(),rows=first.rows.slice(),n=from;
   while(n<=first.pages){
    if(pages>=LIMITS.PAGES_RUN||left()<5000){await keep(d,rows,{...(was.okAt?{okAt:was.okAt}:{}),start,sat,next:n});return null}
    const batch=[];for(let i=0;i<LIMITS.PAGES_AT_ONCE&&n<=first.pages&&pages<LIMITS.PAGES_RUN;i++)batch.push(page(d,n++));
    for(const v of await Promise.all(batch))rows.push(...v.rows);
   }
   return keep(d,rows,start===first.total?{total:first.total,okAt:now(),full:now(),...(over?{done:true}:{})}:{okAt:sat});
  };
  try{
   let whole=true;
   if(!quiet||!(now()-(days[today]?.okAt||0)<25*60000)||days[today]?.next)whole=await readDay(today);
   // 남는 여유로 아직 다 읽지 못한 지난날을 최근 것부터 하루씩 채운다. 서버가 며칠 쉬었어도 여기서 빠진 공시를 찾는다.
   const old=whole===false?null:Array.from({length:LIMITS.BACK_DAYS},(_,i)=>addDays(today,-1-i)).find(d=>!days[d]?.done);
   if(old&&pages<LIMITS.PAGES_RUN-2&&left()>7000)await readDay(old);
   if(!await live())return 'changed';
   const trim=Object.fromEntries(Object.entries(days).filter(([d])=>d>=cut(LIMITS.BACK_DAYS+1)));if(Object.keys(trim).length<Object.keys(days).length){days=trim;await storage.put('days',days)}
   if(state.why||!state.okAt||now()-state.okAt>6*3600000)await storage.put('disc',{okAt:now()});return 'ok';
  }catch(e){
   const why=codeOf(e);if(await live())await storage.put('disc',{okAt:state.okAt||null,why,detail:detailOf(e),until:now()+(/^KEY_|^QUOTA$/.test(why)?LIMITS.QUOTA_REST_MS:/^HTTP_(?:403|429)$|^REDIRECT$/.test(why)?LIMITS.REST_MS:0)});return why;
  }
 }
 // 위험 공시 알림. 보낼 것은 쌓아 둔 공시에서 매번 다시 추려, 앞 실행이 중간에 끊겨도 빠지지 않는다. 접수번호마다 한 번만 보낸다.
 async function alerts(h,live){
  if(!h.alert)return 'off';
  const today=kstDay(now()),was=await storage.get('out')||{},out=Object.fromEntries(Object.entries(was).filter(([,x])=>x.d>=cut(LIMITS.OUT_DAYS))),found=new Map();let dirty=false;
  for(const x of h.list){
   if(x.market!=='KR'||x.etf)continue;const f=await storage.get('feed:'+x.code),from=[x.since,h.alertSince,cut(LIMITS.ALERT_DAYS)].sort().at(-1);
   for(const r of f?.d||[]){if(!r.z||r.d<from)continue;const k=found.get(r.no);if(k)k.codes.push(x.code);else found.set(r.no,{...r,base:baseOf(x.code),codes:[x.code]})}
  }
  for(const [no,r] of [...found].sort((a,b)=>a[1].d<b[1].d?-1:a[1].d>b[1].d?1:a[0]<b[0]?-1:1)){
   // 먼저 적어 둔 뒤에 같은 회사의 다른 종목(우선주 등)을 넣었으면 그 종목도 함께 적는다.
   const had=out[no];if(had){if(/^(?:pending|skip)$/.test(had.st)&&r.codes.some(c=>!had.codes.includes(c))){had.codes=[...new Set([...had.codes,...r.codes])];dirty=true}continue}dirty=true;
   // 이미 알린 공시의 [기재정정]은 다시 울리지 않고 카드에만 남긴다.
   const dup=FIX.test(r.t)&&Object.values(out).some(x=>x.base===r.base&&same(x.t)===same(r.t)&&x.st!=='failed');
   out[no]={d:r.d,t:r.t,z:r.z,base:r.base,codes:r.codes,st:dup?'skip':'pending',at:now(),tries:0};
  }
  // 보내는 중에 끊긴 것은 갔는지 알 수 없어 '다시 보냄'을 붙여 한 번만 더 보낸다.
  for(const x of Object.values(out))if(x.st==='sending'){dirty=true;if(x.again)x.st='failed';else{x.st='pending';x.again=true}}
  // 알림을 껐다가 나중에 다시 켰으면 켠 날보다 앞의 것은 보내지 않는다. 목록에서 빠진 종목의 것은 지우지 않고 두었다가 돌아오면 보내고, 7일이 지나면 지운다.
  const held=new Set(h.list.map(x=>x.code)),mine=x=>x.codes.filter(c=>held.has(c)),twin=(a,b)=>a.base===b.base&&same(a.t)===same(b.t);
  for(const [no,x] of Object.entries(out).sort((a,b)=>a[0]<b[0]?-1:1))if(x.st==='pending'&&(x.d<h.alertSince||!mine(x).length&&x.d<cut(LIMITS.ALERT_DAYS))){
   dirty=true;delete out[no];const rest=Object.values(out).filter(y=>twin(x,y));
   // 지운 것 때문에 알리지 않기로 한 [기재정정]이 있고 알린 것이 하나도 없으면, 그 정정을 대신 알린다.
   if(!rest.some(y=>/^(?:pending|sending|sent)$/.test(y.st))){const y=rest.find(y=>y.st==='skip'&&y.d>=h.alertSince);if(y)Object.assign(y,{st:'pending',at:now()})}
  }
  const save=async()=>{if(!await live())return false;await storage.put('out',out);return true};
  const queue=Object.entries(out).filter(([,x])=>x.st==='pending'&&mine(x).length&&!(x.wait>now()));
  // 밤에는 찾아서 적어 두기만 한다. 보낸 횟수와 하루 상한을 쓰지 않으므로 7시 뒤 첫 실행부터 그대로 이어 보낸다.
  const why=!queue.length?'quiet':telegramProblem(env)?'unset':nightEnd(now())!==null?'night':null;
  if(why){if(dirty&&!await save())return 'changed';return why}
  const count=await storage.get('sent')||{};if(count.day===today&&count.n>=LIMITS.ALERT_DAY){if(dirty)await save();return 'budget'}
  const again=queue.some(([,x])=>x.again),pick=(again?queue.filter(([,x])=>x.again):queue).slice(0,LIMITS.ALERT_LINES),names=new Map(h.list.map(x=>[x.code,x.name])),extra=await prices(pick.flatMap(([,x])=>mine(x)));
  for(const [,x] of pick)x.st='sending';
  if(!await save())return 'changed';await storage.put('sent',{day:today,n:(count.day===today?count.n:0)+1});
  const body=alertText(pick.map(([no,x])=>({no,...x,names:mine(x).map(c=>names.get(c)+'('+c+')'),...(extra.get(mine(x)[0])||{})})),{more:queue.length-pick.length,again});
  let ok=false,sure=true;try{ok=(await sendTelegram(env,body,fetchImpl)).http===200}catch{sure=false}
  for(const [,x] of pick){
   if(ok){x.st='sent';x.at=now()}
   // 거절 응답이면 가지 않은 것이 분명하니 간격을 두고 다시 보낸다. 하루가 지나도 안 되면 그만두되, 밤새 기다린 것도 한 번은 보내 본 뒤에 정한다. 응답이 없으면 갔을 수도 있어 한 번만 더 보낸다.
   else if(sure){x.st='pending';x.tries++;x.wait=now()+Math.min(6,x.tries)*5*60000;if(x.tries>=LIMITS.ALERT_TRIES&&now()-x.at>86400000)x.st='failed'}
   else if(x.again)x.st='failed';else{x.st='pending';x.again=true}
  }
  await save();return ok?'sent':'failed';
 }
 // 손절가(알림 설정)와 오늘 5분 기록의 마지막 값. 읽지 못해도 알림은 보낸다.
 async function prices(codes){
  const out=new Map(),db=env.MARKET_D1;if(typeof db?.prepare!=='function'||!codes.length)return out;
  try{for(const r of (await createAlerts({db}).readAll()).rules)if(codes.includes(r.code)&&r.stop>0)out.set(r.code,{stop:r.stop})}catch{}
  try{const list=[...new Set(codes)],r=await db.prepare('SELECT code,price,MAX(t) AS t FROM krx_tick_v1 WHERE day=? AND code IN ('+list.map(()=>'?').join(',')+') GROUP BY code').bind(kstDay(now()),...list).all();for(const x of r?.results||[])if(x.price>0)out.set(x.code,{...out.get(x.code),price:x.price})}catch{}
  return out;
 }
 function fromOf(f){return f.nat?addDays(kstDay(f.nat),-LIMITS.NEWS_BACK_DAYS):addDays(kstDay(now()),-LIMITS.NEWS_FIRST_DAYS)}
 function pick(x,from,feed){return pickNews(feed.list,x.names,[dayMs(from)-9*3600000,now()+600000],x.code,x.market,40)}
 async function take(x,fresh,why){
  const f=await storage.get('feed:'+x.code)||{},m=fresh?mergeNews(f.n||[],fresh,x.names):null;
  await storage.put('feed:'+x.code,{...f,nt:now(),nw:why,...(m?{nat:now(),n:m.rows.filter(r=>r.at>=now()-LIMITS.NEWS_DAYS*86400000).slice(0,LIMITS.NEWS_KEEP)}:{})});
 }
 // 구글 스크립트로 대신 읽을 종목(오래 못 받은 것부터 최대 3개). 직접 읽기가 막혔거나 지난번에 실패한 종목만, 45분에 한 번.
 async function askGas(){
  const h=await hold(),none={status:'ok',ask:[],left:0};if(!h)return none;
  if((await storage.get('newsgas'))?.until>now())return none;
  const shut=(await storage.get('news'))?.until>now(),due=[];
  for(const x of h.list){const f=await storage.get('feed:'+x.code)||{};if((f.nw||shut)&&now()-(f.nat||0)>=LIMITS.NEWS_GAP_MS)due.push([f.nat||0,x,f])}
  due.sort((a,b)=>a[0]-b[0]);
  return {status:'ok',ask:due.slice(0,LIMITS.GAS_PER_FILL).map(([,x,f])=>({code:x.code,from:fromOf(f),...askOf(newsUrl(x.names,[fromOf(f),kstDay(now())],x.code,x.market))})),left:Math.max(0,due.length-LIMITS.GAS_PER_FILL)};
 }
 async function feedGas({list}){
  const h=await hold();let good=0,why=null;
  for(const r of Array.isArray(list)?list.slice(0,LIMITS.GAS_PER_FILL):[]){
   const x=h?.list.find(x=>x.code===r?.code);if(!x)continue;
   if(typeof r.xml==='string'&&Number.isFinite(dayMs(r.from)))try{await take(x,pick(x,r.from,feedOf(r.xml)),null);good++;continue}catch(e){why=codeOf(e);continue}
   why=codeOf({code:r.fail});
  }
  if(!good&&why)await storage.put('newsgas',{why,until:now()+LIMITS.REST_MS});
  return {status:'ok',good,...(why?{why}:{})};
 }
 async function newsRound(h,left,live){
  const rest=await storage.get('news');if(rest?.until>now()&&!(rest.why==='REDIRECT'&&rest.detail===undefined))return rest.why;
  const wait=[];for(const x of h.list){const f=await storage.get('feed:'+x.code)||{},t=f.nt||0;if(now()-t>=LIMITS.NEWS_GAP_MS)wait.push([t,x])}
  wait.sort((a,b)=>a[0]-b[0]);let n=0,last='idle';
  for(const [,x] of wait.slice(0,LIMITS.NEWS_PER_RUN)){
   if(left()<3000)break;
   const today=kstDay(now()),from=fromOf(await storage.get('feed:'+x.code)||{});let fresh=null,why=null,detail='';
   try{fresh=pick(x,from,await searchNews(fetchImpl,newsUrl(x.names,[from,today],x.code,x.market),Math.min(5000,left()-1500)))}catch(e){why=codeOf(e);detail=detailOf(e)}
   if(!await live())return 'changed';
   await take(x,fresh,why);
   if(why&&blocked(why)){await storage.put('news',{why,detail,until:now()+LIMITS.REST_MS});return why}
   n++;last=why||'ok';
  }
  return last+(n?':'+n:'');
 }
}
// 중계 쪽 부르기: 별도 이름 객체로 넘기고, 실패하면 '확인 못 함'으로만 돌려준다.
export function newsCallerFor(namespace,ms=22000){
 return async input=>{try{const r=await namespace.get(namespace.idFromName(NEWS_OBJECT)).fetch('https://gate/my-news',{method:'POST',body:JSON.stringify(input),signal:AbortSignal.timeout(ms)});const v=r.ok?await r.json():null;return v&&typeof v.status==='string'?v:{status:'failed',reason:'READER'}}catch(e){return {status:'failed',reason:e?.name==='TimeoutError'?'TIMEOUT':'READER'}}};
}
// 화면이 부르는 fill: 막힌 종목의 검색말을 객체에 묻고, 구글 스크립트로 읽어 객체에 넣은 뒤 새 목록을 준다. readGas가 없으면 읽기만 한다.
export async function fillNews({call,readGas,left}){
 const a=readGas?await call({op:'ask'}):null,ask=Array.isArray(a?.ask)?a.ask:[];let done=null;
 if(ask.length&&left()>4000)done=await call({op:'feed',list:await Promise.all(ask.map(async x=>{
  let t;try{const r=await Promise.race([readGas({q:x.q,lang:x.lang}),new Promise((_,no)=>{t=setTimeout(()=>no(fail('TIMEOUT')),Math.min(10000,left()-3000))})]);return r?.success===true&&typeof r.body==='string'?{code:x.code,from:x.from,xml:r.body}:{code:x.code,fail:gasWhy(r)}}catch(e){return {code:x.code,fail:codeOf(e)}}finally{clearTimeout(t)}
 }))});
 // more: 이어서 부르면 더 채울 것이 있는지.
 return {...await call({op:'read'}),more:done?.good>0&&a.left>0};
}
// 예약 실행 한 번. 켜지 않았으면 객체가 저장본 하나만 보고 바로 끝난다.
export async function runStockNews(event,env){
 if(env?.MYINVEST_KRX_DISPLAY_ENABLED!=='true'||event?.cron!=='*/5 * * * *'||!Number.isSafeInteger(event?.scheduledTime)||typeof env.GATE?.idFromName!=='function')return {status:'held'};
 return newsCallerFor(env.GATE,26000)({op:'run'});
}
