/* 종목·지수 현재가 공용 보관(한 종목 = 한 값).
 * 기존 시세 수집기가 쓰는 Q(값)·SRC(출처)·QT(받은 시각)를 그대로 공용 보관소로 쓰고,
 * 그동안 따로 들고 있던 값(산업·테마 목록, TOP20, 계좌 현재가, 서버 5분 기록)도 여기로 모은다.
 * - offer(): 새 관측이 기존보다 새로울 때만 바꾼다(원천 시각 → 받은 시각 순으로 비교).
 * - 등락률은 늘 같은 식: (현재가 / 전일 종가 − 1). 목록이 등락률만 주면 전일 종가를 거꾸로 구해 둔다.
 * - read(): 화면은 이 값을 읽는다. fresh(): 다른 화면이 방금 받은 종목은 다시 조회하지 않게 한다.
 * - label(): 출처·시각 한 줄(화면마다 같은 문구).
 * 조회·저장 없음(메모리만). 계좌번호·수량 같은 계좌 자료는 받지 않는다. */
(function(root){
'use strict';
const CODE=/^[0-9][0-9A-Z]{5}$/,KST=9*3600000;
const NAMES={N:'네이버',Y:'Yahoo',D:'다음',H:'NH 현재가',W:'NH PLUG 실시간',F:'NH선물',K:'한국투자증권',C:'코스콤',I:'IBKR',X:'dxFeed',M:'수동',S:'서버 5분 기록',R:'KRX 종가'};
const num=v=>typeof v==='number'&&Number.isFinite(v);
const kday=t=>t===null||t===undefined?null:new Date(t+KST).toISOString().slice(0,10);
function store(){
 return {q:typeof Q!=='undefined'&&Q&&typeof Q==='object'?Q:null,src:typeof SRC!=='undefined'&&SRC&&typeof SRC==='object'?SRC:null,qt:typeof QT!=='undefined'&&QT&&typeof QT==='object'?QT:null};
}
// '2026-12-14T15:30:00'(시간대 없음)은 한국 시각으로 본다.
function toMs(v){
 if(num(v))return v>0&&v<1e11?v*1000:v;
 if(typeof v!=='string'||!v)return null;
 const s=/[zZ]|[+-]\d\d:?\d\d$/.test(v)?v:/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v)?v+'+09:00':v;
 const t=Date.parse(s);return Number.isFinite(t)&&t>0?t:null;
}
let seq=0;const listeners=new Set(),added=new Map(),changed=new Set();let pending=false,overflow=false;const MAX_ADDED=1500,MAX_KEYS=500;
// 바뀐 종목 코드를 모아 한 번에 알린다. 화면은 자기가 보여 주는 종목이 들어 있을 때만 다시 그린다.
// 너무 많이 바뀌면 keys 대신 null(전체가 바뀐 것으로 봄)을 보낸다.
function notify(key){if(typeof key==='string'){if(changed.size<MAX_KEYS)changed.add(key);else overflow=true}if(pending)return;pending=true;Promise.resolve().then(()=>{pending=false;seq++;const keys=overflow?null:[...changed];changed.clear();overflow=false;
 for(const f of [...listeners]){try{f(seq,keys)}catch{}}
 try{root.dispatchEvent?.(new CustomEvent('myinvest:quote-hub',{detail:{seq,keys}}))}catch{}})}
// 새 관측을 내놓는다. {price, prev?, rate?, observedAt?, receivedAt?, source:'N'|'D'|'H'|'S'|'R'|…}
function offer(key,o){
 const {q,src,qt}=store();if(!q||!key||typeof key!=='string'||!o)return false;
 const price=Number(o.price);if(!num(price)||price<=0)return false;
 let prev=num(o.prev)&&o.prev>0?o.prev:null;
 if(prev===null&&num(o.rate)&&o.rate>-100)prev=price/(1+o.rate/100);
 const observedAt=toMs(o.observedAt),receivedAt=num(o.receivedAt)?o.receivedAt:Date.now(),now=Date.now();
 if(observedAt!==null&&observedAt>now+300000)return false;
 const old=q[key],oldObs=toMs(old?.observedAt),oldRx=qt?.[key]??null;
 if(old&&num(old.p)){
  // 원천 시각이 둘 다 있으면 그것으로, 아니면 받은 시각으로 비교한다. 같은 원천 시각이면 바꾸지 않는다(깜빡임 방지).
  let older=false;
  if(observedAt!==null&&oldObs!==null)older=observedAt<oldObs||observedAt===oldObs&&old.p===price;
  else if(observedAt===null&&oldObs!==null)older=receivedAt-oldObs<60000;
  else if(num(oldRx)&&receivedAt<=oldRx)older=true;
  if(older){
   // 값은 그대로 두되, 같은 거래일의 전일 종가가 비어 있으면 채워 등락률이 보이게 한다.
   if(prev!==null&&!(num(old.prev)&&old.prev>0)&&kday(observedAt??receivedAt)===kday(oldObs??oldRx??null)){q[key]={...old,prev};notify(key)}
   return false;
  }
 }
 // 등락률을 모르는 새 값이면, 같은 거래일의 기존 전일 종가를 이어 쓴다(등락률이 사라지지 않게).
 if(prev===null&&old&&num(old.prev)&&old.prev>0&&kday(observedAt??receivedAt)===kday(oldObs??oldRx??null))prev=old.prev;
 const value={p:price,prev,observedAt};
 if(old&&typeof old==='object')for(const k of ['contractCode','expiry','contractVerified','delayed'])if(k in old&&key.startsWith('k'))value[k]=old[k];
 // 공용 보관소에 새로 넣은 종목은 1,500개까지만 두고, 넘으면 가장 오래 안 쓰인 것부터 뺀다(기존 수집기가 넣은 값은 건드리지 않음).
 // 지우기 전에 그 자리에 아직 공용 보관소가 넣은 그 값이 있는지 확인한다(기존 수집기가 덮어쓴 값은 지우지 않음).
 if(!old||added.has(key)){added.delete(key);added.set(key,value);
  while(added.size>MAX_ADDED){const [k,v]=added.entries().next().value;added.delete(k);if(k!==key&&q[k]===v){delete q[k];if(src)delete src[k];if(qt)delete qt[k]}}}
 q[key]=value;if(src&&o.source)src[key]=o.source;if(qt)qt[key]=receivedAt;
 notify(key);return true;
}
// 목록 행을 공용 값과 맞춘다: 먼저 내놓고(더 새로우면 저장), 보여 줄 값은 공용 값으로 바꾼다.
// rows: [{code, price, rate, observedAt?}] → 같은 배열(행 객체를 바꿔 쓴다). source: 목록의 출처 글자.
function align(rows,source,{receivedAt=Date.now()}={}){
 if(!Array.isArray(rows))return rows;
 for(const r of rows){
  if(!r||!CODE.test(String(r.code||'')))continue;
  // 원천 시각이 없는 행은 공용 값이 아직 없을 때만 내놓는다(시각을 모르는 값으로 더 새 값을 덮지 않게).
  if(num(r.price)&&r.price>0&&(r.observedAt!=null||!read(r.code)))offer(r.code,{price:r.price,rate:num(r.rate)?r.rate:null,observedAt:r.observedAt??null,receivedAt,source});
  const v=read(r.code);if(!v||v.rate===null)continue;
  if(v.price!==r.price||v.rate!==r.rate){r.price=v.price;if(v.rate!==null)r.rate=v.rate;r.quoteSource=v.label}
 }
 return rows;
}
function read(key){
 const {q,src,qt}=store(),x=q?.[key];if(!x||!num(x.p)||x.p<=0)return null;
 const prev=num(x.prev)&&x.prev>0?x.prev:null,rate=prev?(x.p/prev-1)*100:null,s=src?.[key]||null;
 const v={price:x.p,prev,rate,observedAt:toMs(x.observedAt),receivedAt:num(qt?.[key])?qt[key]:null,source:s,sourceName:NAMES[s]||'출처 미확인'};
 if(typeof x.note==='string'&&x.note)v.note=x.note;
 v.label=label(v);return v;
}
// 다른 화면이 maxAge 안에 받은 값이면 true(다시 조회하지 않아도 됨).
function fresh(key,maxAge=30000,now=Date.now()){const v=read(key);return !!v&&num(v.receivedAt)&&now-v.receivedAt>=0&&now-v.receivedAt<maxAge}
function hm(t){const d=new Date(t+KST);return String(d.getUTCHours()).padStart(2,'0')+':'+String(d.getUTCMinutes()).padStart(2,'0')}
function label(v){
 if(!v)return '';
 const at=v.observedAt??v.receivedAt,today=new Date(Date.now()+KST).toISOString().slice(0,10),day=at?new Date(at+KST).toISOString().slice(0,10):null;
 return (v.sourceName||NAMES[v.source]||'출처 미확인')+(at?' · '+(day!==today?day.slice(5).replace('-','/')+' ':'')+hm(at):'')+(v.note?' · '+v.note:'');
}
function subscribe(f){if(typeof f!=='function')return()=>{};listeners.add(f);return()=>listeners.delete(f)}
root.MYInvestQuoteHubV1=Object.freeze({offer,align,read,fresh,label,subscribe,toMs,NAMES});
})(typeof window!=='undefined'?window:globalThis);
