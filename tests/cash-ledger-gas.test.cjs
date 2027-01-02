'use strict';
// 가짜 값만 쓴다. 실제 계좌 자료를 넣지 않는다.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
class Sheet{constructor(){this.rows=[]}getLastRow(){return this.rows.length}getDataRange(){return {getValues:()=>this.rows.map(r=>[...r])}}appendRow(r){this.rows.push([...r])}deleteRows(i,n){this.rows.splice(i-1,n)}
 getRange(row,col,count=1,width=1){const s=this;return {getValues:()=>Array.from({length:count},(_,i)=>Array.from({length:width},(_,j)=>s.rows[row+i-1]?.[col+j-1]??'')),setNumberFormat(){return this},setValues(v){v.forEach((vals,i)=>{s.rows[row+i-1]=s.rows[row+i-1]||[];vals.forEach((x,j)=>s.rows[row+i-1][col+j-1]=x)})}}}}
function ledger(){
 const ctx=vm.createContext({});vm.runInContext(fs.readFileSync(path.join(__dirname,'../gas/CashLedger.gs'),'utf8'),ctx);
 const sheet=new Sheet();let n=0;
 const io={sheet:(name,cols)=>{assert.equal(name,'CashLedger');if(!sheet.rows.length)sheet.appendRow(cols);return sheet},hash:t=>crypto.createHash('sha256').update(t).digest('hex'),uuid:()=>'00000000-0000-4000-8000-'+String(++n).padStart(12,'0'),now:()=>'2026-12-12T09:00:0'+n+'Z',clock:()=>Date.UTC(2026,11,12),lock:f=>f(),flush(){}};
 return {L:ctx.createCashLedger_(io),sheet};
}
const D=d=>Date.UTC(2026,10,d);
const e=(id,kind,amount,extra={})=>({id,at:D(1),kind,currency:'KRW',amountMinor:amount,listingId:null,label:'합성',...extra});

test('입출금 저장: 새 줄만 넣고, 같은 id는 건너뛰고, 리비전을 확인한다',()=>{
 const {L,sheet}=ledger();const s0=L.state('u1');
 const r1=L.save('u1',[e('xfc:a:1','DEPOSIT','1000000'),e('xfc:a:2','DIVIDEND','3500',{listingId:'KR:900001'})],s0.revision,true);
 assert.equal(r1.added,2);assert.match(r1.importId,/^cim-/);
 assert.throws(()=>L.save('u1',[e('xfc:a:3','INTEREST','10')],s0.revision,true),/CASH_CONFLICT/);
 assert.throws(()=>L.save('u1',[e('xfc:a:3','INTEREST','10')],r1.revision,false),/CASH_CONFIRM/);
 const r2=L.save('u1',[e('xfc:a:2','DIVIDEND','3500',{listingId:'KR:900001'}),e('xfc:a:3','WITHDRAW','-200000')],r1.revision,true);
 assert.equal(r2.added,1);assert.equal(r2.skipped,1);assert.equal(r2.total,3);
 assert.ok(sheet.rows.slice(1).every(r=>r.every(v=>typeof v==='string')));
 const all=L.all('u1');assert.equal(all.events.length,3);assert.equal(all.events[1].listingId,'KR:900001');
});

test('방향이 맞지 않거나 수식·잘못된 값은 거부한다',()=>{
 const {L}=ledger();const rev=L.state('u2').revision;
 for(const bad of [e('a','DEPOSIT','-1'),e('a','WITHDRAW','5'),e('a','DIVIDEND','0'),e('a','NOPE','1'),e('a','OTHER','1.5'),e('=a','OTHER','1'),e('a','OTHER','1',{listingId:'=HYPERLINK(1)'}),e('a','OTHER','1',{currency:'JPY'}),e('a','OTHER','-0'),e('a','OTHER','1',{label:'x'.repeat(31)})])
  assert.throws(()=>L.save('u2',[bad],rev,true),/CASH_INVALID/);
 assert.throws(()=>L.save('u2',[e('a','OTHER','1'),e('a','OTHER','2')],rev,true),/CASH_INVALID/);
 const ok=L.save('u2',[e('b','OTHER','-7',{label:'=SUM(1)'}),e('c','TRANSFER','0')],rev,true);assert.equal(ok.added,2);
 assert.equal(L.all('u2').events[0].label,'SUM(1)');
});

