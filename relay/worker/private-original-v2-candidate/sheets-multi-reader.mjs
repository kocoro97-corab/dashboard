// Development review only. Existing owner gate must supply authorize, and the
// existing read-only service-account token mint must supply getToken.
const ID=/^[A-Za-z0-9_-]{20,128}$/;
const UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const SHA=/^[a-f0-9]{64}$/;
const regular=['date','status','saved_at','utf8_bytes','sha256','part_count',...Array.from({length:12},(_,i)=>`part_${i+1}`)];
const extra=['run_id','date','kind','generated_at',...regular.slice(1)];
const error=code=>Object.assign(Error(code),{code});
const need=(v,code='INVALID_ARCHIVE')=>{if(!v)throw error(code)};
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const day=s=>typeof s==='string'&&/^20[2-9]\d-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
const utc=s=>typeof s==='string'&&/^20\d{2}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,6})?Z$/.test(s)&&day(s.slice(0,10))&&Number.isFinite(Date.parse(s));
const kst=t=>new Date(t+32400000).toISOString().slice(0,10);
const specs=[{tab:'Archive',sheetId:0,rows:91,width:18,meta:6,end:'R',metaEnd:'F',header:regular,extra:false},{tab:'ArchiveExtra',rows:181,width:21,meta:9,end:'U',metaEnd:'I',header:extra,extra:true}];
const fields='spreadsheetId,sheets(properties(sheetId,title,gridProperties(rowCount,columnCount)),data(startRow,startColumn,rowData(values(userEnteredValue))))';
function stringRow(r,width){const cells=r?.values??[];need(Array.isArray(cells)&&cells.length<=width);const vals=cells.map(c=>{const v=c?.userEnteredValue;if(v===undefined)return '';need(v&&Object.keys(v).length===1&&typeof v.stringValue==='string');return v.stringValue});return vals.concat(Array(width-vals.length).fill(''));}
function meta(row,s,at){const [id,date,kind,generatedAt,status,savedAt,bytes,sha256,count]=s.extra?row:[`regular:${row[0]}`,row[0],'regular',null,...row.slice(1)];need(day(date)&&date<=kst(at)&&['VERIFIED','PENDING'].includes(status)&&utc(savedAt)&&Date.parse(savedAt)<=at&&kst(Date.parse(savedAt))===date&&/^[1-9]\d{0,5}$/.test(bytes)&&Number(bytes)<=280000&&SHA.test(sha256)&&/^(?:[1-9]|1[0-2])$/.test(count));if(s.extra)need(UUID.test(id)&&['intraday','pre_us'].includes(kind)&&utc(generatedAt)&&kst(Date.parse(generatedAt))===date&&Date.parse(generatedAt)<=Date.parse(savedAt));return {id,date,kind,generatedAt,status,savedAt,utf8Bytes:Number(bytes),sha256,partCount:Number(count)};}
function block(s,start){const data=s.data?.filter(d=>(d.startRow??0)===start&&(d.startColumn??0)===0)??[];need(data.length===1);return data[0].rowData??[];}
function sheet(out,s,id){need(out.spreadsheetId===id&&out.sheets?.length===1);const v=out.sheets[0],p=v.properties;need(p?.sheetId===s.sheetId&&p.title===s.tab&&p.gridProperties?.rowCount===s.rows&&p.gridProperties?.columnCount===s.width);return v;}
async function json(response,limit){need(response.ok,'ARCHIVE_UNAVAILABLE');const reader=response.body?.getReader();need(reader);let n=0;const chunks=[];try{while(true){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;need(n<=limit,'TOO_LARGE');chunks.push(value)}}catch(e){await reader.cancel().catch(()=>{});throw e}const bytes=new Uint8Array(n);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length}return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}
function unicode(s){for(let i=0;i<s.length;i++){const c=s.charCodeAt(i);if(c>=0xd800&&c<=0xdbff){const n=s.charCodeAt(++i);if(!(n>=0xdc00&&n<=0xdfff))return false;}else if(c>=0xdc00&&c<=0xdfff)return false;}return true;}
async function verifyBody(row,s,m){const parts=row.slice(s.meta);need(parts.length===12&&parts.slice(0,m.partCount).every(p=>p.length>0&&p.length<=24000&&unicode(p))&&parts.slice(m.partCount).every(p=>p===''),'INTEGRITY_FAILED');const content=parts.slice(0,m.partCount).join('');const bytes=new TextEncoder().encode(content);need(bytes.length===m.utf8Bytes,'INTEGRITY_FAILED');const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');need(digest===m.sha256,'INTEGRITY_FAILED');return {...m,content,format:'verbatim-text',origin:'scheduled-task-archive-unverified'};}
export function createMultiSheetsReader({folderId,spreadsheetId,extraSheetId,authorize,getToken,fetcher=fetch,now=Date.now,deadlineMs=25000}={}){
 need(ID.test(folderId??'')&&ID.test(spreadsheetId??'')&&folderId!==spreadsheetId&&Number.isSafeInteger(extraSheetId)&&extraSheetId>0&&[authorize,getToken,fetcher,now].every(f=>typeof f==='function')&&Number.isSafeInteger(deadlineMs)&&deadlineMs>0&&deadlineMs<=25000,'NOT_CONFIGURED');
 const configured=specs.map(s=>s.extra?{...s,sheetId:extraSheetId}:s);
 return async input=>{
  const c=new AbortController();const timer=setTimeout(()=>c.abort(),deadlineMs);const check=()=>need(!c.signal.aborted,'TIMEOUT');
  const abortable=op=>{check();return new Promise((resolve,reject)=>{const abort=()=>reject(error('TIMEOUT'));c.signal.addEventListener('abort',abort,{once:true});Promise.resolve().then(()=>{check();return op()}).then(resolve,reject).finally(()=>c.signal.removeEventListener('abort',abort));});};
  try{
   need(input&&input.schemaVersion===2&&['list','latest','id'].includes(input.mode)&&Object.keys(input).every(k=>['schemaVersion','mode','id'].includes(k))&&(input.mode==='id'?typeof input.id==='string'&&(UUID.test(input.id)||input.id.startsWith('regular:')&&day(input.id.slice(8))):input.id===undefined),'BAD_REQUEST');
   const scope=await abortable(authorize);need(typeof scope==='string'&&scope.length>0,'AUTH_REQUIRED');
   const reauthorize=async()=>{need(await abortable(authorize)===scope,'SESSION_CHANGED');check();};
   const at=now();need(Number.isFinite(at),'INVALID_CLOCK');const token=await abortable(getToken);need(typeof token==='string'&&token.length>0&&!/[\r\n]/.test(token),'ARCHIVE_UNAVAILABLE');
   const get=async(url,max)=>abortable(async()=>{const response=await fetcher(url,{method:'GET',redirect:'manual',headers:{Authorization:'Bearer '+token,Accept:'application/json'},signal:c.signal});return json(response,max)});
   const du=new URL('https://www.googleapis.com/drive/v3/files/'+spreadsheetId);du.searchParams.set('fields','id,mimeType,parents,trashed');const dm=await get(du,8192);need(dm.id===spreadsheetId&&dm.mimeType==='application/vnd.google-apps.spreadsheet'&&dm.trashed===false&&dm.parents?.length===1&&dm.parents[0]===folderId,'ARCHIVE_UNAVAILABLE');
   const grid=async(s,ranges,max)=>{const url=new URL('https://sheets.googleapis.com/v4/spreadsheets/'+spreadsheetId);url.searchParams.set('fields',fields);for(const r of ranges)url.searchParams.append('ranges',s.tab+'!'+r);return sheet(await get(url,max),s,spreadsheetId);};
   const index=async()=>{const maps=await Promise.all(configured.map(async s=>{const v=await grid(s,[`A1:${s.end}1`,`A2:${s.metaEnd}${s.rows}`],524288);const h=block(v,0);need(h.length===1&&equal(stringRow(h[0],s.width),s.header));const rows=block(v,1);need(rows.length<s.rows);return rows.flatMap((r,i)=>{const cells=stringRow(r,s.meta);return cells.some(Boolean)?[{m:meta(cells,s,at),s,row:i+2,cells}]:[];});}));const all=maps.flat();need(new Set(all.map(x=>x.m.id)).size===all.length,'DUPLICATE_ID');return all;};
   const entries=await index();await reauthorize();const sorted=entries.filter(x=>x.m.status==='VERIFIED').sort((a,b)=>b.m.date.localeCompare(a.m.date)||Date.parse(b.m.generatedAt||b.m.date+'T07:00:00+09:00')-Date.parse(a.m.generatedAt||a.m.date+'T07:00:00+09:00')||a.m.id.localeCompare(b.m.id)).slice(0,90);
   const records=sorted.map(x=>x.m),latestId=records[0]?.id??null,result={success:true,schemaVersion:2,private:true,cacheable:false,records,latestId,report:null};if(input.mode==='list')return result;
   const selected=input.mode==='latest'?sorted[0]:sorted.find(x=>x.m.id===input.id);if(!selected){need(input.mode!=='id','NOT_FOUND');return result;}
   const {s,row,m,cells}=selected;const v=await grid(s,[`A${row}:${s.end}${row}`],2000000);const b=block(v,row-1);need(b.length===1);const data=stringRow(b[0],s.width);need(equal(data.slice(0,s.meta),cells),'ARCHIVE_CHANGED');const report=await abortable(()=>verifyBody(data,s,m));
   const current=await index();need(equal(entries.map(x=>[x.s.tab,x.row,x.cells]),current.map(x=>[x.s.tab,x.row,x.cells])),'ARCHIVE_CHANGED');await reauthorize();return {...result,report};
  }catch(e){const safe=new Set(['BAD_REQUEST','AUTH_REQUIRED','SESSION_CHANGED','NOT_FOUND','TIMEOUT','ARCHIVE_UNAVAILABLE','DUPLICATE_ID','TOO_LARGE','INTEGRITY_FAILED','ARCHIVE_CHANGED']);return {success:false,layer:'gas',code:'PRIVATE_BRIEFING_'+(safe.has(e?.code)?e.code:'READ_FAILED')};}
  finally{clearTimeout(timer);c.abort();}
 };
}
