'use strict';
// Local trusted host adapter. Not a public endpoint, credential grant, task API,
// publisher or AI generator. Auth callbacks must be bound by an approved host.
const {createHash}=require('node:crypto');
const transfer=require('../js/news-briefing-transfer-v1.js');
const archive=require('../js/news-briefing-archive-v1.js');
const hash=x=>createHash('sha256').update(x).digest('hex');
const subjectOK=s=>typeof s==='string'&&s.length>0&&s.length<=256&&!/[\x00-\x1f\x7f]/.test(s);
const key=s=>'private-briefing-inbox-v1:'+hash(s);
function createPrivateBriefingInbox(storage,{authenticateDelivery,authenticateRead,now=Date.now}={}){
 if(typeof storage?.transaction!=='function'||![authenticateDelivery,authenticateRead,now].every(f=>typeof f==='function'))throw Error('BRIEFING_CONFIG');
 const valid=(r,n)=>{if(!r||r.origin!=='chatgpt-task'||typeof r.rawText!=='string'||!r.rawText.trim()||r.rawText.length>20000||r.generatedAt>n||archive.kstDate(r.generatedAt)!==r.date)throw Error('BRIEFING_RECORD');const checked=transfer.exportJSON([r],{now:n});if(!checked.ok)throw Error('BRIEFING_RECORD');const record=JSON.parse(checked.json).records[0];return {...record,rawText:r.rawText};};
 async function readRows(tx,s,n){const old=await tx.get(key(s));if(old===undefined)return [];if(!Array.isArray(old)||old.length>90)throw Error('BRIEFING_STORE');const dates=new Set();for(const row of old){if(!row||typeof row.digest!=='string'||row.digest!==hash(JSON.stringify(row.record))||dates.has(row.record?.date))throw Error('BRIEFING_STORE');valid(row.record,n);dates.add(row.record.date);}return old;}
 async function deliver(record,proof){const n=now(),input=structuredClone(record),r=valid(input,n);const digest=hash(JSON.stringify(r));const subject=await authenticateDelivery(proof,{record:structuredClone(input),digest});if(!subjectOK(subject))throw Error('BRIEFING_DELIVERY_DENIED');return storage.transaction(async tx=>{const at=now();valid(r,at);const rows=await readRows(tx,subject,at);const prior=rows.find(x=>x.record.date===r.date);if(prior)return {status:prior.digest===digest?'reuse':'conflict'};const next=[...rows,{digest,record:r}].sort((a,b)=>b.record.date.localeCompare(a.record.date)).slice(0,90);if(!next.some(x=>x.digest===digest))return {status:'history-hold'};await tx.put(key(subject),next);return {status:'stored'};});}
 async function read(proof){const subject=await authenticateRead(proof);if(!subjectOK(subject))throw Error('BRIEFING_READ_DENIED');return storage.transaction(async tx=>{const rows=await readRows(tx,subject,now());return {status:rows.length?'saved':'missing',records:structuredClone(rows.map(x=>x.record)),liveMarketVerified:false};});}
 return Object.freeze({deliver,read});
}
module.exports=Object.freeze({createPrivateBriefingInbox});
