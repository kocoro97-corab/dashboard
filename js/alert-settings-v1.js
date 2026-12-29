/* MY INVEST V2 — 텔레그램 알림 설정(화면 쪽).
 * 규칙(종목 코드·이름·목표가·손절가·급등락/거래대금 알림 여부)과 기준 숫자만 서버(개발 중계 D1)에 저장한다.
 * 판단·발송은 서버 장중 예약 실행(5분 기록 기준)이 한다. 봇 토큰·대화 번호는 서버 비밀값이며 화면은 설정 여부만 안다.
 * 보유 종목은 사용자가 켰을 때 코드·이름만 보낸다(수량·금액·계좌 정보는 보내지 않음).
 */
(function(root){
'use strict';
const CODE=/^[0-9][0-9A-Z]{5}$/,WATCH_KEY='myinvest_sector_watch_v2',OPT_KEY='myinvest_alert_opts_v1',MAX=60;
const DEFAULT_CFG=Object.freeze({movePct:5,surgeMult:3,repeatMin:60}),SIG_KEY='myinvest_alert_sig_v1',AUTO_GAP=10*60000,AUTO_WAIT=5000;
const intOrNull=v=>{const n=Number(String(v??'').replace(/[,\s원]/g,''));return String(v??'').trim()===''?null:Number.isSafeInteger(n)&&n>0&&n<=1e9?n:NaN};
// 화면 규칙 정리(순수): 직접 정한 규칙 + 관심·보유 종목 자동 규칙(급등락·거래대금만). 같은 코드는 직접 정한 것을 우선.
function mergeRules(manual,{watch=[],hold=[]}={}){
 const out=new Map();
 for(const r of manual||[])if(r&&CODE.test(r.code||''))out.set(r.code,{code:r.code,name:String(r.name||'').slice(0,30),target:r.target??null,stop:r.stop??null,move:r.move!==false,surge:r.surge!==false,hold:hold.some(h=>h.code===r.code)||r.hold===true});
 for(const h of hold)if(CODE.test(h.code||'')&&!out.has(h.code))out.set(h.code,{code:h.code,name:String(h.name||'').slice(0,30),target:null,stop:null,move:true,surge:true,hold:true});
 for(const c of watch)if(CODE.test(c)&&!out.has(c))out.set(c,{code:c,name:'',target:null,stop:null,move:true,surge:true,hold:false});
 return [...out.values()].slice(0,MAX);
}
// 국내 보유 종목 목록(순수): NH 국내 보유 + 외부계좌에서 종목 확인(matched)된 국내 종목. 같은 코드는 한 번, 이름은 먼저 나온 것.
function holdingList(nh,ext){
 const out=new Map();
 try{for(const a of Array.isArray(nh)?nh:[])for(const h of a?.domestic?.holdings||[]){const c=String(h?.code||'');if(CODE.test(c)&&!out.has(c))out.set(c,{code:c,name:String(h.name||'').slice(0,30)})}}catch{}
 try{for(const x of Array.isArray(ext)?ext:[]){if(x?.match?.status!=='matched')continue;const c=String(x.match.code||x.code||'');if(CODE.test(c)&&!out.has(c))out.set(c,{code:c,name:String(x.match.name||x.name||'').slice(0,30)})}}catch{}
 return [...out.values()];
}
const OWNER_TEXT='알림 설정은 대시보드 주인 계정에서만 볼 수 있어요.';
// 연결 확인 결과 → 원인별 안내(토큰·대화 번호 값은 다루지 않는다).
function testText(r){
 if(r?.reason==='OWNER_ONLY')return '보내지 못했습니다 · '+OWNER_TEXT;
 if(r?.sent===true)return '확인 메시지를 보냈습니다. 텔레그램을 확인하세요.';
 const why={'token-missing':'TELEGRAM_BOT_TOKEN 비밀값이 개발 중계 Worker에 없습니다(이름·Worker 확인).','chat-missing':'TELEGRAM_CHAT_ID 비밀값이 개발 중계 Worker에 없습니다(이름·Worker 확인).',
  'token-format':'봇 토큰 형식이 다릅니다(앞뒤 공백·줄바꿈·따옴표 확인, 숫자:영문 형태).','chat-format':'대화 번호 형식이 다릅니다(숫자만, 그룹은 앞에 -, 공백·줄바꿈 없이).',
  'store-limit':'서버 저장소(D1)의 오늘 사용 한도를 넘었습니다. 한국시간 오전 9시(UTC 0시)에 풀립니다.','store-schema':'서버 저장소 표를 만들지 못했습니다.','store-missing':'중계에 서버 저장소(D1)가 연결돼 있지 않습니다.','store-error':'서버 저장소(D1) 읽기·쓰기에 실패했습니다.',
  busy:'1분에 한 번만 보낼 수 있습니다. 잠시 뒤 다시 누르세요.',network:'텔레그램 서버에 연결하지 못했습니다. 잠시 뒤 다시 시도하세요.'}[r?.reason];
 if(why)return '보내지 못했습니다 · '+why;
 if(r?.reason==='telegram'){const d=String(r.tgDesc||''),h=r.tgHttp;
  const hint=/chat not found/i.test(d)?'대화 번호가 틀렸거나 봇에게 먼저 메시지를 보내지 않았습니다.':/unauthorized|not found/i.test(d)||h===401||h===404?'봇 토큰이 틀렸습니다.':/blocked/i.test(d)?'봇이 차단돼 있습니다. 텔레그램에서 차단을 풀어 주세요.':'텔레그램이 거절했습니다.';
  return '보내지 못했습니다 · '+hint+(d?' (텔레그램: '+d+(h?' · HTTP '+h:'')+')':'')}
 return '보내지 못했습니다 · 중계가 이 기능을 아직 모르거나 응답이 비었습니다.';
}
function create({post,storage=()=>{try{return root.localStorage}catch{return null}}}={}){
 const send=()=>post||(typeof extPost==='function'?extPost:root.extPost);
 let cache=null;
 async function call(action,body={}){const fn=send();if(typeof fn!=='function')throw Object.assign(Error('NO_TRANSPORT'),{code:'NO_TRANSPORT'});return fn(action,body)}
 const opts=()=>{try{const v=JSON.parse(storage()?.getItem(OPT_KEY)||'null');return {watch:v?.watch===true,hold:v?.hold===true,manual:Array.isArray(v?.manual)?v.manual:[]}}catch{return {watch:false,hold:false,manual:[]}}};
 const setOpts=o=>{try{storage()?.setItem(OPT_KEY,JSON.stringify(o))}catch{}};
 const watchCodes=()=>{try{const a=JSON.parse(storage()?.getItem(WATCH_KEY)||'[]');return Array.isArray(a)?a.filter(c=>CODE.test(c)):[]}catch{return []}};
 // 국내 보유 종목: NH 국내 보유 + 다른 증권사(외부계좌)에서 종목 확인된 국내 종목. 코드·이름만.
 const holdings=()=>holdingList(typeof NH_ACCOUNTS!=='undefined'?NH_ACCOUNTS:[],typeof EXT_ASSETS!=='undefined'?EXT_ASSETS:[]);
 // 주인 계정이 아니면 서버가 규칙을 주지도 받지도 않는다.
 const mine=r=>{if(r?.reason==='OWNER_ONLY')throw Object.assign(Error('OWNER_ONLY'),{code:'OWNER_ONLY',alertText:OWNER_TEXT});return r};
 async function load(){const r=mine(await call('alertRules',{}));if(r?.store===false)throw Object.assign(Error(r.reason),{code:'ALERT_STORE',alertText:testText(r).replace('보내지 못했습니다 · ','')});cache={rules:Array.isArray(r?.rules)?r.rules:[],cfg:{...DEFAULT_CFG,...(r?.cfg||{})},telegram:r?.telegram===true};return cache}
 async function push(cfg){const o=opts(),rules=mergeRules(o.manual,{watch:o.watch?watchCodes():[],hold:o.hold?holdings():[]});
  const sent=cfg||cache?.cfg||{...DEFAULT_CFG};
  const r=mine(await call('alertRules',{rules,cfg:sent}));if(r?.store===false)throw Object.assign(Error(r.reason),{code:'ALERT_STORE',alertText:testText(r).replace('보내지 못했습니다 · ','')});cache={rules:r?.rules||rules,cfg:r?.cfg||sent,telegram:r?.telegram===true};try{storage()?.setItem(SIG_KEY,sigOf(cache.rules))}catch{}return cache}
 // 종목별 저장 전에 서버 설정을 먼저 읽는다: 알림 칸을 열지 않은 채 저장해도 기준 숫자(급등락 %·배수·간격)가 기본값으로 덮이지 않고,
 // 다른 기기에서 넣은 목표가·손절가 규칙도 이 기기 목록에 합쳐 지워지지 않게 한다.
 async function sync(){
  if(!cache)await load();
  const o=opts(),mine=new Set(o.manual.map(r=>r.code));
  const extra=(cache?.rules||[]).filter(r=>CODE.test(r?.code||'')&&(r.target||r.stop)&&!mine.has(r.code))
   .map(r=>({code:r.code,name:String(r.name||'').slice(0,30),target:r.target??null,stop:r.stop??null,move:r.move!==false,surge:r.surge!==false}));
  if(extra.length)setOpts({...o,manual:[...o.manual,...extra].slice(0,MAX)});
 }
 // 관심·보유 종목이 바뀌면 서버 알림 목록을 자동으로 맞춘다(옵션을 켠 경우만, 바뀐 경우만 저장 → 쓰기 최소).
 // 계좌를 아직 못 읽어 보유 종목이 비어 있으면 맞추지 않는다(잠깐 빈 목록으로 서버 규칙이 지워지지 않게).
 let autoTimer=null,autoBusy=false,autoAt=0;
 const sigOf=rules=>rules.map(r=>[r.code,r.target||'',r.stop||'',r.move?1:0,r.surge?1:0,r.hold?1:0].join(':')).join(',');
 async function autoSync({force=false}={}){
  const o=opts();if(!o.watch&&!o.hold)return {status:'off'};
  if(root.DashboardTransport?.isRelay?.()===false)return {status:'not-relay'};
  const hold=o.hold?holdings():[];if(o.hold&&!hold.length)return {status:'no-holdings'};
  const sig=sigOf(mergeRules(o.manual,{watch:o.watch?watchCodes():[],hold}));
  let last=null;try{last=storage()?.getItem(SIG_KEY)}catch{}
  if(!force&&sig===last)return {status:'same'};
  if(autoBusy||!force&&Date.now()-autoAt<AUTO_GAP)return {status:'later'};
  autoBusy=true;autoAt=Date.now();
  try{await sync();const r=await push();try{storage()?.setItem(SIG_KEY,sigOf(r.rules))}catch{}return {status:'ok',count:r.rules.length}}
  catch{return {status:'failed'}}finally{autoBusy=false}
 }
 function scheduleAuto(){clearTimeout(autoTimer);autoTimer=setTimeout(()=>{void autoSync()},AUTO_WAIT)}
 const failText=e=>e?.code==='AUTH_REQUIRED'?'로그인 후 저장됩니다.':e?.alertText?'서버 저장 실패 · '+e.alertText:'서버 저장 실패 · 다시 시도해 주세요.';
 // 종목 하나의 목표가·손절가(미리보기 창에서). 둘 다 비우면 직접 규칙에서 뺀다.
 async function setLevels(code,name,{target=null,stop=null}={}){
  if(!CODE.test(code))return {ok:false,message:'국내 종목만 알림을 설정할 수 있습니다.'};
  try{await sync()}catch(e){return {ok:false,message:failText(e)}}
  const o=opts(),manual=o.manual.filter(r=>r.code!==code);
  if(target!==null||stop!==null)manual.unshift({code,name,target,stop,move:true,surge:true});
  setOpts({...o,manual:manual.slice(0,MAX)});
  try{await push();return {ok:true}}catch(e){return {ok:false,message:failText(e)}}
 }
 // 여러 종목의 목표가·손절가를 한 번에(위험표 '알림으로 보내기'). 서버 저장은 한 번만 한다.
 // 같은 종목의 기존 직접 규칙은 새 값으로 바꾸되 급등락·거래대금 켜짐 여부는 유지한다. 새 것을 앞에 두고 최대 60개.
 async function setLevelsMany(list){
  const pick=(Array.isArray(list)?list:[]).filter(x=>CODE.test(x?.code||'')&&[x.target,x.stop].every(v=>v===null||Number.isSafeInteger(v)&&v>0&&v<=1e9)&&(x.target!==null||x.stop!==null));
  if(!pick.length)return {ok:false,message:'저장할 국내 종목이 없습니다.'};
  try{await sync()}catch(e){return {ok:false,message:failText(e)}}
  const o=opts(),codes=new Set(pick.map(x=>x.code)),old=new Map(o.manual.map(r=>[r.code,r]));
  const fresh=pick.map(x=>({code:x.code,name:String(x.name||'').slice(0,30),target:x.target,stop:x.stop,move:old.get(x.code)?.move!==false,surge:old.get(x.code)?.surge!==false}));
  const manual=[...fresh,...o.manual.filter(r=>!codes.has(r.code))];
  setOpts({...o,manual:manual.slice(0,MAX)});
  const dropped=Math.max(0,manual.length-MAX);
  try{await push();return {ok:true,count:fresh.length,dropped}}catch(e){setOpts(o);return {ok:false,message:failText(e)}}
 }
 function levels(code){return opts().manual.find(r=>r.code===code)||null}
 function el(tag,text,cls){const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n}
 function mount(host){
  if(!host)return;host.replaceChildren();
  const box=el('details',null,'alr-box');box.open=false;const sum=el('summary','텔레그램 알림 (목표가·손절가·급등락·거래대금 급증)');box.append(sum);
  const status=el('p','서버 설정 확인 중…','alr-muted'),form=el('div',null,'alr-form'),list=el('div'),guide=el('ol',null,'alr-guide');
  for(const t of ['텔레그램에서 @BotFather 에게 /newbot 을 보내 봇을 만들고 토큰을 받습니다.','만든 봇과의 대화를 열고 아무 메시지나 한 번 보냅니다.','브라우저 주소창에 api.telegram.org/bot<토큰>/getUpdates 를 열어 "chat":{"id": 뒤 숫자(대화 번호)를 확인합니다.','Cloudflare 대시보드 → 개발 중계 Worker → 설정 → 변수 및 비밀값에 TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID 를 비밀값으로 추가합니다(이 화면·대화에는 입력하지 않습니다).','아래 \'연결 확인\'을 누르면 봇이 확인 메시지를 보냅니다.'])guide.append(el('li',t));
  const num=(label,key,step,min,max)=>{const w=el('label',label+' ','alr-num'),i=el('input');i.type='number';i.step=String(step);i.min=String(min);i.max=String(max);i.dataset.key=key;w.append(i);return [w,i]};
  const [w1,i1]=num('급등락 %','movePct',0.5,1,30),[w2,i2]=num('거래대금 배수','surgeMult',0.5,1,20),[w3,i3]=num('재알림 간격(분)','repeatMin',5,5,1440);
  const o=opts(),cw=el('label',null,'alr-chk'),cwi=el('input'),ch=el('label',null,'alr-chk'),chi=el('input');cwi.type=chi.type='checkbox';cwi.checked=o.watch;chi.checked=o.hold;
  cw.append(cwi,document.createTextNode(' 관심 종목 전체(급등락·거래대금)'));ch.append(chi,document.createTextNode(' 보유 종목 전체(NH·다른 증권사 국내, 코드·이름만 서버로)'));
  const save=el('button','저장'),test=el('button','연결 확인');save.type=test.type='button';
  form.append(w1,w2,w3,cw,ch,save,test);
  function draw(){
   if(!cache)return;i1.value=cache.cfg.movePct;i2.value=cache.cfg.surgeMult;i3.value=cache.cfg.repeatMin;
   const nHold=cache.rules.filter(r=>r.hold).length,nLv=cache.rules.filter(r=>r.target||r.stop).length,nMove=cache.rules.filter(r=>r.move||r.surge).length;
   status.textContent=(cache.telegram?'텔레그램 비밀값 설정됨':'텔레그램 비밀값 미설정 · 아래 순서대로 등록하면 알림이 갑니다')+' · 알림 종목 '+cache.rules.length+'개(보유 '+nHold+' · 목표/손절 '+nLv+' · 급등락·거래대금 '+nMove+') · 장중(09:00~15:35) 5분 기록 기준'+(cwi.checked?'':' · 관심 종목 전체는 꺼져 있어요');
   guide.hidden=cache.telegram;list.replaceChildren();
   const manual=cache.rules.filter(r=>r.target||r.stop);
   if(manual.length){const t=el('table',null,'alr-table'),h=el('tr');for(const x of ['종목','목표가','손절가',''])h.append(el('th',x));t.append(h);
    for(const r of manual){const tr=el('tr'),del=el('button','삭제');del.type='button';del.addEventListener('click',async()=>{await setLevels(r.code,r.name,{});draw()});
     tr.append(el('td',(r.name||r.code)+' ('+r.code+')'),el('td',r.target?r.target.toLocaleString('ko-KR'):'—'),el('td',r.stop?r.stop.toLocaleString('ko-KR'):'—'),el('td'));tr.lastChild.append(del);t.append(tr)}
    list.append(t)}else list.append(el('p','목표가·손절가는 종목을 눌러 뜨는 미리보기 창에서 정합니다.','alr-muted'));
  }
  save.addEventListener('click',async()=>{const cfg={movePct:Number(i1.value),surgeMult:Number(i2.value),repeatMin:Math.round(Number(i3.value))};
   setOpts({...opts(),watch:cwi.checked,hold:chi.checked});status.textContent='저장 중…';
   try{await push(cfg);draw();status.textContent+=' · 저장됨'}catch(e){status.textContent=e?.code==='RELAY_BAD_REQUEST'?'기준 숫자 범위를 확인하세요(급등락 1~30%, 배수 1~20, 간격 5~1440분).':'저장 실패 · '+(e?.code==='OWNER_ONLY'?OWNER_TEXT:'로그인과 연결을 확인하세요.')}});
  test.addEventListener('click',async()=>{status.textContent='확인 메시지 보내는 중…';
   try{const r=await call('alertTest',{});status.textContent=testText(r)}catch(e){status.textContent='보내지 못했습니다'+why(e)}});
  box.append(status,form,list,guide);host.append(box);
  if(!document.getElementById('alr-style')){const st=el('style');st.id='alr-style';st.textContent='.alr-box{margin:8px 0;padding:6px 10px;border:1px solid var(--line,#2a3550);border-radius:10px}.alr-box summary{cursor:pointer;font-weight:600}.alr-muted{color:var(--muted,#8a94a6);font-size:12px}.alr-form{display:flex;flex-wrap:wrap;gap:6px 12px;align-items:center;margin:6px 0}.alr-num input{width:72px}.alr-table{width:100%;font-size:12px;border-collapse:collapse}.alr-table td,.alr-table th{padding:3px 4px;text-align:left}.alr-guide{font-size:12px;padding-left:18px;color:var(--muted,#8a94a6)}';document.head.append(st)}
  function why(e){
   if(e?.alertText)return ' · '+e.alertText;
   if(root.DashboardTransport?.isRelay?.()===false)return ' · 지금 화면이 개발 중계가 아닌 직접 연결(GAS)로 붙어 있어요. 알림은 개발 중계 연결에서만 돼요.';
   const d=e?.diagnostic||{},code=String(d.code||e?.code||'').slice(0,40),http=Number.isInteger(d.http)?d.http:null;
   return (code?' (코드 '+code+(http?' · HTTP '+http:'')+(d.layer?' · '+d.layer:'')+')':'')+(/AUTH/.test(code)?' · 다시 로그인해 주세요.':/BAD_REQUEST|SCOPE|DENIED/.test(code)?' · 중계 버전을 확인해야 해요.':' · 이 문구를 알려 주세요.');
  }
  box.addEventListener('toggle',()=>{if(box.open&&!cache)load().then(draw,e=>{status.textContent='알림 설정을 읽지 못했습니다'+why(e)})});
 }
 return {load,push,setLevels,setLevelsMany,levels,mount,mergeRules,autoSync,scheduleAuto,holdings};
}
const api=Object.freeze({mergeRules,holdingList,testText,create,DEFAULT_CFG});
if(typeof module==='object'&&module.exports)module.exports=api;
else{root.MYInvestAlertSettingsV1=Object.freeze({...api,shared:create()});
 // 상단 '지수 설정' 버튼을 '설정'으로 바꾸고, 그 창 아래에 텔레그램 알림 칸을 함께 둔다(설정 메뉴는 상단 메뉴에서 빠져 있음).
 const wire=()=>{try{
  const btn=document.querySelector('header button[onclick="openModal()"]');if(btn){btn.textContent='⚙️ 설정';btn.title='설정 · 지수 표시 · 텔레그램 알림'}
  const h=document.querySelector('#mo h3');if(h)h.textContent='⚙️ 설정 · 지수 표시';
  // 창 높이는 그대로 두고(작은 화면 겹침 방지) 제목 줄에 알림 설정으로 가는 버튼만 더한다.
  const close=document.querySelector('#mo button[onclick="closeModal()"]');
  if(close&&!document.getElementById('moAlertBtn')){const b=document.createElement('button');b.id='moAlertBtn';b.type='button';b.dataset.shellControl='true';b.textContent='🔔 텔레그램 알림';b.style.marginLeft='auto';b.style.marginRight='6px';
   b.addEventListener('click',()=>{try{closeModal()}catch{}const shell=typeof DashboardShell!=='undefined'?DashboardShell:root.DashboardShell;if(typeof shell?.navigate==='function')shell.navigate('/settings');else location.hash='#/settings';setTimeout(()=>{const d=document.querySelector('#pageViewport .alr-box');if(d){d.open=true;d.scrollIntoView({block:'start'})}},400)});close.before(b)}
 }catch{}};
 if(root.document){if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',wire,{once:true});else wire()}
 // 계좌·관심 종목 화면이 새로 그려지면(보유 시세 반영 포함) 알림 대상 자동 맞춤을 예약한다.
 const sh=root.MYInvestAlertSettingsV1.shared;
 root.addEventListener?.('myinvest:holding-quotes',()=>sh.scheduleAuto());
 root.addEventListener?.('myinvest:page-refreshed',e=>{if(['accounts','home','sectors','leaders'].includes(e?.detail?.page))sh.scheduleAuto()});
}
})(globalThis);
