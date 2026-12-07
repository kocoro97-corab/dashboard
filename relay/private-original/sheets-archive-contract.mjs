// Local candidate only: no credentials, network access, sheet writes or deployment.
// A reader can reuse the existing private briefing response contract after host authorization.
const MAX_BYTES = 280000, MAX_PARTS = 12, PART_LIMIT = 24000;
export const HEADER = Object.freeze(['date','status','saved_at','utf8_bytes','sha256','part_count',...Array.from({length:MAX_PARTS},(_,i)=>`part_${i+1}`)]);
const utf8 = new TextEncoder();
const fail = code => { throw new Error(code); };
const dayOK = d => typeof d==='string' && /^20[2-9]\d-\d{2}-\d{2}$/.test(d) && Number.isFinite(Date.parse(d+'T00:00:00Z')) && new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d;
const kstDay = n => new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date(n));
const exactUtf8 = s => {
  if(typeof s!=='string')fail('TEXT_INVALID');
  const b=utf8.encode(s);
  if(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(b)!==s)fail('TEXT_INVALID');
  return b;
};
const digest = async b => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),v=>v.toString(16).padStart(2,'0')).join('');
// Accept explicit UTC ISO timestamps from JS, Python and native Sheets writers.
// Preserve the stored string; only the response's numeric clock uses milliseconds.
export function parseArchiveTimestamp(value){
 if(typeof value!=='string')return NaN;
 const m=/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,9}))?(?:Z|\+00:00)$/.exec(value);
 if(!m||m[0]!==value)return NaN;
 const canonical=m[1]+'.'+(m[2]||'').slice(0,3).padEnd(3,'0')+'Z',at=Date.parse(canonical);
 return Number.isFinite(at)&&new Date(at).toISOString()===canonical?at:NaN;
}
export async function encodeRow(date,text,savedAt,now=Date.now()){
  if(!dayOK(date)||!Number.isSafeInteger(savedAt)||savedAt<0||savedAt>now||kstDay(savedAt)!==date)fail('DATE_INVALID');
  const bytes=exactUtf8(text);if(!bytes.length||bytes.length>MAX_BYTES)fail('SIZE_INVALID');
  const parts=[];let chunk='';
  for(const c of text){if(chunk.length+c.length>PART_LIMIT){parts.push(chunk);chunk='';}chunk+=c;}
  if(chunk)parts.push(chunk);if(parts.length>MAX_PARTS)fail('PART_LIMIT');
  return [date,'PENDING',new Date(savedAt).toISOString(),String(bytes.length),await digest(bytes),String(parts.length),...parts,...Array(MAX_PARTS-parts.length).fill('')];
}
async function decodeRow(row,now,expectedStatus){
  if(!Array.isArray(row)||row.length<7||row.length>HEADER.length||row.some(v=>typeof v!=='string'))fail('ROW_INVALID');
  const [date,status,ts,size,hash,count,...parts]=row;
  const savedAt=parseArchiveTimestamp(ts);
  if(!dayOK(date)||!Number.isFinite(savedAt)||savedAt<0||savedAt>now||kstDay(savedAt)!==date)fail('DATE_INVALID');
  if(status!==expectedStatus)fail('STATUS_INVALID');
  if(!/^[1-9]\d*$/.test(size)||Number(size)>MAX_BYTES||!/^\d+$/.test(count)||Number(count)<1||Number(count)>MAX_PARTS||String(Number(count))!==count||!/^[a-f0-9]{64}$/.test(hash))fail('MANIFEST_INVALID');
  const n=Number(count);if(parts.length<n||parts.slice(0,n).some(p=>!p.length||p.length>PART_LIMIT)||parts.slice(n).some(Boolean))fail('PART_INVALID');
  for(const p of parts.slice(0,n))exactUtf8(p);
  const content=parts.slice(0,n).join(''),bytes=exactUtf8(content);
  if(bytes.length!==Number(size)||await digest(bytes)!==hash)fail('INTEGRITY_INVALID');
  return {date,content,contentSha256:hash,origin:'scheduled-task-archive-unverified',format:'verbatim-text',savedAt};
}
// Verify the actual PENDING readback against the exact pre-write row, then return
// the proposed VERIFIED row. Host must update status only after this check and
// re-read VERIFIED; never publish or overwrite a conflicting existing row.
export async function finalizeReadback(expected,persisted,now=Date.now()){
  await decodeRow(expected,now,'PENDING');
  await decodeRow(persisted,now,'PENDING');
  const pad=r=>[...r,...Array(HEADER.length-r.length).fill('')];
  if(JSON.stringify(pad(expected))!==JSON.stringify(pad(persisted)))fail('READBACK_MISMATCH');
  const row=pad(persisted);row[1]='VERIFIED';return row;
}
export async function verifyRow(row,now=Date.now()){
  return decodeRow(row,now,'VERIFIED');
}
// Merge metadata only from pinned, authenticated sources. A conflict never silently selects one.
export function mergeDates(txtDates,sheetDates){
  const all=[...txtDates,...sheetDates];if(all.some(d=>!dayOK(d)))fail('DATE_INVALID');
  if(new Set(all).size!==all.length)fail('DUPLICATE_DATE');
  return all.sort().reverse().slice(0,90);
}
