'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {create}=require('../js/public-kr-theme-presentation-v1.js');
const n=x=>typeof x==='number'&&Number.isFinite(x)?x:null;
const rows=t=>t.rows.filter(r=>r&&/^\d{6}$/.test(String(r.code)));
const ranks=ts=>ts.filter(t=>t&&t.name&&n(t.sc)!==null&&n(t.rate)!==null).slice().sort((a,b)=>b.sc-a.sc||b.rate-a.rate);
const leaders=t=>rows(t).filter(r=>n(r.rate)!==null).slice().sort((a,b)=>(n(b.val)||0)-(n(a.val)||0)||b.rate-a.rate);
function stats(t){const r=rows(t),p=r.filter(x=>n(x.rate)!==null),up=p.filter(x=>x.rate>0).length,down=p.filter(x=>x.rate<0).length,m=r.filter(x=>n(x.val)!==null);
 return {count:r.length,priced:p.length,up,down,flat:p.length-up-down,breadth:p.length?up/p.length*100:null,turnover:m.length?m.reduce((a,x)=>a+x.val,0):null,coverage:m.length};}
const freeze=ts=>Object.freeze(ts.map(t=>{t.rows.forEach(r=>{if(r)Object.freeze(r)});Object.freeze(t.rows);return Object.freeze(t);}));
function feed(i=0){return Array.from({length:6},(_,j)=>({name:'그룹'+j,sc: j%4,rate:j%3,rows:Array.from({length:20},(_,k)=>k===19?null:{code:k===18?'invalid':String(k).padStart(6,'0'),name:k%3===0?'':`종목 ${i+j+k}`,rate:[-1,0,1,null,'8'][((i+j+k)%5)],val:[0,1,-5,null,'20'][((i+j*2+k)%5)]})}));}
test('rank, exact metric, leaders, provider names and watch memberships match previous formulas',()=>{
 const cache=create();
 for(let i=0;i<100;i++){
  const ts=freeze(feed(i));assert.deepEqual(cache.rank(ts),ranks(ts));
  for(const t of ts){assert.deepEqual(cache.rows(t),rows(t));assert.deepEqual(cache.breadth(t),stats(t));assert.deepEqual(cache.leaders(t),leaders(t));}
  for(let k=0;k<30;k++){
   const id=String(k).padStart(6,'0'),found=ts.flatMap(rows).find(r=>r.code===id&&r.name.trim()&&r.name.trim()!==id);
   assert.equal(cache.name(ts,id),found?.name.trim()??null);
   assert.deepEqual(cache.related(ts,id),ranks(ts).filter(t=>rows(t).some(r=>r.code===id)));
  }
 }
});
test('unchanged immutable redraw uses no new rank, breadth, leader or index computations',()=>{
 const cache=create(),a=freeze(feed());
 function draw(ts){const ranked=cache.rank(ts);for(const t of ranked){cache.breadth(t);cache.leaders(t);}
  for(const code of ['000001','000006','000009']){cache.name(ts,code);cache.related(ts,code);}}
 draw(a);
 const base=cache.counts();assert.equal(base.rankRuns,1);assert.equal(base.breadthRuns,6);assert.equal(base.leadersRuns,6);assert.equal(base.indexRuns,1);
 for(let i=0;i<8;i++)draw(a);
 const after=cache.counts();for(const k of Object.keys(base).filter(k=>k.endsWith('Runs')))assert.equal(after[k],base[k],k);
 assert.ok(after.rankHits>0&&after.breadthHits>0&&after.indexHits>0);
 const next=freeze(feed(1));draw(next);
 assert.equal(cache.counts().rankRuns,2);assert.equal(cache.counts().breadthRuns,12);assert.notEqual(cache.name(a,'000001'),cache.name(next,'000001'));
 cache.clear();assert.equal(cache.counts().rankRuns,0);
});
test('mutable or only shallow-frozen properties are not treated as immutable',()=>{
 const cache=create(),ts=feed();
 assert.equal(cache.breadth(ts[0]).up,4);ts[0].rows[0].rate=24;
 assert.equal(cache.breadth(ts[0]).up,5);
 const a=Object.freeze(ts);const before=cache.name(a,'000001');ts[0].rows[1].name='정정';
 assert.notEqual(before,cache.name(a,'000001'));assert.equal(cache.name(a,'000001'),'정정');
});
