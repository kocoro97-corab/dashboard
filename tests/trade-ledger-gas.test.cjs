'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
class Sheet{constructor(){this.rows=[]}getLastRow(){return this.rows.length}getDataRange(){return {getValues:()=>this.rows.map(r=>[...r])}}appendRow(r){this.rows.push([...r])}deleteRows(i,n){this.rows.splice(i-1,n)}
 getRange(row,col,count=1,width=1){const s=this;return {setNumberFormat(){return this},setValues(v){v.forEach((vals,i)=>{s.rows[row+i-1]=s.rows[row+i-1]||[];vals.forEach((x,j)=>s.rows[row+i-1][col+j-1]=x)})},getValues:()=>Array.from({length:count},(_,i)=>Array.from({length:width},(_,j)=>s.rows[row+i-1]?.[col+j-1]??''))}}}
function ledger(){
 const ctx=vm.createContext({});vm.runInContext(fs.readFileSync(path.join(__dirname,'../gas/TradeLedger.gs'),'utf8'),ctx);
 const sheet=new Sheet();let n=0;
 const io={sheet:(name,cols)=>{if(!sheet.rows.length)sheet.appendRow(cols);return sheet},hash:t=>crypto.createHash('sha256').update(t).digest('hex'),uuid:()=>'00000000-0000-4000-8000-'+String(++n).padStart(12,'0'),now:()=>'2026-12-12T09:00:0'+n+'Z',clock:()=>Date.UTC(2026,11,12),lock:f=>f(),flush(){}};
 return {L:ctx.createTradeLedger_(io),sheet};
}
const t=(id,at,side='BUY',q=10,gross='100000',listing='KR:005930')=>({id,at,listingId:listing,currency:'KRW',side,quantity:q,priceMinor:null,grossMinor:gross,feeMinor:'15',taxMinor:null});
const D=d=>Date.UTC(2026,10,d);

test('save appends new trades, skips duplicates and checks revision',()=>{
 const {L,sheet}=ledger();const s0=L.state('u1');assert.equal(s0.total,0);
 const r1=L.save('u1',[t('a',D(1)),t('b',D(2),'SELL')],s0.revision,true);
 assert.equal(r1.added,2);assert.equal(r1.skipped,0);assert.match(r1.importId,/^imp-/);
 assert.throws(()=>L.save('u1',[t('c',D(3))],s0.revision,true),/LEDGER_CONFLICT/);
 assert.throws(()=>L.save('u1',[t('c',D(3))],r1.revision,false),/LEDGER_CONFIRM/);
 const r2=L.save('u1',[t('b',D(2),'SELL'),t('c',D(3))],r1.revision,true);
 assert.equal(r2.added,1);assert.equal(r2.skipped,1);assert.equal(r2.total,3);
 assert.ok(sheet.rows.slice(1).every(r=>r.every(v=>typeof v==='string')));
});

test('users are isolated and formulas or bad rows are refused',()=>{
 const {L}=ledger();L.save('u1',[t('a',D(1))],L.state('u1').revision,true);
 assert.equal(L.state('u2').total,0);
 assert.throws(()=>L.save('u2',[{...t('x',D(1)),listingId:'=HYPERLINK(1)'}],L.state('u2').revision,true),/LEDGER_INVALID/);
 assert.throws(()=>L.save('u2',[{...t('x',D(1)),grossMinor:'0'}],L.state('u2').revision,true),/LEDGER_INVALID/);
 assert.throws(()=>L.save('u2',[t('x',D(1)),t('x',D(2))],L.state('u2').revision,true),/LEDGER_INVALID/);
 assert.throws(()=>L.save('=u',[t('x',D(1))],'',true),/LEDGER_INVALID/);
});

test('read pages follow the trade history contract and hide unit price',()=>{
 const {L}=ledger();const rows=Array.from({length:30},(_,i)=>({...t('id'+i,D(1)+i*3600000,i%2?'SELL':'BUY'),priceMinor:'10000'}));
 L.save('u1',rows,L.state('u1').revision,true);
 const p=L.read('u1',{offset:0,pageSize:25,filters:{}});
 assert.equal(p.status,'ready');assert.equal(p.total,30);assert.equal(p.rows.length,25);assert.equal(p.nextOffset,25);
 assert.ok(p.rows.every(r=>r.priceMinor===null));assert.ok(p.rows[0].at>=p.rows[1].at);
 const p2=L.read('u1',{offset:25,pageSize:25,filters:{},revision:p.revision});assert.equal(p2.rows.length,5);assert.equal(p2.nextOffset,null);
 assert.equal(L.read('u1',{offset:25,pageSize:25,filters:{},revision:'x'}).reason,'REVISION_CHANGED');
 assert.equal(L.read('u1',{offset:0,pageSize:25,filters:{side:'SELL'}}).total,15);
 assert.throws(()=>L.read('u1',{offset:0,pageSize:100}),/LEDGER_INVALID/);
});

test('undo removes one import only and all returns trades oldest first',()=>{
 const {L}=ledger();const a=L.save('u1',[t('a',D(2)),t('b',D(1))],L.state('u1').revision,true);const b=L.save('u1',[t('c',D(3))],a.revision,true);
 L.save('u2',[t('z',D(1))],L.state('u2').revision,true);
 const all=L.all('u1');assert.deepEqual(all.trades.map(x=>x.id),['b','a','c']);
 const u=L.undo('u1',a.importId,b.revision,true);assert.equal(u.removed,2);assert.equal(u.total,1);
 assert.equal(L.state('u2').total,1);
 assert.throws(()=>L.undo('u1',a.importId,u.revision,true),/LEDGER_NOT_FOUND/);
});
