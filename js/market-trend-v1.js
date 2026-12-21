/* Market trend strip for the global market menu: 1-year daily closes of the
 * region's core indices, the dollar-won rate, the US 10-year yield, SOX and VIX,
 * drawn as small multiples with 1M/3M change, MA20/MA60 position and the
 * 52-week range. Public Yahoo daily chart through the existing relay (getTxt),
 * reading (never writing) completed receipts so the expanded chart keeps its own reads; one read per symbol per 10 minutes, failures included. No account data. */
(function(root){
'use strict';
const finite=v=>typeof v==='number'&&Number.isFinite(v);
const URL_OF=id=>'https://query1.finance.yahoo.com/v8/finance/chart/'+encodeURIComponent(id)+'?interval=1d&range=1y';
const SETS=Object.freeze({
 KR:[['^KS11','코스피'],['^KQ11','코스닥'],['KRW=X','원/달러'],['^SOX','필라델피아 반도체'],['^TNX','미 10년물 금리'],['^VIX','VIX']],
 US:[['^GSPC','S&P 500'],['^IXIC','나스닥'],['^SOX','필라델피아 반도체'],['^TNX','미 10년물 금리'],['^VIX','VIX'],['KRW=X','원/달러']]
});
const TTL=10*60*1000,cache=new Map(),pending=new Map();

function parse(raw,id,now=Date.now()){
 let item;try{item=JSON.parse(raw)?.chart?.result?.[0]}catch{return null}
 const ts=item?.timestamp,close=item?.indicators?.quote?.[0]?.close;
 if(!item||item.meta?.symbol!==id||!Array.isArray(ts)||!Array.isArray(close)||ts.length!==close.length)return null;
 const out=[];let last=0;
 for(let i=0;i<ts.length;i++){const t=ts[i],c=close[i];if(!Number.isSafeInteger(t)||t<=last||t>now/1000+300)return null;last=t;if(finite(c)&&c>0)out.push({t:t*1000,c})}
 return out.length>=21?out:null;
}

const avg=(a,n)=>a.length<n?null:a.slice(-n).reduce((s,x)=>s+x.c,0)/n;
function model(id,name,bars){
 if(!Array.isArray(bars)||bars.length<21)return {id,name,status:'missing'};
 const last=bars.at(-1).c,ago=n=>bars.length>n?bars[bars.length-1-n].c:null,chg=n=>{const p=ago(n);return p?(last/p-1)*100:null};
 const ma20=avg(bars,20),ma60=avg(bars,60),hi=Math.max(...bars.map(b=>b.c)),lo=Math.min(...bars.map(b=>b.c));
 const rate=id==='^TNX';
 return {id,name,status:'ok',last,at:bars.at(-1).t,count:bars.length,rate,
  d1:rate?(ago(1)!==null?last-ago(1):null):chg(1),m1:rate?(ago(21)!==null?last-ago(21):null):chg(21),m3:rate?(ago(63)!==null?last-ago(63):null):chg(63),
  ma20,ma60,above20:ma20!==null?last>=ma20:null,above60:ma60!==null?last>=ma60:null,
  range:hi>lo?(last-lo)/(hi-lo):null,hi,lo,spark:bars.slice(-120)};
}

// A short reading per symbol for leader-stock traders (market tide first).
function tone(m){
 if(m.status!=='ok')return {cls:'',text:'자료 없음'};
 if(m.id==='^VIX')return m.last>=30?{cls:'bad',text:'공포 구간 · 신규 진입 축소'}:m.last>=20?{cls:'warn',text:'경계 구간 · 비중 조절'}:{cls:'good',text:'안정 구간'};
 if(m.id==='KRW=X')return m.m1!==null&&m.m1>=2?{cls:'warn',text:'원화 약세 · 외국인 수급 부담'}:m.m1!==null&&m.m1<=-2?{cls:'good',text:'원화 강세 · 외국인 수급 우호'}:{cls:'',text:'환율 보합권'};
 if(m.id==='^TNX')return m.m1!==null&&m.m1>=0.25?{cls:'warn',text:'금리 상승 · 성장주 부담'}:m.m1!==null&&m.m1<=-0.25?{cls:'good',text:'금리 하락 · 성장주 우호'}:{cls:'',text:'금리 보합권'};
 if(m.above20&&m.above60)return {cls:'good',text:'20·60일선 위 · 주도주 매매 우호'};
 if(m.above20===false&&m.above60===false)return {cls:'bad',text:'20·60일선 아래 · 비중 축소'};
 return {cls:'warn',text:'이평선 사이 · 대장주만 선별'};
}

async function load(id,{now=Date.now()}={}){
 const hit=cache.get(id);if(hit&&now-hit.at<TTL)return hit;
 if(pending.has(id))return pending.get(id);
 const job=(async()=>{
  const url=URL_OF(id),receipts=root.MYInvestPublicOhlcvReceiptsV1;
  const saved=receipts?.read?.(url);
  let raw=saved?.raw,at=saved?.at??Date.now();
  if(!raw){if(typeof root.getTxt!=='function'&&typeof getTxt!=='function')throw Error('transport');raw=await (root.getTxt||getTxt)(url);at=Date.now()}
  const bars=raw?parse(raw,id):null;const entry={at,bars};cache.set(id,entry);return entry;
 })().catch(()=>{const entry={at:Date.now(),bars:null};cache.set(id,entry);return entry}).finally(()=>pending.delete(id));
 pending.set(id,job);return job;
}

const CSS='.mtr{background:#131d30;border:1px solid #35445c;border-radius:8px;padding:8px 10px;min-width:0}.mtr h3{margin:0 0 6px;font-size:14px}.mtr-note{font-size:11px;color:#9fb1c9;margin:4px 0 0}'+
'.mtr-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,210px),1fr));gap:6px}.mtr-card{border:1px solid #2c3a52;border-radius:7px;padding:6px 8px;min-width:0;background:#172238;color:#e7eef9;text-align:left;font:inherit;cursor:pointer}.mtr-card:hover{border-color:#72b5ff}'+
'.mtr-head{display:flex;justify-content:space-between;align-items:baseline;gap:6px}.mtr-head b{font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.mtr-head span{font-size:13px;font-weight:700;font-variant-numeric:tabular-nums}'+
'.mtr-card svg{display:block;width:100%;height:46px;margin:3px 0}.mtr-ends{display:flex;justify-content:space-between;font-size:10px;color:#9fb1c9;font-variant-numeric:tabular-nums;margin:-2px 0 3px}.mtr-nums{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:2px;font-size:11px;font-variant-numeric:tabular-nums}.mtr-nums em{font-style:normal;color:#9fb1c9;display:block;font-size:10px}'+
'.mtr-up{color:#ff8a8a}.mtr-down{color:#8ab8ff}.mtr-range{position:relative;height:5px;background:#2c3a52;border-radius:3px;margin:5px 0 3px}.mtr-range i{position:absolute;top:-2px;width:9px;height:9px;border-radius:50%;background:#e7eef9;transform:translateX(-50%)}'+
'.mtr-tone{font-size:11px;padding:1px 6px;border-radius:999px;background:#243149;color:#c9d6e8;display:inline-block;margin-top:2px;max-width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.mtr-tone.good{background:#16462e;color:#9ff0c2}.mtr-tone.warn{background:#4d3a12;color:#ffd98a}.mtr-tone.bad{background:#4f1a1a;color:#ffb0ae}';

const fmt=(v,d=2)=>finite(v)?v.toLocaleString('ko-KR',{maximumFractionDigits:d}):'미확인';
const sgn=(v,rate)=>finite(v)?(v>0?'+':'')+(rate?v.toFixed(2)+'%p':v.toFixed(1)+'%'):'—';
const md=t=>{try{return new Date(t).toLocaleDateString('ko-KR',{timeZone:'Asia/Seoul',year:'2-digit',month:'numeric',day:'numeric'}).replace(/\.\s*/g,'/').replace(/\/$/,'')}catch{return ''}};
const dirCls=v=>!finite(v)||v===0?'':v>0?'mtr-up':'mtr-down';

function spark(doc,m){
 const ns='http://www.w3.org/2000/svg',svg=doc.createElementNS(ns,'svg'),pts=m.spark,W=200,H=46;
 svg.setAttribute('viewBox','0 0 '+W+' '+H);svg.setAttribute('preserveAspectRatio','none');svg.setAttribute('aria-hidden','true');
 const min=Math.min(...pts.map(p=>p.c)),max=Math.max(...pts.map(p=>p.c)),span=max-min||1;
 const xy=(c,i)=>(i*W/(pts.length-1)).toFixed(1)+','+(H-3-(c-min)/span*(H-6)).toFixed(1);
 const line=doc.createElementNS(ns,'polyline');line.setAttribute('points',pts.map((p,i)=>xy(p.c,i)).join(' '));line.setAttribute('fill','none');
 line.setAttribute('stroke',pts.at(-1).c>=pts[0].c?'#ff8a8a':'#8ab8ff');
 line.setAttribute('stroke-width','1.6');line.setAttribute('vector-effect','non-scaling-stroke');
 if(finite(m.ma20)&&m.ma20>=min&&m.ma20<=max){const ma=doc.createElementNS(ns,'line'),y=(H-3-(m.ma20-min)/span*(H-6)).toFixed(1);ma.setAttribute('x1','0');ma.setAttribute('x2',String(W));ma.setAttribute('y1',y);ma.setAttribute('y2',y);ma.setAttribute('stroke','#b494f5');ma.setAttribute('stroke-dasharray','3 3');ma.setAttribute('stroke-width','1');ma.setAttribute('vector-effect','non-scaling-stroke');svg.append(ma)}
 svg.append(line);return svg;
}

function render(host,models,{onOpen}={}){
 const doc=host?.ownerDocument||root.document;if(!doc||!host)return null;
 const el=(t,c,x)=>{const e=doc.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e};
 const wrap=el('section','mtr');wrap.dataset.module='market-trend-v1';const style=el('style');style.textContent=CSS;
 wrap.append(style,el('h3',null,'지수·금리 추세 · 최근 6개월 일봉'));
 const grid=el('div','mtr-grid');let ok=0,latest=0;
 for(const m of models){
  const card=el('button','mtr-card');card.type='button';card.addEventListener('click',()=>onOpen?.(m.id));
  const head=el('div','mtr-head');head.append(el('b',null,m.name));
  if(m.status!=='ok'){head.append(el('span',null,m.status==='loading'?'…':'—'));card.append(head,el('span','mtr-tone',m.status==='loading'?'일봉 수신 중':'일봉 미수신'));grid.append(card);continue}
  ok++;latest=Math.max(latest,m.at);
  head.append(el('span',null,fmt(m.last,m.rate||m.id==='^VIX'?2:m.id==='KRW=X'?1:0)+(m.rate?'%':'')));
  card.append(head,spark(doc,m));
  // 선 아래 첫·마지막 봉 날짜(어느 기간 선인지, 최신인지 보이게).
  const ends=el('div','mtr-ends');ends.append(el('span',null,md(m.spark[0].t)),el('span',null,md(m.spark.at(-1).t)));card.append(ends);
  const nums=el('div','mtr-nums');
  for(const [k,v] of [['1일',m.d1],['1개월',m.m1],['3개월',m.m3]]){const d=el('span',dirCls(v));d.append(el('em',null,k),doc.createTextNode(sgn(v,m.rate)));nums.append(d)}
  card.append(nums);
  if(m.range!==null){const r=el('div','mtr-range'),dot=el('i');dot.style.left=(m.range*100).toFixed(1)+'%';r.append(dot);r.title='1년 범위 '+fmt(m.lo)+' ~ '+fmt(m.hi)+' 중 '+(m.range*100).toFixed(0)+'% 위치';card.append(r)}
  const t=tone(m);card.append(el('span','mtr-tone'+(t.cls?' '+t.cls:''),t.text));
  card.title=m.name+' · 20일선 '+fmt(m.ma20)+' · 60일선 '+fmt(m.ma60)+' · 1년 범위 '+fmt(m.lo)+' ~ '+fmt(m.hi)+' · 눌러서 확대 차트';
  grid.append(card);
 }
 wrap.append(grid,el('p','mtr-note','Yahoo Finance 일봉 종가 · 공용 중계 · '+(ok?'마지막 봉 '+new Date(latest).toLocaleDateString('ko-KR',{timeZone:'Asia/Seoul'}):'수신 대기')+' · 빨강 상승·파랑 하락 · 점선 20일선 · 막대 점은 1년 범위 안 위치 · 금리 변화는 %p. 지수가 20·60일선 위일 때 주도주 매매가 유리하다는 참고 해석이며 매매 신호가 아닙니다.'));
 host.replaceChildren(wrap);return wrap;
}

// Draw now with what is cached, then read missing symbols (2 at a time) and redraw.
function mount(host,{region='KR',onOpen,alive=()=>true}={}){
 const list=SETS[region]||SETS.KR,now=Date.now();
 const current=()=>list.map(([id,name])=>{const hit=cache.get(id);return hit?.bars&&now-hit.at<TTL*6?model(id,name,hit.bars):{id,name,status:pending.has(id)||!hit?'loading':'missing'}});
 render(host,current(),{onOpen});
 const missing=list.filter(([id])=>{const hit=cache.get(id);return !hit||Date.now()-hit.at>=TTL});
 let i=0;const worker=async()=>{while(i<missing.length){const [id]=missing[i++];try{await load(id)}catch{}}};
 return Promise.all([worker(),worker()]).then(()=>{if(!alive())return;render(host,list.map(([id,name])=>{const hit=cache.get(id);return hit?.bars?model(id,name,hit.bars):{id,name,status:'missing'}}),{onOpen})});
}

// Models for already-read symbols only (no request), for summaries elsewhere.
function cached(region='KR',now=Date.now()){
 return (SETS[region]||SETS.KR).map(([id,name])=>{const hit=cache.get(id);return hit?.bars&&now-hit.at<TTL*6?model(id,name,hit.bars):null}).filter(Boolean);
}
const api=Object.freeze({SETS,URL_OF,parse,model,tone,load,render,mount,cached,_cache:cache});
if(typeof module==='object'&&module.exports)module.exports=api;else root.MYInvestMarketTrendV1=api;
})(typeof globalThis!=='undefined'?globalThis:this);
