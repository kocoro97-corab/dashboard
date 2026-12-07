/* Exact, authenticated public Naver industry reads. No account/store API. */
(function(root){
'use strict';
const base='https://m.stock.naver.com/api/stocks/industry',cache=new WeakMap(),ttl=600000,memberLimit=64;
function prune(map){
 const time=Date.now(),members=[];
 for(const [key,record] of map){
  if(record.pending)continue;
  if(time<record.at||time-record.at>=ttl){map.delete(key);continue}
  if(!record.groups)members.push(key);
 }
 for(let i=0;i<members.length-memberLimit;i++)map.delete(members[i]);
}
const num=v=>{if(v==null||v==='')return null;const n=typeof v==='number'?v:Number(String(v).replace(/,/g,''));return Number.isFinite(n)?n:null};
function groups(doc){if(!Array.isArray(doc?.groups))throw Error('INDUSTRY_FORMAT');return doc.groups.filter(r=>/^\d{1,6}$/.test(String(r.no))&&typeof r.name==='string'&&r.name.trim()).map(r=>{const total=num(r.totalCount),up=num(r.riseCount),down=num(r.fallCount),flat=num(r.steadyCount),valid=[total,up,down,flat].every(x=>Number.isInteger(x)&&x>=0)&&total>0&&up+down+flat===total;return {no:String(r.no),name:r.name.slice(0,100),rate:num(r.changeRate),count:total,up:valid?up:null,down:valid?down:null,breadth:valid?up/total*100:null}})}
function members(doc,id){if(String(doc?.groupInfo?.no)!==String(id)||!Array.isArray(doc?.stocks))throw Error('INDUSTRY_IDENTITY');const seen=new Set();return doc.stocks.filter(r=>{if(!/^\d{6}$/.test(r?.itemCode)||typeof r.stockName!=='string'||!['KOSPI','KOSDAQ'].includes(r.stockExchangeType?.nameEng)||seen.has(r.itemCode))return false;seen.add(r.itemCode);return true}).map(r=>{const at=Date.parse(r.localTradedAt),val=num(r.accumulatedTradingValueRaw),vol=num(r.accumulatedTradingVolumeRaw??r.accumulatedTradingVolume),price=num(r.closePriceRaw??r.closePrice);return {code:r.itemCode,name:r.stockName.slice(0,100),price:price!==null&&price>0?price:null,observedAt:Number.isFinite(at)&&at>0&&at<=Date.now()+300000?r.localTradedAt:null,rate:num(r.fluctuationsRatio),val:val!==null&&val>=0?val:null,vol:vol!==null&&vol>=0?vol:null,market:r.stockExchangeType.nameEng}})}
async function read(ctx,id=null,force=false,{signal,maxAge=ttl,onReuse}={}){if(signal?.aborted)throw Error('READ_CANCELLED');if(id!==null&&!/^\d{1,6}$/.test(String(id)))throw Error('INDUSTRY_IDENTITY');let map=cache.get(ctx);if(!map){map=new Map();cache.set(ctx,map)}prune(map);const marketScope=root.MYInvestDataFreshnessPolicyV1?.observationScope?.('KR',Date.now())??null,token=typeof LS==='function'?LS('invest_session_token'):null;const key=JSON.stringify([id==null?'groups':String(id),marketScope]),previous=map.get(key);if(previous&&previous.token===token&&!previous.signal?.aborted&&(!force||previous.force)&&(previous.pending||!force&&Date.now()-previous.at<maxAge)){if(!previous.pending){map.delete(key);map.set(key,previous)}const value=await previous.promise;if(signal?.aborted||token!==(typeof LS==='function'?LS('invest_session_token'):null))throw Error('READ_CANCELLED');onReuse?.();return value;}
 const entry={pending:true,at:Date.now(),signal,token,force,groups:id===null};entry.promise=(async()=>{const url=base+(id==null?'':'/'+id)+'?page=1&pageSize=100',raw=await ctx.data.publicRead(url,{signal});if(signal?.aborted||token!==(typeof LS==='function'?LS('invest_session_token'):null)||marketScope!==(root.MYInvestDataFreshnessPolicyV1?.observationScope?.('KR',Date.now())??null))throw Error('READ_CANCELLED');if(!raw)throw Error('INDUSTRY_UNAVAILABLE');const doc=JSON.parse(raw);const rows=id==null?groups(doc):members(doc,id);return {rows,total:num(doc.totalCount),receivedAt:Date.now(),startedAt:entry.at,source:url,fullyParsed:id!==null||doc.groups.length===rows.length}})().then(value=>{entry.pending=false;entry.signal=null;if(map.get(key)===entry){map.delete(key);map.set(key,entry);prune(map)}return value},e=>{if(map.get(key)===entry)map.delete(key);throw e});map.set(key,entry);return entry.promise}
root.IndustryData=Object.freeze({read,groups,members});
})(window);
