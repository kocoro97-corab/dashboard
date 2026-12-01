'use strict';
// Public watch candidates only. Reuse existing leader selector; no scoring,
// network, holdings, execution, or promotion of text hints into evidence.
const {createHash}=require('node:crypto');
const {select}=require('./analysis-collection-bridge-v1.cjs');
const {background}=require('./collection-cadence-v1.cjs');
const {scope:feedScope}=require('./public-news-collection-v1.cjs');
const sha=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const ok=(v,m)=>{if(!v)throw Error(m);};
const token=x=>typeof x==='string'&&/^[A-Za-z0-9._:^=-]{1,128}$/.test(x);
const time=x=>Number.isSafeInteger(x)&&x>0;
const day=x=>typeof x==='string'&&/^\d{4}-\d\d-\d\d$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(Date.parse(x)).toISOString().slice(0,10)===x;
const periodOK=x=>[1,5,20,60].includes(x);
function inputOf(input,n){
 const s=input?.sector,c=input?.catalog,p=input?.period;
 ok(s&&['KR','US'].includes(s.market)&&[s.venue,s.source,s.basis,s.methodVersion,s.universe].every(token)&&s.session==='regular'&&day(s.expectedDay)&&time(s.cutoff)&&s.cutoff<=n&&periodOK(p),'DISCOVERY_SCOPE');
 ok(c?.verified===true&&c.market===s.market&&c.venue===s.venue&&c.universe===s.universe&&token(c.revision)&&time(c.validUntil)&&c.validUntil>n&&Array.isArray(c.rows)&&c.rows.length<=500&&Array.isArray(input.groupScopes)&&input.groupScopes.length<=100&&Array.isArray(input.targets)&&input.targets.length<=20,'DISCOVERY_CATALOG');
 const ids=new Set();const rows=c.rows.map(r=>{ok(r?.market===s.market&&typeof r.listingId==='string'&&/^(KR|US):[A-Z0-9._-]{1,24}:[A-Z0-9.-]{1,24}$/.test(r.listingId)&&r.listingId.startsWith(s.market+':')&&r.listingId.split(':')[2]===r.symbol&&!ids.has(r.listingId)&&(s.market==='KR'?/^\d{6}$/:/^[A-Z][A-Z0-9.-]{0,14}$/).test(r.symbol)&&typeof r.name==='string'&&r.name.trim()&&r.name.length<=80&&Array.isArray(r.groups)&&r.groups.length<=100&&r.groups.every(token)&&new Set(r.groups).size===r.groups.length,'DISCOVERY_ROW');ids.add(r.listingId);return {market:r.market,listingId:r.listingId,symbol:r.symbol,name:r.name,groups:[...r.groups].sort()};}).sort((a,b)=>a.listingId.localeCompare(b.listingId));
 const groups=input.groupScopes.map(g=>{ok(token(g?.id)&&g.dataScope===(s.market==='KR'?'kr_industry_sample':'us_theme_sample'),'DISCOVERY_GROUP_SCOPE');return {id:g.id,dataScope:g.dataScope};}).sort((a,b)=>a.id.localeCompare(b.id));ok(new Set(groups.map(g=>g.id)).size===groups.length,'DISCOVERY_GROUP_DUPLICATE');
 const sector=Object.fromEntries(['market','venue','source','basis','methodVersion','universe','session','expectedDay','cutoff'].map(k=>[k,s[k]]));
 const targets=input.targets.map(t=>{const f=feedScope(t);ok(f.market===s.market||f.market==='GLOBAL','DISCOVERY_FEED_MARKET');return {...f,contract:structuredClone(t.contract)};});ok(new Set(targets.map(t=>JSON.stringify(feedScope(t)))).size===targets.length,'DISCOVERY_DUPLICATE_FEED');const catalog={verified:true,market:c.market,venue:c.venue,universe:c.universe,revision:c.revision,validUntil:c.validUntil,rows};
 const key='candidate-discovery-v1:'+sha([sector,p,c.revision,rows,groups,targets.map(t=>[t.source,t.market,t.kind]).sort()]);
 return {sector,catalog,targets,groups,period:p,key};
}
const memberKey=a=>JSON.stringify([...a].sort());
function snapshot(x,s,news,n){
 const {sector,catalog,period}=x;const bySymbol=new Map(),byId=new Map();for(const r of catalog.rows){const a=bySymbol.get(r.symbol)??[];a.push(r);bySymbol.set(r.symbol,a);byId.set(r.listingId,r);}
 const ambiguous=[...bySymbol].filter(([,a])=>a.length!==1).map(([k])=>k).sort();const candidates=new Map();
 const add=(r,reason,detail)=>{if(!r||bySymbol.get(r.symbol)?.length!==1)return;const a=candidates.get(r.listingId)??{listingId:r.listingId,symbol:r.symbol,market:r.market,leaderGroups:[],issues:[],action:'review-only'};a[reason].push(detail);candidates.set(r.listingId,a);};
 const freshSector=s?.expectedDay===sector.expectedDay&&s.cutoff===sector.cutoff&&time(s.checkedAt)&&s.checkedAt<=n&&n-s.checkedAt<background.candidateDiscovery&&Array.isArray(s.membership)&&Array.isArray(s.stocks)&&Array.isArray(s.groups);
 let expiresAt=Math.min(catalog.validUntil,n+background.candidateDiscovery);const groupCoverage=[];
 if(freshSector){expiresAt=Math.min(expiresAt,s.checkedAt+background.candidateDiscovery);const stocks=new Map(s.stocks.map(v=>[v.symbol,v.metrics])),groups=new Map(s.groups.map(v=>[v.id,v])),members=new Map(s.membership.map(v=>[v.id,v.members]));
  const validWindow=w=>w&&Number.isFinite(w.change)&&Number.isFinite(w.relative)&&time(w.asof)&&w.asof<=sector.cutoff&&n-w.asof<=4*86400000&&new Date(w.asof).toISOString().slice(0,10)===sector.expectedDay;
  for(const g of x.groups){const rows=catalog.rows.filter(r=>r.groups.includes(g.id)),m=members.get(g.id),result=groups.get(g.id),win=result?.metrics?.windows?.[period];const verified=rows.length>0&&rows.every(r=>bySymbol.get(r.symbol).length===1)&&Array.isArray(m)&&memberKey(m)===memberKey(rows.map(r=>r.symbol))&&result?.status==='ready'&&validWindow(win)&&rows.every(r=>validWindow(stocks.get(r.symbol)?.windows?.[period]));
   groupCoverage.push({id:g.id,status:verified?'ready':'unavailable'});if(!verified)continue;
   const chosen=select({now:n,catalog:rows.map(r=>({...r,venue:sector.venue,currency:sector.market==='KR'?'KRW':'USD',source:sector.source})),groups:[{verified:true,market:sector.market,dataScope:g.dataScope,benchmark:sector.market==='KR'?'^KS11':'SPY',themeReceivedAt:s.checkedAt,observedAt:win.asof,coveragePct:100,relativeStrength:win.relative,stocks:rows.map(r=>({market:r.market,symbol:r.symbol,stockReturn:stocks.get(r.symbol).windows[period].change,stockRelativeStrength:stocks.get(r.symbol).windows[period].relative}))}]});
   for(const c of chosen.candidates){const r=bySymbol.get(c.symbol)[0],w=stocks.get(c.symbol).windows[period];add(r,'leaderGroups',{id:g.id,period,change:w.change,relative:w.relative,groupRelative:win.relative,asof:w.asof});}
  }
 }else for(const g of x.groups)groupCoverage.push({id:g.id,status:'unavailable'});
 const freshNews=news?.market===sector.market&&time(news.expiresAt)&&news.expiresAt>n&&Array.isArray(news.items);if(freshNews){expiresAt=Math.min(expiresAt,news.expiresAt);for(const a of news.items){if(a.status!=='linked'||!token(a.id)||!time(a.updatedAt)||a.updatedAt>n||!Array.isArray(a.links))continue;for(const link of a.links){const r=byId.get(link.listingId);if(link.relation!=='structured-source-link'||!r||r.symbol!==link.symbol)continue;add(r,'issues',{id:a.id,updatedAt:a.updatedAt});}}}
 const items=[...candidates.values()].sort((a,b)=>a.listingId.localeCompare(b.listingId));return {market:sector.market,expectedDay:sector.expectedDay,cutoff:sector.cutoff,period,expiresAt,coverage:{catalog:catalog.rows.length,ambiguous,groups:groupCoverage,sector:freshSector?'ready':'unavailable',news:freshNews?'ready':'unavailable',newsSources:freshNews?(news.sources??[]).map(v=>({source:v.source,market:v.market,kind:v.kind,receivedAt:v.receivedAt,fresh:v.fresh===true})):[],partial:!freshSector||!freshNews||!x.groups.length||!Array.isArray(news?.sources)||news.sources.length!==x.targets.length||news.sources.some(v=>v.fresh!==true)||!!s?.partial||groupCoverage.some(g=>g.status!=='ready')||ambiguous.length>0},items};
}
function createCandidateDiscovery(storage,{sectorAnalysis,newsSectorLink,now=Date.now}={}){
 ok(typeof storage?.transaction==='function'&&typeof sectorAnalysis?.readSaved==='function'&&typeof newsSectorLink?.readSaved==='function'&&typeof now==='function','DISCOVERY_CONFIG');
 async function evidence(x){
  const input={sector:x.sector,catalog:x.catalog,targets:x.targets};
  if(x.targets.length&&typeof newsSectorLink.readSavedWithSector==='function'){
   const combined=await newsSectorLink.readSavedWithSector(input,sectorAnalysis);
   if(combined!==undefined)return combined;
  }
  const [s,news]=await Promise.all([sectorAnalysis.readSaved(x.sector),x.targets.length?newsSectorLink.readSaved(input):null]);return {s,news};
 }
 // Hash complete saved references including corrections, not merely group status.
 async function tick(input,{signal}={}){const n=now(),x=inputOf(input,n);if(signal?.aborted)return {status:'cancelled'};const e=await evidence(x);if(signal?.aborted)return {status:'cancelled'};const value=snapshot(x,e.s,e.news,n),ref=sha(e),digest=sha(value);ok(Buffer.byteLength(JSON.stringify(value))<=2000000,'DISCOVERY_SIZE');return storage.transaction(async tx=>{const at=now();if(signal?.aborted||at>=value.expiresAt)return {status:'cancelled-or-expired'};const old=await tx.get(x.key);if(old?.checkedAt>n)return {status:'older-hold'};if(old?.checkedAt===n&&(old.ref!==ref||old.digest!==digest))return {status:'conflict-hold'};const same=old?.ref===ref&&old.digest===digest;if(!same||old.checkedAt!==n)await tx.put(x.key,{checkedAt:n,ref,digest,value});if(signal?.aborted)throw Error('DISCOVERY_CANCELLED');return {status:same?'reuse':'prepared',...value};});}
 async function readSaved(input){const n=now(),x=inputOf(input,n);const v=await storage.transaction(tx=>tx.get(x.key));if(!v||!time(v.checkedAt)||v.checkedAt>n||v.digest!==sha(v.value)||v.value.expiresAt<=n)return null;const e=await evidence(x);if(v.ref!==sha(e)||now()>=v.value.expiresAt)return null;return {status:'saved-reference',...v.value};}
 return Object.freeze({tick,readSaved});
}
module.exports=Object.freeze({createCandidateDiscovery});
