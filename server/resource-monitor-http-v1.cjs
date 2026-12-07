'use strict';
const {project}=require('../js/resource-monitor-view-v1.js');
const {project:projectCollection}=require('./collection-evidence-view-v1.cjs');
// Host must supply an independent session verifier AND admin entitlement.
// No provider transport, refresh, storage writes, account access or fallback.
function createResourceHttp({endpoint,origin,monitor,authenticate,authorize,readCollectionEvidence}={}){
 const ep=new URL(endpoint),org=new URL(origin);
 if(ep.protocol!=='https:'||ep.username||ep.password||ep.search||ep.hash||ep.pathname!=='/api/resource-monitor-v1'||org.protocol!=='https:'||org.origin!==origin||![monitor?.view,authenticate,authorize].every(f=>typeof f==='function'))throw Error('RESOURCE_HTTP_CONFIG');
 if(readCollectionEvidence!==undefined&&typeof readCollectionEvidence!=='function')throw Error('RESOURCE_HTTP_CONFIG');
 const headers={'Access-Control-Allow-Origin':origin,'Vary':'Origin','Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','Content-Type':'application/json','X-Content-Type-Options':'nosniff'};
 const reply=(status,code,data)=>new Response(JSON.stringify(data===undefined?{success:false,code}:{success:true,data}),{status,headers});
 return async req=>{
  if(req.url!==ep.href||req.headers.get('Origin')!==origin)return reply(403,'ROUTE_DENIED');
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers:{...headers,'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type'}});
  if(req.method!=='POST')return reply(405,'METHOD_DENIED');
  if(!/^application\/json(?:;|$)/i.test(req.headers.get('Content-Type')||''))return reply(400,'JSON_REQUIRED');
  let token;try{const len=req.headers.get('Content-Length');if(len!==null&&(!/^\d+$/.test(len)||Number(len)>4096))throw Error();const rd=req.body.getReader();let size=0,parts=[];try{while(true){const {done,value}=await rd.read();if(done)break;size+=value.byteLength;if(size>4096){void rd.cancel().catch(()=>{});throw Error();}parts.push(Buffer.from(value));}}finally{rd.releaseLock();}const p=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(parts)));if(!p||Object.keys(p).length!==2||p.action!=='resourceMonitorV1'||typeof p.token!=='string'||!p.token||p.token.length>2048||/[\u0000-\u0020\u007f]/.test(p.token))throw Error();token=p.token;}catch{return reply(400,'REQUEST_INVALID');}
  if(req.signal.aborted)return reply(400,'REQUEST_CANCELLED');
  let subject;try{subject=await authenticate(token,{signal:req.signal});if(typeof subject!=='string'||!subject||subject.length>256)throw Error();}catch{return reply(401,'AUTH_REQUIRED');}
  try{if(req.signal.aborted)return reply(400,'REQUEST_CANCELLED');if(await authorize(subject,{signal:req.signal})!==true)return reply(403,'SCOPE_DENIED');}catch{return reply(403,'SCOPE_DENIED');}
  if(req.signal.aborted)return reply(400,'REQUEST_CANCELLED');
  let evidence=null;
  if(readCollectionEvidence){
   try{
    // Host callback returns only an existing trusted snapshot. No collection
    // recipe, request parameters, token, refresh or analysis invocation here.
    const snapshot=await readCollectionEvidence({signal:req.signal});
    if(snapshot)evidence=projectCollection(snapshot);
   }catch{/* isolated from resource status; absent evidence stays unknown */}
   if(req.signal.aborted)return reply(400,'REQUEST_CANCELLED');
   try{if(await authenticate(token,{signal:req.signal})!==subject)return reply(401,'AUTH_REQUIRED');
    if(await authorize(subject,{signal:req.signal})!==true)return reply(403,'SCOPE_DENIED');
   }catch{return reply(403,'SCOPE_DENIED');}
  }
  if(req.signal.aborted)return reply(400,'REQUEST_CANCELLED');
  try{return reply(200,null,{...project(monitor.view()),collectionEvidence:evidence});}catch{return reply(503,'RESOURCE_UNAVAILABLE');}
 };
}
module.exports=Object.freeze({createResourceHttp});