test('사용자별로 나뉘고, 업로드 단위로 되돌린다',()=>{
 const {L}=ledger();const r=L.save('u1',[e('a','INTEREST','12'),e('b','LENDING','30')],L.state('u1').revision,true);
 assert.equal(L.state('u3').total,0);
 assert.throws(()=>L.undo('u1','imp-00000000',r.revision,true),/CASH_INVALID/);
 const u=L.undo('u1',r.importId,r.revision,true);assert.equal(u.removed,2);assert.equal(u.total,0);
 assert.throws(()=>L.undo('u1',r.importId,u.revision,true),/CASH_NOT_FOUND/);
});

test('Security는 현금 장부 네 동작만 연결한다',()=>{
 const s=fs.readFileSync(path.join(__dirname,'../gas/Security.gs'),'utf8');
 assert.equal((s.match(/handleCashLedger_\(action,body\)/g)||[]).length,1);
 assert.match(s,/\['importPatternsRead','importPatternsSave'\]\.includes\(action\)/);
 assert.match(s,/\['cashLedgerState','cashLedgerAll','cashLedgerSave','cashLedgerUndo'\]\.includes\(action\)/);
});

function patterns(){
 const ctx=vm.createContext({});vm.runInContext(fs.readFileSync(path.join(__dirname,'../gas/CashLedger.gs'),'utf8'),ctx);
 const sheet=new Sheet();let n=0;
 const io={sheet:(name,cols)=>{assert.equal(name,'ImportPatterns');if(!sheet.rows.length)sheet.appendRow(cols);return sheet},hash:t=>crypto.createHash('sha256').update(t).digest('hex'),now:()=>'2026-12-12T09:00:0'+(++n)+'Z',lock:f=>f(),flush(){}};
 return {P:ctx.createImportPatterns_(io),sheet};
}
const pat=(id,extra={})=>({id,kind:'file',type:'trade',broker:'가짜증권',title:'가짜 거래내역',accountIds:['ext-1'],updatedAt:1,headers:['일자','구분','수량','금액'],map:{date:'일자',side:'구분',qty:'수량',gross:'금액'},rules:{'현금매수':'BUY','분배':'distribution'},...extra});
test('형식 패턴: 사용자별 한 줄, 리비전 확인, 규칙만 저장',()=>{
 const {P,sheet}=patterns();const r0=P.read('u1');assert.equal(r0.revision,'none');assert.equal(r0.patterns.length,0);
 const s1=P.save('u1',[pat('u-aaaaaa1'),{id:'u-bbbbbb2',kind:'image',type:'hold',accountIds:[],updatedAt:2,words:['종목명','수량','ISA']}],'none',true);
 assert.equal(s1.count,2);assert.throws(()=>P.save('u1',[],'none',true),/PATTERN_CONFLICT/);
 assert.equal(P.read('u1').patterns.length,2);assert.equal(P.read('u2').patterns.length,0);
 const s2=P.save('u1',[pat('u-aaaaaa1')],s1.revision,true);assert.equal(P.read('u1').patterns.length,1);assert.equal(sheet.rows.length,2);
 assert.throws(()=>P.save('u1',[pat('u-aaaaaa1')],s2.revision,false),/PATTERN_CONFIRM/);
});
test('형식 패턴: 수식·모르는 항목·과한 크기는 거부',()=>{
 const {P}=patterns();
 for(const bad of [pat('x-1'),pat('u-aaaaaa1',{headers:['=HYPERLINK(1)']}),pat('u-aaaaaa1',{map:{price2:'금액'}}),pat('u-aaaaaa1',{rules:{'매수':'PAY'}}),pat('u-aaaaaa1',{accountIds:['../x']}),pat('u-aaaaaa1',{kind:'zip'})])
  assert.throws(()=>P.save('u1',[bad],'none',true),/PATTERN_INVALID/);
 assert.throws(()=>P.save('u1',Array.from({length:31},(_,i)=>pat('u-aaaaa'+String(i).padStart(2,'0'))),'none',true),/PATTERN_INVALID/);
});

