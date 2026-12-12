(function(root){
'use strict';
// Local review only: no network, writes, analysis publication, formulas or macros.
const MAX_BYTES=8*1024*1024,MAX_ROWS=10000,MAX_CELLS=300000;
const fail=code=>{throw Error(code);};
const fields=Object.freeze(['id','at','listingId','currency','side','quantity','priceMinor','grossMinor','feeMinor','taxMinor','correctionId']);
function csv(text,delimiter=','){
 if(typeof text!=='string'||text.length>MAX_BYTES||![',','\t'].includes(delimiter))fail('FILE_LIMIT');
 text=text.replace(/^\uFEFF/,'');const rows=[];let row=[],cell='',quoted=false,closed=false;
 for(let i=0;i<=text.length;i++){
  const c=i===text.length?'\n':text[i];
  if(quoted){if(c==='"'){if(text[i+1]==='"'){cell+='"';i++;}else{quoted=false;closed=true;}}else if(i===text.length)fail('CSV_QUOTE');else cell+=c;}
  else if(c==='"'){if(cell||closed)fail('CSV_QUOTE');quoted=true;}
  else if(c===delimiter||c==='\n'||c==='\r'){
   row.push(cell);cell='';closed=false;if(row.length>100)fail('COLUMN_LIMIT');
   if(c!==delimiter){if(c==='\r'&&text[i+1]==='\n')i++;if(row.some(x=>x!==''))rows.push(row);row=[];if(rows.length>MAX_ROWS+1)fail('ROW_LIMIT');}
  }else{if(closed)fail('CSV_QUOTE');cell+=c;}
  if(cell.length>2000)fail('CELL_LIMIT');
 }
 return grid(rows);
}
function grid(rows){
 if(!rows.length||rows.length>MAX_ROWS+1)fail('EMPTY_OR_ROW_LIMIT');
 const headers=Array.from(rows[0],x=>x==null?'':String(x));if(headers.length>100||headers.some(x=>!x||x.length>200)||new Set(headers).size!==headers.length)fail('HEADER_INVALID');
 if(rows.some(r=>r.length>headers.length))fail('ROW_WIDTH');
 // Bound the materialized rectangular grid, including padded empty cells.
 if(rows.length*headers.length>MAX_CELLS)fail('CELL_LIMIT');
 return {headers,rows:rows.slice(1).map(r=>headers.map((_,i)=>String(r[i]??'')))};
}
const crc32=b=>{let c=0xffffffff;for(const x of b){c^=x;for(let k=0;k<8;k++)c=(c>>>1)^((c&1)?0xedb88320:0);}return(c^0xffffffff)>>>0;};
async function xlsx(input,{sheetIndex=0,raw=false}={}){
 const b=input instanceof Uint8Array?input:new Uint8Array(input);if(b.length>MAX_BYTES||b.length<22)fail('XLSX_LIMIT');
 const v=new DataView(b.buffer,b.byteOffset,b.byteLength),u16=i=>v.getUint16(i,true),u32=i=>v.getUint32(i,true),decoder=new TextDecoder('utf-8',{fatal:true});
 let end=-1;for(let i=b.length-22;i>=Math.max(0,b.length-65557);i--)if(u32(i)===0x06054b50&&i+22+u16(i+20)===b.length){end=i;break;}
 if(end<0||u16(end+4)||u16(end+6)||u16(end+8)!==u16(end+10)||u16(end+10)>256)fail('XLSX_CONTAINER');
 const start=u32(end+16),size=u32(end+12);if(start+size!==end)fail('XLSX_CONTAINER');
 const entries=new Map();let pos=start,total=0;
 for(let i=0;i<u16(end+10);i++){
  if(pos+46>end||u32(pos)!==0x02014b50)fail('XLSX_DIRECTORY');
  const flags=u16(pos+8),method=u16(pos+10),crc=u32(pos+16),compressed=u32(pos+20),plain=u32(pos+24),nl=u16(pos+28),extra=u16(pos+30),comment=u16(pos+32),offset=u32(pos+42);
  if(pos+46+nl+extra+comment>end||flags&1||![0,8].includes(method)||plain>16*1024*1024||compressed===0&&plain>0||compressed>0&&plain/compressed>200)fail('XLSX_LIMIT');
  const name=decoder.decode(b.slice(pos+46,pos+46+nl));
  if(entries.has(name)||name.startsWith('/')||name.includes('\\')||name.split('/').some(x=>x==='..')||/vbaProject|externalLinks|connections\.xml|embeddings\//i.test(name))fail('XLSX_ACTIVE_CONTENT');
  total+=plain;if(total>16*1024*1024)fail('XLSX_LIMIT');entries.set(name,{flags,method,crc,compressed,plain,offset});pos+=46+nl+extra+comment;
 }
 if(pos!==end)fail('XLSX_DIRECTORY');
 async function xml(name){
  const e=entries.get(name);if(!e||e.offset+30>start||u32(e.offset)!==0x04034b50)fail('XLSX_ENTRY');
  const nl=u16(e.offset+26),extra=u16(e.offset+28),at=e.offset+30+nl+extra;
  if(at+e.compressed>start||u16(e.offset+6)!==e.flags||u16(e.offset+8)!==e.method||decoder.decode(b.slice(e.offset+30,e.offset+30+nl))!==name)fail('XLSX_ENTRY');
  let bytes=b.slice(at,at+e.compressed);
  if(e.method===8){
   const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();const chunks=[];let count=0;
   try{for(;;){const r=await reader.read();if(r.done)break;count+=r.value.length;if(count>e.plain)fail('XLSX_LIMIT');chunks.push(r.value);}}finally{await reader.cancel();}
   bytes=new Uint8Array(count);let off=0;for(const part of chunks){bytes.set(part,off);off+=part.length;}
  }
  if(bytes.length!==e.plain||crc32(bytes)!==e.crc)fail('XLSX_INTEGRITY');
  const text=decoder.decode(bytes);if(/<!DOCTYPE|<!ENTITY/i.test(text))fail('XLSX_XML');
  const doc=new DOMParser().parseFromString(text,'application/xml');if(doc.querySelector('parsererror'))fail('XLSX_XML');return doc;
 }
 const book=await xml('xl/workbook.xml'),rels=await xml('xl/_rels/workbook.xml.rels'),sheets=[...book.getElementsByTagNameNS('*','sheet')];
 if(!Number.isSafeInteger(sheetIndex)||sheetIndex<0||sheetIndex>=sheets.length||sheets.length>50)fail('SHEET_INVALID');
 const relations=new Map();for(const r of rels.getElementsByTagNameNS('*','Relationship')){if(r.getAttribute('TargetMode')==='External')fail('XLSX_EXTERNAL');relations.set(r.getAttribute('Id'),r.getAttribute('Target'));}
 const target=relations.get(sheets[sheetIndex].getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships','id'));
 if(!target||!/^\/?(?:xl\/)?worksheets\/[A-Za-z0-9_.-]+\.xml$/.test(target))fail('SHEET_INVALID');
 const name=target.startsWith('/')?target.slice(1):target.startsWith('xl/')?target:'xl/'+target;
 let strings=[];if(entries.has('xl/sharedStrings.xml')){const d=await xml('xl/sharedStrings.xml');strings=[...d.getElementsByTagNameNS('*','si')].map(n=>n.textContent);if(strings.length>MAX_CELLS)fail('CELL_LIMIT');}
 const sheet=await xml(name),rows=[];let cells=0;
 for(const r of sheet.getElementsByTagNameNS('*','row')){
  const row=[];for(const c of r.getElementsByTagNameNS('*','c')){
   if(++cells>MAX_CELLS||c.getElementsByTagNameNS('*','f').length)fail('FORMULA_UNSUPPORTED');
   const ref=c.getAttribute('r'),match=/^([A-Z]{1,2})[1-9][0-9]*$/.exec(ref||'');if(!match)fail('CELL_REFERENCE');
   let col=0;for(const ch of match[1])col=col*26+ch.charCodeAt(0)-64;if(col>100||row[col-1]!==undefined)fail('COLUMN_LIMIT');
   const kind=c.getAttribute('t'),value=c.getElementsByTagNameNS('*','v')[0]?.textContent??'';
   if(kind==='s'&&(!/^\d+$/.test(value)||Number(value)>=strings.length))fail('STRING_INDEX');
   const text=kind==='s'?strings[Number(value)]:kind==='inlineStr'?c.getElementsByTagNameNS('*','is')[0]?.textContent??'':value;
   if(text.length>2000)fail('CELL_LIMIT');row[col-1]=text;
  }
  if(row.some(x=>x!==''))rows.push(row);if(rows.length>MAX_ROWS+1)fail('ROW_LIMIT');
 }
 // raw: 증권사 원본 파일(위에 제목·계좌 줄이 있는 형식)을 js/broker-trade-file-v1.js가 직접 해석할 때 쓴다.
 if(raw)return {rows:rows.map(r=>Array.from(r,x=>x??'')),sheetNames:sheets.map(s=>s.getAttribute('name')),sheetIndex};
 return {...grid(rows),sheetNames:sheets.map(s=>s.getAttribute('name')),sheetIndex};
}
function review(table,{mapping,moneyUnit,buyValue='BUY',sellValue='SELL'}={}){
 if(!mapping||!['major','minor'].includes(moneyUnit)||!buyValue||!sellValue||buyValue===sellValue)fail('PROFILE_REQUIRED');
 const required=['id','at','listingId','currency','side','quantity','grossMinor'];
 for(const f of required)if(!table.headers.includes(mapping[f]))fail('MAPPING_REQUIRED');
 const used=Object.values(mapping).filter(Boolean);if(new Set(used).size!==used.length)fail('MAPPING_DUPLICATE');
 const seen=new Set(),items=table.rows.map((row,index)=>{
  const raw={};for(const f of fields){const col=table.headers.indexOf(mapping[f]);raw[f]=col<0?'':String(row[col]??'').trim();}
  const errors=[],warnings=['SOURCE_AND_ACCOUNT_UNVERIFIED','LISTING_MASTER_UNVERIFIED'];
  if(Object.values(raw).some(x=>/^[=+@]/.test(x)))errors.push('FORMULA_INPUT');
  const side=raw.side===buyValue?'BUY':raw.side===sellValue?'SELL':null;
  if(!side)errors.push('SIDE');if(!['KRW','USD'].includes(raw.currency))errors.push('CURRENCY');
  if(!/^[A-Za-z0-9._:-]{1,128}$/.test(raw.id)||seen.has(raw.id))errors.push('ID_DUPLICATE_OR_INVALID');seen.add(raw.id);
  const at=Date.parse(raw.at),day=Date.parse(raw.at.slice(0,10)+'T00:00:00Z');if(!/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(raw.at)||!Number.isFinite(at)||at<0||!Number.isFinite(day)||new Date(day).toISOString().slice(0,10)!==raw.at.slice(0,10)||at>Date.now())errors.push('TIME_ZONE_OR_FORMAT');
  if(!/^[1-9]\d{0,14}$/.test(raw.quantity)||!Number.isSafeInteger(Number(raw.quantity)))errors.push('QUANTITY');
  if(!raw.listingId||raw.listingId.length>128)errors.push('LISTING');
  if(raw.listingId.startsWith('KR:')&&raw.currency!=='KRW'||raw.listingId.startsWith('US:')&&raw.currency!=='USD')errors.push('LISTING_CURRENCY_CONFLICT');
  const amounts={};for(const f of ['priceMinor','grossMinor','feeMinor','taxMinor']){
   if(!raw[f]){amounts[f]=null;if(f==='grossMinor')errors.push('GROSS_REQUIRED');else warnings.push(f.toUpperCase()+'_UNKNOWN');continue;}
   const decimals=moneyUnit==='minor'||raw.currency==='KRW'?0:2,pattern=decimals?/^(0|[1-9]\d*)(?:\.(\d{1,2}))?$/:/^(0|[1-9]\d*)$/;
   const m=pattern.exec(raw[f]);if(!m){errors.push(f.toUpperCase()+'_PRECISION');amounts[f]=null;continue;}
   const n=BigInt(m[1])*10n**BigInt(decimals)+BigInt((m[2]||'').padEnd(decimals,'0')||'0');
   if(n.toString().length>20||['priceMinor','grossMinor'].includes(f)&&n===0n)errors.push(f.toUpperCase()+'_RANGE');amounts[f]=n.toString();
  }
  if(amounts.priceMinor!==null&&amounts.grossMinor!==null&&/^[1-9]\d*$/.test(raw.quantity)&&BigInt(amounts.priceMinor)*BigInt(raw.quantity)!==BigInt(amounts.grossMinor))errors.push('PRICE_GROSS_MISMATCH');
  if(raw.correctionId){warnings.push('CORRECTION_REVIEW_REQUIRED');if(raw.correctionId===raw.id)errors.push('CORRECTION_SELF_REFERENCE');}
  return {row:index+2,status:errors.length?'invalid':'review-required',raw,normalized:{id:raw.id,at,listingId:raw.listingId,currency:raw.currency,side,quantity:Number(raw.quantity),...amounts,correctionId:raw.correctionId||null},errors,warnings};
 });
 return {status:'REVIEW_REQUIRED',basis:'USER_FILE_UNVERIFIED_NOT_BROKER_HISTORY',storageAllowed:false,analysisAllowed:false,total:items.length,invalid:items.filter(x=>x.errors.length).length,items};
}
const api=Object.freeze({csv,xlsx,review,fields,MAX_BYTES});if(typeof module==='object'&&module.exports)module.exports=api;else root.MYInvestOfficialTradeFileV1=api;
})(globalThis);
