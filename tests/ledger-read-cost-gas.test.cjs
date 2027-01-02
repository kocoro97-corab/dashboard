'use strict';
// 가짜 값만 쓴다. 장부를 읽을 때 시트를 몇 번, 얼마나 읽는지와 잠금 안에서 하는 일을 센다.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
const source=name=>fs.readFileSync(path.join(__dirname,'../gas',name),'utf8');
class Sheet{
 constructor(){this.rows=[];this.reset();this.corrupt=null}
 reset(){this.whole=0;this.part=[];this.chars=0;this.deletes=[]}
 note(v){for(const r of v)for(const x of r)this.chars+=String(x).length;return v}
 getLastRow(){return this.rows.length}
 getDataRange(){return {getValues:()=>{this.whole++;return this.note(this.rows.map(r=>[...r]))}}}
 appendRow(r){this.rows.push([...r])}
 deleteRow(i){this.deletes.push([i,1]);this.rows.splice(i-1,1)}
 deleteRows(i,n){assert.ok(i>1&&n>0&&i+n-1<=this.rows.length);this.deletes.push([i,n]);this.rows.splice(i-1,n)}
 getRange(row,col,count=1,width=1){const s=this;return {setNumberFormat(){return this},
  setValues(v){v.forEach((a,i)=>{s.rows[row+i-1]=[...a]});if(s.corrupt){s.corrupt(s.rows);s.corrupt=null}},
  getValues(){s.part.push([row,col,count,width]);return s.note(Array.from({length:count},(_,i)=>Array.from({length:width},(_,j)=>s.rows[row+i-1]?.[col+j-1]??'')))}}}
}
const LEDGERS={
 trade:{file:'TradeLedger.gs',make:'createTradeLedger_',code:'LEDGER',list:'trades',row:(id,at)=>({id,at,listingId:'KR:000001',currency:'KRW',side:'BUY',quantity:1,priceMinor:null,grossMinor:'1000',feeMinor:null,taxMinor:null})},
 cash:{file:'CashLedger.gs',make:'createCashLedger_',code:'CASH',list:'events',row:(id,at)=>({id,at,kind:'DEPOSIT',currency:'KRW',amountMinor:'1000',listingId:null,label:'합성'})}
};
function open(kind){
 const d=LEDGERS[kind],ctx=vm.createContext({});vm.runInContext(source(d.file),ctx);
 const sheet=new Sheet(),log={locks:0,hashInLock:0,hash:0};let locked=false,n=0;
 const L=ctx[d.make]({sheet:(_,cols)=>{if(!sheet.rows.length)sheet.appendRow(cols);return sheet},
  hash:t=>{log.hash++;if(locked)log.hashInLock++;return crypto.createHash('sha256').update(t).digest('hex')},uuid:()=>'00000000-0000-4000-8000-'+String(++n).padStart(12,'0'),now:()=>'2026-12-12T09:00:00Z',clock:()=>Date.UTC(2026,11,12),
  lock:f=>{assert.equal(locked,false);locked=true;log.locks++;try{return f()}finally{locked=false}},flush(){}});
 const rows=(prefix,count)=>Array.from({length:count},(_,i)=>d.row(prefix+i,Date.UTC(2026,10,1)+i*1000));
 const save=(user,prefix,count)=>L.save(user,rows(prefix,count),L.state(user).revision,true);
 return {L,d,sheet,log,rows,save,reset(){sheet.reset();log.locks=log.hash=log.hashInLock=0}};
}
for(const kind of Object.keys(LEDGERS)){
 test(kind+' 장부 읽기: 시트를 한 번만 읽고, 잠금 안에서는 계산하지 않는다',()=>{
  const b=open(kind);b.save('u1','a',40);
  for(const f of [()=>b.L.state('u1'),()=>b.L.all('u1'),...(kind==='trade'?[()=>b.L.read('u1',{offset:0,pageSize:25,filters:{}})]:[])]){
   b.reset();f();assert.equal(b.sheet.whole,1);assert.equal(b.log.locks,1);assert.ok(b.log.hash>0);assert.equal(b.log.hashInLock,0);
  }
 });
 test(kind+' 장부 저장: 쓴 줄만 다시 읽어 확인하고, 돌려준 버전이 새로 읽은 것과 같다',()=>{
  const b=open(kind);b.save('u1','a',30);b.save('u2','z',5);const rev=b.L.state('u1').revision;b.reset();
  const r=b.L.save('u1',[...b.rows('a',2),...b.rows('b',3)],rev,true);
  assert.equal(b.sheet.whole,1);assert.deepEqual(b.sheet.part.map(x=>[x[0],x[2]]),[[37,3]]);
  assert.equal(r.added,3);assert.equal(r.skipped,2);
  const now=b.L.state('u1');assert.equal(r.revision,now.revision);assert.equal(r.total,33);assert.deepEqual(JSON.parse(JSON.stringify(r.imports)),JSON.parse(JSON.stringify(now.imports)));
  assert.throws(()=>b.L.save('u1',b.rows('c',1),rev,true),new RegExp(b.d.code+'_CONFLICT'));
 });
 test(kind+' 장부 저장: 쓴 줄이 다르게 남으면 성공으로 알리지 않는다',()=>{
  for(const change of [rows=>{rows.at(-1)[1]='other'},rows=>{rows.pop()},rows=>{rows.at(-1)[0]='u2'}]){
   const b=open(kind);b.save('u1','a',3);const rev=b.L.state('u1').revision;b.sheet.corrupt=change;
   assert.throws(()=>b.L.save('u1',b.rows('b',2),rev,true),new RegExp(b.d.code+'_WRITE_FAILED'));
  }
 });
 test(kind+' 장부 되돌리기: 이어진 줄은 한 번에 지우고 다른 사용자·다른 업로드 줄은 그대로 둔다',()=>{
  const b=open(kind);b.save('u1','a',4);const target=b.save('u1','b',50);b.save('u2','z',3);b.save('u1','c',2);
  // 같은 업로드의 줄이 떨어져 있어도(사람이 시트에서 옮긴 경우) 맞는 줄만 지운다.
  const moved=b.sheet.rows.splice(10,2);b.sheet.rows.push(...moved);
  const keep=b.sheet.rows.filter(r=>!r.includes(target.importId)).map(r=>r.join('|'));
  const rev=b.L.state('u1').revision;b.reset();
  const r=b.L.undo('u1',target.importId,rev,true);
  assert.equal(r.removed,50);assert.equal(b.sheet.deletes.length,2);assert.deepEqual(b.sheet.rows.map(x=>x.join('|')),keep);
  assert.equal(r.revision,b.L.state('u1').revision);assert.equal(b.L.all('u1')[b.d.list].length,6);assert.equal(b.L.state('u2').total,3);
 });
}

