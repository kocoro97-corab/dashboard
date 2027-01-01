/* Portfolio risk view for the accounts overview: risk strip, holdings map
 * (area = KRW value, colour = return), concentration and per-holding distance
 * to the average-price stop/target levels.
 * Input is the authenticated in-memory account snapshot only. Nothing is stored,
 * sent or shared; no orders. Levels are rule-based references, not instructions. */
(function(root){
'use strict';
const finite=v=>typeof v==='number'&&Number.isFinite(v);
const DEFAULTS=Object.freeze({stopPct:7,targetPct:15,concentration:0.25,mapLimit:20,checkLow:0.2,checkHigh:10});

function holdings(snap){
 return (Array.isArray(snap?.combined)?snap.combined:[]).filter(r=>r&&finite(r.valueKrw)&&r.valueKrw>0)
  .map(r=>({label:String(r.name||r.code||'미확인').slice(0,40),code:r.code?String(r.code):null,identity:typeof r.identity==='string'?r.identity:null,market:r.market==='overseas'?'overseas':r.market==='domestic'?'domestic':null,
   currency:typeof r.currency==='string'?r.currency:null,country:typeof r.country==='string'?r.country:null,valueKrw:r.valueKrw,profitKrw:finite(r.profitKrw)?r.profitKrw:null,returnPct:finite(r.returnPct)?r.returnPct:null,
   avgPrice:finite(r.avgPrice)&&r.avgPrice>0?r.avgPrice:null,currentPrice:finite(r.currentPrice)&&r.currentPrice>0?r.currentPrice:null,
   priceSource:typeof r.priceSource==='string'?r.priceSource:null,
   priceBasis:r.priceBasis==='observed'||r.priceBasis==='received'?r.priceBasis:null,priceAt:typeof r.priceAt==='string'?r.priceAt:null,
   verified:r.verified===true,partial:r.partial===true,draft:r.draft===true}))
  .sort((a,b)=>b.valueKrw-a.valueKrw||a.label.localeCompare(b.label,'ko'));
}

// 현재가가 평단의 1/5 미만(−80% 아래)이거나 10배를 넘는지(모델 값으로만 둔다).
// 화면에는 따로 표시하지 않는다: 실제 큰 손실 종목에 붙은 '확인' 표시가 '조회 안 됨'으로 읽혀서 뺐다(2026-12-20).
// 같은 통화끼리의 비율이라 해외 종목에도 같다. 증권사 손익률과의 비교는 하지 않는다(조회 시점·환차로 어긋남).
function extreme(h){
 const ratio=h.currentPrice/h.avgPrice;
 return ratio<DEFAULTS.checkLow||ratio>DEFAULTS.checkHigh;
}
function position(h,stopPct=DEFAULTS.stopPct,targetPct=DEFAULTS.targetPct){
 if(h.avgPrice===null||h.currentPrice===null)return {state:'unknown',pnlPct:null,toStopPct:null,toTargetPct:null,stopPrice:null,targetPrice:null,extreme:false};
 const stop=h.avgPrice*(1-stopPct/100),target=h.avgPrice*(1+targetPct/100),cur=h.currentPrice;
 const pnlPct=(cur/h.avgPrice-1)*100,toStopPct=(cur/stop-1)*100,toTargetPct=(target/cur-1)*100;
 const state=cur<=stop?'stop':cur>=target?'target':cur<h.avgPrice?'below':'above';
 return {state,pnlPct,toStopPct,toTargetPct,stopPrice:stop,targetPrice:target,extreme:extreme(h)};
}

function model(snap,options={}){
 const stopPct=finite(options.stopPct)?options.stopPct:DEFAULTS.stopPct,targetPct=finite(options.targetPct)?options.targetPct:DEFAULTS.targetPct;
 const rows=holdings(snap),total=rows.reduce((a,r)=>a+r.valueKrw,0);
 const weighted=rows.map(r=>({...r,weight:total>0?r.valueKrw/total:0,...position(r,stopPct,targetPct)}));
 const share=n=>total>0?weighted.slice(0,n).reduce((a,r)=>a+r.weight,0):null;
 const hhi=weighted.reduce((a,r)=>a+r.weight*r.weight,0);
 const market={domestic:0,overseas:0,unknown:0};for(const r of weighted)market[r.market||'unknown']+=r.valueKrw;
 const all=Array.isArray(snap?.combined)?snap.combined:[];
 const unknown=all.filter(r=>!r||r.verified!==true||r.partial===true||!finite(r.currentPrice)).length;
 const order={stop:0,below:1,target:2,above:3,unknown:4};
 // 평가액(시세)이 아직 없는 보유 종목도 위험표 맨 아래에 '시세 미확인'으로 둔다(늦게 조회되는 계좌 종목이 사라져 보이지 않게).
 // 비중·지도·집중도 분모에는 넣지 않는다.
 const pending=all.filter(r=>r&&(r.name||r.code)&&!(finite(r.valueKrw)&&r.valueKrw>0)).map(r=>({label:String(r.name||r.code).slice(0,40),code:r.code?String(r.code):null,
  identity:typeof r.identity==='string'?r.identity:null,market:r.market==='overseas'?'overseas':r.market==='domestic'?'domestic':null,currency:typeof r.currency==='string'?r.currency:null,
  country:typeof r.country==='string'?r.country:null,avgPrice:finite(r.avgPrice)&&r.avgPrice>0?r.avgPrice:null,currentPrice:null,valueKrw:null,weight:null,pending:true,...position({avgPrice:null,currentPrice:null},stopPct,targetPct)}))
  .sort((a,b)=>a.label.localeCompare(b.label,'ko'));
 const risk=[...weighted.slice().sort((a,b)=>order[a.state]-order[b.state]||(a.toStopPct??Infinity)-(b.toStopPct??Infinity)||b.weight-a.weight),...pending];
 const BUCKETS=[['≤ −15%',-Infinity,-15],['−15 ~ −7%',-15,-7],['−7 ~ 0%',-7,0],['0 ~ +7%',0,7],['+7 ~ +15%',7,15],['≥ +15%',15,Infinity]];
 const known=weighted.filter(r=>finite(r.pnlPct));
 const distribution=BUCKETS.map(([label,lo,hi],i)=>{const rows=known.filter(r=>r.pnlPct>=lo&&(i===BUCKETS.length-1?true:r.pnlPct<hi));return {label,count:rows.length,weight:total>0?rows.reduce((a,r)=>a+r.valueKrw,0)/total:0,tone:i<2?'loss':i<3?'soft-loss':i<4?'soft-gain':'gain'}});
 const knownValue=known.reduce((a,r)=>a+r.valueKrw,0);
 return {
  distribution,unknownPosition:weighted.filter(r=>!finite(r.pnlPct)).length,weightedPnl:knownValue>0?known.reduce((a,r)=>a+r.pnlPct*r.valueKrw,0)/knownValue:null,
  total:total>0?total:null,count:weighted.length,holdings:weighted,risk,
  concentration:{top1:share(1),top3:share(3),top5:share(5),effectiveN:hhi>0?1/hhi:null,
   over:weighted.filter(r=>r.weight>=DEFAULTS.concentration).map(r=>({label:r.label,weight:r.weight}))},
  market:total>0?{domestic:market.domestic/total,overseas:market.overseas/total,unknown:market.unknown/total}:null,
  signals:{concentrated:weighted.filter(r=>r.weight>=DEFAULTS.concentration).length,stop:weighted.filter(r=>r.state==='stop').length,
   target:weighted.filter(r=>r.state==='target').length,extreme:weighted.filter(r=>r.extreme).length,unknown},
  stopPct,targetPct,complete:snap?.complete===true&&snap?.draft!==true
 };
}

// Slice-and-dice treemap with alternating split direction. Returns percent boxes.
function layout(items,x=0,y=0,w=100,h=100,vertical=w>=h){
 const list=items.filter(i=>i.value>0);if(!list.length)return [];
 if(list.length===1)return [{item:list[0],x,y,w,h}];
 const total=list.reduce((a,i)=>a+i.value,0);let acc=0,cut=1;
 for(let i=0;i<list.length-1;i++){acc+=list[i].value;cut=i+1;if(acc>=total/2)break}
 const first=list.slice(0,cut),rest=list.slice(cut),ratio=first.reduce((a,i)=>a+i.value,0)/total;
 if(vertical){const w1=w*ratio;return [...layout(first,x,y,w1,h),...layout(rest,x+w1,y,w-w1,h)]}
 const h1=h*ratio;return [...layout(first,x,y,w,h1),...layout(rest,x,y+h1,w,h-h1)];
}

function color(pct){
 if(!finite(pct))return '#3a4658';
 const t=Math.min(1,Math.abs(pct)/20),mix=(a,b)=>Math.round(a+(b-a)*t);
 return pct>=0?`rgb(${mix(40,22)},${mix(70,150)},${mix(60,90)})`:`rgb(${mix(80,190)},${mix(55,45)},${mix(60,55)})`;
}

// 가격: 원화는 원 단위 정수, 외화는 그 통화의 소수 자리(USD 2, JPY 0)와 통화 코드, 1 미만은 유효숫자 4자리.
// 통화를 모르는 해외 값은 원화로 보이지 않게 '통화 미확인'을 붙인다.
const DIGITS=new Map();
function fractionDigits(c){if(!DIGITS.has(c)){let d=2;try{d=new Intl.NumberFormat('en-US',{style:'currency',currency:c}).resolvedOptions().maximumFractionDigits}catch{}DIGITS.set(c,d)}return DIGITS.get(c)}
function money(v,c,market){
 if(!finite(v))return '미확인';
 if(c==='KRW'||!c&&market==='domestic')return Math.round(v).toLocaleString('ko-KR');
 const n=Math.abs(v)<1&&v!==0?v.toLocaleString('en-US',{minimumSignificantDigits:2,maximumSignificantDigits:4}):v.toLocaleString('en-US',{minimumFractionDigits:fractionDigits(c),maximumFractionDigits:fractionDigits(c)});
 return n+' '+(c||'(통화 미확인)');
}
const pct=(v,d=1)=>finite(v)?(v*100).toFixed(d)+'%':'미확인';
const signed=(v,d=1)=>finite(v)?(v>0?'+':'')+v.toFixed(d)+'%':'미확인';
// 위험표 '나머지 보기' 펼침 상태(화면 안에서만, 저장하지 않음).
const SHOW={all:false};
// 위험표 손절·목표가 → 텔레그램 알림 규칙(확인표를 거쳐 사용자가 고른 종목만). 다시 그려도 고른 상태 유지.
const ALERT={open:false,pick:new Map(),msg:''};
const KR_CODE=/^[0-9][0-9A-Z]{5}$/;
// 알림으로 옮길 후보(순수): 국내 종목, 손절가·목표가 계산된 줄만. 원 단위 반올림.
// 이미 손절선 아래·목표 위인 종목은 저장하면 장중 재알림 간격마다 계속 울리므로 기본으로 고르지 않는다.
// 평단 대비 극단값(1/5 미만·10배 초과)은 평단·수량 입력 확인이 먼저라 기본으로 고르지 않는다.
function alertPlan(risk,existing=()=>null){
 const out=[],seen=new Set();
 for(const r of Array.isArray(risk)?risk:[]){
  if(r?.market!=='domestic'||!KR_CODE.test(r.code||'')||seen.has(r.code)||!finite(r.stopPrice)||!finite(r.targetPrice)||r.stopPrice<=0)continue;
  seen.add(r.code);
  const stop=Math.round(r.stopPrice),target=Math.round(r.targetPrice),old=existing(r.code);
  const note=r.extreme?'평단과 현재가 차이가 매우 큼 · 평단 확인 먼저':r.state==='stop'?'이미 손절선 아래 · 저장하면 장중 계속 알림':r.state==='target'?'이미 목표 위 · 저장하면 장중 계속 알림':'';
  out.push({code:r.code,name:r.label,stop,target,state:r.state,extreme:r.extreme===true,note,
   old:old&&(old.stop||old.target)?{stop:old.stop??null,target:old.target??null}:null,pick:!note});
 }
 return out;
}
const STATE=Object.freeze({stop:'손절선 도달',below:'평단 아래',target:'목표 도달',above:'평단 위',unknown:'시세 미확인'});
const CSS='.prk-strip{display:flex;flex-wrap:wrap;gap:6px;margin:6px 0 8px}.prk-chip{font-size:12px;padding:3px 9px;border-radius:999px;background:#1b2740;color:#c9d6e8;white-space:nowrap}.prk-chip b{margin-left:4px;color:#fff}'+
'.prk-chip.bad{background:#4f1a1a;color:#ffb0ae}.prk-chip.warn{background:#4d3a12;color:#ffd98a}.prk-chip.good{background:#16462e;color:#9ff0c2}'+
'.prk-grid{display:grid;grid-template-columns:minmax(0,1.35fr) minmax(0,1fr);gap:8px;margin-bottom:8px;align-items:start}.prk-side,.prk-left{display:flex;flex-direction:column;gap:8px;min-width:0}.prk-dist{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:4px 8px;align-items:center;font-size:12px}.prk-dist i{display:block;height:10px;border-radius:5px}.prk-dist .loss{background:#e05a57}.prk-dist .soft-loss{background:#d9a24a}.prk-dist .soft-gain{background:#6fb7a0}.prk-dist .gain{background:#2fbf71}.prk-dist em{font-style:normal;color:#9fb1c9;white-space:nowrap}.prk-distbar{background:#1b2740;border-radius:5px;overflow:hidden}.prk-box{min-width:0;border:1px solid #40516a;border-radius:10px;padding:8px}.prk-box h3{margin:0 0 6px;font-size:14px}'+
'.prk-map{position:relative;height:clamp(230px,30vw,420px);border-radius:6px;overflow:hidden;background:#172238}.prk-tile{position:absolute;box-sizing:border-box;border:1px solid #0b1220;padding:3px 5px;overflow:hidden;color:#fff;font-size:11px;line-height:1.25;text-decoration:none}'+
'.prk-tile b{display:block;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.prk-tile span{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;opacity:.9}.prk-tile:hover{outline:2px solid #fff;z-index:1}'+
'.prk-kv{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px;margin-bottom:6px}.prk-kv div{background:#172238;border-radius:6px;padding:4px 7px;font-size:11px;color:#bdcadc}.prk-kv b{display:block;font-size:15px;color:#fff}'+
'.prk-table td.prk-up{color:#ff8a8a}.prk-table td.prk-down{color:#7fb6ff}'+
'.prk-split{display:flex;height:12px;border-radius:6px;overflow:hidden;background:#344158;margin:4px 0}.prk-split i{display:block;height:100%}.prk-note{font-size:11px;color:#9fb1c9;margin:3px 0}'+
'.prk-table{width:max-content;min-width:100%;border-collapse:separate;border-spacing:0;font-size:12px;table-layout:auto}.prk-table th,.prk-table td{padding:4px 6px;border-bottom:1px solid #2c3a52;text-align:right;white-space:nowrap}.prk-table th:first-child,.prk-table td:first-child{text-align:left;position:sticky;left:0;z-index:1;background:var(--panel,#121c2d);box-shadow:1px 0 0 #2c3a52}'+
'.prk-link,.prk-name{display:block;max-width:11em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.prk-link{min-height:24px;background:none;border:0;padding:0;margin:0;color:inherit;font:inherit;text-align:left;cursor:pointer;text-decoration:underline dotted #6f84a3;text-underline-offset:3px}.prk-link:focus-visible{outline:2px solid #4d94ff;outline-offset:1px}.prk-swipe{display:none}'+
'.prk-more{margin:2px 0 4px;padding:6px 12px;min-height:32px;border:1px solid #40516a;border-radius:8px;background:#172238;color:#c9d6e8;font:inherit;font-size:12px;cursor:pointer}.prk-more:focus-visible{outline:2px solid #4d94ff;outline-offset:1px}.prk-table td.stop{color:#ff8a87}.prk-table td.below{color:#ffd98a}.prk-table td.target{color:#7ee2a8}.prk-table td.unknown{color:#8fa3bf}.prk-scroll{overflow-x:auto;overscroll-behavior-inline:contain;-webkit-overflow-scrolling:touch}'+
'.prk-alert{margin-top:6px}.prk-alert .prk-table td:first-child{text-align:center}.prk-warn{color:#f0b86b}.prk-more:disabled{opacity:.55;cursor:default}'+
'@media(min-width:1001px){.portfolio-visuals .pv-panels{grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}}.portfolio-visuals .pv-kpis{gap:6px;margin:6px 0}.portfolio-visuals .pv-kpi{padding:7px 10px}.portfolio-visuals .pv-panel{padding:9px}.portfolio-visuals .pv-panel h3{margin:0 0 6px;font-size:14px}.portfolio-visuals .pv-bar-row{margin:6px 0}'+
'.prk-table th:nth-child(2),.prk-table td:nth-child(2){text-align:left}@media(max-width:900px){.prk-grid{grid-template-columns:1fr}.prk-map{height:220px}}@media(max-width:600px){.prk-swipe{display:block}}@media(max-width:480px){.prk-map{height:200px}.prk-table{font-size:11px}#pageViewport .prk-table :is(th,td){padding:4px 5px}.prk-link,.prk-name{max-width:8.5em}}#pageViewport .prk-table{border-collapse:separate;border-spacing:0}';

function strip(doc,m,format){
 const el=(t,c,x)=>{const e=doc.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e};
 const box=el('div','prk-strip');box.setAttribute('aria-label','포트폴리오 위험 신호');
 const chip=(label,value,cls)=>{const c=el('span','prk-chip'+(cls?' '+cls:''),label);c.append(el('b',null,value));box.append(c)};
 const s=m.signals;
 chip('보유',m.count+'종목');
 chip('25% 이상 집중',s.concentrated+'종목',s.concentrated?'warn':'good');
 chip('손절선(−'+m.stopPct+'%) 도달',s.stop+'종목',s.stop?'bad':'good');
 chip('목표(+'+m.targetPct+'%) 도달',s.target+'종목',s.target?'good':null);
 chip('시세·식별 미확인',s.unknown+'건',s.unknown?'warn':null);
 if(m.concentration.effectiveN!==null)chip('실질 분산',m.concentration.effectiveN.toFixed(1)+'종목');
 if(!m.complete)chip('범위','부분 자료','warn');
 return box;
}

// Hide tile text that does not fit once the map has a size (two lines need ~56x30px).
function fitLabels(map){
 let ro=null;const run=()=>{if(map.isConnected===false&&ro){ro.disconnect();return}for(const t of map.children){const w=t.clientWidth,h=t.clientHeight;if(!w&&!h)continue;const [b,sp]=t.children;if(sp)sp.style.display=w<56||h<30?'none':'';if(b)b.style.display=w<34||h<16?'none':''}};
 const raf=root.requestAnimationFrame;if(typeof raf==='function')raf(run);
 if(typeof root.ResizeObserver==='function'){ro=new root.ResizeObserver(run);ro.observe(map)}
}

// Today's theme leaders (trading value top per leading theme), from the shared theme rows.
function leaderCodes(){
 const api=root.MYInvestLeaderRadarV1,themes=typeof THM!=='undefined'&&Array.isArray(THM)?THM:[];
 return new Set(api?api.leaders(themes).map(t=>t.leader.code):[]);
}

// 현재가가 어느 시각 기준인지 한 줄로 알려 준다(관측 시각 / 조회해서 받은 시각). 받은 시각은 가장 이른 것을 보여 준다.
function kstStamp(iso){const t=Date.parse(iso);if(!Number.isFinite(t))return null;const d=new Date(t+9*3600000),z=n=>String(n).padStart(2,'0');return (d.getUTCMonth()+1)+'/'+d.getUTCDate()+' '+z(d.getUTCHours())+':'+z(d.getUTCMinutes())}
function priceBasisNote(list){
 const priced=(list||[]).filter(r=>r.currentPrice!==null);if(!priced.length)return null;
 const observed=priced.filter(r=>r.priceBasis==='observed').length,received=priced.filter(r=>r.priceBasis==='received'),oldest=received.map(r=>r.priceAt).filter(Boolean).sort()[0];
 const parts=[];if(observed)parts.push('시세 관측 '+observed+'종목');if(received.length)parts.push('조회해 받은 시각 기준 '+received.length+'종목'+(oldest&&kstStamp(oldest)?'(가장 이른 '+kstStamp(oldest)+')':''));
 return parts.length?'현재가 기준: '+parts.join(' · '):null;
}

// 종목 이름: 국내·미국 종목 코드면 누를 수 있는 단추로 만든다. 누르면 공용 종목 미리보기(stock-peek-v1)가
// data-stock 표시를 보고 저장된 일봉 차트·현황 창을 연다. 새 조회를 더하지 않고 기존 창을 재사용한다.
// 코드 모양만으로 국내·미국을 정하지 않는다(해외 6자리 숫자 코드가 같은 번호의 국내 종목 차트로 열리는 것 방지).
const PEEK_KR=/^[0-9][0-9A-Z]{5}$/,PEEK_US=/^[A-Z]{1,5}(?:[.-][A-Z])?$/;
// 증권사가 준 국가 값이 미국을 가리키는지(띄어쓰기·점·괄호 무시, 뒤에 거래소 이름이 붙어도 인정). '미국령 …'처럼 다른 말이 이어지면 아니다.
const US_PLACE=/^(?:(?:미국|미합중국|USA?|UNITEDSTATES(?:OFAMERICA)?)(?:주식|시장)?(?:나스닥|뉴욕|아멕스|NASDAQ|NYSE|AMEX)?|나스닥|NASDAQ|NYSE|AMEX)$/;
const usPlace=v=>US_PLACE.test(String(v||'').toUpperCase().replace(/[\s.()\-_/·]/g,''));
// 통화: 달러이거나, 비었거나, 원화. 해외 잔고를 원화 기준으로 물어 통화가 비거나 KRW로 올 수 있다. 그 밖의 통화는 국가와 어긋난 것으로 본다.
const US_MONEY=new Set(['USD','KRW','']);
// 미리보기를 열 수 있는 종목 코드(없으면 null). 보유종목 목록도 같은 판단을 쓴다. 순수 함수.
function peekCode(r){
 const code=typeof r?.code==='string'?r.code.trim().toUpperCase():'';
 // 미국 종목: 검증된 미국 식별자(US:…)이거나, 증권사(NH)가 준 거래 국가가 미국이고 통화가 그와 어긋나지 않는 경우만.
 // 국가가 비었거나 다른 나라면 종목코드만 보고 추측하지 않는다.
 const us=/^US:/.test(r?.identity||'')||usPlace(r?.country)&&US_MONEY.has(String(r?.currency||''));
 return r?.market==='domestic'&&PEEK_KR.test(code)||r?.market==='overseas'&&us&&PEEK_US.test(code)?code:null;
}
// 오늘 등락률: 이미 받아 둔 값만 쓴다(새 조회 없음). 모르면 null(0으로 두지 않음).
//  - 국내: 공용 현재가(quote hub)에 전일 종가가 있는 값. 없거나 저장본보다 묵었으면 서버 저장본(장중 5분 기록·KRX 종가)의 등락률.
//    그날 거래가 없던 종목(거래정지 등)의 0%는 '모름'으로 둔다.
//  - 미국: 공용 현재가에 있으면 그것, 아니면 미국 TOP20 목록(Yahoo 공개 목록)에 그 종목이 있을 때만. 시세 시각이 없는 값(예비 NH)은 '시각 미확인'으로 보인다.
//  - 시세 시각이 없는 국내 값(네이버·예비 NH)은 받은 날에 장이 열렸다는 증거(서버 5분 기록의 가장 최근 날)가 있고
//    09시 뒤에 받은 것일 때만 그날 값으로 본다. 아니면 저장본(날짜 붙음)을 쓰고, 저장본도 없으면 '시각 미확인'으로 보인다.
//    시각이 없는 정확한 0%는 거래정지일 수 있어, 그 종목의 그날 기록이 있을 때만 쓴다.
//    0%가 아니어도 저장본이 받은 날보다 앞날 것이면 그날 거래가 없었을 수 있어 저장본을 쓴다.
//    그날 저장본이 '거래 없음'이면 그보다 뒤에 받은 값만 쓰고, 장이 끝날 때까지 거래가 없었으면 모름으로 둔다.
// day: 그 값의 거래일(국내 한국 시각, 미국 뉴욕 시각). 오늘이 아니면 화면에 날짜를 붙인다.
// late: 장중에 20분 넘게 새로 받지 못했거나, 장이 끝난 뒤에도 15:20 전 값인 국내 값. 화면에 시각을 붙인다.
const LATE_MS=20*60000,hhmm=t=>new Date(t+9*3600000).toISOString().slice(11,16);
function dayIn(t,zone){try{return new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(t))}catch{return null}}
function todayOf(r,{hub=root.MYInvestQuoteHubV1,us=root.MYInvestUsTopV1,hold=root.MYInvestHoldingQuotesV1?.shared,open=root.MYInvestHoldingQuotesV1?.krOpen,now=Date.now()}={}){
 const code=peekCode(r);if(!code)return null;
 const kr=r.market==='domestic',zone=kr?'Asia/Seoul':'America/New_York',pack=(rate,at,source)=>{const day=finite(at)?dayIn(at,zone):null,today=!!day&&day===dayIn(now,zone);return {rate,at:finite(at)?at:null,source,today,day,late:kr&&today&&now-at>LATE_MS&&(open?.(now)===true||hhmm(at)<'15:20')}};
 let v=null;try{v=hub?.read?.(code)}catch{}
 let p=v&&finite(v.rate)?pack(v.rate,v.observedAt??(kr?v.receivedAt:null),v.label||v.sourceName||''):null;
 if(kr){
  let h=null;try{h=hold?.rate?.(code)}catch{}
  if(p&&!finite(v.observedAt)){
   let last=null;try{last=hold?.lastDay?.()}catch{}
   if(v.rate===0&&h?.day!==p.day)p=null;
   else if(!p.day||p.day!==last||h&&h.day!==p.day||new Date(p.at+9*3600000).getUTCHours()<9)p=h&&(h.idle||finite(h.rate))?null:pack(v.rate,null,v.sourceName||'');
  }
  if(!h||p?.day&&p.day>h.day)return p;
  if(h.idle)return p&&p.day===h.day&&v.rate!==0&&p.at>h.at&&hhmm(h.at)<'15:30'?p:null;
  return finite(h.rate)&&!(p?.day&&(p.day>h.day||p.day===h.day&&p.at>=h.at))?pack(h.rate,h.at,h.source):p;
 }
 if(p?.day)return p;
 let list=null;try{list=us?.shared?.peek?.()}catch{}
 const x=list?.ok&&Array.isArray(list.rows)?list.rows.find(y=>y&&y.code===code):null;
 return x&&finite(x.rate)?pack(x.rate,x.at,'Yahoo 미국 목록'):p;
}
// 해외 종목의 오늘 등락률이 빈 까닭(짧은 글, 값이 있거나 국내 종목이면 null). 순수 함수.
const US_WHY={off:'지금 연결에서는 미국 시세를 받지 않아요',none:'시세를 받을 수 있는 종목코드가 아니거나 한 번에 받는 20종목을 넘었어요',wait:'시세 차례를 기다리는 중이에요',busy:'시세를 받는 중이에요',failed:'시세를 받지 못했어요. 잠시 뒤 다시 받아요',rest:'시세를 받지 못했어요. 다음 미국 장 때 다시 받아요'};
function todayWhy(r,{hold=root.MYInvestHoldingQuotesV1?.shared,...rest}={}){
 if(r?.market!=='overseas')return null;
 const code=peekCode(r);
 if(!code){
  const place=String(r.country||'').trim().slice(0,16),money=String(r.currency||'').slice(0,8);
  if(!/^US:/.test(r.identity||'')){
   if(!place)return '증권사 자료에 국가가 비어 있어 미국 종목인지 확인하지 못했어요';
   if(!usPlace(place))return '미국 종목만 시세를 받아요(증권사 자료의 국가: '+place+')';
   if(!US_MONEY.has(money))return '증권사 자료의 국가(미국)와 통화('+money+')가 서로 달라요';
  }
  return '종목코드가 미국 종목 모양이 아니에요';
 }
 if(finite(todayOf(r,{hold,...rest})?.rate))return null;
 let state=null;try{state=hold?.usState?.(code)}catch{}
 return US_WHY[state]||US_WHY.wait;
}
// 등락률이 빈 해외 종목을 까닭별로 묶은 글. [{name,row}]. 이름은 까닭마다 셋까지.
function todayNotes(list,opt){
 const by=new Map();for(const {name,row} of list||[]){const why=todayWhy(row,opt);if(why)by.set(why,(by.get(why)||new Set()).add(String(name||row.code||'이름 없는 종목')))}
 return [...by].map(([why,set])=>{const names=[...set];return '오늘 등락률이 빈 해외 종목 · '+names.slice(0,3).join(', ')+(names.length>3?' 외 '+(names.length-3)+'종목':'')+': '+why+'.'});
}
function todayText(t){if(!t||!finite(t.rate))return '—';const s=(t.rate>0?'+':'')+t.rate.toFixed(2)+'%';return t.today?(t.late?s+' ('+hhmm(t.at)+')':s):t.day?s+' ('+t.day.slice(5).replace('-','/')+')':s+' (시각 미확인)'}
// 오늘 등락률 칸. 값이 없으면 —, 오늘 값이 아니면 날짜를 붙이고 출처·시각을 title에 둔다.
function todayCell(el,r){const why=todayWhy(r),t=r.pending&&r.market!=='overseas'?null:todayOf(r),c=el('td',t&&t.rate>0?'prk-up':t&&t.rate<0?'prk-down':null,todayText(t));if(t?.source)c.title='오늘 등락률 · '+t.source;else if(why)c.title=why;return c}
function stockLabel(el,r){
 const code=peekCode(r);
 if(!code){const n=el('span','prk-name',r.label);n.title=r.label;return n}
 const b=el('button','prk-link',r.label);b.type='button';b.setAttribute('data-stock',code+'|'+r.label.replace(/\|/g,' '));b.title=r.label+' · 눌러서 차트·현황 보기';
 return b;
}
function alertBox(el,m,alerts){
 const box=el('div','prk-alert'),plan=alertPlan(m.risk,c=>{try{return alerts.levels(c)}catch{return null}});
 const toggle=el('button','prk-more',ALERT.open?'알림 확인표 닫기':'손절·목표가를 텔레그램 알림으로 보내기');toggle.type='button';toggle.setAttribute('aria-expanded',String(ALERT.open));
 const panel=el('div'),msg=el('p','prk-note',ALERT.msg);msg.setAttribute('aria-live','polite');panel.hidden=!ALERT.open;
 const picked=x=>ALERT.pick.has(x.code)?ALERT.pick.get(x.code):x.pick;
 if(!plan.length)panel.append(el('p','prk-note','알림으로 보낼 국내 종목이 없습니다(해외 종목은 알림 대상이 아니에요).'));
 else{
  panel.append(el('p','prk-note','고른 종목의 손절가·목표가를 서버 알림 규칙으로 저장합니다. 새로 넣는 종목은 급등락·거래대금 급증 알림도 함께 켜집니다(기준은 설정의 텔레그램 알림 칸). 장중 5분 기록 기준이며, 같은 종목의 기존 값은 바뀝니다.'));
  const sc=el('div','prk-scroll'),t=el('table','prk-table keep-rows'),head=el('tr'),body=el('tbody');
  for(const h of ['보내기','종목','손절가','목표가','지금 알림','확인'])head.append(el('th',null,h));
  const th=el('thead');th.append(head);t.append(th,body);
  const save=el('button','prk-more');save.type='button';
  const count=()=>{const n=plan.filter(picked).length;save.textContent='고른 '+n+'종목 알림 저장';save.disabled=!n};
  for(const x of plan){
   const tr=el('tr'),cb=el('input');cb.type='checkbox';cb.checked=picked(x);cb.setAttribute('aria-label',x.name+' 알림 보내기');
   cb.addEventListener?.('change',()=>{ALERT.pick.set(x.code,cb.checked);count()});
   const c0=el('td');c0.append(cb);
   const old=x.old?('손절 '+(x.old.stop?x.old.stop.toLocaleString('ko-KR'):'—')+' · 목표 '+(x.old.target?x.old.target.toLocaleString('ko-KR'):'—')):'없음';
   tr.append(c0,el('td',null,x.name+' ('+x.code+')'),el('td',null,x.stop.toLocaleString('ko-KR')),el('td',null,x.target.toLocaleString('ko-KR')),el('td',null,old),el('td',x.note?'prk-warn':null,x.note||'—'));
   body.append(tr);
  }
  count();
  save.addEventListener?.('click',async()=>{
   const list=plan.filter(picked).map(x=>({code:x.code,name:x.name,stop:x.stop,target:x.target}));
   save.disabled=true;msg.textContent='저장 중…';
   const r=await alerts.setLevelsMany(list);
   ALERT.msg=r?.ok?r.count+'종목 알림을 저장했어요'+(r.dropped?' · 규칙이 60개를 넘어 오래된 직접 규칙 '+r.dropped+'개는 빠졌어요':'')+'.':(r?.message||'저장하지 못했어요.');
   msg.textContent=ALERT.msg;count();
  });
  sc.append(t);panel.append(sc,save);
 }
 toggle.addEventListener?.('click',()=>{ALERT.open=!ALERT.open;panel.hidden=!ALERT.open;toggle.textContent=ALERT.open?'알림 확인표 닫기':'손절·목표가를 텔레그램 알림으로 보내기';toggle.setAttribute('aria-expanded',String(ALERT.open))});
 box.append(toggle,panel,msg);return box;
}
function render(target,snap,{format=v=>String(v)}={}){
 if(!target||typeof target.append!=='function')return null;
 const doc=target.ownerDocument||root.document;if(!doc)return null;
 const el=(t,c,x)=>{const e=doc.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e};
 const m=model(snap);
 const wrap=el('div','prk');wrap.dataset.module='portfolio-risk-v1';
 const style=el('style');style.textContent=CSS;wrap.append(style,strip(doc,m,format));
 const grid=el('div','prk-grid');

 const mapBox=el('section','prk-box');mapBox.append(el('h3',null,'보유 지도 · 크기 평가액 · 색 수익률'));
 if(!m.count)mapBox.append(el('p','prk-note','확인된 평가액이 있는 보유종목이 없습니다 · 미조회는 미보유를 뜻하지 않습니다.'));
 else{
  const top=m.holdings.slice(0,DEFAULTS.mapLimit),restValue=m.holdings.slice(DEFAULTS.mapLimit).reduce((a,r)=>a+r.valueKrw,0);
  const items=top.map(r=>({value:r.valueKrw,r}));if(restValue>0)items.push({value:restValue,r:{label:'기타 '+(m.count-top.length)+'종목',returnPct:null,weight:restValue/m.total,valueKrw:restValue,other:true}});
  const map=el('div','prk-map');map.setAttribute('role','img');
  map.setAttribute('aria-label','보유 지도 · '+top.slice(0,8).map(r=>r.label+' '+pct(r.weight)+' '+signed(r.returnPct)).join(', '));
  for(const {item,x,y,w,h} of layout(items)){
   const r=item.r,t=el(r.other?'div':'a','prk-tile');if(!r.other)t.href='#/accounts/holdings';
   Object.assign(t.style,{left:x+'%',top:y+'%',width:w+'%',height:h+'%',background:color(r.returnPct)});
   t.title=r.label+' · 비중 '+pct(r.weight)+' · 수익률 '+signed(r.returnPct)+' · 평가 '+format(r.valueKrw)+'원';
   t.append(el('b',null,r.label),el('span',null,pct(r.weight)+' · '+signed(r.returnPct)));
   map.append(t);
  }
  fitLabels(map);
  mapBox.append(map,el('p','prk-note','색: 초록 이익 · 빨강 손실 · ±20%에서 가장 진함 · 회색 손익 미확인. 칸을 누르면 통합보유종목으로 이동합니다.'));
 }
 const left=el('div','prk-left');left.append(mapBox);
 const distBox=el('section','prk-box');distBox.append(el('h3',null,'평단 대비 위치 분포 · 평가액 비중'));
 if(!m.count)distBox.append(el('p','prk-note','표시할 종목 없음'));
 else{const g=el('div','prk-dist');for(const b of m.distribution){const bar=el('div','prk-distbar'),fill=el('i',b.tone);fill.style.width=(b.weight*100).toFixed(1)+'%';bar.append(fill);g.append(el('span',null,b.label),bar,el('em',null,b.count+'종목 · '+pct(b.weight)))}distBox.append(g);
  distBox.append(el('p','prk-note','평가액 가중 평단 대비 '+signed(m.weightedPnl)+(m.unknownPosition?' · 현재가·평단 미확인 '+m.unknownPosition+'종목 제외':'')+' · −7% 이하 구간이 크면 손절 기준 점검 대상이 많다는 뜻입니다.'))}
 left.append(distBox);grid.append(left);

 const conc=el('section','prk-box');conc.append(el('h3',null,'집중도'));
 const kv=el('div','prk-kv'),c=m.concentration;
 for(const [label,value] of [['상위 1종목',pct(c.top1)],['상위 3종목',pct(c.top3)],['상위 5종목',pct(c.top5)],['실질 분산 종목 수',c.effectiveN===null?'미확인':c.effectiveN.toFixed(1)]]){const d=el('div',null,label);d.append(el('b',null,value));kv.append(d)}
 conc.append(kv);
 if(m.market){
  const split=el('div','prk-split');split.setAttribute('role','img');split.setAttribute('aria-label','국내 '+pct(m.market.domestic)+' 해외 '+pct(m.market.overseas));
  for(const [v,c2] of [[m.market.domestic,'#69a7e9'],[m.market.overseas,'#e7bd70'],[m.market.unknown,'#56647a']])if(v>0){const i=el('i');i.style.width=(v*100).toFixed(2)+'%';i.style.background=c2;split.append(i)}
  conc.append(split,el('p','prk-note','국내 '+pct(m.market.domestic)+' · 해외 '+pct(m.market.overseas)+(m.market.unknown>0?' · 미확인 '+pct(m.market.unknown):'')));
 }
 conc.append(el('p','prk-note',c.over.length?'25% 이상: '+c.over.map(r=>r.label+' '+pct(r.weight)).join(', '):'25% 이상 단일 종목 없음'));
 conc.append(el('p','prk-note','실질 분산 = 1 ÷ 비중 제곱합. 같은 비중으로 나눴다고 볼 때의 종목 수입니다. 확인된 원화 평가액만 분모로 씁니다.'));
 const side=el('div','prk-side');side.append(conc);grid.append(side);
 const rules=root.MYInvestLeaderRadarV1?.rulesBox(doc,m.holdings,leaderCodes());if(rules)side.append(rules);
 wrap.append(grid);

 const riskBox=el('section','prk-box');riskBox.append(el('h3',null,'종목별 위험 · 평단 기준 손절 −'+m.stopPct+'% / 목표 +'+m.targetPct+'%'));
 if(!m.risk.length)riskBox.append(el('p','prk-note','표시할 종목 없음'));
 else{
  // 좁은 화면에서도 카드로 바꾸지 않고 종목당 한 줄로 보여 준다(keep-rows).
  // 열은 숨기지 않는다: 화면보다 넓으면 표를 옆으로 밀어 오른쪽 열을 본다(종목 열은 왼쪽에 고정).
  const sc=el('div','prk-scroll'),table=el('table','prk-table keep-rows'),thead=el('thead'),tbody=el('tbody'),head=el('tr');
  sc.tabIndex=0;sc.setAttribute('role','region');sc.setAttribute('aria-label','종목별 위험 표, 옆으로 밀어 더 보기');
  // 비율만으로는 쓰기 어려워 실제 가격(평단가·현재가·손절가·목표가)을 함께 둔다.
  for(const h of ['종목','상태','비중','평단가','현재가','오늘','평단 대비','손절가','손절선까지','목표가','목표까지'])head.append(el('th',null,h));
  thead.append(head);table.append(thead,tbody);
  // 위험 순 상위 12개 + 시세를 아직 못 받은 종목(평가액 없음·현재가 없음)은 늘 보이게 둔다.
  // 나머지는 '나머지 보기'로 펼친다(펼친 상태는 시세가 들어와 다시 그려도 유지).
  const lead=m.risk.filter(r=>!r.pending&&r.state!=='unknown'),late=m.risk.filter(r=>r.pending||r.state==='unknown');
  const rest=lead.slice(12),shown=SHOW.all?[...lead,...late]:[...lead.slice(0,12),...late];
  const row=r=>{const tr=el('tr'),name=el('td'),state=el('td',r.state,STATE[r.state]);name.append(stockLabel(el,r));
   tr.append(name,state,el('td',null,pct(r.weight)),el('td',null,money(r.avgPrice,r.currency,r.market)),el('td',null,money(r.currentPrice,r.currency,r.market)),todayCell(el,r),el('td',null,signed(r.pnlPct)),
    el('td',null,money(r.stopPrice,r.currency,r.market)),el('td',null,r.state==='stop'?'도달':signed(r.toStopPct)),el('td',null,money(r.targetPrice,r.currency,r.market)),el('td',null,r.state==='target'?'도달':signed(r.toTargetPct)));return tr};
  for(const r of shown)tbody.append(row(r));
  sc.append(table);riskBox.append(sc,el('p','prk-note prk-swipe','표를 옆으로 밀면 오른쪽 열이 더 보여요. 종목 이름을 누르면 차트와 현황이 열려요.'));
  const count=(SHOW.all||!rest.length?'전체 '+m.risk.length+'종목 표시':'위험 순 상위 12개 표시 · 전체 '+m.risk.length+'종목')+(late.length?' · 시세·평단 미확인 '+late.length+'종목은 맨 아래(시세가 들어오면 자동으로 다시 계산)':'');
  const countEl=el('p','prk-note',count);countEl.setAttribute('aria-live','polite');riskBox.append(countEl);
  if(rest.length){const more=el('button','prk-more',SHOW.all?'위험 순 상위 12개만 보기':'나머지 '+rest.length+'종목도 보기');more.type='button';more.setAttribute('aria-expanded',String(SHOW.all));table.id='prk-risk-table';more.setAttribute('aria-controls','prk-risk-table');
   more.addEventListener?.('click',()=>{SHOW.all=!SHOW.all;const scroll=sc.scrollLeft||0;
    tbody.replaceChildren(...(SHOW.all?[...lead,...late]:[...lead.slice(0,12),...late]).map(row));more.textContent=SHOW.all?'위험 순 상위 12개만 보기':'나머지 '+rest.length+'종목도 보기';more.setAttribute('aria-expanded',String(SHOW.all));
    countEl.textContent=(SHOW.all?'전체 '+m.risk.length+'종목 표시':'위험 순 상위 12개 표시 · 전체 '+m.risk.length+'종목')+(late.length?' · 시세·평단 미확인 '+late.length+'종목은 맨 아래(시세가 들어오면 자동으로 다시 계산)':'');sc.scrollLeft=scroll});
   riskBox.append(more)}
  // 아직 표에 없는 계좌를 알린다. 조회 중·실패·미연결을 여기서는 구분할 수 없어 사실만 적는다(조회 상태는 각 계좌 칸에 있음).
  const waitFor=[];if(snap?.nhLoaded===false)waitFor.push('NH 일반계좌');if(snap?.externalLoaded===false)waitFor.push('업로드 계좌(ISA·연금 등)');
  if(waitFor.length)riskBox.append(el('p','prk-note',waitFor.join('·')+' 자료는 아직 이 표에 없어요. 들어오면 자동으로 더해요.'));
  for(const text of todayNotes(m.risk.map(r=>({name:r.label,row:r}))))riskBox.append(el('p','prk-note',text));
  const basis=priceBasisNote(m.holdings);if(basis)riskBox.append(el('p','prk-note',basis));
  riskBox.append(el('p','prk-note','규칙 기반 참고값입니다. 평단 대비 고정 비율로 계산하며 매수·매도 지시가 아닙니다. 기준 비율은 통합보유종목 탭의 평균단가 대응 지도에서 바꿔 볼 수 있습니다.'));
  const alerts=root.MYInvestAlertSettingsV1?.shared;
  if(typeof alerts?.setLevelsMany==='function')riskBox.append(alertBox(el,m,alerts));
 }
 side.append(riskBox);
 target.append(wrap);return wrap;
}

const api=Object.freeze({DEFAULTS,holdings,position,model,layout,color,priceBasisNote,alertPlan,render,peekCode,todayOf,todayText,todayWhy,todayNotes});
if(typeof module==='object'&&module.exports)module.exports=api;else root.MYInvestPortfolioRiskV1=api;
})(typeof globalThis!=='undefined'?globalThis:this);
