/* MY INVEST V2 — 미국 종목 예비 시세(네이버·NH) 해석기.
 * 평소에는 Yahoo만 쓰고, Yahoo가 답하지 않은 종목만 여기로 넘어온다. 이 모듈은 주소를 만들고 답을 검사할 뿐,
 * 직접 조회하거나 저장하지 않는다. 종목코드·미국 거래소·달러·전일 종가 중 하나라도 확인되지 않으면 값을 쓰지 않는다(null).
 */
(function(root){
'use strict';
const SYMBOL=/^[A-Z][A-Z0-9]{0,6}(?:[-.][A-Z])?$/,DAY=86400000;
const isUs=s=>typeof s==='string'&&SYMBOL.test(s);
const plain=v=>String(v==null?'':v).toUpperCase().replace(/[-./ ]/g,'');
const num=v=>{const t=String(v==null?'':v).replace(/,/g,'').trim();return /^[+-]?\d+(?:\.\d+)?$/.test(t)&&Number.isFinite(Number(t))?Number(t):null};
/* Naver keys world stocks by Reuters-style codes. The bundled directory proves '.O' for NASDAQ only;
 * the NYSE-family forms are tried in order and accepted only when the answer names the same symbol. */
function naverCodes(symbol,row){
 if(!isUs(symbol))return [];
 const m=/^([A-Z0-9]+)(?:[-.]([A-Z]))?$/.exec(symbol),base=m[1]+(m[2]?m[2].toLowerCase():''),other=m[1].length<=3?[base,base+'.K']:[base+'.K',base];
 const kind=row?.type==='ETF'?'etf':'stock',codes=row?.exchange==='NASDAQ'?[base+'.O']:row?.exchange?other:[base+'.O',other[0]];
 return codes.map(code=>({code,kind}));
}
const naverQuoteUrl=x=>'https://api.stock.naver.com/'+x.kind+'/'+encodeURIComponent(x.code)+'/basic';
const ymd=t=>new Date(t).toISOString().slice(0,10).replace(/-/g,'');
const naverDailyUrl=(x,now=Date.now(),days=400)=>'https://api.stock.naver.com/chart/foreign/item/'+encodeURIComponent(x.code)+'/day?startDateTime='+ymd(now-days*DAY)+'0000&endDateTime='+ymd(now+DAY)+'0000';
// Signed change: the amount may come unsigned with the direction in a code (4 = limit down, 5 = down).
function signed(o,v){if(v===null)return null;const c=o?.compareToPreviousPrice||{},code=String(c.code||''),name=String(c.name||'')+String(c.text||'');
 return code==='4'||code==='5'||/FALL|LOWER_LIMIT|하락|하한/.test(name)?-Math.abs(v):code==='1'||code==='2'||/RIS|UPPER_LIMIT|상승|상한/.test(name)?Math.abs(v):v}
function naverQuote(j,symbol,now=Date.now()){
 if(!j||typeof j!=='object'||Array.isArray(j)||!isUs(symbol)||plain(j.symbolCode)!==plain(symbol)||j.stockExchangeType?.nationCode!=='USA')return null;
 if(j.currencyType!=null&&j.currencyType.code!=='USD')return null;
 const p=num(j.closePrice),change=signed(j,num(j.compareToPreviousClosePrice)),rate=signed(j,num(j.fluctuationsRatio));
 if(!(p>0)||change===null||rate===null)return null;
 const prev=Math.round((p-change)*1e6)/1e6;if(!(prev>0)||Math.abs((p/prev-1)*100-rate)>0.1+1/prev)return null;
 const text=String(j.localTradedAt||''),at=/T\d{2}:\d{2}.*(?:[+-]\d{2}:?\d{2}|Z)$/.test(text)?Date.parse(text):NaN;
 if(!Number.isSafeInteger(at)||at<=0||at>now+60000)return null;
 const late=/^\d{1,3}분 ?지연$/.test(String(j.stockExchangeType.delayTimeName||''))?String(j.stockExchangeType.delayTimeName):null;
 return {p,prev,observedAt:at,note:'예비 조회처'+(late?' · '+late:'')};
}
const validBar=(o,h,l,c)=>[o,h,l,c].every(v=>v>0)&&h>=Math.max(o,c,l)&&l<=Math.min(o,c);
// Bars are stamped at noon UTC of the exchange day: the calendar day is the same in Korea and New York.
function bar(day,o,h,l,c,v){if(!/^20\d{2}-\d{2}-\d{2}$/.test(day)||!validBar(o,h,l,c))return null;const t=Date.parse(day+'T12:00:00Z');return Number.isFinite(t)?{t,o,h,l,c,v:v!==null&&v>=0?v:null}:null}
function finish(rows){const by=new Map();for(const r of rows)if(r)by.set(r.t,r);const out=[...by.values()].sort((a,b)=>a.t-b.t);return out.length>1?out:null}
function naverDaily(j){
 const a=Array.isArray(j)?j:Array.isArray(j?.priceInfos)?j.priceInfos:null;if(!a)return null;
 return finish(a.map(r=>{const d=String(r?.localDate||'');return /^\d{8}$/.test(d)?bar(d.slice(0,4)+'-'+d.slice(4,6)+'-'+d.slice(6),num(r.openPrice),num(r.highPrice),num(r.lowPrice),num(r.closePrice),num(r.accumulatedTradingVolume)):null}));
}
function nhQuote(j,symbol,now=Date.now()){
 const q=j?.success===true&&!j.errors?.[symbol]?j.prices?.[symbol]:null;if(!q||q.currency!=='USD'||!(q.price>0)||!(q.prev>0))return null;
 const at=typeof q.observedAt==='string'?Date.parse(q.observedAt):NaN;if(Number.isFinite(at)&&at>now+300000)return null;
 return {p:q.price,prev:q.prev,observedAt:Number.isFinite(at)?at:null,note:'예비 조회처'+(Number.isFinite(at)?'':' · 관측 시각 미확인')};
}
function nhDaily(j,symbol){
 const a=j?.success===true&&!j.errors?.[symbol]?j.series?.[symbol]:null;if(!Array.isArray(a))return null;
 return finish(a.map(r=>Array.isArray(r)?bar(String(r[0]),num(r[1]),num(r[2]),num(r[3]),num(r[4]),num(r[5])):null));
}
// The code that answered last time goes first, so a symbol costs one request after the first success.
const known=new Map();
function targets(symbol,row){const a=naverCodes(symbol,row),k=known.get(symbol);return k?[k,...a.filter(x=>x.code!==k.code||x.kind!==k.kind)].slice(0,2):a}
function remember(symbol,x){if(known.size>=500&&!known.has(symbol))known.delete(known.keys().next().value);known.set(symbol,x)}
const api=Object.freeze({isUs,naverCodes,naverQuoteUrl,naverDailyUrl,naverQuote,naverDaily,nhQuote,nhDaily,targets,remember});
if(typeof module==='object'&&module.exports)module.exports=api;else root.MYInvestUsQuoteV1=api;
})(typeof window!=='undefined'?window:globalThis);
