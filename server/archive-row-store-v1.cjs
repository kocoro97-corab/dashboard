'use strict';
// Internal SQLite representation for archive streams only. Legacy JSON remains
// readable until the first successful write. All calls run inside caller's tx.
const {createHash}=require('node:crypto');
const sha=x=>createHash('sha256').update(x).digest('hex');
const isArchiveKey=k=>/^news-archive-v1:[0-9a-f]{64}$/.test(k);
const marker='{"archiveRowFormat":1}';
function createArchiveRows(db){
 db.exec('CREATE TABLE IF NOT EXISTS archive_rows_v1 (stream TEXT NOT NULL, kind TEXT NOT NULL, id TEXT NOT NULL, ord INTEGER NOT NULL, v TEXT NOT NULL, PRIMARY KEY(stream,kind,id))');
 const select=db.prepare('SELECT kind,id,ord,v FROM archive_rows_v1 WHERE stream=? ORDER BY kind,ord,id');
 const insert=db.prepare('INSERT INTO archive_rows_v1(stream,kind,id,ord,v) VALUES(?,?,?,?,?) ON CONFLICT(stream,kind,id) DO UPDATE SET ord=excluded.ord,v=excluded.v WHERE ord IS NOT excluded.ord OR v IS NOT excluded.v');
 const remove=db.prepare('DELETE FROM archive_rows_v1 WHERE stream=? AND kind=? AND id=?');
 const clear=db.prepare('DELETE FROM archive_rows_v1 WHERE stream=?');
 function split(a){
  if(!a||typeof a!=='object'||Array.isArray(a)||!Array.isArray(a.records))throw Error('ARCHIVE_ROW_FORMAT');
  const {records,coverageV1,...header}=a;const groups=new Map([['header',[['header',JSON.stringify({header,coverage:coverageV1!==undefined})]]],['record',records.map(r=>[r?.key,JSON.stringify(r)])]]);
  if(coverageV1!==undefined){if(!coverageV1||!Array.isArray(coverageV1.windows)||!Array.isArray(coverageV1.variants))throw Error('ARCHIVE_ROW_FORMAT');const {windows,variants,...rest}=coverageV1;groups.set('coverage',[['coverage',JSON.stringify(rest)]]);groups.set('window',windows.map(w=>[JSON.stringify([w.start,w.end]),JSON.stringify(w)]));groups.set('variant',variants.map(v=>[sha(JSON.stringify(v)),JSON.stringify(v)]));}
  for(const items of groups.values()){if(items.some(([k,v])=>typeof k!=='string'||!k||typeof v!=='string')||new Set(items.map(x=>x[0])).size!==items.length)throw Error('ARCHIVE_ROW_FORMAT');}return groups;
 }
 function read(k){const rows=select.all(k);const h=rows.filter(x=>x.kind==='header');if(h.length!==1)throw Error('ARCHIVE_ROW_MISSING');const {header,coverage}=JSON.parse(h[0].v);const list=kind=>rows.filter(x=>x.kind===kind).map(x=>JSON.parse(x.v));const a={...header,records:list('record')};if(coverage){const c=list('coverage');if(c.length!==1)throw Error('ARCHIVE_ROW_MISSING');a.coverageV1={...c[0],windows:list('window'),variants:list('variant')};}return a;}
 function write(k,a){const desired=split(a),old=select.all(k);const kinds=new Set([...old.map(x=>x.kind),...desired.keys()]);for(const kind of kinds){const prev=old.filter(x=>x.kind===kind),items=desired.get(kind)??[],wanted=new Set(items.map(x=>x[0])),index=new Map(prev.map(x=>[x.id,x]));for(const p of prev)if(!wanted.has(p.id))remove.run(k,kind,p.id);
   // Preserve existing order numbers after deletes and normal append. Only a
   // genuine reorder (or insertion before an existing row) requires reindexing.
   const survivors=prev.filter(x=>wanted.has(x.id)).map(x=>x.id),order=items.map(x=>x[0]),appendOnly=survivors.every((id,i)=>order[i]===id);let next=prev.reduce((m,x)=>Math.max(m,x.ord),-1)+1;const stable=appendOnly&&Number.isSafeInteger(next+items.length);
   for(let i=0;i<items.length;i++){const [id,v]=items[i],p=index.get(id),ord=stable?(p?.ord??next++):i;if(!p||p.ord!==ord||p.v!==v)insert.run(k,kind,id,ord,v);}
  }}
 return {read,write,clear:k=>clear.run(k)};
}
module.exports={createArchiveRows,isArchiveKey,marker};
