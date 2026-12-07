// Local candidate. Only invoke inside the existing authenticated private reader route.
import {HEADER, verifyRow, parseArchiveTimestamp} from './sheets-archive-contract.mjs';
const ID=/^[A-Za-z0-9_-]{20,128}$/;
const dayOK=d=>typeof d==='string'&&/^20[2-9]\d-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d+'T00:00:00Z'))&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d;
const stages=new Set(['TOKEN','KEY_IMPORT','TOKEN_SIGN','TOKEN_REQUEST','TOKEN_RESPONSE','LIST','MEDIA','SHEET_DRIVE_METADATA','SHEETS_INDEX','SHEETS_BODY']);
const diagnostic=d=>d&&stages.has(d.stage)&&(d.http===null||Number.isInteger(d.http)&&d.http>=100&&d.http<=599)?{stage:d.stage,http:d.http}:null;
const fail=(code,d)=>({success:false,layer:'gas',code:'PRIVATE_BRIEFING_'+code,...(diagnostic(d)?{archiveDiagnostic:diagnostic(d)}:{})});
const requireOK=(b,code='READ_FAILED')=>{if(!b)throw new Error(code)};
const fields='spreadsheetId,sheets(properties(sheetId,title,gridProperties(rowCount,columnCount)),data(startRow,startColumn,rowData(values(userEnteredValue))))';
async function boundedJSON(response,max){
 requireOK(response.ok,'ARCHIVE_UNAVAILABLE');
 const reader=response.body?.getReader();requireOK(reader);
 const chunks=[];let n=0;
 try{while(true){const {value,done}=await reader.read();if(done)break;n+=value.byteLength;requireOK(n<=max,'TOO_LARGE');chunks.push(value)}}catch(e){await reader.cancel().catch(()=>{});throw e}
 const bytes=new Uint8Array(n);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length}
 return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
}
function strings(row,width){
 const cells=row?.values??[];requireOK(Array.isArray(cells)&&cells.length<=width);
 const vals=cells.map(c=>{const v=c?.userEnteredValue;if(v===undefined)return '';requireOK(v&&Object.keys(v).length===1&&typeof v.stringValue==='string');return v.stringValue});
 return [...vals,...Array(width-vals.length).fill('')];
}
function metadataOK(s,tab,sheetId){return s?.properties?.sheetId===sheetId&&s.properties.title===tab&&s.properties.gridProperties?.rowCount===91&&s.properties.gridProperties?.columnCount===18}
function block(s,start){const matches=s.data?.filter(d=>(d.startRow??0)===start&&(d.startColumn??0)===0)??[];requireOK(matches.length===1);return matches[0].rowData??[]}
function manifest(row,today,now){
 const [date,status,ts,size,hash,count]=row;const at=parseArchiveTimestamp(ts);
 requireOK(dayOK(date)&&date<=today&&Number.isFinite(at)&&at>=0&&at<=now&&new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date(at))===date);
 requireOK(['PENDING','VERIFIED'].includes(status)&&/^[1-9]\d*$/.test(size)&&Number(size)<=280000&&/^[a-f0-9]{64}$/.test(hash)&&/^(?:[1-9]|1[0-2])$/.test(count));
}
// Fixed 91x18 grid includes header + up to 90 rows. Never read unbounded columns.
// Production pin is separate from the experimental sheet. ACL is checked by authorized owner before activation;
// read-only service account may not have complete permissions metadata. No privilege escalation here.
export function createSheetsArchiveReader({folderId,spreadsheetId,sheetId,tab='Archive',getToken,fetcher=fetch,now=Date.now}={}){
 requireOK(ID.test(folderId??'')&&ID.test(spreadsheetId??'')&&Number.isSafeInteger(sheetId)&&sheetId>=0&&/^[A-Za-z0-9_]{1,40}$/.test(tab)&&typeof getToken==='function','NOT_CONFIGURED');
 const snapshot=async()=>{
  let stage='TOKEN_REQUEST',http=null;
  const at=now(),today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date(at));
  try{
   const token=await getToken();requireOK(typeof token==='string'&&token.length>0&&!/[\r\n]/.test(token),'ARCHIVE_UNAVAILABLE');
   const get=async(url,max,nextStage)=>{stage=nextStage;http=null;const response=await fetcher(url,{method:'GET',redirect:'manual',headers:{Authorization:'Bearer '+token,Accept:'application/json'},signal:AbortSignal.timeout(12000)});http=response.status;return boundedJSON(response,max)};
   const du=new URL('https://www.googleapis.com/drive/v3/files/'+spreadsheetId);du.searchParams.set('fields','id,mimeType,parents,trashed');
   const dm=await get(du,8192,'SHEET_DRIVE_METADATA');requireOK(dm.id===spreadsheetId&&dm.mimeType==='application/vnd.google-apps.spreadsheet'&&dm.trashed===false&&dm.parents?.length===1&&dm.parents[0]===folderId,'ARCHIVE_UNAVAILABLE');
   const grid=async(ranges,max)=>{const url=new URL('https://sheets.googleapis.com/v4/spreadsheets/'+spreadsheetId);url.searchParams.set('fields',fields);for(const range of ranges)url.searchParams.append('ranges',tab+'!'+range);const out=await get(url,max,ranges.length===2?'SHEETS_INDEX':'SHEETS_BODY');requireOK(out.spreadsheetId===spreadsheetId&&out.sheets?.length===1&&metadataOK(out.sheets[0],tab,sheetId));return out.sheets[0]};
   const sheet=await grid(['A1:R1','A2:F91'],262144);
   const header=block(sheet,0);requireOK(header.length===1&&JSON.stringify(strings(header[0],18))===JSON.stringify(HEADER));
   const rows=block(sheet,1);requireOK(rows.length<=90);
   const index=new Map();for(let i=0;i<rows.length;i++){const row=strings(rows[i],6);if(!row.some(Boolean))continue;manifest(row,today,at);requireOK(!index.has(row[0]),'DUPLICATE_DATE');index.set(row[0],{row,number:i+2})}
   const allDates=[...index.keys()].sort().reverse(),dates=allDates.filter(d=>index.get(d).row[1]==='VERIFIED'),latestDate=dates[0]??null;
   const payload={success:true,schemaVersion:1,private:true,cacheable:false,dates,latestDate};
   // reserved dates internal only; do not return to browser via merged reader.
   // Snapshot is private to this one authorized request. Never persist or share it.
   const list=Object.freeze({...payload,dates:Object.freeze([...dates]),reservedDates:Object.freeze([...allDates])});
   let consumed=false;
   async function readSelected(chosen){
    if(consumed)return fail('READ_FAILED');consumed=true;
    try{
     const entry=index.get(chosen);if(!entry||entry.row[1]!=='VERIFIED')return fail('NOT_FOUND');
     const body=await grid([`A${entry.number}:R${entry.number}`],2000000),data=block(body,entry.number-1);requireOK(data.length===1);
     const row=strings(data[0],18);requireOK(JSON.stringify(row.slice(0,6))===JSON.stringify(entry.row));
     return {...payload,archiveStorage:'google-sheets',report:await verifyRow(row,at)};
    }catch(e){return fail(['ARCHIVE_UNAVAILABLE','DUPLICATE_DATE','TOO_LARGE'].includes(e.message)?e.message:'READ_FAILED',{stage,http})}
   }
   return {list,readSelected};
  }catch(e){return {list:fail(['ARCHIVE_UNAVAILABLE','DUPLICATE_DATE','TOO_LARGE'].includes(e.message)?e.message:'READ_FAILED',{stage,http})}}
 };
 const read=async({mode='latest',date}={})=>{
  if(!['list','latest','date'].includes(mode)||(mode==='date'?!dayOK(date):date!==undefined))return fail('BAD_REQUEST');
  const s=await snapshot();if(!s.list.success||mode==='list')return s.list;
  return s.readSelected(mode==='date'?date:s.list.latestDate);
 };
 // Internal capability, not part of the HTTP response or public request schema.
 return Object.freeze(Object.assign(read,{snapshot}));
}
// Existing legacy reader returns at most 90 dates, not a complete index if capped.
// Hold at that boundary until the legacy index is extended; never silently miss a conflict.
export function createCombinedArchiveReader({legacy,sheets}={}){
 requireOK(typeof legacy==='function'&&typeof sheets==='function','NOT_CONFIGURED');
 return async({mode='latest',date}={})=>{
  if(!['list','latest','date'].includes(mode)||(mode==='date'?!dayOK(date):date!==undefined))return fail('BAD_REQUEST');
  try{
   const [t,s]=await Promise.all([typeof legacy.snapshot==='function'?legacy.snapshot():Promise.resolve(legacy({mode:'list'})).then(list=>({list})),typeof sheets.snapshot==='function'?sheets.snapshot():Promise.resolve(sheets({mode:'list'})).then(list=>({list}))]);const a=t.list,b=s.list;
   if(!a?.success)return fail('ARCHIVE_UNAVAILABLE',a?.archiveDiagnostic);if(!b?.success)return fail(b?.code==='PRIVATE_BRIEFING_DUPLICATE_DATE'?'DUPLICATE_DATE':'ARCHIVE_UNAVAILABLE',b?.archiveDiagnostic);
   requireOK(Array.isArray(a.dates)&&Array.isArray(b.dates)&&Array.isArray(b.reservedDates));
   requireOK(a.dates.length<90,'ARCHIVE_LIMIT');
   const all=[...a.dates,...b.reservedDates];requireOK(all.every(dayOK)&&new Set(all).size===all.length,'DUPLICATE_DATE');
   requireOK(b.dates.every(d=>b.reservedDates.includes(d))&&new Set(b.dates).size===b.dates.length);
   // Keep legacy files selectable, but never present them as persisted VERIFIED rows.
   const latestVerifiedDate=[...b.dates].sort().at(-1)??null;
   const dates=[...a.dates,...b.dates].sort().reverse().slice(0,90);
   if(latestVerifiedDate&&!dates.includes(latestVerifiedDate))dates.splice(89,1,latestVerifiedDate);
   const latestDate=dates[0]??null,payload={success:true,schemaVersion:1,dates,latestDate,latestVerifiedDate,private:true,cacheable:false};
   if(mode==='list')return payload;
   const selected=mode==='date'?date:latestVerifiedDate;if(mode==='latest'&&!selected)return payload;if(!dates.includes(selected))return fail('NOT_FOUND');
   const r=await (a.dates.includes(selected)?typeof t.readSelected==='function'?t.readSelected(selected):legacy({mode:'date',date:selected}):typeof s.readSelected==='function'?s.readSelected(selected):sheets({mode:'date',date:selected}));if(!r?.success)return fail('ARCHIVE_UNAVAILABLE',r?.archiveDiagnostic);requireOK(r?.success&&r.report?.date===selected&&typeof r.report.content==='string'&&r.report.content.length>0&&/^[a-f0-9]{64}$/.test(r.report.contentSha256));
   return {...payload,archiveStorage:r.archiveStorage==='google-sheets'?'google-sheets':'private-txt',report:r.report};
  }catch(e){return fail(['ARCHIVE_LIMIT','DUPLICATE_DATE'].includes(e.message)?e.message:'READ_FAILED')}
 };
}