function journal(){
 const ctx=vm.createContext({});vm.runInContext(source('AccountStoreV2.gs'),ctx);
 const sheet=new Sheet();sheet.appendRow(['header']);let n=0,locked=false;
 const S=ctx.createAccountStoreV2_({sheet:()=>sheet,legacy:()=>[],validate:x=>JSON.parse(JSON.stringify(x)),hash:t=>crypto.createHash('sha256').update(t).digest('hex'),
  uuid:()=>'id-'+(++n),now:()=>'t'+n,flush(){},lock:f=>{assert.equal(locked,false);locked=true;try{return f()}finally{locked=false}}});
 const holdings=q=>Array.from({length:20},(_,i)=>({accountType:'ISA',code:String(i).padStart(6,'0'),name:'지어낸 종목',quantity:q+i,avgPrice:10,source:'manual'}));
 const revs={};const put=(user,q)=>revs[user]=S.commit(user,holdings(q),revs[user]||S.read(user).revision,true,'replace').revision;
 return {S,sheet,holdings,put,revs};
}
const plain=x=>JSON.parse(JSON.stringify(x));
test('보유 장부 읽기: 저장이 많이 쌓여도 최근 것만 통째로 읽는다',()=>{
 const b=journal();for(let i=0;i<20;i++)b.put('u1',i);b.sheet.reset();b.S.read('u1');const small=b.sheet.chars;
 for(let i=20;i<200;i++)b.put('u1',i);b.sheet.reset();const r=b.S.read('u1');
 assert.equal(b.sheet.whole,0);assert.ok(b.sheet.chars<small,b.sheet.chars+' / '+small);
 assert.deepEqual(plain(r.holdings),b.holdings(199));assert.equal(r.revision,b.revs.u1);
 assert.deepEqual(plain(r.history.map(x=>x.holdings[0].quantity)),[198,197,196,195,194]);assert.equal(r.history[0].snapshotId,'id-200');
});
test('보유 장부 읽기: 다른 사용자 줄과 끝나지 않은 저장이 섞여도 결과가 같다',()=>{
 const b=journal();for(let i=0;i<60;i++){b.put(i%3?'u1':'u2',i);if(i%7===0)b.sheet.rows.push(['u1','stray-'+i,'PREPARE','x','t','r','[]','[1]','bad'])}
 const a=b.S.read('u1'),c=b.S.read('u2');
 assert.equal(a.revision,b.revs.u1);assert.equal(a.holdings[0].quantity,59);assert.equal(c.revision,b.revs.u2);assert.equal(c.holdings[0].quantity,57);
 assert.deepEqual(plain(a.history.map(x=>x.holdings[0].quantity)),[58,56,55,53,52]);assert.equal(b.S.read('none').holdings.length,0);
 const back=b.S.restore('u1',a.history[2].snapshotId,a.revision,true);assert.equal(back.success,true);assert.equal(b.S.read('u1').holdings[0].quantity,55);
});
test('보유 장부 읽기: 최근 저장이나 저장 사이 연결이 망가지면 값을 지어내지 않고 멈춘다',()=>{
 const make=()=>{const b=journal();for(let i=0;i<50;i++)b.put('u1',i);return b};
 for(const change of [rows=>{rows[99][7]='[]'},rows=>{rows[91][6]='[]'},rows=>{rows[9][3]='v2:other'},rows=>{rows[10][8]='other'},rows=>{rows.splice(9,2)},rows=>{rows[10][2]='OTHER'}]){
  const b=make();assert.equal(b.S.read('u1').holdings[0].quantity,49);change(b.sheet.rows);assert.throws(()=>b.S.read('u1'),/STORE_SCHEMA/);
 }
});
test('보유 장부 저장: 쓰기 전에는 오래된 기록까지 모두 확인하고, 시트 전체는 한 번만 읽는다',()=>{
 const b=journal();for(let i=0;i<50;i++)b.put('u1',i);b.sheet.reset();b.put('u1',50);
 assert.equal(b.sheet.whole,1);assert.deepEqual(b.sheet.part.map(x=>x.slice(0,3)),[[102,1,1],[103,1,1]]);
 b.sheet.rows[3][7]='[]';assert.equal(b.S.read('u1').holdings[0].quantity,50);
 const size=b.sheet.rows.length;assert.throws(()=>b.put('u1',51),/STORE_SCHEMA/);assert.equal(b.sheet.rows.length,size);
});
