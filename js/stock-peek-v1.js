/* MY INVEST V2 — 종목 미리보기 창.
 * 어느 화면에서든 종목 이름(코드)을 누르면 화면을 떠나지 않고 작은 차트 창을 띄운다.
 * 국내 차트는 서버(D1)에 저장된 일봉(krxStockSeries)과 오늘 5분 기록(krxIntraday)만 쓴다.
 * 미국 차트는 미국 종목 기준표(InstrumentNames)에 있는 티커만, 종목 분석 화면과 같은 일봉 경로(InvestWorkflow.ensure)로
 * 받는다. 이미 받은 종목은 캐시·저장본을 다시 쓰고, 처음이면 종목 분석과 같은 공개 일봉 한 번만 조회한다.
 * '종목 분석' 버튼을 눌러야 종목 분석 화면으로 넘어간다. 계좌·주문 정보는 다루지 않는다.
 */
(function(root){
'use strict';
const KR=/^[0-9][0-9A-Z]{5}$/,US=/^[A-Z]{1,5}(?:[.-][A-Z])?$/;
// "이름 (005930)" 꼴. 이름은 괄호·숫자로 시작하지 않는 1~30자.
const TEXT=/([^\s()\d][^()]{0,29}?)\s*\(([0-9][0-9A-Z]{5})\)/;
const SKIP='input,textarea,select,option,a[href],summary,label,[contenteditable=""],[contenteditable=true],.spk-root,[data-peek=off]';
const DAYS=130,TTL=10*60000;
// 클릭 대상에서 종목을 찾는다. 버튼·링크 같은 자체 동작이 있는 요소는 건드리지 않는다(data-stock 표시가 있으면 예외).
function detect(target){
 if(!target||typeof target.closest!=='function')return null;
 const marked=target.closest('[data-stock]');
 if(marked&&!marked.closest('.spk-root')){const [code,name]=String(marked.getAttribute('data-stock')||'').split('|');const c=String(code||'').trim().toUpperCase();
  if(KR.test(c)||US.test(c))return {code:c,name:(name||'').trim()||c,el:marked}}
 if(target.closest(SKIP)||target.closest('button'))return null;
 let el=target;
 for(let i=0;i<4&&el&&el.nodeType===1;i++,el=el.parentElement){
  const text=String(el.textContent||'').replace(/\s+/g,' ').trim();
  if(text.length>90)break;
  const m=TEXT.exec(text);
  if(m){const all=text.match(/\([0-9][0-9A-Z]{5}\)/g)||[];if(all.length!==1)return null;return {code:m[2],name:m[1].replace(/^[\d.#\s·]+/,'').trim()||m[2],el}}
 }
 return null;
}
const fmt=n=>Number.isFinite(n)?Math.round(n).toLocaleString('ko-KR'):'—';
// 미국 종목 가격은 달러 소수 둘째 자리.
const usd=n=>Number.isFinite(n)?n.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})+' USD':'—';
// 종목 분석이 받은 미국 일봉(bars [{t,o,h,l,c,v}], 뉴욕 장 기준) → 저장 일봉 행 꼴 [day,o,h,l,c,null,v]. 순수 함수.
function usRows(bars){
 if(!Array.isArray(bars))return [];
 let f=null;try{f=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'})}catch{return []}
 const day=t=>{const p=Object.fromEntries(f.formatToParts(new Date(t)).map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day};
 const out=[];for(const b of bars){if(!b||!Number.isFinite(b.t)||!(b.c>0))continue;out.push([day(b.t),b.o,b.h,b.l,b.c,null,Number.isFinite(b.v)&&b.v>0?b.v:null])}
 return out;
}
const pct=n=>Number.isFinite(n)?(n>0?'+':'')+n.toFixed(2)+'%':'—';
// 종가 배열 → SVG 경로(종가선 + 20일 평균). 순수 함수.
function chartPath(closes,w=320,h=120,pad=4){
 const v=closes.filter(Number.isFinite);if(v.length<2)return null;
 const ma=closes.map((_,i)=>i<19?null:closes.slice(i-19,i+1).reduce((a,b)=>a+b,0)/20);
 const all=[...v,...ma.filter(Number.isFinite)],lo=Math.min(...all),hi=Math.max(...all),span=hi-lo||1;
 const x=i=>pad+i*(w-2*pad)/(closes.length-1),y=n=>pad+(h-2*pad)*(1-(n-lo)/span);
 const line=arr=>arr.map((n,i)=>Number.isFinite(n)?(i&&Number.isFinite(arr[i-1])?'L':'M')+x(i).toFixed(1)+' '+y(n).toFixed(1):'').join('');
 return {close:line(closes),ma:line(ma),lo,hi};
}
// 캔들 + 아래 거래 막대(국내 서버 자료는 거래대금, 미국·종목 분석은 거래량) SVG 도형(순수). bars: [{o,h,l,c,v}], 시가·고가·저가가 없으면 종가만 짧은 가로선.
// min: 그리는 데 필요한 봉 수(기본 2). 새 상장 종목은 1을 넘겨 봉 하나도 그린다.
function candleShapes(bars,w=320,h=130,vh=34,pad=4,min=2){
 const list=bars.filter(b=>Number.isFinite(b.c));if(!list.length||list.length<min)return null;
 const hiOf=b=>b.h??Math.max(b.o??b.c,b.c),loOf=b=>b.l??Math.min(b.o??b.c,b.c);
 const lo=Math.min(...list.map(loOf)),hi=Math.max(...list.map(hiOf)),span=hi-lo||1,step=(w-2*pad)/list.length,bw=Math.max(1,Math.min(8,step*0.7));
 const y=n=>pad+(h-2*pad)*(1-(n-lo)/span),vmax=Math.max(...list.map(b=>b.v||0))||1;
 const ma=list.map((_,i)=>i<19?null:list.slice(i-19,i+1).reduce((a,b)=>a+b.c,0)/20);
 const out=list.map((b,i)=>{const x=pad+step*(i+0.5),up=b.o==null?null:b.c>=b.o;
  return {x,up,prov:b.prov===true,wick:b.h!=null&&b.l!=null?[y(b.h),y(b.l)]:null,body:b.o==null?[y(b.c),y(b.c)]:[y(Math.max(b.o,b.c)),y(Math.min(b.o,b.c))],bw,vol:b.v?Math.max(1,(vh-2)*b.v/vmax):0}});
 const line=ma.map((n,i)=>n===null?'':(ma[i-1]===null||i===0?'M':'L')+out[i].x.toFixed(1)+' '+y(n).toFixed(1)).join('');
 return {candles:out,ma:line,lo,hi,vh};
}
// 오늘(잠정) 봉(순수). 서버 일봉은 다음 영업일 아침에야 오늘 것이 저장되므로, 오늘 5분 기록(그리고 더 새 공용 현재가)으로
// 아직 확정되지 않은 봉 하나를 만든다. 저장 일봉의 마지막 날보다 뒤인 날만. 시가는 첫 5분 기록 값이라 실제 시가와 다를 수 있다.
// intra: {day, rows:[[t,price,rate,value,volume]]}, hub: {price, observedAt(ms)}, lastDay: 저장 일봉 마지막 날.
const kstDay=ms=>Number.isFinite(ms)?new Date(ms+9*3600000).toISOString().slice(0,10):null;
// 차트 아래 날짜 축(순수): 봉 x 위치와 날짜(YYYY-MM-DD)로 눈금 약 5개. 첫·마지막 봉은 꼭 넣고 너무 붙은 눈금은 뺀다.
// 라벨은 M/D, 해가 바뀌는 눈금과 첫 눈금은 YY/M/D.
function dateTicks(days,xs,{count=5,minGap=44}={}){
 const n=Math.min(days.length,xs.length);if(!n)return [];
 const want=[...new Set([0,...Array.from({length:Math.max(0,count-2)},(_,i)=>Math.round((i+1)*(n-1)/(count-1))),n-1])].sort((a,b)=>a-b);
 const out=[];
 for(const i of want){if(!/^\d{4}-\d{2}-\d{2}$/.test(days[i]||''))continue;
  if(out.length&&xs[i]-out.at(-1).x<minGap){if(i===n-1)out.pop();else continue}
  out.push({i,x:xs[i],day:days[i]})}
 return out.map((t,k)=>{const [y,m,d]=t.day.split('-'),py=k?out[k-1].day.slice(0,4):null;return {...t,label:(k===0||py!==y?y.slice(2)+'/':'')+Number(m)+'/'+Number(d)}});
}
function rangeText(days){const a=days[0],b=days.at(-1);if(!a||!b)return '';return a.replace(/-/g,'.')+' ~ '+(a.slice(0,4)===b.slice(0,4)?b.slice(5):b).replace(/-/g,'.')}
// 캔들 + 날짜 축 SVG(브라우저). page-stocks 종목 분석도 같은 그림을 쓴다.
// marks: [{day,pct,text}] — 크게 움직인 날 표시. 누르면 onPick(day). 표시가 붙어 있으면 누르는 칸을 가운데에서 나눈다.
function candleMarks(mk,top,days,candles,marks,onPick){
 const list=marks.map(m=>({...m,i:days.indexOf(m.day)})).filter(m=>m.i>=0).sort((a,b)=>a.i-b.i);
 list.forEach((m,k)=>{const x=candles[m.i].x,up=m.pct>0,col=up?'#ef4444':'#3b82f6',ys=candles[m.i].wick||candles[m.i].body;
  const y=up?Math.max(9,ys[0]-3):Math.min(121,ys[1]+3),d=up?'M'+(x-4)+' '+(y-7)+'h8l-4 6z':'M'+(x-4)+' '+(y+7)+'h8l-4 -6z';
  const l=Math.max(0,x-14,k?(list[k-1].x+x)/2:0),next=list[k+1]?candles[list[k+1].i].x:Infinity,r=Math.min(320,x+14,(x+next)/2);m.x=x;
  const g=mk('g',{class:'spk-mark','data-day':m.day,role:'button',tabindex:0,'aria-label':m.text||m.day,style:'cursor:pointer'},top);
  mk('rect',{x:l,y:0,width:Math.max(1,r-l),height:130,fill:'#000','fill-opacity':0,'pointer-events':'all'},g);
  mk('path',{d,fill:col,stroke:'#fff','stroke-width':0.8},g);
  const go=()=>{try{onPick?.(m.day)}catch{}};
  g.addEventListener?.('click',go);g.addEventListener?.('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault?.();go()}});
 });
}
// events: [{day,kinds:['disc'|'news'|'div'],risk,on,text}] — 공시·뉴스·배당락이 있던 날. 캔들 위의 큰 움직임 세모와 섞이지 않게
// 거래 막대와 날짜 축 사이에 따로 한 줄을 그리고, 종류마다 높이를 달리해 같은 날에도 겹치지 않는다.
function eventRow(doc,mk,days,candles,events,onEvent){
 const list=events.map(e=>({...e,i:days.indexOf(e.day)})).filter(e=>e.i>=0).sort((a,b)=>a.i-b.i);if(!list.length)return null;
 const svg=doc.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 320 30');svg.setAttribute('class','spk-svg spk-ev');svg.setAttribute('role','group');svg.setAttribute('aria-label','공시·뉴스·배당락이 있던 날 '+list.length+'일');
 list.forEach((e,k)=>{
  const x=candles[e.i].x,l=Math.max(0,x-12,k?(candles[list[k-1].i].x+x)/2:0),r=Math.min(320,x+12,list[k+1]?(x+candles[list[k+1].i].x)/2:320);
  const g=mk('g',{class:'spk-event','data-day':e.day,role:'button',tabindex:0,'aria-label':e.text||e.day,'aria-pressed':e.on?'true':'false',style:'cursor:pointer'},svg);
  mk('rect',{x:l,y:0,width:Math.max(1,r-l),height:30,fill:'#94a3b8','fill-opacity':e.on?0.28:0,'pointer-events':'all'},g);
  if(e.kinds.includes('disc'))mk('rect',{x:x-2.4,y:3.6,width:4.8,height:4.8,fill:e.risk?'#ef4444':'#f59e0b','data-kind':'disc'},g);
  if(e.kinds.includes('news'))mk('circle',{cx:x,cy:15,r:2.5,fill:'#94a3b8','data-kind':'news'},g);
  if(e.kinds.includes('div'))mk('path',{d:'M'+x+' 20.8l3.2 3.2l-3.2 3.2l-3.2 -3.2z',fill:'#34d399','data-kind':'div'},g);
  const go=()=>{try{onEvent?.(e.day)}catch{}};g.addEventListener?.('click',go);g.addEventListener?.('keydown',v=>{if(v.key==='Enter'||v.key===' '){v.preventDefault?.();go()}});
 });
 return svg;
}
function candleChart(doc,bars,{label,marks,onPick,events,onEvent,min}={}){
 const ns='http://www.w3.org/2000/svg',k=candleShapes(bars,320,130,34,4,min),wrap=doc.createElement('div');if(!k)return wrap;
 const mk=(tag,attrs,parent)=>{const n=doc.createElementNS(ns,tag);for(const [a,v] of Object.entries(attrs))n.setAttribute(a,String(v));parent.append(n);return n};
 const days=bars.filter(b=>Number.isFinite(b.c)).map(b=>b.day),ticks=dateTicks(days,k.candles.map(c=>c.x));
 const top=doc.createElementNS(ns,'svg');top.setAttribute('viewBox','0 0 320 130');top.setAttribute('class','spk-svg');top.setAttribute('role','img');top.setAttribute('aria-label',(label||'일봉 캔들')+' '+days.length+'개 · '+rangeText(days));
 for(const t of ticks)mk('line',{x1:t.x,x2:t.x,y1:0,y2:130,stroke:'#94a3b8','stroke-opacity':0.18,'stroke-width':1},top);
 const bot=doc.createElementNS(ns,'svg');bot.setAttribute('viewBox','0 0 320 '+k.vh);bot.setAttribute('class','spk-svg spk-vol');bot.setAttribute('aria-label','거래 막대(높을수록 거래가 많음)');
 for(const c of k.candles){const col=c.up===null?'#94a3b8':c.up?'#ef4444':'#3b82f6';
  // 오늘(잠정) 봉: 속이 빈 점선 테두리로 확정 봉과 구별한다.
  const prov=c.prov?{'fill-opacity':0.25,stroke:col,'stroke-dasharray':'2 1.5','stroke-width':1,'data-prov':'1'}:{};
  if(c.wick)mk('line',{x1:c.x,x2:c.x,y1:c.wick[0],y2:c.wick[1],stroke:col,'stroke-width':1,...(c.prov?{'stroke-dasharray':'2 1.5'}:{})},top);
  mk('rect',{x:c.x-c.bw/2,y:c.body[0],width:c.bw,height:Math.max(1,c.body[1]-c.body[0]),fill:col,...prov},top);
  if(c.vol)mk('rect',{x:c.x-c.bw/2,y:k.vh-c.vol,width:c.bw,height:c.vol,fill:col,opacity:c.prov?0.25:0.55},bot)}
 if(k.ma)mk('path',{d:k.ma,class:'m',fill:'none',stroke:'#f59e0b','stroke-width':1,'stroke-dasharray':'3 2'},top);
 if(Array.isArray(marks)&&marks.length){top.setAttribute('role','group');candleMarks(mk,top,days,k.candles,marks,onPick)}
 const axis=doc.createElementNS(ns,'svg');axis.setAttribute('viewBox','0 0 320 14');axis.setAttribute('class','spk-svg spk-axis');axis.setAttribute('aria-hidden','true');
 ticks.forEach((t,i)=>{const e=mk('text',{x:t.x,y:10,'font-size':9,fill:'#94a3b8','text-anchor':i===0&&t.x<24?'start':i===ticks.length-1&&t.x>296?'end':'middle'},axis);e.textContent=t.label});
 const ev=Array.isArray(events)&&events.length?eventRow(doc,mk,days,k.candles,events,onEvent):null;
 wrap.append(top,bot,...(ev?[ev]:[]),axis);return wrap;
}
// opts.today(KST 오늘 YYYY-MM-DD)를 주면 봉에 today:true/false를 단다. 5분 기록이 없는 날(주말·장 전)은 가장 최근 수집일이 오므로
// 그 봉을 '오늘'이라 부르지 않게 한다(날짜 값은 맞음).
function todayBar(intra,hub,lastDay,{today}={}){
 const ok=v=>Number.isFinite(v)&&v>0,rows=Array.isArray(intra?.rows)?intra.rows.filter(r=>Array.isArray(r)&&ok(Number(r[1]))):[];
 let bar=null;
 if(rows.length&&typeof intra.day==='string'&&/^\d{4}-\d\d-\d\d$/.test(intra.day)){
  const p=rows.map(r=>Number(r[1])),last=rows.at(-1);
  bar={day:intra.day,o:p[0],h:Math.max(...p),l:Math.min(...p),c:p.at(-1),v:ok(Number(last[3]))?Number(last[3]):null,prov:true,src:'5분 기록 '+String(last[0]).replace(/^(\d\d)(\d\d)$/,'$1:$2'),at:null};
 }
 // 공용 현재가가 같은 날 더 새 값이면 종가·고가·저가에 반영. 5분 기록이 없으면 종가만 있는 봉(시가·고저 없음).
 const hd=kstDay(hub?.observedAt);
 if(hub&&ok(hub.price)&&hd){
  if(bar&&hd===bar.day){bar.c=hub.price;bar.h=Math.max(bar.h,hub.price);bar.l=Math.min(bar.l,hub.price);bar.at=hub.observedAt}
  else if(!bar){const w=new Date(hub.observedAt+9*3600000).getUTCDay();if(w>0&&w<6)bar={day:hd,o:null,h:null,l:null,c:hub.price,v:null,prov:true,src:'현재가',at:hub.observedAt}}
 }
 if(!bar||typeof lastDay==='string'&&bar.day<=lastDay)return null;
 if(typeof today==='string')bar.today=bar.day===today;
 return bar;
}
// 저장 일봉 행 [day,o,h,l,c,rate,value,src] → 요약. today(잠정 봉)가 있으면 맨 뒤에 붙여 등락·고저·평균에 포함한다.
function summarize(rows,{today=null}={}){
 const bars=(Array.isArray(rows)?rows:[]).filter(r=>Array.isArray(r)&&typeof r[0]==='string'&&Number.isFinite(Number(r[4]))&&Number(r[4])>0)
  .map(r=>{const n=v=>v!==null&&v!==undefined&&Number.isFinite(Number(v))&&Number(v)>0?Number(v):null;return {day:r[0],c:Number(r[4]),o:n(r[1]),h:n(r[2]),l:n(r[3]),v:n(r[6])}})
  .sort((a,b)=>a.day<b.day?-1:a.day>b.day?1:0);
 if(!bars.length)return null;
 if(today&&Number.isFinite(today.c)&&today.c>0&&today.day>bars.at(-1).day)bars.push({day:today.day,c:today.c,o:today.o??null,h:today.h??null,l:today.l??null,v:today.v??null,prov:true});
 const closes=bars.map(b=>b.c),last=bars.at(-1),prev=bars.at(-2);
 const ret=n=>bars.length>n?(last.c/bars.at(-1-n).c-1)*100:null;
 const hi20=Math.max(...bars.slice(-20).map(b=>b.h??b.c)),lo20=Math.min(...bars.slice(-20).map(b=>b.l??b.c));
 // 5·20일 등락률과 20일 평균은 다른 화면과 같은 기간 지표 계산(공용 일봉의 periods)을 쓴다.
 const P=root.MYInvestDailySeriesV1?.periods?.(bars.map(b=>[b.day,b.o,b.h,b.l,b.c]));
 const ma20=P?P.avg20:closes.length>=20?closes.slice(-20).reduce((a,b)=>a+b,0)/20:null;
 return {bars,closes,last,prov:last.prov===true,rate:prev?(last.c/prev.c-1)*100:null,r5:P?P.chg5:ret(5),r20:P?P.chg20:ret(20),hi20,lo20,ma20,
  fromHigh:(last.c/hi20-1)*100,aboveMa:ma20?last.c>=ma20:null};
}
const CSS=`.spk-root{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.45)}
.spk-card{width:min(440px,94vw);max-height:88vh;overflow:auto;background:var(--panel,#131b2b);color:var(--text,#e5e9f0);border:1px solid var(--line,#2a3550);border-radius:12px;padding:12px 14px;box-shadow:0 12px 40px rgba(0,0,0,.5)}
.spk-head{display:flex;align-items:baseline;gap:8px}.spk-head b{font-size:16px}.spk-head small{color:var(--muted,#8a94a6)}.spk-x{margin-left:auto}
.spk-price{display:flex;gap:10px;align-items:baseline;margin:4px 0}.spk-price strong{font-size:20px}.spk-up{color:#ef4444}.spk-down{color:#3b82f6}
.spk-svg{width:100%;height:auto;display:block;background:rgba(255,255,255,.02);border-radius:6px}
.spk-svg .c{fill:none;stroke:#60a5fa;stroke-width:1.6}.spk-svg .m{fill:none;stroke:#f59e0b;stroke-width:1;stroke-dasharray:3 2}.spk-svg .i{fill:none;stroke:#34d399;stroke-width:1.4}
.spk-vol{margin-top:2px;background:transparent}.spk-ev{background:transparent}.spk-alert{display:flex;flex-wrap:wrap;gap:6px;align-items:center;font-size:12px;margin:6px 0}.spk-alert input{width:96px}.spk-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:4px 8px;margin:8px 0;font-size:12px}.spk-grid span{color:var(--muted,#8a94a6)}
.spk-note{font-size:11px;color:var(--muted,#8a94a6);margin:4px 0}.spk-actions{display:flex;gap:8px;margin-top:8px}.spk-actions button{flex:1;min-height:40px}
.spk-go{background:var(--accent,#2563eb);color:#fff;border:0;border-radius:8px;font-weight:600}
@media (max-width:700px){.spk-root{align-items:flex-end}.spk-card{width:100vw;max-width:100vw;border-radius:14px 14px 0 0;padding-bottom:calc(12px + env(safe-area-inset-bottom,0px))}}`;
function create({post,now=()=>Date.now(),doc=root.document}={}){
 const send=()=>post||(typeof extPost==='function'?extPost:root.extPost);
 const cache=new Map();let box=null,lastFocus=null,ticket=0,usAbort=null;
 async function series(code){
  // 다른 화면과 같은 종목 일봉을 한 번만 읽도록 공용 일봉 저장소를 먼저 쓴다(시험에서 post를 넣으면 직접 읽음).
  const shared=!post&&root.MYInvestDailySeriesV1?.shared;
  if(shared&&KR.test(code)){try{return await shared.get(code,{days:DAYS})}catch{return null}}
  const hit=cache.get(code);if(hit&&now()-hit.at<TTL)return hit.value;
  const fn=send();if(typeof fn!=='function'||!KR.test(code))return null;
  let value=null;try{const d=await fn('krxStockSeries',{codes:[code],days:DAYS});value=d?.success===true&&Array.isArray(d.series?.[code])?d.series[code]:null}catch{value=null}
  cache.set(code,{at:now(),value});return value;
 }
 async function intraday(code){try{const v=await root.MYInvestStockStoreV1?.shared?.intraday?.([code]);return v?.ok?{day:v.day,rows:v.series?.[code]||[]}:null}catch{return null}}
 function el(tag,text,cls){const n=doc.createElement(tag);if(text!==undefined&&text!==null)n.textContent=text;if(cls)n.className=cls;return n}
 function svg(path,intra){
  const ns='http://www.w3.org/2000/svg',s=doc.createElementNS(ns,'svg');s.setAttribute('viewBox','0 0 320 120');s.setAttribute('class','spk-svg');s.setAttribute('role','img');
  const add=(d,c)=>{if(!d)return;const p=doc.createElementNS(ns,'path');p.setAttribute('d',d);p.setAttribute('class',c);s.append(p)};
  if(path){add(path.ma,'m');add(path.close,'c')}if(intra)add(intra.close,'i');return s;
 }
 function candles(bars){return candleChart(doc,bars)}
 // 목표가·손절가 텔레그램 알림(서버 저장). 알림 모듈이 없거나 해외 종목이면 비운다.
 function alertRow(code,name){
  const row=el('div',null,'spk-alert'),A=root.MYInvestAlertSettingsV1?.shared;if(!A||!KR.test(code))return row;
  const cur=A.levels(code)||{},mk=(label,v)=>{const i=el('input');i.type='number';i.inputMode='numeric';i.placeholder=label;i.setAttribute('aria-label',label);if(v)i.value=String(v);return i};
  const t=mk('목표가',cur.target),st=mk('손절가',cur.stop),b=el('button','알림 저장'),msg=el('span','','spk-note');b.type='button';
  b.addEventListener('click',async()=>{const n=v=>v.value.trim()===''?null:Math.round(Number(v.value));const target=n(t),stop=n(st);
   if([target,stop].some(v=>v!==null&&!(v>0&&v<=1e9))){msg.textContent='가격을 확인하세요';return}
   msg.textContent='저장 중…';const r=await A.setLevels(code,name,{target,stop});msg.textContent=r.ok?(target||stop?'저장됨 · 장중 도달 시 텔레그램':'알림 해제됨'):r.message});
  row.append(el('span','알림'),t,st,b,msg);return row;
 }
 function close(){try{usAbort?.abort()}catch{}usAbort=null;if(!box)return;box.remove();box=null;doc.removeEventListener('keydown',onKey,true);try{lastFocus?.focus?.({preventScroll:true})}catch{}lastFocus=null}
 function onKey(e){if(e.key==='Escape'){e.preventDefault();close()}}
 // 어느 화면에서 눌렀는지. 고른 쪽이 알려 주지 않으면 지금 화면으로 정한다.
 const placed=()=>({'#/home':'home','#/leaders':'top20','#/sectors':'industry','#/news':'news'})[root.location?.hash||'#/home']||(String(root.location?.hash).startsWith('#/accounts')?'holding':null);
 const optsOf=(stock,options)=>{const from=placed();return {name:stock.name,source:'search',...(from?{from}:{}),...(options||{})}};
 // 홈·TOP20·산업테마 어디서든 같은 단추로 투자 전략에 간다.
 function strategy(stock,options){const {peek,...opts}=optsOf(stock,options);if(root.InvestWorkflow?.select?.(stock.code,opts)){close();root.location.hash='#/strategy'}}
 function analyze(stock,options){close();const opts=optsOf(stock,options);
  if(!root.MYInvestStockSelection?.open?.(stock.code,{...opts,peek:false}))root.location.hash='#/stocks'}
 function open(stock,{options}={}){
  const code=String(stock?.code||'').trim().toUpperCase();if(!(KR.test(code)||US.test(code))||!doc?.body)return false;
  const name=String(stock.name||code).slice(0,40),my=++ticket;close();lastFocus=doc.activeElement;
  if(!doc.getElementById('spk-style')){const st=el('style');st.id='spk-style';st.textContent=CSS;doc.head.append(st)}
  box=el('div',null,'spk-root');box.setAttribute('role','dialog');box.setAttribute('aria-modal','true');box.setAttribute('aria-label',name+' 미리보기');
  const card=el('div',null,'spk-card'),head=el('div',null,'spk-head'),x=el('button','닫기','spk-x');x.type='button';x.addEventListener('click',close);
  head.append(el('b',name),el('small',code),x);
  const price=el('div',null,'spk-price'),chart=el('div'),grid=el('div',null,'spk-grid'),note=el('p','저장된 일봉 불러오는 중…','spk-note');
  const actions=el('div',null,'spk-actions'),go=el('button','종목 분석 →','spk-go');go.type='button';go.addEventListener('click',()=>analyze({code,name},options));
  const cancel=el('button','닫기');cancel.type='button';cancel.addEventListener('click',close);const plan=el('button','투자 전략 →','spk-plan');plan.type='button';plan.addEventListener('click',()=>strategy({code,name},options));actions.append(go,plan,cancel);
  card.append(head,price,chart,grid,note,alertRow(code,name),actions);box.append(card);
  box.addEventListener('click',e=>{if(e.target===box)close()});doc.addEventListener('keydown',onKey,true);
  doc.body.append(box);go.focus?.({preventScroll:true});
  if(!KR.test(code)){showUs(code,my,{price,chart,grid,note});return true}
  Promise.all([series(code),intraday(code)]).then(([rows,intra])=>{
   if(my!==ticket||!box)return;
   const saved=summarize(rows);
   if(!saved){note.textContent='서버에 저장된 일봉이 아직 없습니다. 종목 분석에서 확인하세요.';return}
   const live=intra&&intra.rows.length?intra.rows.at(-1):null,livePrice=live&&Number.isFinite(live[1])?live[1]:null,liveRate=live&&Number.isFinite(live[2])?live[2]:null;
   // 공용 현재가와 맞춘다: 5분 기록을 내놓고, 다른 화면이 더 새로 받은 값이 있으면 그 값을 보여 준다.
   const hub=root.MYInvestQuoteHubV1,hhmm=live?String(live[0]).replace(/^(\d\d)(\d\d)$/,'$1:$2'):'';
   const liveAt=livePrice!==null&&intra?.day?hub?.toMs?.(intra.day+'T'+hhmm+':00'):null;
   if(liveAt&&hub?.offer){try{hub.offer(code,{price:livePrice,rate:liveRate,observedAt:liveAt,source:'S'})}catch{}}
   let h=null;try{h=hub?.read?.(code)||null}catch{h=null}
   const base=liveAt||Date.parse(saved.last.day+'T15:30:00+09:00'),useHub=!!h&&h.observedAt>base&&h.rate!==null;
   // 오늘(잠정) 봉을 붙여 차트·5일·20일·고저에 오늘 움직임을 넣는다(저장 일봉이 오늘 것을 아직 갖지 않을 때만).
   const today=todayBar(intra,h&&h.observedAt>base?h:null,saved.last.day,{today:kstDay(Date.now())});
   const s=today?summarize(rows,{today}):saved;
   const shown=useHub?h.price:livePrice??s.last.c,rate=useHub?h.rate:livePrice!==null?liveRate:s.rate,cls=rate>0?'spk-up':rate<0?'spk-down':'';
   price.append(el('strong',fmt(shown)),el('span',pct(rate),cls),el('small',useHub?h.label:livePrice!==null?'장중 '+hhmm+' (5분 기록)':s.prov?s.last.day+' 현재가(잠정)':s.last.day+' 종가'));
   chart.append(candles(s.bars.slice(-80)));
   if(live&&intra.rows.length>1){const ip=chartPath(intra.rows.map(r=>Number(r[1])),320,48);if(ip){const hm=x=>String(x??'').replace(/^(\d\d)(\d\d)$/,'$1:$2'),t=el('p','오늘 5분 흐름 · '+hm(intra.rows[0][0])+' ~ '+hm(intra.rows.at(-1)[0]),'spk-note');const sv=svg(null,ip);sv.setAttribute('viewBox','0 0 320 48');chart.append(t,sv)}}
   for(const [k,v,c] of [['5일',pct(s.r5),s.r5],['20일',pct(s.r20),s.r20],['20일 고점 대비',pct(s.fromHigh),s.fromHigh],['20일 고가',fmt(s.hi20)],['20일 저가',fmt(s.lo20)],['20일선',s.aboveMa===null?'—':s.aboveMa?'위':'아래']]){
    const cell=el('div');cell.append(el('span',k+' '),el('b',v,c>0?'spk-up':c<0?'spk-down':null));grid.append(cell)}
   note.textContent=(s.prov?'서버 저장 일봉 '+(s.bars.length-1)+'일 + '+(today.today===false?'':'오늘')+'('+s.last.day.slice(5).replace('-','/')+') 잠정 봉('+today.src+' 기준, 맨 오른쪽 점선 · 공식 일봉은 다음 영업일 아침 저장)':'서버 저장 일봉 '+s.bars.length+'일 · 마지막 '+s.last.day)+' · 빨강 상승·파랑 하락 캔들, 점선 20일 평균, 아래 막대 거래대금';
  });
  return true;
 }
 // 미국 종목: 종목 분석 화면과 같은 일봉 경로(InvestWorkflow.ensure → 같은 캐시·저장본)를 쓴다.
 // 이미 본 종목이면 다시 묻지 않고, 처음이면 종목 분석과 같은 한 번의 공개 일봉 조회만 한다.
 // 기준표(나스닥 공시 종목 목록)에 없는 티커는 추측하지 않고 조회하지 않는다. 창을 닫으면 이 창의 조회 참여를 끊는다
 // (다른 화면이 같은 조회를 기다리면 그 조회는 계속된다).
 async function usSeries(code,signal){
  const N=root.InstrumentNames;
  try{await N?.load?.()}catch{}
  const listed=N?.lookup?.(code);if(!listed)return {reason:'unlisted'};
  const W=root.InvestWorkflow;if(typeof W?.ensure!=='function')return {reason:'unavailable',listed};
  try{const d=await W.ensure({symbol:code},false,{background:true,signal});return d?.symbol===code&&d.currency==='USD'?{d,listed}:{reason:'mismatch',listed}}
  catch(e){return {reason:e?.message==='READ_CANCELLED'?'cancelled':'unavailable',listed}}
 }
 function showUs(code,my,{price,chart,grid,note}){
  note.textContent='일봉 불러오는 중…';
  const ctl=typeof AbortController==='function'?new AbortController():null;usAbort=ctl;
  usSeries(code,ctl?.signal).then(({d,reason})=>{
   if(my!==ticket||!box)return;
   const s=d?summarize(usRows(d.bars)):null;
   if(!s){note.textContent=reason==='unlisted'?'미국 종목 기준표에서 이 티커를 확인하지 못해 차트를 열지 않았어요.':reason==='mismatch'?'받은 일봉의 종목·통화가 맞지 않아 표시하지 않았어요.':'미국 일봉을 아직 받지 못했어요. 종목 분석에서 확인하세요.';return}
   const cls=s.rate>0?'spk-up':s.rate<0?'spk-down':'';
   // 마지막 봉이 아직 마감 전(세션 확인상 진행 중)이면 종가라고 하지 않는다. 세션 확인이 없으면 '최근 일봉'.
   const proof=d.sessionProof,forming=proof?.status==='ready'&&Array.isArray(proof.openDates)&&proof.openDates.includes(s.last.day);
   const label=forming?' 미국 장중(마감 전)':proof?.status==='ready'?' 미국 종가':' 미국 최근 일봉';
   price.append(el('strong',usd(s.last.c)),el('span',pct(s.rate),cls),el('small',s.last.day+label));
   chart.append(candles(s.bars.slice(-80)));
   for(const [k,v,c] of [['5일',pct(s.r5),s.r5],['20일',pct(s.r20),s.r20],['20일 고점 대비',pct(s.fromHigh),s.fromHigh],['20일 고가',usd(s.hi20)],['20일 저가',usd(s.lo20)],['20일선',s.aboveMa===null?'—':s.aboveMa?'위':'아래']]){
    const cell=el('div');cell.append(el('span',k+' '),el('b',v,c>0?'spk-up':c<0?'spk-down':null));grid.append(cell)}
   note.textContent='일봉 '+s.bars.length+'일 · 마지막 '+s.last.day+'(뉴욕) · '+(d.source||'공개 일봉')+' · 빨강 상승·파랑 하락 캔들, 점선 20일 평균, 아래 막대 거래량';
  });
 }
 function onClick(e){
  if(e.defaultPrevented||e.button!==0||e.metaKey||e.ctrlKey||e.shiftKey)return;
  // 종목 분석 화면 안에서는 글자 인식으로 창을 띄우지 않는다(이미 그 화면).
  if(root.location?.hash==='#/stocks'&&!e.target?.closest?.('[data-stock]'))return;
  const hit=detect(e.target);if(!hit)return;
  if(hit.el.closest('[data-stock]'))e.preventDefault();
  open(hit);
 }
 function start(){if(!doc?.addEventListener)return;doc.addEventListener('click',onClick);}
 function stop(){doc?.removeEventListener?.('click',onClick);close()}
 return {open,close,start,stop,series};
}
const api=Object.freeze({detect,chartPath,candleShapes,dateTicks,rangeText,candleChart,summarize,todayBar,usRows,create});
if(typeof module==='object'&&module.exports)module.exports=api;
else{const shared=create();root.MYInvestStockPeekV1=Object.freeze({...api,open:(s,o)=>shared.open(s,o),close:shared.close,shared});
 if(root.document?.readyState==='loading')root.document.addEventListener('DOMContentLoaded',shared.start);else shared.start();}
})(globalThis);
