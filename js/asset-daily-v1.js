(function(root){
'use strict';
/* 계좌관리 > 한눈에: 하루 1회 계좌 평가액 기록과 기간별 자산 그래프.
 * - 서버(TEST GAS AssetDaily, Google 시트)에 사용자별·날짜별 한 줄. 합계·국내/해외 합계·종목 수만 보낸다(계좌번호·종목 목록 없음).
 * - NH와 다른 증권사 자료가 모두 조회되고 시세가 빠짐없는(완성된) 날만 저장한다. 임시 검토값이 있으면 저장하지 않는다.
 * - 평일만. 같은 날은 장 마감(15:40) 뒤 값을 한 번 더 저장하고, 그 밖엔 1시간이 지나고 0.2% 넘게 바뀐 경우만 다시 저장한다.
 * - 보유종목 평가 기준이며 예수금·현금은 들어가지 않는다. */
const DAY=86400000,READ_TTL=5*60000,CLOSE_HM='15:40',RESAVE_MS=60*60000,RESAVE_PCT=0.002;
const PERIODS=[['1m','1개월',31],['3m','3개월',92],['6m','6개월',183],['1y','1년',366],['all','전체',null]];
const METRICS=[['value','평가액'],['profit','평가손익'],['rate','수익률']];
const kstDay=ms=>new Date(ms+9*3600000).toISOString().slice(0,10);
const kstHM=ms=>new Date(ms+9*3600000).toISOString().slice(11,16);
const weekday=ms=>{const d=new Date(ms+9*3600000).getUTCDay();return d>=1&&d<=5};
const int=v=>Number.isFinite(v)?String(Math.round(v)):null;
const num=v=>v==null||v===''?null:Number(v);
// 계좌 한눈에 계산 결과 → 저장할 하루 값. 완성되지 않았으면 null.
function toSnapshot(snap,now=Date.now()){
 if(!snap||snap.complete!==true||snap.nhLoaded!==true||snap.externalLoaded!==true||snap.draft)return null;
 const s=snap.result?.summary||{},value=s.valueKrw;if(!Number.isFinite(value)||value<=0)return null;
 const mk=k=>(snap.byMarket||[]).find(x=>x&&x.key===k)?.valueKrw;
 const holdings=Array.isArray(snap.combined)?snap.combined.length:Array.isArray(snap.details)?snap.details.length:0;
 const profit=int(s.profitKrw),cost=int(s.costKrw);
 return {day:kstDay(now),valueKrw:int(value),costKrw:cost!==null&&Number(cost)>=0?cost:null,profitKrw:profit,domesticKrw:Number.isFinite(mk('국내'))&&mk('국내')>=0?int(mk('국내')):null,
  overseasKrw:Number.isFinite(mk('해외'))&&mk('해외')>=0?int(mk('해외')):null,holdings:Math.min(holdings,1000),complete:true};
}
// 저장할지: 주말 아님 + (오늘 처음 | 장 마감 뒤 첫 값 | 1시간 지나고 0.2% 넘게 바뀜).
function shouldSave(saved,next,now=Date.now()){
 if(!next||!weekday(now)||next.day!==kstDay(now))return false;
 if(!saved||saved.day!==next.day)return true;
 const at=Date.parse(saved.savedAt);if(!Number.isFinite(at))return true;
 if(kstHM(now)>=CLOSE_HM&&(kstDay(at)!==next.day||kstHM(at)<CLOSE_HM))return true;
 const before=Number(saved.valueKrw),after=Number(next.valueKrw);
 return now-at>=RESAVE_MS&&before>0&&Math.abs(after-before)/before>=RESAVE_PCT;
}
function points(days,period,metric,now=Date.now()){
 const span=PERIODS.find(p=>p[0]===period)?.[2],from=span?kstDay(now-span*DAY):'';
 return (days||[]).filter(d=>d&&d.day>=from).map(d=>{const v=num(d.valueKrw),p=num(d.profitKrw),c=num(d.costKrw);
  const y=metric==='profit'?p:metric==='rate'?(c>0&&Number.isFinite(p)?p/c*100:null):v;return {day:d.day,y,value:v,profit:p}}).filter(x=>Number.isFinite(x.y));
}
function change(list){
 if(list.length<2)return null;const a=list[0],b=list[list.length-1];
 return {from:a.day,to:b.day,value:Number.isFinite(a.value)&&Number.isFinite(b.value)?b.value-a.value:null,profit:Number.isFinite(a.profit)&&Number.isFinite(b.profit)?b.profit-a.profit:null};
}
// --- 서버 ---
const token=()=>{try{return typeof LS==='function'?LS('invest_session_token'):typeof root.LS==='function'?root.LS('invest_session_token'):null}catch{return null}};
const ready=()=>root.MYINVEST_TRANSPORT_CONFIG?.userLayout===true&&!!token()&&typeof (typeof extPost==='function'?extPost:root.extPost)==='function';
const call=(a,x)=>(typeof extPost==='function'?extPost:root.extPost)(a,x||{});
const codeOf=e=>String(e?.diagnostic?.code||e?.code||e?.message||'');
const notReady=c=>/ASSET_DISABLED|RELAY_SCOPE_BLOCKED|ACTION|UNKNOWN/.test(c);
let cache=null,saving=null;const listeners=new Set();
function notify(){for(const f of [...listeners]){try{f()}catch{}}}
async function read({force=false}={}){
 const t=token();if(!force&&cache&&cache.token===t&&cache.until>Date.now())return cache.value;
 const v=await call('assetDailyRead',{});if(!Array.isArray(v?.days))throw Error('ASSET_FORMAT');
 if(token()!==t)throw Error('세션이 변경됐습니다.');
 cache={token:t,until:Date.now()+READ_TTL,value:v};return v;
}
// 화면이 계산을 마칠 때마다 부른다. 조건이 맞을 때만 저장(하루 몇 번 이하). 실패해도 화면은 그대로.
async function record(snap,{now=Date.now()}={}){
 if(!ready())return 'off';const next=toSnapshot(snap,now);if(!next)return 'incomplete';if(saving)return 'busy';
 saving=(async()=>{try{
  let r=await read();const saved=r.days.find(d=>d.day===next.day);if(!shouldSave(saved,next,now))return 'same';
  let res;try{res=await call('assetDailySave',{snapshot:next,expectedRevision:r.revision,confirmReplace:true})}
  catch(e){if(!/ASSET_CONFLICT/.test(codeOf(e)))throw e;r=await read({force:true});res=await call('assetDailySave',{snapshot:next,expectedRevision:r.revision,confirmReplace:true})}
  const days=r.days.filter(d=>d.day!==next.day).concat(res.day?[res.day]:[]).sort((a,b)=>a.day.localeCompare(b.day));
  cache={token:token(),until:Date.now()+READ_TTL,value:{...r,revision:res.revision,total:res.total,days}};notify();return res.kept?'kept':'saved';
 }catch(e){return notReady(codeOf(e))?'not-ready':'failed'}finally{saving=null}})();
 return saving;
}
// --- 화면 ---
const CSS=`.ad{display:grid;gap:8px;min-width:0}.ad h2{margin:0}.ad-chips{display:flex;flex-wrap:wrap;gap:6px}.ad-chips button{border-radius:999px;padding:5px 11px;min-height:34px}.ad-chips button[aria-pressed=true]{background:#203e5e;border-color:var(--blue,#4aa3ff);font-weight:700}
.ad-msg{margin:0;font-size:12px;color:var(--muted,#9fb0c8);overflow-wrap:anywhere}.ad-up{color:#ff8a8a}.ad-down{color:#7fb6ff}.ad-sum{display:flex;flex-wrap:wrap;gap:4px 14px}.ad-sum span{overflow-wrap:anywhere}
.ad svg{width:100%;height:auto;display:block}.ad .ad-grid{stroke:#2c3a52;stroke-width:1}.ad .ad-line{fill:none;stroke:var(--blue,#4aa3ff);stroke-width:2}.ad .ad-zero{stroke:#6b7a90;stroke-dasharray:3 3}.ad text{fill:var(--muted,#9fb0c8);font-size:11px}`;
function el(tag,text,cls){const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n}
const won=v=>Number.isFinite(v)?(v>0?'+':v<0?'−':'')+Math.abs(Math.round(v)).toLocaleString('ko-KR')+'원':'—';
const plainWon=v=>Number.isFinite(v)?Math.round(v).toLocaleString('ko-KR')+'원':'—';
const tone=v=>Number.isFinite(v)&&v!==0?(v>0?'ad-up':'ad-down'):null;
const short=(v,metric)=>metric==='rate'?v.toFixed(1)+'%':Math.abs(v)>=1e8?(v/1e8).toFixed(Math.abs(v)>=1e10?0:2)+'억':Math.abs(v)>=1e4?Math.round(v/1e4).toLocaleString('ko-KR')+'만':String(Math.round(v));
function chart(list,metric){
 const W=640,H=200,L=56,R=10,T=10,B=26,NS='http://www.w3.org/2000/svg',svg=document.createElementNS(NS,'svg');
 svg.setAttribute('viewBox','0 0 '+W+' '+H);svg.setAttribute('role','img');
 const ys=list.map(p=>p.y);let lo=Math.min(...ys),hi=Math.max(...ys);if(metric!=='value'){lo=Math.min(lo,0);hi=Math.max(hi,0)}if(hi===lo){hi+=1;lo-=1}const pad=(hi-lo)*0.08;lo-=pad;hi+=pad;
 const x=i=>L+(list.length===1?0:(W-L-R)*i/(list.length-1)),y=v=>T+(H-T-B)*(hi-v)/(hi-lo);
 const add=(tag,attrs,text)=>{const n=document.createElementNS(NS,tag);for(const k in attrs)n.setAttribute(k,attrs[k]);if(text!=null)n.textContent=text;svg.append(n);return n};
 for(let i=0;i<=3;i++){const v=lo+(hi-lo)*i/3;add('line',{x1:L,x2:W-R,y1:y(v),y2:y(v),class:'ad-grid'});add('text',{x:L-4,y:y(v)+4,'text-anchor':'end'},short(v,metric))}
 if(metric!=='value'&&lo<0&&hi>0)add('line',{x1:L,x2:W-R,y1:y(0),y2:y(0),class:'ad-zero'});
 add('path',{d:list.map((p,i)=>(i?'L':'M')+x(i).toFixed(1)+' '+y(p.y).toFixed(1)).join(' '),class:'ad-line'});
 if(list.length===1)add('circle',{cx:x(0),cy:y(list[0].y),r:3,fill:'currentColor'});
 const ticks=list.length<=1?[0]:[0,Math.floor((list.length-1)/2),list.length-1];for(const i of new Set(ticks))add('text',{x:x(i),y:H-8,'text-anchor':i===0?'start':i===list.length-1?'end':'middle'},list[i].day.slice(5).replace('-','/'));
 const last=list[list.length-1];svg.setAttribute('aria-label',(METRICS.find(m=>m[0]===metric)?.[1]||'')+' 추이, '+list[0].day+'부터 '+last.day+'까지, 마지막 '+short(last.y,metric));
 return svg;
}
function mount(host,{now=()=>Date.now()}={}){
 const box=el('section',null,'card ad'),style=el('style');style.textContent=CSS;host.append(box);
 let period='3m',metric='value',data=null,error=null,closed=false;
 try{period=localStorage.getItem('myinvest_ad_period')||period;if(!PERIODS.some(p=>p[0]===period))period='3m';metric=localStorage.getItem('myinvest_ad_metric')||metric;if(!METRICS.some(m=>m[0]===metric))metric='value'}catch{}
 const chips=(items,cur,set)=>{const c=el('div',null,'ad-chips');for(const [k,t] of items){const b=el('button',t);b.type='button';b.setAttribute('aria-pressed',String(cur===k));b.onclick=()=>{set(k);paint()};c.append(b)}return c};
 function paint(){
  if(closed)return;box.replaceChildren(style,el('h2','자산 추이'));
  if(!token()){box.append(el('p','로그인하면 볼 수 있어요.','ad-msg'));return}
  if(!ready()){box.append(el('p','평가액 기록은 계좌 저장이 켜진 서버 연결에서만 쌓여요.','ad-msg'));return}
  if(error){box.append(el('p',error==='not-ready'?'평가액 기록 기능이 아직 서버에 반영되지 않았어요. 반영되면 오늘부터 쌓여요.':'평가액 기록을 불러오지 못했어요.','ad-msg'));if(error!=='not-ready'){const again=el('button','다시 불러오기');again.type='button';again.onclick=()=>{error=null;data=null;paint();void load(true)};box.append(again)}return}
  if(!data){box.append(el('p','평가액 기록 불러오는 중…','ad-msg'));return}
  box.append(chips(PERIODS.map(p=>[p[0],p[1]]),period,k=>{period=k;try{localStorage.setItem('myinvest_ad_period',k)}catch{}}),chips(METRICS,metric,k=>{metric=k;try{localStorage.setItem('myinvest_ad_metric',k)}catch{}}));
  const list=points(data.days,period,metric,now()),all=points(data.days,period,'value',now()),ch=change(all);
  if(list.length<2){box.append(el('p',(data.days.length?'기록이 '+data.days.length+'일 있어요. ':'')+'2일 이상 쌓이면 그래프가 보여요. 계좌관리를 열 때 평일 하루 한 번(장 마감 뒤 값 우선) 저장해요.','ad-msg'))}
  else box.append(chart(list,metric));
  if(ch){const sum=el('div',null,'ad-sum'),a=el('span','평가액 변화 '),b=el('span','평가손익 변화 ');a.append(el('b',won(ch.value),tone(ch.value)));b.append(el('b',won(ch.profit),tone(ch.profit)));
   sum.append(el('span',ch.from.slice(5).replace('-','/')+' → '+ch.to.slice(5).replace('-','/')),a,b);box.append(sum)}
  const last=data.days[data.days.length-1];
  box.append(el('p',(last?'마지막 기록 '+last.day+' '+plainWon(num(last.valueKrw))+' · ':'')+'평가액 변화에는 입금·출금이 섞여 있어요. 평가손익 변화가 실제 손익 흐름에 가까워요. 보유종목 평가 기준이라 예수금은 빠져요.','ad-msg'));
 }
 async function load(force){error=null;try{const v=await read({force});if(!closed)data=v}catch(e){if(!closed){data=null;error=notReady(codeOf(e))?'not-ready':'failed'}}paint()}
 const on=()=>{data=cache?.value||data;paint()};listeners.add(on);
 paint();if(token()&&ready())load(false);
 return {refresh:()=>load(true),destroy(){closed=true;listeners.delete(on);box.remove()}};
}
const api=Object.freeze({toSnapshot,shouldSave,points,change,record,read,mount,kstDay});
if(typeof module==='object'&&module.exports)module.exports=api;else root.MYInvestAssetDailyV1=api;
})(globalThis);
