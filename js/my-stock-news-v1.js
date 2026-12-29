/* MY INVEST V2 — '내 종목 소식' 카드(홈). 보유 종목의 공시와 뉴스를 종목별로 모아 중요한 것부터 보여 준다.
 * 모으고 알리는 일은 중계(stockNews)의 5분 예약이 한다. 사용자가 켤 때만 보유 종목의 코드·이름·찾을 이름을 서버에 저장하고,
 * 수량·평단·금액·계좌는 보내지 않는다. 손절선까지 남은 폭은 이 브라우저가 이미 읽어 둔 계좌 요약으로만 계산한다.
 * 확인하지 못한 것은 '없음'이라고 하지 않는다. 브라우저에는 보는 순서만 저장한다.
 */
(function(root){
'use strict';
const KR=/^[0-9][0-9A-Z]{5}$/,US=/^[A-Z][A-Z.]{0,7}$/,DAY=/^\d{4}-\d\d-\d\d$/;
const MAX=80,LOAD_MS=5*60000,RETRY_MS=60000,SYNC_MS=10*60000,LATE_MS=75*60000,FRESH_DAYS=14,READ_BACK=14,GROUP_MAX=40,SHOW_STOCKS=6,SHOW_ITEMS=2,SORT_KEY='myinvest_mynews_sort_v1';
const SORTS=Object.freeze({risk:'중요한 것 먼저',recent:'최신순',disc:'공시만',news:'뉴스만'});
const fin=v=>typeof v==='number'&&Number.isFinite(v),kstDay=ms=>new Date(ms+9*3600000).toISOString().slice(0,10);
const str=(v,n)=>typeof v==='string'?v.replace(/[\u0000-\u001f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g,' ').trim().slice(0,n):'';
const dayText=d=>Number(d.slice(5,7))+'/'+Number(d.slice(8)),stamp=ms=>{const d=new Date(ms+9*3600000).toISOString();return Number(d.slice(5,7))+'/'+Number(d.slice(8,10))+' '+d.slice(11,16)};
// 계좌 요약 → 서버에 보낼 목록(순수). 코드·시장·이름만. 종목이 확인되지 않은 줄은 빼고 몇 개인지만 센다.
// isEtf가 null이면(종목 유형 자료를 아직 받지 않음) unsure에 넣어, 서버에 이미 있는 유형을 바꾸지 않는다.
function listFrom(combined,{isEtf=()=>null,searchNames=root.MYInvestMoveReasonsV1?.searchNames}={}){
 const out=new Map(),unsure=[];let left=0;
 for(const r of Array.isArray(combined)?combined:[]){
  if(!r||r.draft===true||!(fin(r.quantity)&&r.quantity>0))continue;
  const code=String(r.code||''),market=r.market==='domestic'&&KR.test(code)?'KR':r.market==='overseas'&&r.currency==='USD'&&US.test(code)?'US':null;
  if(!market){left++;continue}if(out.has(code))continue;
  const name=(str(r.name,80).replace(/["<>\\]/g,' ').replace(/\s+/g,' ').trim().slice(0,40).trim())||code,names=(searchNames?.(name,code,market)||[]).filter(n=>n.length>=2&&n.length<=40).slice(0,4);
  const etf=isEtf(code,market);if(etf==null)unsure.push(code);
  out.set(code,{code,name,market,etf:etf===true,names:names.length?names:[code]});
 }
 return {list:[...out.values()].slice(0,MAX),left:left+Math.max(0,out.size-MAX),unsure};
}
const sig=x=>JSON.stringify([x.code,x.name,x.market,x.etf,x.names]);
// 서버 목록을 지금 보유에 맞추기(순수). 계좌를 다 읽지 못했으면 더하기만 하고 빼지 않는다. 빈 목록으로는 절대 맞추지 않는다.
function plan(saved,{list:rows=[],unsure=[]}={},complete=false){
 if(!rows.length)return {list:null,gone:[]};
 const kind=new Map((saved||[]).map(x=>[x.code,x.etf])),current=rows.map(x=>unsure.includes(x.code)&&kind.has(x.code)?{...x,etf:kind.get(x.code)}:x);
 const have=new Set(current.map(x=>x.code)),gone=(saved||[]).filter(x=>!have.has(x.code)),keep=complete?[]:gone;
 const list=[...current,...keep.map(({code,name,market,etf,names})=>({code,name,market,etf,names}))].slice(0,MAX),before=new Map((saved||[]).map(x=>[x.code,sig(x)]));
 return {list:list.length===before.size&&list.every(x=>before.get(x.code)===sig(x))?null:list,gone:keep};
}
// 응답 검사: 모양이 다르면 null, 링크는 정해 둔 곳만.
function newsUrl(u){try{const x=new URL(String(u));return x.protocol==='https:'&&!x.username&&!x.port&&x.hostname==='news.google.com'?x.href:null}catch{return null}}
function clean(v){
 if(v?.status!=='ok'||typeof v.on!=='boolean')return null;
 const base={on:v.on,telegram:v.telegram===true,...(v.more===true?{more:true}:{})};if(!v.on)return {...base,dart:str(v.dart,20)||null};
 if(!Array.isArray(v.stocks))return null;const ms=x=>fin(x)&&x>0?x:null;
 return {...base,alert:v.alert===true,start:ms(v.start),
  disclosure:{state:str(v.disclosure?.state,20)||'NETWORK',detail:str(v.disclosure?.detail,100),okAt:ms(v.disclosure?.okAt),wait:Number.isSafeInteger(v.disclosure?.wait)?Math.max(0,v.disclosure.wait):null,from:DAY.test(v.disclosure?.from||'')?v.disclosure.from:null},
  news:{state:str(v.news?.state,20)||'NETWORK',detail:str(v.news?.detail,100)},alerts:{pending:Number(v.alerts?.pending)||0,failed:Number(v.alerts?.failed)||0,until:ms(v.alerts?.until)},
  stocks:v.stocks.filter(x=>x&&(KR.test(x.code||'')||US.test(x.code||''))).slice(0,MAX).map(x=>({code:x.code,name:str(x.name,40)||x.code,market:x.market==='US'?'US':'KR',etf:x.etf===true,names:(Array.isArray(x.names)?x.names:[]).map(n=>str(n,40)).filter(Boolean),
   news:{at:ms(x.news?.at),state:str(x.news?.state,20)||'WAIT',stockOnly:x.news?.stockOnly===true},more:Number.isSafeInteger(x.more)&&x.more>0?x.more:0,
   d:(Array.isArray(x.d)?x.d:[]).filter(r=>r&&/^\d{14}$/.test(r.no||'')&&DAY.test(r.d||'')&&str(r.t,1)).map(r=>({no:r.no,d:r.d,t:str(r.t,140),r:[0,1,2].includes(r.r)?r.r:1,z:str(r.z,20)||null,a:str(r.a,10)||null})),
   n:(Array.isArray(x.n)?x.n:[]).filter(r=>r&&str(r.t,1)&&fin(r.at)).map(r=>({t:str(r.t,140),s:str(r.s,20),at:r.at,u:newsUrl(r.u),m:r.m===1,n:Number.isSafeInteger(r.n)&&r.n>1?r.n:1,l:r.l&&str(r.l.t,1)&&fin(r.l.at)?{t:str(r.l.t,140),s:str(r.l.s,20),at:r.l.at,u:newsUrl(r.l.u)}:null}))}))};
}
// 한 종목의 소식 한 줄로 펴기(순수). tier가 작을수록 먼저: 위험 공시 → 중요한 공시 → 움직임을 다룬 뉴스 → 나머지. 2주가 지난 것은 뒤로.
function items(s,sort,now){
 const old=kstDay(now-FRESH_DAYS*86400000),out=[];
 if(sort!=='news')for(const r of s.d)out.push({kind:'disc',day:r.d,at:Date.parse(r.d+'T12:00:00+09:00'),t:r.t,u:'https://dart.fss.or.kr/dsaf001/main.do?rcpNo='+r.no,z:r.z,a:r.a,tier:(r.z?0:r.r===0?1:r.r===1?3:4)+(r.d<old?10:0)});
 // 묶인 기사는 가장 나중 기사의 시각으로 줄을 세운다.
 if(sort!=='disc')for(const r of s.n){const at=Math.max(r.at,r.l?.at||0),day=kstDay(at);out.push({kind:'news',day,at,first:r.at,t:r.t,u:r.u,s:r.s,n:r.n,l:r.l,tier:(r.m?2:4)+(day<old?10:0)})}
 return out.sort((a,b)=>(sort==='recent'?0:a.tier-b.tier)||(a.day<b.day?1:a.day>b.day?-1:0)||a.tier-b.tier||b.at-a.at);
}
function arrange(v,sort,now){
 const rows=v.stocks.map(s=>({s,items:items(s,sort,now)})),full=rows.filter(x=>x.items.length),best=x=>x.items[0];
 full.sort((a,b)=>(sort==='recent'?0:best(a).tier-best(b).tier)||(best(a).day<best(b).day?1:best(a).day>best(b).day?-1:0)||best(b).at-best(a).at||a.s.name.localeCompare(b.s.name,'ko'));
 return {full,empty:rows.filter(x=>!x.items.length).map(x=>x.s)};
}
const WHY=Object.freeze({KEY_MISSING:'DART 인증키를 아직 서버에 넣지 않아 공시를 확인하지 못해요',KEY_INVALID:'DART 인증키가 맞지 않아 공시를 확인하지 못해요',KEY_BLOCKED:'DART가 이 서버의 접속을 허용하지 않아 공시를 확인하지 못해요',QUOTA:'DART 하루 조회 한도를 넘어 공시를 잠시 뒤 다시 확인해요',WAIT:'공시를 처음 읽는 중이에요'});
// 막힌 까닭의 말은 '왜 움직였나'와 같은 것을 쓴다(응답 번호, 넘겨준 곳까지).
const because=(s,detail)=>root.MYInvestMoveReasonsV1?.whyText?.(s,detail)||'확인하지 못했어요';
const discWhy=(s,detail)=>Object.hasOwn(WHY,s)?WHY[s]:'공시는 '+because(s,detail)+'. 자동으로 다시 확인합니다';
// '없음'에 붙일 기간의 첫날(순수): 중계가 끝까지 읽었다고 확인한 최근 2주만 적는다.
// 켠 날부터 세지 않는다. 인증키가 늦게 통했거나 중간에 오래 막혔으면 그 앞은 읽지 않은 날일 수 있다.
const periodFrom=(v,now)=>v.disclosure.from||kstDay(now-READ_BACK*86400000);
// 소식이 없는 종목에 붙일 말(순수). 공시와 뉴스를 모두 끝까지 확인했을 때만, 확인한 기간을 붙여 '없음'이라고 한다.
function emptyText(s,v,sort,now){
 const out=[],target=s.market==='KR'&&!s.etf,since=dayText(periodFrom(v,now))+'부터 ';
 if(sort!=='news')out.push(target?v.disclosure.state!=='ok'||v.disclosure.okAt===null||now-v.disclosure.okAt>LATE_MS?'공시 확인 못 함':v.disclosure.wait!==0?'공시 읽는 중':since+'공시 없음':s.etf?'공시 대상 아님(ETF)':'미국 공시는 아직 모으지 않음');
 if(sort!=='disc')out.push(s.news.state==='WAIT'||s.news.at===null&&s.news.state==='ok'?'뉴스 찾는 중':s.news.state!=='ok'||now-s.news.at>LATE_MS*4?'뉴스 확인 못 함':s.news.stockOnly?since+'주식 이야기 제목의 뉴스 없음':since+'뉴스 없음');
 return out.join(' · ').replace(since+'공시 없음 · '+since,since+'공시 없음 · ');
}
// 아침 브리핑 앞에 둘 요약(순수): 앞선 브리핑(전날 아침 7시) 뒤로 나온 것만. 주말에는 브리핑 사이가 비지 않게 금요일 아침부터 본다.
// 공시는 접수일만 알 수 있어 그날 것을 모두 넣는다. 확인을 끝낸 종목만 '새 소식 없음'으로 세고 나머지는 따로 센다.
const HOUR=3600000,CUT=7;
function briefFrom(now){
 let t=Date.parse(kstDay(now-CUT*HOUR)+'T0'+CUT+':00:00+09:00');
 do t-=24*HOUR;while([0,6].includes(new Date(t+9*HOUR).getUTCDay()));
 return t;
}
function brief(v,now){
 const from=briefFrom(now),day=kstDay(from),stocks=v.stocks.map(s=>({...s,d:s.d.filter(r=>r.d>=day),n:s.n.filter(r=>Math.max(r.at,r.l?.at||0)>=from)}));
 const {full,empty}=arrange({...v,stocks},'risk',now),unsure=empty.filter(s=>/확인 못 함|읽는 중|찾는 중/.test(emptyText(s,v,'risk',now)));
 return {from,rows:full,unsure,quiet:empty.filter(s=>!unsure.includes(s))};
}
// 카드 머리의 안내(순수). bad는 사용자가 알아야 하는 일, plain은 확인 시각.
function notices(v,now){
 const bad=[],plain=[],target=v.stocks.some(s=>s.market==='KR'&&!s.etf),d=v.disclosure;
 if(target){
  const late=d.okAt!==null&&now-d.okAt>LATE_MS,off=d.state!=='ok'||late;
  if(d.state!=='ok')bad.push(discWhy(d.state,d.detail)+'.');else if(late)bad.push('서버가 공시를 '+stamp(d.okAt)+' 뒤로 확인하지 못하고 있어요.');
  if(off&&v.alert&&d.state!=='WAIT')bad.push('그동안에는 위험 공시 알림도 오지 않아요.');
  if(!off&&d.wait)bad.push('지난 2주 공시를 읽는 중이에요(남은 날 '+d.wait+'일).');
  plain.push(d.okAt===null?'공시 아직 확인 전':'공시 '+stamp(d.okAt)+' 확인');
 }
 const at=v.stocks.map(s=>s.news.at).filter(fin),wait=v.stocks.length-at.length;
 if(v.news.state!=='ok')bad.push('뉴스는 '+because(v.news.state,v.news.detail)+'. 약 10분 뒤 자동으로 다시 찾습니다.');
 plain.push(at.length?'뉴스 '+stamp(Math.min(...at))+' 뒤 확인'+(wait?'(아직 '+wait+'종목 찾는 중)':''):'뉴스 찾는 중');
 if(v.alert){
  if(!v.telegram)bad.push('텔레그램이 연결되지 않아 위험 공시 알림을 보내지 못해요.');
  else if(v.alerts.pending)plain.push(v.alerts.until>now?'밤이라 알림 '+v.alerts.pending+'건을 모아 두었어요. '+stamp(v.alerts.until)+' 뒤 보내요':'보낼 알림 '+v.alerts.pending+'건 대기');
  if(v.alerts.failed)bad.push('보내지 못한 알림이 '+v.alerts.failed+'건 있어요. 아래 위험 공시를 직접 확인하세요.');
 }
 return {bad,plain};
}
function failText(e){
 const c=String(e?.diagnostic?.code||e?.code||e?.reason||e?.message||'');
 return /OWNER_ONLY/.test(c)?'OWNER_ONLY':/SCOPE_BLOCKED|BAD_REQUEST/.test(c)?'서버(중계)에 이 기능이 아직 배포되지 않았어요.':/AUTH|로그인/.test(c)?'로그인 확인이 필요해요.':'서버에서 소식을 받지 못했어요. 잠시 뒤 다시 확인합니다.';
}
function create({post,now=Date.now,ready=()=>true,scope=()=>''}={}){
 const send=()=>post||(typeof extPost==='function'?extPost:root.extPost);
 let data=null,at=0,failedAt=0,error=null,busy=null,working=false,syncAt=0,fillAt=0,filling=false,turn=0,full=new Map(),owner=scope(),epoch=0;
 function clear(){data=null;at=failedAt=syncAt=fillAt=0;error=null;busy=null;working=filling=false;turn++;full=new Map();owner=scope();epoch++}
 const check=()=>{if(owner!==scope())clear()};
 async function call(body){
  const n=epoch,fn=send();if(typeof fn!=='function'||!ready())throw Object.assign(Error('NO_TRANSPORT'),{code:'NO_TRANSPORT'});
  const r=await fn('stockNews',body),v=clean(r);if(n!==epoch||owner!==scope())throw Object.assign(Error('STALE'),{code:'STALE'});
  if(!v)throw Object.assign(Error(str(r?.reason,40)||'NEWS_SHAPE'),{code:str(r?.reason,40)||'NEWS_SHAPE'});return v;
 }
 const fail=e=>{if(e?.code==='STALE')return;error=failText(e);failedAt=now()};
 function load({force=false}={}){
  check();if(busy)return busy;const t=now();
  if(working||!ready()||!force&&(error==='OWNER_ONLY'||data&&t-at<LOAD_MS||failedAt&&t-failedAt<RETRY_MS))return Promise.resolve(false);
  const job=call({op:'read'}).then(v=>{data=v;at=now();failedAt=0;error=null;full=new Map()},fail).then(()=>true).finally(()=>{if(busy===job)busy=null});
  return busy=job;
 }
 // 저장·끄기는 한 번에 하나만. 실패하면 화면의 상태를 바꾸지 않고 이유를 남긴다.
 async function write(body){
  check();if(working)return false;working=true;turn++;const n=epoch;
  try{if(busy)await busy.catch(()=>{});const v=await call(body);data=v;at=now();error=null;failedAt=0;full=new Map();return true}catch(e){fail(e);return false}finally{if(n===epoch)working=false}
 }
 return {load,clear,state(){check();return {data,error,working,loading:!!busy,full,ready:ready()}},
  save:(list,alert)=>list?.length?write({op:'save',alert:alert===true,list}):Promise.resolve(false),off:()=>write({op:'off'}),
  async more(code){check();try{const v=await call({op:'one',code});if(v.stocks?.[0])full.set(code,v.stocks[0]);return true}catch(e){fail(e);return false}},
  // 뉴스가 막혀 있으면 구글 스크립트로 대신 채워 달라고 한다. 한 번에 3종목, 더 남았으면 1분 뒤, 아니면 10분 뒤에 다시.
  // 실패해도 화면의 자료와 안내는 그대로 두고(옛 중계는 이 요청을 모름), 그 사이 저장·끄기를 눌렀으면 늦게 온 답은 버린다.
  async fill(){
   check();if(!data?.on||working||filling||error||fillAt>now())return false;
   if(data.news.state==='ok'&&data.stocks.every(s=>['ok','WAIT'].includes(s.news.state)))return false;
   filling=true;fillAt=now()+SYNC_MS;const n=epoch,mine=turn;
   try{const v=await call({op:'fill'});if(mine!==turn)return false;if(v.more)fillAt=now()+60000;data=v;at=now();return true}catch{return false}finally{if(n===epoch)filling=false}
  },
  // 켜 둔 동안 보유가 바뀌면 10분에 한 번까지 자동으로 맞춘다.
  async sync(current,complete){check();if(!data?.on||working||busy||error)return false;const p=plan(data.stocks,current,complete);if(!p.list||syncAt&&now()-syncAt<SYNC_MS)return false;syncAt=now();return write({op:'save',alert:data.alert,list:p.list})}};
}
const CSS='.msn{min-width:0}.msn h3{margin:0}.msn-top{display:flex;flex-wrap:wrap;gap:6px 10px;align-items:center;justify-content:space-between}.msn button,.msn select{min-height:40px;padding:2px 10px;border:1px solid #40516a;border-radius:8px;background:#172238;color:#e9eef7;font:inherit;font-size:13px;max-width:100%}.msn button{cursor:pointer}.msn button:disabled{opacity:.55;cursor:default}.msn p{margin:4px 0;font-size:12px;line-height:1.55;color:#b6c5d9;overflow-wrap:anywhere}.msn .msn-bad{color:#ffd98a}.msn ul{margin:0;padding:0;list-style:none}.msn-stock{border-top:1px solid #94a3b833;padding:7px 0}.msn-head{display:flex;flex-wrap:wrap;gap:4px 8px;align-items:center}.msn-head button{font-weight:700;min-height:36px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.msn-item{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:1px 8px;padding:4px 0;font-size:13px;line-height:1.5}.msn-item a,.msn-item span{overflow-wrap:anywhere}.msn-item a{color:#cfe0ff}.msn small{color:#9fb1c9;font-size:12px}.msn-item small{grid-column:2;overflow-wrap:anywhere}.msn-tag{align-self:start;font-size:12px;font-weight:700;padding:1px 8px;border-radius:999px;background:#1b2740;color:#c9d6e8;white-space:nowrap}.msn-tag.risk{background:#4f1a1a;color:#ffb0ae}.msn-tag.near{background:#4d3a12;color:#ffd98a}.msn summary{cursor:pointer;min-height:40px;display:flex;align-items:center;font-size:13px;color:#c9d6e8}.msn label{display:flex;gap:8px;align-items:center;min-height:40px;font-size:13px}.msn-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center}';
// 카드 그리기. 내용이 같으면 다시 그리지 않고, 펼친 칸은 다시 그려도 그대로 둔다.
function render(box,{store,combined=null,complete=false,isEtf,levels,sort='risk',now=Date.now(),onSort=()=>{},onPick=()=>{},onAccounts=()=>{},redraw=()=>{}}={}){
 const doc=box.ownerDocument||root.document,st=store.state(),v=st.data,cur=listFrom(combined,{isEtf});
 // 주인이 아니거나 로그인 전이면 카드를 감춘다(끝나지 않는 '확인하고 있어요'를 보이지 않는다).
 box.hidden=st.error==='OWNER_ONLY'||st.ready===false;if(box.hidden){box.replaceChildren();box.dataset.key='';return false}
 const ui=box._msn??={open:new Set(),alert:true,sure:false},watch=root.MYInvestTodayWatchV1,p=v?.on?plan(v.stocks,cur,complete):{gone:[]};
 const gaps=new Map((watch?.watch(combined,{levels,nearPct:Infinity}).near||[]).filter(r=>r.code).map(r=>[r.code,r]));
 const minute=Math.floor(now/60000/5),key=JSON.stringify([v,st.error,st.working,st.loading&&!v,[...st.full],cur,complete,sort,ui.sure,ui.alert,[...gaps.values()].map(r=>[r.code,Math.round(r.gap*10)]),minute]);
 if(box.dataset.key===key)return false;box.dataset.key=key;
 const el=(tag,text,cls)=>{const n=doc.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n};
 const btn=(text,go,off=false)=>{const b=el('button',text);b.type='button';b.disabled=off;b.addEventListener('click',go);return b};
 const fold=(id,title,...kids)=>{const d=el('details');d.open=ui.open.has(id);d.addEventListener('toggle',()=>{if(d.open)ui.open.add(id);else ui.open.delete(id)});d.append(el('summary',title),...kids);return d};
 const act=job=>()=>{const r=job();redraw();void Promise.resolve(r).then(redraw)};
 const top=el('div',null,'msn-top');top.append(el('h3','내 종목 소식'));const out=[top],bad=t=>out.push(el('p',t,'msn-bad'));
 if(st.error)bad(st.error+(v?' 아래는 앞서 받은 소식이에요.':''));
 if(!v){if(!st.error)out.push(el('p','소식을 확인하고 있어요.'));box.replaceChildren(...out);return true}
 const alertBox=(on,go)=>{const l=el('label'),c=el('input');c.type='checkbox';c.checked=on;c.disabled=st.working;c.addEventListener('change',()=>go(c.checked));l.append(c,el('span','위험 공시가 나오면 텔레그램으로 알리기'));return l};
 if(!v.on){
  out.push(el('p','보유 종목의 공시와 뉴스를 서버가 5분마다 모아 중요한 것부터 보여 주고, 위험한 공시는 텔레그램으로 알립니다.'));
  out.push(el('p','켜면 보유 종목의 코드와 이름만 내 중계 서버에 저장합니다. 수량·평단·금액·계좌는 보내지 않아요. 뉴스는 종목 이름으로 Google 뉴스에서 찾고, 끄면 저장한 것을 모두 지웁니다.'));
  out.push(el('p','목록에서 빠진 종목은 모아 둔 소식을 바로 지우고, 코드와 날짜는 7일 뒤에 지워요. 위험 공시 알림 기록(코드·공시 제목·접수일)은 두 번 보내지 않으려고 더 남겨 둬요. \'끄고 지우기\'를 누르면 모두 지워요.'));
  if(!cur.list.length){const q=el('p','보유 종목을 아직 읽지 않았어요. ');q.append(btn('계좌 열기',()=>onAccounts()));out.push(q)}
  else{
   if(v.dart&&v.dart!=='ok')bad(discWhy(v.dart)+'. 키를 넣기 전에는 뉴스만 모읍니다.');if(!v.telegram)bad('텔레그램이 연결되지 않아 지금은 알림을 보낼 수 없어요.');
   if(!complete)out.push(el('p','일부 계좌나 시세가 빠져 있어요. 나중에 계좌를 다 읽으면 빠진 종목을 자동으로 더합니다.'));
   out.push(alertBox(ui.alert,x=>{ui.alert=x}),btn(st.working?'저장하는 중':cur.list.length+'종목 소식 켜기',act(()=>store.save(cur.list,ui.alert)),st.working));
  }
  box.replaceChildren(...out);return true;
 }
 const pick=el('select');pick.setAttribute('aria-label','소식 보는 순서');for(const [k,t] of Object.entries(SORTS)){const o=el('option',t);o.value=k;o.selected=k===sort;pick.append(o)}pick.value=sort;pick.addEventListener('change',()=>{onSort(pick.value);redraw()});top.append(pick);
 const note=notices(v,now);if(note.bad.length)bad(note.bad.join(' '));out.push(el('p',note.plain.join(' · ')));
 const line=x=>{
  const li=el('li',null,'msn-item'),tag=x.z?'위험 · '+x.z:x.kind==='disc'?'공시':'뉴스';li.append(el('span',tag,'msn-tag'+(x.z?' risk':'')));
  if(x.u){const a=el('a',x.t);a.href=x.u;a.target='_blank';a.rel='noopener noreferrer';li.append(a)}else li.append(el('span',x.t));
  li.append(el('small',x.kind==='disc'?dayText(x.day)+' 접수'+({sent:' · 알림 보냄',pending:' · 알림 대기',sending:' · 알림 대기',failed:' · 알림 못 보냄'}[x.a]||''):[x.s,stamp(x.first),x.n>1?'비슷한 기사 '+x.n+'건'+(x.n>GROUP_MAX?' 이상':''):''].filter(Boolean).join(' · ')));
  // 묶인 기사는 처음 것과 가장 나중 것을 함께 보여 준다. 그사이 내용이 바뀌었을 수 있다.
  if(x.l){const m=el('small','가장 나중 기사: ');if(x.l.u){const a=el('a',x.l.t);a.href=x.l.u;a.target='_blank';a.rel='noopener noreferrer';m.append(a)}else m.append(el('span',x.l.t));m.append(el('span',' · '+[x.l.s,stamp(x.l.at)].filter(Boolean).join(' · ')));li.append(m)}
  return li;
 };
 const card=({s,items:list})=>{
  const whole=st.full.get(s.code);if(whole)list=items(whole,sort,now);
  const div=el('div',null,'msn-stock'),head=el('div',null,'msn-head'),b=btn(s.name,()=>onPick({code:s.code,name:s.name,market:s.market})),g=gaps.get(s.code),risk=list.some(x=>x.z&&x.tier<10);b.title=s.name+' · 종목 분석 열기';head.append(b);
  // 손절 점검: 최근 위험 공시가 있는 종목은 늘, 나머지는 손절선에 가까울 때만.
  if(g&&(risk||g.gap<=(watch?.NEAR_PCT??3)))head.append(el('span',watch.gapText(g),'msn-tag'+(g.gap<=(watch.NEAR_PCT??3)?g.hit?' risk':' near':'')));else if(risk)head.append(el('small','손절선 확인 못 함(현재가나 평단 미확인)'));
  div.append(head);const ul=el('ul');ul.append(...list.slice(0,SHOW_ITEMS).map(line));div.append(list.length?ul:el('p',whole?'모아 둔 이전 소식에도 '+(sort==='disc'?'공시가':sort==='news'?'뉴스가':'소식이')+' 없어요.':emptyText(s,v,sort,now)));
  const rest=list.slice(SHOW_ITEMS),more=whole?0:s.more;
  if(rest.length||more){const u=el('ul'),kids=[u];u.append(...rest.map(line));if(more)kids.push(btn('모아 둔 이전 소식까지 보기',act(()=>store.more(s.code))));div.append(list.length?fold('s:'+s.code,rest.length?rest.length+'건 더 보기':'이전 소식',...kids):kids[1])}
  return div;
 };
 // 화면 기간에는 없지만 그전에 모아 둔 소식이 있는 종목은 따로 두고 단추를 붙인다.
 const {full,empty:none}=arrange(v,sort,now),older=none.filter(s=>s.more||st.full.has(s.code)),empty=none.filter(s=>!older.includes(s));
 out.push(...full.slice(0,SHOW_STOCKS).map(card));if(full.length>SHOW_STOCKS)out.push(fold('rest','소식 있는 종목 '+(full.length-SHOW_STOCKS)+'개 더',...full.slice(SHOW_STOCKS).map(card)));
 if(older.length){const cards=older.map(s=>card({s,items:[]}));if(full.length)out.push(fold('older','이전 소식을 볼 수 있는 종목 '+older.length+'개',...cards));else out.push(...cards)}
 if(empty.length){const by=new Map();for(const s of empty){const t=emptyText(s,v,sort,now);(by.get(t)||by.set(t,[]).get(t)).push(s.name)}const lines=[...by].map(([t,names])=>el('p',t+': '+names.join(', ')));if(full.length||older.length)out.push(fold('empty','보여 줄 소식이 없는 종목 '+empty.length+'개',...lines));else out.push(...lines)}
 // 설정
 const set=[alertBox(v.alert,x=>act(()=>store.save(v.stocks.map(({code,name,market,etf,names})=>({code,name,market,etf,names})),x))())];
 if(p.gone.length&&cur.list.length)set.push(el('p','서버 목록에는 있고 지금 읽은 계좌에는 없는 종목: '+p.gone.map(x=>x.name).join(', ')+'. 계좌를 다 읽지 못해 자동으로 빼지 않았어요.'),btn('이 '+p.gone.length+'종목 빼기',act(()=>store.save(plan(v.stocks,cur,true).list,v.alert)),st.working));
 if(cur.left)set.push(el('p','종목코드를 확인하지 못했거나 80종목을 넘어 빠진 보유 '+cur.left+'건은 모으지 않아요.'));
 set.push(el('p','공시는 DART 전자공시(국내 종목), 뉴스는 Google 뉴스 제목 검색입니다. 위험 공시는 제목만 보고 고르므로 놓치거나 과하게 고를 수 있어요. 알림은 켠 날부터 접수된 것만 보내고, 밤 11시부터 아침 7시까지는 모아 두었다가 7시 뒤에 보냅니다. 매매 신호가 아닙니다.'));
 set.push(ui.sure?(()=>{const r=el('div',null,'msn-row');r.append(el('span','서버의 종목 목록과 모아 둔 소식을 모두 지울까요?'),btn('끄고 지우기',act(()=>{ui.sure=false;return store.off()}),st.working),btn('그대로 두기',()=>{ui.sure=false;redraw()}));return r})():btn('소식 끄기',()=>{ui.sure=true;redraw()},st.working));
 out.push(fold('set','알림과 설정 · '+v.stocks.length+'종목',...set));
 box.replaceChildren(...out);return true;
}
// 뉴스 화면 맨 앞의 요약. 종목마다 가장 중요한 소식 하나만 보이고, 켜고 끄기와 전체 보기는 홈 카드에 맡긴다.
const BRIEF_ROWS=6,BRIEF_CSS='.msnb{min-width:0;margin:0 0 10px;padding:10px 12px;border:1px solid #344158;border-radius:10px;background:#111b2d}.msnb h3{margin:0;font-size:16px}.msnb p{margin:4px 0;font-size:13px;color:#aebbd0}.msnb p.msnb-bad{color:#ffd383}.msnb ul{list-style:none;margin:6px 0;padding:0}.msnb li{display:grid;grid-template-columns:minmax(5em,8em) minmax(0,1fr);gap:0 8px;align-items:center;border-top:1px solid #26344b}.msnb li>button{justify-self:stretch;text-align:left;padding:2px 0;border:0;background:none;color:#e9eef7;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.msnb button{min-height:40px;font:inherit;font-size:13px;cursor:pointer}.msnb-go{padding:2px 10px;border:1px solid #40516a;border-radius:8px;background:#172238;color:#e9eef7}.msnb-text{padding:6px 0;font-size:13px;overflow-wrap:anywhere}.msnb-text a{color:#9cc7ff}.msnb-risk{color:#ff9c9c;font-weight:700}.msnb small{color:#aebbd0}.msnb summary{min-height:40px;display:list-item;line-height:40px;cursor:pointer;font-size:13px}';
function renderBrief(box,{store,now=Date.now(),onPick=()=>{},onHome=()=>{}}={}){
 const doc=box.ownerDocument||root.document,st=store.state(),v=st.data;
 box.hidden=st.error==='OWNER_ONLY'||st.ready===false;if(box.hidden){box.replaceChildren();box.dataset.key='';return false}
 const key=JSON.stringify([v,st.error,Math.floor(now/60000/5)]);if(box.dataset.key===key)return false;box.dataset.key=key;
 const el=(tag,text,cls)=>{const n=doc.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n};
 const btn=(text,go,cls)=>{const b=el('button',text,cls);b.type='button';b.addEventListener('click',go);return b};
 const out=[el('h3','내 종목 소식')],bad=t=>out.push(el('p',t,'msnb-bad'));
 if(st.error)bad(st.error+(v?' 아래는 앞서 받은 소식이에요.':''));
 if(!v){if(!st.error)out.push(el('p','소식을 확인하고 있어요.'));box.replaceChildren(...out);return true}
 if(!v.on){out.push(el('p','홈에서 내 종목 소식을 켜면 밤사이 공시와 뉴스가 브리핑 앞에 나와요.'),btn('홈에서 켜기',()=>onHome(),'msnb-go'));box.replaceChildren(...out);return true}
 const b=brief(v,now),note=notices(v,now),line=({s,items:list})=>{
  const x=list[0],li=el('li'),name=btn(s.name,()=>onPick({code:s.code,name:s.name,market:s.market})),text=el('div',null,'msnb-text');name.title=s.name+' · 종목 분석 열기';
  text.append(el('span',x.z?'위험 · '+x.z+' ':x.kind==='disc'?'공시 ':'뉴스 ',x.z?'msnb-risk':''));
  if(x.u){const a=el('a',x.t);a.href=x.u;a.target='_blank';a.rel='noopener noreferrer';text.append(a)}else text.append(el('span',x.t));
  if(list.length>1)text.append(el('small',' 외 '+(list.length-1)+'건'));li.append(name,text);return li;
 };
 out.push(el('p',stamp(b.from)+' 뒤 새 소식 · '+note.plain.join(' · ')));if(note.bad.length)bad(note.bad.join(' '));
 const list=rows=>{const u=el('ul');u.append(...rows.map(line));return u};
 if(b.rows.length){out.push(list(b.rows.slice(0,BRIEF_ROWS)));if(b.rows.length>BRIEF_ROWS){const d=el('details');d.append(el('summary','소식 있는 종목 '+(b.rows.length-BRIEF_ROWS)+'개 더'),list(b.rows.slice(BRIEF_ROWS)));out.push(d)}}
 const tail=[b.quiet.length?b.quiet.length+'종목은 새 소식 없음':'',b.unsure.length?b.unsure.length+'종목은 아직 확인 못 함':''].filter(Boolean);if(tail.length)out.push(el('p',tail.join(' · ')));
 out.push(btn('홈에서 모두 보기',()=>onHome(),'msnb-go'));box.replaceChildren(...out);return true;
}
const readSort=s=>{try{const v=s?.getItem(SORT_KEY);return Object.hasOwn(SORTS,v)?v:'risk'}catch{return 'risk'}},saveSort=(s,v)=>{if(Object.hasOwn(SORTS,v))try{s?.setItem(SORT_KEY,v)}catch{}};
const api={SORTS,listFrom,plan,clean,items,arrange,periodFrom,emptyText,notices,briefFrom,brief,create,render,renderBrief,BRIEF_CSS,readSort,saveSort,CSS};
if(typeof module==='object'&&module.exports)module.exports=api;
else{
 const token=()=>{try{return LS('invest_session_token')||''}catch{return ''}};
 const shared=create({ready:()=>!!token()&&root.DashboardTransport?.isRelay?.()!==false,scope:token});
 root.addEventListener?.('myinvest:analysis-scope-cleared',()=>shared.clear());
 root.MYInvestMyStockNewsV1=Object.freeze({...api,shared});
}
})(typeof globalThis!=='undefined'?globalThis:this);
