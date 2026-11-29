'use strict';
// Saved public evidence only. Structured issuer/listing links are trusted adapter
// inputs, not facts inferred from text. Existing classifier is observation-only.
const {createHash}=require('node:crypto');
const {readCombined,scope:feedScope}=require('./public-news-collection-v1.cjs');
const {classify}=require('../js/work-personal-news.js');
const {background}=require('./collection-cadence-v1.cjs');
const sha=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const ok=(v,m)=>{if(!v)throw Error(m);};
const token=x=>typeof x==='string'&&/^[A-Za-z0-9._:^=-]{1,128}$/.test(x);
const time=x=>Number.isSafeInteger(x)&&x>0;
const {STRATEGY_NEWS_MS}=require('./news-retention-v1.cjs');
function inputOf(x,n){
 const s=x?.sector, c=x?.catalog;
 ok(s&&['KR','US'].includes(s.market)&&[s.source,s.basis,s.methodVersion,s.universe,s.venue].every(token)&&s.session==='regular','LINK_SCOPE');
 ok(c?.verified===true&&c.market===s.market&&c.universe===s.universe&&c.venue===s.venue&&token(c.revision)&&time(c.validUntil)&&c.validUntil>n&&Array.isArray(c.rows)&&c.rows.length<=500,'LINK_CATALOG');
 const ids=new Set(), rows=c.rows.map(r=>{ok(r?.market===s.market&&typeof r.listingId==='string'&&/^(?:KR|US):[A-Z0-9._-]{1,24}:[A-Z0-9.-]{1,24}$/.test(r.listingId)&&r.listingId.startsWith(s.market+':')&&!ids.has(r.listingId)&&typeof r.symbol==='string'&&r.listingId.split(':')[2]===r.symbol&&(s.market==='KR'?/^\d{6}$/:/^[A-Z][A-Z0-9.-]{0,14}$/).test(r.symbol)&&typeof r.name==='string'&&r.name.trim()&&r.name.length<=80&&Array.isArray(r.groups)&&r.groups.length<=100&&r.groups.every(token)&&new Set(r.groups).size===r.groups.length,'LINK_CATALOG_ROW');ids.add(r.listingId);return {market:r.market,listingId:r.listingId,symbol:r.symbol,name:r.name,groups:[...r.groups].sort()};}).sort((a,b)=>a.listingId.localeCompare(b.listingId));
 ok(Array.isArray(x.targets)&&x.targets.length>0&&x.targets.length<=20,'LINK_FEEDS');
 const targets=x.targets.map(t=>{const f=feedScope(t);ok(f.market===s.market||f.market==='GLOBAL','LINK_FEED_MARKET');return {...f,contract:structuredClone(t.contract)};}).sort((a,b)=>JSON.stringify(feedScope(a)).localeCompare(JSON.stringify(feedScope(b))));
 ok(new Set(targets.map(t=>JSON.stringify(feedScope(t)))).size===targets.length,'LINK_DUPLICATE_FEED');
 const sector=Object.fromEntries(['market','source','basis','methodVersion','universe','venue','session'].map(k=>[k,s[k]]));
 const key='news-sector-link-v1:'+sha([sector,c.revision,rows,targets.map(feedScope)]);
 return {sector,rows,targets,key,catalogUntil:c.validUntil};
}
const sectorRef=r=>r?{expectedDay:r.expectedDay,cutoff:r.cutoff,partial:r.partial,groupStatusDigest:sha((r.groups??[]).map(g=>[g.id,g.status]).sort((a,b)=>a[0].localeCompare(b[0])))}:null;
// Storage/display rights alone do not authorize analytical or strategy reuse.
const allowed=(t,n)=>t.contract?.strategyUseAllowed===true&&t.contract.readAllowed===true&&t.contract.automationAllowed===true&&t.contract.storageAllowed===true&&time(t.contract.validUntil)&&t.contract.validUntil>=n;
function createNewsSectorLink(storage,{sectorAnalysis,now=Date.now}={}){
 ok(typeof storage?.transaction==='function'&&typeof sectorAnalysis?.readSaved==='function'&&typeof now==='function','LINK_CONFIG');
 async function tick(input,{signal}={}){
  const n=now();ok(time(n),'LINK_CLOCK');const x=inputOf(input,n);if(signal?.aborted)return {status:'cancelled'};
  const active=x.targets.filter(t=>allowed(t,n));if(!active.length)return {status:'contract-hold'};
  // No HTTP and no recomputation of sector metrics. Read both saved references.
  const [feed,sector]=await Promise.all([readCombined(storage,active,{now:()=>n,foreground:false}),sectorAnalysis.readSaved(x.sector)]);if(signal?.aborted)return {status:'cancelled'};
  const groups=new Map((sector?.groups??[]).map(g=>[g.id,g])),byId=new Map(x.rows.map(r=>[r.listingId,r])),bySymbol=new Map();for(const r of x.rows){const a=bySymbol.get(r.symbol)??[];a.push(r);bySymbol.set(r.symbol,a);}
  const results=[];let expiresAt=Math.min(x.catalogUntil,...active.map(t=>t.contract.validUntil+1),n+background.newsDisclosure);
  for(const article of feed.items){
   const latest=Math.max(...article.variants.map(v=>v.updatedAt));
   const variants=article.variants.filter(v=>v.updatedAt===latest&&v.fresh&&time(v.publishedAt)&&v.publishedAt<=n&&n-v.publishedAt<STRATEGY_NEWS_MS);
   if(!variants.length)continue;
   for(const v of variants)expiresAt=Math.min(expiresAt,v.receivedAt+background.newsDisclosure,v.publishedAt+STRATEGY_NEWS_MS);
   // Explicit empty association list is meaningful (withdrawn link); absent list is unknown.
   const explicit=variants.filter(v=>Array.isArray(v.associations));const sets=new Set(article.variants.filter(v=>v.updatedAt===latest&&Array.isArray(v.associations)).map(v=>JSON.stringify(v.associations.map(a=>a.listingId).sort())));
   const conflict=sets.size>1;
   const verified=conflict?[]:(explicit[0]?.associations??[]).filter(a=>a.market===x.sector.market&&byId.has(a.listingId));
   const links=verified.map(a=>{const row=byId.get(a.listingId);return {listingId:row.listingId,symbol:row.symbol,relation:'structured-source-link',sources:explicit.map(v=>({source:v.source,canonicalUrl:v.canonicalUrl,updatedAt:v.updatedAt})),groups:row.groups.map(id=>({id,analysisStatus:groups.get(id)?.status??'unavailable'}))};});
   // Preserve existing text matcher, but never promote it to a verified issuer link.
   const hints=new Set(),themes=new Set();for(const v of variants){const r=classify({articles:[{t:v.title,l:v.canonicalUrl,s:v.source,d:new Date(v.publishedAt),provenance:'live'}],watchlist:x.rows});for(const a of r.news){for(const m of a.matches){const rows=bySymbol.get(m.key.split(':')[1]);if(rows?.length===1)hints.add(rows[0].listingId);}for(const th of a.themeIds)if(th.startsWith(x.sector.market+':'))themes.add(th);}}
   results.push({id:article.id,updatedAt:latest,status:conflict?'conflict':links.length?'linked':'observation-only',links,textHints:[...hints].sort(),themeHints:[...themes].sort(),variants:variants.map(v=>({source:v.source,kind:v.kind,title:v.title,canonicalUrl:v.canonicalUrl,publishedAt:v.publishedAt,updatedAt:v.updatedAt}))});
  }
  const snapshot={market:x.sector.market,sectorReference:sectorRef(sector),sources:feed.sources,items:results,expiresAt};
  ok(Buffer.byteLength(JSON.stringify(snapshot))<=2000000,'LINK_SIZE');
  return storage.transaction(async tx=>{if(signal?.aborted)return {status:'cancelled'};const at=now();if(at>=expiresAt||active.some(t=>!allowed(t,at)))return {status:'expired'};const old=await tx.get(x.key);if(old?.checkedAt>n)return {status:'older-hold'};const digest=sha(snapshot);if(old?.checkedAt===n&&old.digest!==digest)return {status:'conflict-hold'};if(old?.digest===digest){if(old.checkedAt!==n)await tx.put(x.key,{checkedAt:n,digest,snapshot});if(signal?.aborted)throw Error('LINK_CANCELLED');return {status:'reuse',...snapshot};}await tx.put(x.key,{checkedAt:n,digest,snapshot});if(signal?.aborted)throw Error('LINK_CANCELLED');return {status:'prepared',...snapshot};});
 }
 // Reuse a single sector reference within one combined verification only.
 // The shared reader must be the very same trusted dependency instance.
 async function readReference(x,n,readSector){if(x.targets.some(t=>!allowed(t,n)))return null;const v=await storage.transaction(tx=>tx.get(x.key));if(!v||!time(v.checkedAt)||v.checkedAt>n||v.digest!==sha(v.snapshot)||v.snapshot.expiresAt<=n)return null;const current=await readCombined(storage,x.targets,{now:()=>n,foreground:false});if(JSON.stringify(current.sources)!==JSON.stringify(v.snapshot.sources))return null;const ref=await readSector();if(JSON.stringify(sectorRef(ref))!==JSON.stringify(v.snapshot.sectorReference))return null;const at=now();if(at>=v.snapshot.expiresAt||at>=x.catalogUntil||x.targets.some(t=>!allowed(t,at)))return null;return {status:'saved-reference',...v.snapshot};}
 async function readSaved(input){const n=now(),x=inputOf(input,n);return readReference(x,n,()=>sectorAnalysis.readSaved(x.sector));}
 async function readSavedWithSector(input,reader){
  if(reader!==sectorAnalysis)return undefined;
  const stable=structuredClone(input),n=now(),x=inputOf(stable,n);
  // No process-global memo: never reuse this promise in another verification,
  // especially the independent post-analysis correction check.
  let shared;
  const read=()=>shared??=Promise.resolve().then(()=>sectorAnalysis.readSaved(stable.sector)).then(v=>structuredClone(v));
  // Read at the original final sector-check point, after validating news.
  const news=await readReference(x,n,read);
  const s=await read();
  return {s,news};
 }
 return Object.freeze({tick,readSaved,readSavedWithSector});
}
module.exports=Object.freeze({createNewsSectorLink});
