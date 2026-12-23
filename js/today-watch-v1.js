/* MY INVEST V2 — 홈 맨 위 '오늘 볼 것'(오늘·내일 일정, 5·20·60일 주도주 변화)과 '조회 자산' 밑의 손절선 점검.
 * 손절선 점검: 손절선에 가까운 순으로 한 종목 한 줄, 이미 손절선보다 5% 넘게 내려간 종목은 접어 둔다(사용자 요청 2026-12-23).
 * 계좌 값은 이미 읽어 둔 메모리의 보유 요약만 쓴다. 새로 읽거나 저장하거나 보내지 않는다.
 * 손절선: 알림에 손절가를 넣은 종목은 그 값, 아니면 평단 −5%(사용자 결정 2026-12-22). 위험표의 −7%와는 따로다.
 * 주도주 변화: 서버가 하루 한 번 남기는 기간별 상위 20(기본 기준)의 전날 대비 차이. 공개 종목 코드·이름뿐이다. */
(function(root){
'use strict';
const STOP_PCT=5,NEAR_PCT=3,DEEP_PCT=5,LOAD_MS=30*60000,RETRY_MS=5*60000,SHOW_HOLD=6,SHOW_IN=5,SHOW_OUT=3;
const KR=/^[0-9][0-9A-Z]{5}$/,US=/^[A-Z][A-Z0-9.\-]{0,9}$/,PERIOD=Object.freeze({'5d':'5일','20d':'20일','60d':'60일'});
const finite=v=>typeof v==='number'&&Number.isFinite(v),pos=v=>finite(v)&&v>0;
// 보유 종목 → 손절선까지 남은 폭(순수). 현재가·평단을 모르면 0으로 채우지 않고 '시세 미확인'으로만 센다.
function watch(combined,{levels=()=>null,stopPct=STOP_PCT,nearPct=NEAR_PCT}={}){
 const rows=(Array.isArray(combined)?combined:[]).filter(r=>r&&r.draft!==true&&pos(r.quantity)),near=[];let unknown=0;
 for(const r of rows){
  const code=r.code?String(r.code):'';let own=null;
  if(r.market==='domestic'&&KR.test(code)){try{const v=levels(code)?.stop;if(pos(v))own=v}catch{}}
  const stop=own??(pos(r.avgPrice)?r.avgPrice*(1-stopPct/100):null);
  if(stop===null||!pos(r.currentPrice)){unknown++;continue}
  // 소수 계산 끝자리 때문에 경계(정확히 3%, 정확히 손절선)가 갈리지 않게 소수 여섯째 자리에서 자른다.
  const gap=Math.round((r.currentPrice/stop-1)*1e8)/1e6;if(gap>nearPct)continue;
  near.push({code,name:String(r.name||code||'종목명 미확인').slice(0,24),market:r.market,currency:typeof r.currency==='string'?r.currency:null,price:r.currentPrice,stop,gap,hit:gap<=0,deep:gap<-DEEP_PCT,own:own!==null,at:typeof r.priceAt==='string'?r.priceAt:null});
 }
 near.sort((a,b)=>Math.abs(a.gap)-Math.abs(b.gap)||a.gap-b.gap||a.name.localeCompare(b.name,'ko'));
 return {count:rows.length,unknown,near};
}
const priceText=(v,c,market)=>c==='KRW'||!c&&market==='domestic'?Math.round(v).toLocaleString('ko-KR')+'원':v.toLocaleString('en-US',{minimumFractionDigits:c==='JPY'?0:2,maximumFractionDigits:c==='JPY'?0:v<1?4:2})+' '+(c||'(통화 미확인)');
const gapText=r=>r.hit?(r.gap===0?'손절선에 닿음':'손절선 아래 '+Math.abs(r.gap).toFixed(1)+'%'):'손절선까지 '+r.gap.toFixed(1)+'%';
// 서버 응답 → 기간별 변화(순수). 모양이 다르면 null.
function change(data){
 if(!data||!Array.isArray(data.items))return null;
 const pick=v=>(Array.isArray(v)?v:[]).filter(x=>Array.isArray(x)&&KR.test(String(x[0]||''))).slice(0,20).map(x=>({code:String(x[0]),name:String(x[1]||x[0]).slice(0,30)}));
 const day=v=>typeof v==='string'&&/^\d{4}-\d\d-\d\d$/.test(v)?v:null;
 const items=data.items.filter(x=>x&&Object.hasOwn(PERIOD,x.period)).map(x=>({period:x.period,label:PERIOD[x.period],prev:day(x.prev),steady:x.steady===true,in:pick(x.in),out:pick(x.out)}));
 return {day:day(data.day),items};
}
function create({post,now=Date.now,ready=()=>true}={}){
 const send=()=>post||(typeof extPost==='function'?extPost:root.extPost);
 let data=null,at=0,failedAt=0,failed=false,busy=null;
 function load(){
  if(busy)return busy;
  const t=now();if(data&&t-at<LOAD_MS||failedAt&&t-failedAt<RETRY_MS)return Promise.resolve(false);
  const fn=send();if(typeof fn!=='function'||!ready())return Promise.resolve(false);
  busy=Promise.resolve().then(()=>fn('krxLeaderChange',{})).then(r=>{const v=change(r);if(!v)throw Error('LEADER_CHANGE_SHAPE');data=v;at=now();failedAt=0;failed=false;return true})
   .catch(()=>{failedAt=now();failed=true;return true}).finally(()=>{busy=null});
  return busy;
 }
 return {load,state:()=>({data,failed,loading:!!busy})};
}
// 손절선 줄: 이름만 줄어들고 손절선 값은 잘리지 않는다. 칸이 넓으면 현재가까지, 좁으면(폴드 접은 화면·PC 오른쪽 칸) 손절선 값만, 아주 좁으면 값을 둘째 줄에.
const CSS='.tdw-cols{display:grid;gap:10px 18px;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr))}.tdw-cols>div{min-width:0}.tdw h4{margin:0 0 4px;font-size:13px;color:#dbe6f5}.tdw ul{margin:0;padding:0;list-style:none;display:grid;gap:4px}.tdw li{display:flex;flex-wrap:wrap;gap:4px 8px;align-items:center;font-size:13px;line-height:1.5;min-width:0}.tdw p{margin:2px 0;font-size:12px;color:#b6c5d9;overflow-wrap:anywhere}'+
 '.tdw-tag{font-size:12px;font-weight:700;padding:1px 8px;border-radius:999px;background:#4d3a12;color:#ffd98a;white-space:nowrap}.tdw-tag.hit{background:#4f1a1a;color:#ffb0ae}.tdw-tag.plain{background:#1b2740;color:#c9d6e8}.tdw button{min-height:44px;padding:2px 10px;border:1px solid #40516a;border-radius:8px;background:#172238;color:#e9eef7;font:inherit;font-size:13px;cursor:pointer;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.tdw .tdw-lines{container-type:inline-size}.tdw .tdw-line{display:grid;grid-template-columns:minmax(0,1fr) max-content;gap:2px 8px;white-space:nowrap}.tdw .tdw-line>*{min-width:0;overflow:hidden;text-overflow:ellipsis}.tdw .tdw-line small{grid-column:1/-1}'+
 '@container (min-width:280px){.tdw .tdw-line{grid-template-columns:minmax(0,1fr) max-content max-content}.tdw .tdw-line small{grid-column:auto}.tdw .tdw-line .tdw-now{display:none}}@container (min-width:430px){.tdw .tdw-line{grid-template-columns:minmax(0,9.5em) max-content minmax(0,1fr)}.tdw .tdw-line .tdw-now{display:inline}}'+
 '.tdw .tdw-line button{min-height:36px;text-align:left}.tdw summary{cursor:pointer;min-height:36px;display:flex;align-items:center;font-size:13px;color:#c9d6e8}.tdw .tdw-run{flex-wrap:nowrap;overflow-x:auto}.tdw .tdw-run>*{flex:none}.tdw .tdw-run button{min-height:36px}.tdw small{color:#9fb1c9;font-size:12px}';
const md=d=>d?d.slice(5):'날짜 미확인';
// hold: 보유 종목 칸(홈은 '조회 자산' 카드 안에 둔다), low: 주도주 변화 칸('오늘 볼 것'). 내용이 같으면 다시 그리지 않는다.
function render({hold:box,low},{snap=null,lead=null,levels,onPick=()=>{},onAccounts=()=>{}}={}){
 const doc=box.ownerDocument||root.document,el=(tag,text,cls)=>{const n=doc.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n};
 const pick=(name,arg)=>{const b=el('button',name);b.type='button';b.title=name+' · 종목 분석 열기';b.addEventListener('click',()=>onPick(arg));return b};
 const w=watch(snap?.combined,{levels}),out=[];
 const key=JSON.stringify([w,snap?.complete===true,lead?.data??null,lead?.failed??null,lead?.loading??null]);if(box.dataset.key===key)return false;box.dataset.key=key;
 out.push(el('h4','손절선에 가까운 보유 종목'));
 if(!w.count){const p=el('p','보유 종목을 아직 읽지 않았습니다. '),b=el('button','계좌 열기');b.type='button';b.addEventListener('click',onAccounts);p.append(b);out.push(p)}
 else{
  if(w.near.length){
   const line=r=>{
    const li=el('li',null,'tdw-line'),kr=r.market==='domestic'&&KR.test(r.code),us=r.market==='overseas'&&r.currency==='USD'&&US.test(r.code);
    const now='현재 '+priceText(r.price,r.currency,r.market),stop='손절 '+priceText(r.stop,r.currency,r.market)+(r.own?'(알림)':''),price=el('small');
    price.append(el('span',now+' · ','tdw-now'),el('span',stop));li.title=r.name+' · '+gapText(r)+' · '+now+' · '+stop;
    li.append(kr||us?pick(r.name,{code:r.code,name:r.name,market:us?'US':'KR'}):el('span',r.name),el('span',gapText(r),'tdw-tag'+(r.hit?' hit':'')),price);
    return li;
   };
   const top=w.near.filter(r=>!r.deep).slice(0,SHOW_HOLD),rest=w.near.filter(r=>!top.includes(r)),deep=rest.filter(r=>r.deep).length;
   if(top.length){const ul=el('ul',null,'tdw-lines');ul.append(...top.map(line));out.push(ul)}else out.push(el('p','손절선 가까이(위로 '+NEAR_PCT+'%, 아래로 '+DEEP_PCT+'%)에 있는 종목은 없습니다.'));
   if(rest.length){
    // 다시 그려도 펼친 상태를 지킨다.
    const more=el('details'),ul=el('ul',null,'tdw-lines');more.open=box.dataset.more==='1';more.addEventListener('toggle',()=>{box.dataset.more=more.open?'1':'0'});
    ul.append(...rest.map(line));more.append(el('summary',(deep?'손절선보다 '+DEEP_PCT+'% 넘게 내려간 '+deep+'종목':'')+(rest.length>deep?(deep?' 외 ':'')+'손절선 가까운 종목 '+(rest.length-deep)+'개 더':'')+' 보기'),ul);out.push(more);
   }
  }else out.push(el('p',w.unknown===w.count?'시세를 확인한 보유 종목이 아직 없습니다.':'손절선 '+NEAR_PCT+'% 안에 든 종목이 없습니다.'));
  out.push(el('p','평단 −'+STOP_PCT+'% 기준(위험표는 −7%), 알림에 손절가를 넣은 종목은 그 값(알림) · 마지막으로 받은 시세'+(w.unknown?' · 시세 미확인 '+w.unknown+'종목 제외':'')+(snap?.complete===true?'':' · 일부 계좌나 시세가 빠져 있을 수 있음')));
 }
 box.replaceChildren(...out);low.replaceChildren(el('h4','주도주 변화'));
 const d=lead?.data,seen=d?.items.filter(x=>x.prev)||[];
 if(!d)low.append(el('p',lead?.failed?'주도주 변화를 받지 못했습니다. 잠시 뒤 다시 시도합니다.':'주도주 변화 확인 중'));
 else if(!seen.length)low.append(el('p','비교 자료를 쌓는 중입니다. 이틀 치가 모이면 보입니다.'));
 else{
  const ul=el('ul');
  for(const x of seen){
   const li=el('li',null,'tdw-run');li.append(el('span',x.label,'tdw-tag plain'));
   if(!x.in.length&&!x.out.length)li.append(el('small','상위 20 그대로'));
   if(x.in.length){li.append(el('small','새로'),...x.in.slice(0,SHOW_IN).map(r=>pick(r.name,{...r,market:'KR'})));if(x.in.length>SHOW_IN)li.append(el('small','외 '+(x.in.length-SHOW_IN)))}
   if(x.out.length)li.append(el('small','빠짐 '+x.out.slice(0,SHOW_OUT).map(r=>r.name).join(', ')+(x.out.length>SHOW_OUT?' 외 '+(x.out.length-SHOW_OUT):'')));
   ul.append(li);
  }
  low.append(ul,el('p',md(d.day)+' 종가 · '+md(seen[0].prev)+'과 비교 · 국내 기본 기준 상위 20'+(seen.every(x=>x.steady)?'':' · 과거 일봉을 채우는 중이라 시장 변화가 아닌 이유로도 바뀔 수 있음')));
 }
 return true;
}
const api={STOP_PCT,NEAR_PCT,DEEP_PCT,watch,change,create,render,gapText,priceText,CSS};
if(typeof module==='object'&&module.exports)module.exports=api;
else root.MYInvestTodayWatchV1=Object.freeze({...api,shared:create({ready:()=>{try{return !!LS('invest_session_token')&&root.DashboardTransport?.isRelay?.()!==false}catch{return false}}})});
})(typeof globalThis!=='undefined'?globalThis:this);
