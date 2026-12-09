'use strict';
// Review-only adapter for the existing authenticated private briefing route.
// No endpoint, token, network or write capability is built in.
const c=require('./briefing-multi-contract.cjs');
const MAX_REGULAR=90,MAX_EXTRA=180,MAX_LIST=90;
const err=code=>Object.assign(new Error(code),{code});
const day=s=>typeof s==='string'&&/^20\d{2}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
const utc=s=>typeof s==='string'&&/^20\d{2}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,6})?Z$/.test(s)&&day(s.slice(0,10))&&Number.isFinite(Date.parse(s));
const kst=s=>new Date(Date.parse(s)+32400000).toISOString().slice(0,10);
const rid=s=>typeof s==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(s);
const validId=s=>rid(s)||typeof s==='string'&&s.startsWith('regular:')&&day(s.slice(8));
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function validateMeta(row,extra,now){
 const width=extra?9:6;
 if(!Array.isArray(row)||row.length!==width||row.some(x=>typeof x!=='string'))throw err('INVALID_METADATA');
 const [id,date,kind,generatedAt,status,savedAt,bytes,sha256,parts]=extra?row:[`regular:${row[0]}`,row[0],'regular',null,...row.slice(1)];
 if(!validId(id)||!day(date)||!['PENDING','VERIFIED'].includes(status)||!utc(savedAt)||kst(savedAt)!==date||Date.parse(savedAt)>now+300000||!/^([1-9]\d{0,5})$/.test(bytes)||Number(bytes)>280000||!/^[a-f0-9]{64}$/.test(sha256)||!/^([1-9]|1[0-2])$/.test(parts)||extra&&(!rid(id)||!['intraday','pre_us'].includes(kind)||!utc(generatedAt)||kst(generatedAt)!==date||Date.parse(generatedAt)>Date.parse(savedAt)))throw err('INVALID_METADATA');
 return {id,date,kind,generatedAt,status,savedAt,utf8Bytes:Number(bytes),sha256,partCount:Number(parts)};
}
function parseIndex(doc,now){
 if(!doc||!same(doc.regularHeader,c.REGULAR_HEADER)||!same(doc.extraHeader,c.EXTRA_HEADER)||!Array.isArray(doc.regular)||!Array.isArray(doc.extra)||doc.regular.length>MAX_REGULAR||doc.extra.length>MAX_EXTRA)throw err('INVALID_ARCHIVE_LAYOUT');
 const all=[...doc.regular.map(r=>validateMeta(r,false,now)),...doc.extra.map(r=>validateMeta(r,true,now))];
 if(new Set(all.map(r=>r.id)).size!==all.length)throw err('DUPLICATE_ID');
 return all.filter(r=>r.status==='VERIFIED').sort((a,b)=>b.date.localeCompare(a.date)||Date.parse(b.generatedAt||b.date+'T07:00:00+09:00')-Date.parse(a.generatedAt||a.date+'T07:00:00+09:00')||a.id.localeCompare(b.id)).slice(0,MAX_LIST);
}
function createReader({authorize,readMetadata,readSelected,now=Date.now}={}){
 if([authorize,readMetadata,readSelected,now].some(f=>typeof f!=='function'))throw err('PORTS_REQUIRED');
 // authorize must independently verify owner session AND private archive ACL;
 // stable opaque scope must change when access/session/authorization changes.
 return async function read(input){
  if(!input||input.schemaVersion!==2||!['latest','id','list'].includes(input.mode)||Object.keys(input).some(k=>!['schemaVersion','mode','id'].includes(k))||(input.mode==='id'?!validId(input.id):input.id!==undefined))throw err('INVALID_REQUEST');
  const scope=await authorize();if(typeof scope!=='string'||!scope.length)throw err('AUTH_REQUIRED');
  const check=async()=>{if(await authorize()!==scope)throw err('SESSION_CHANGED')};
  const at=now();if(!Number.isFinite(at))throw err('INVALID_CLOCK');
  const records=parseIndex(await readMetadata(),at);await check();
  const result={success:true,schemaVersion:2,private:true,cacheable:false,records,latestId:records[0]?.id??null,report:null};
  if(input.mode==='list')return result;
  const selected=input.mode==='latest'?records[0]:records.find(r=>r.id===input.id);
  if(!selected){if(input.mode==='id')throw err('NOT_FOUND');return result;}
  const extra=selected.kind!=='regular';
  const row=await readSelected({kind:extra?'extra':'regular',id:selected.id,date:selected.date});
  await check();
  const decoded=c.decode(row,extra?'extra':'regular');
  const meta=validateMeta(row.slice(0,extra?9:6),extra,at);
  if(!same(meta,selected)||decoded.status!=='VERIFIED'||decoded.id!==selected.id||decoded.sha256!==selected.sha256)throw err('ARCHIVE_CHANGED');
  // Detect a concurrent index correction or duplicate before releasing content.
  const current=parseIndex(await readMetadata(),at);await check();
  if(!same(current,records))throw err('ARCHIVE_CHANGED');
  result.report={...selected,content:decoded.content,format:'verbatim-text',origin:'scheduled-task-archive-unverified'};
  return result;
 }
}
module.exports={createReader,parseIndex,validateMeta};
