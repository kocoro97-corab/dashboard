(function(root){'use strict';
// Only derived public Korean theme data is retained, for an immutable source
// generation. Account/position membership is always read by the view separately.
function create(){
 let sources=new WeakMap(), rowsMemo=new WeakMap(),counts={rankRuns:0,rowsRuns:0,breadthRuns:0,leadersRuns:0,indexRuns:0,rankHits:0,rowsHits:0,breadthHits:0,leadersHits:0,indexHits:0};
 const number=v=>typeof v==='number'&&Number.isFinite(v)?v:null;
 const getRows=t=>Array.isArray(t?.rows)?t.rows.filter(r=>r&&/^[0-9][0-9A-Z]{5}$/.test(String(r.code))):[];
 const frozenFields=(row,keys)=>Object.isFrozen(row)&&keys.every(k=>{
  const d=Object.getOwnPropertyDescriptor(row,k);
  return !d?!(k in row):'value' in d&&(d.value==null||['string','number','boolean'].includes(typeof d.value));
 });
 const immutable=t=>!!t&&typeof t==='object'&&frozenFields(t,['name','sc','rate'])&&
    Object.getOwnPropertyDescriptor(t,'rows')?.value===t.rows&&Array.isArray(t.rows)&&Object.isFrozen(t.rows)&&t.rows.every(r=>!r||typeof r==='object'&&frozenFields(r,['code','name','rate','val']));
 const getId=v=>String(v||'').trim().toUpperCase();
 function calcRows(t){
  let v=rowsMemo.get(t);if(v){counts.rowsHits++;return v}
  v={rows:Object.freeze(getRows(t)),stable:immutable(t)};counts.rowsRuns++;
  if(v.stable)rowsMemo.set(t,v);return v;
 }
 function rank(list){
  const old=sources.get(list);if(old){counts.rankHits++;return old}
  const rows=Object.freeze(list.filter(t=>t&&t.name&&number(t.sc)!==null&&number(t.rate)!==null).sort((a,b)=>b.sc-a.sc||b.rate-a.rate));
  const state={rows,src:list,stable:Object.isFrozen(list)&&list.every(immutable)};
  if(state.stable)sources.set(list,state);
  counts.rankRuns++;return state;
 }
 function breadth(t){
  const v=calcRows(t);if(v.breadth){counts.breadthHits++;return v.breadth}
  counts.breadthRuns++;
  let priced=0,up=0,down=0,coverage=0,turnover=0;
  for(const r of v.rows){
   if(number(r.rate)!==null){priced++;if(r.rate>0)up++;else if(r.rate<0)down++}
   if(number(r.val)!==null){turnover+=r.val;coverage++}
  }
  const value=Object.freeze({count:v.rows.length,priced,up,down,flat:priced-up-down,breadth:priced?up/priced*100:null,turnover:coverage?turnover:null,coverage});
  if(v.stable)v.breadth=value;return value;
 }
 function leaders(t){
  const v=calcRows(t);if(v.leaders){counts.leadersHits++;return v.leaders}counts.leadersRuns++;
  const ordered=Object.freeze(v.rows.filter(r=>number(r.rate)!==null).sort((a,b)=>(number(b.val)||0)-(number(a.val)||0)||b.rate-a.rate));
  if(v.stable)v.leaders=ordered;return ordered;
 }
 function noCacheName(list,code){
  for(const t of list)for(const row of getRows(t)){
   const n=typeof row.name==='string'?row.name.trim():'';
   if(getId(row.code)===code&&n&&n!==code)return n;
  }
  return null;
 }
 function index(list){
  const v=sources.get(list)||rank(list);if(v.index){counts.indexHits++;return v.index}counts.indexRuns++;
  const names=new Map(), memberships=new Map();
  for(const t of list)for(const row of calcRows(t).rows){
   const id=getId(row.code), n=typeof row.name==='string'?row.name.trim():'';
   if(n&&n!==id&&!names.has(id))names.set(id,n);
  }
  for(const t of v.rows){
   const seen=new Set();
   for(const row of calcRows(t).rows){
    if(seen.has(row.code))continue;seen.add(row.code);
    if(!memberships.has(row.code))memberships.set(row.code,[]);
    memberships.get(row.code).push(t);
   }
  }
  for(const list of memberships.values())Object.freeze(list);
  const result={names,memberships};
  if(v.stable)v.index=result;return result;
 }
 const empty=Object.freeze([]);
 return Object.freeze({rows:t=>calcRows(t).rows,rank:list=>rank(list).rows,breadth,leaders,
  name:(list,code)=>Object.isFrozen(list)?index(list).names.get(getId(code))??null:noCacheName(list,getId(code)),
  related:(list,code)=>Object.isFrozen(list)?index(list).memberships.get(code)??empty:rank(list).rows.filter(t=>getRows(t).some(r=>r.code===code)),
  counts:()=>Object.freeze({...counts}),
  clear(){sources=new WeakMap();rowsMemo=new WeakMap();for(const k of Object.keys(counts))counts[k]=0}
 });
}
const api=Object.freeze({create,...create()});
if(typeof module==='object'&&module.exports)module.exports=api;else root.MYInvestKrThemePresentationV1=api;
})(globalThis);
