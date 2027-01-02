const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');const vm=require('node:vm');const crypto=require('node:crypto');
class Sheet{
  constructor(){this.rows=[];this.failures=0}
  getLastRow(){return this.rows.length}
  getDataRange(){return {getValues:()=>this.rows.map(r=>[...r])}}
  appendRow(row){this.rows.push([...row])}
  deleteRow(index){this.rows.splice(index-1,1)}
  getRange(row,column,count=1,width=1){const sheet=this;return {
    getValue:()=>sheet.rows[row-1]?.[column-1],getValues:()=>Array.from({length:count},(_,i)=>Array.from({length:width},(_,j)=>sheet.rows[row+i-1]?.[column+j-1]??'')),setNumberFormat(){return this},
    setValues(values){if(sheet.failures){sheet.failures--;throw Error('simulated write failure')}values.forEach((values,i)=>{if(!sheet.rows[row+i-1])sheet.rows[row+i-1]=[];values.forEach((v,j)=>sheet.rows[row+i-1][column+j-1]=v)})}
  }}
}
function store(){
  const sheets=new Map(),properties=new Map();let locked=false;
  const sheet=name=>{if(!sheets.has(name))sheets.set(name,new Sheet());return sheets.get(name)};
  const ctx=vm.createContext({Date,console,getSheet:sheet,jsonResponse:x=>x,
    PropertiesService:{getScriptProperties:()=>({getProperty:key=>properties.get(key)||null,setProperty:(key,value)=>properties.set(key,value)})},
    sessionUser_:token=>token==='alice-token'?'alice':token==='bob-token'?'bob':null,
    securityWithLock_:fn=>{assert.equal(locked,false);locked=true;try{return fn()}finally{locked=false}},
    Utilities:{DigestAlgorithm:{SHA_256:'sha256'},computeDigest:(_,text)=>[...crypto.createHash('sha256').update(text).digest()],getUuid:()=>crypto.randomUUID()}
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../gas/AccountStoreV2.gs'),'utf8'),ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../gas/ExternalHoldings.gs'),'utf8'),ctx);
  const read=(token='alice-token')=>ctx.handleExternalHoldingsV2(token);
  const save=(rows,options={})=>ctx.handleSaveExternalHoldingsV2(options.token||'alice-token',rows,options.revision===undefined?read(options.token).revision:options.revision,options.confirm===undefined?true:options.confirm,options.version);
  return {ctx,sheet,read,save};
}
const row=type=>({accountType:type,code:'035720',name:'카카오',quantity:101,avgPrice:20100,source:'manual'});
test('optional account IDs preserve distinct brokers and survive readback/recovery',()=>{
  const s=store(),rows=[{...row('GENERAL'),accountId:'ext-synthetic-account-a'},{...row('GENERAL'),accountId:'ext-synthetic-account-b'}];
  const catalog=s.ctx.handleExternalAccountCatalog_('alice-token');assert.equal(s.ctx.handleSaveExternalAccountCatalog_('alice-token',rows.map((row,i)=>({id:row.accountId,accountType:'GENERAL',accountName:'Synthetic '+i,broker:'Synthetic Broker'})),['Synthetic Broker'],catalog.revision,true).success,true);
  assert.equal(s.save(rows,{version:1}).success,true);assert.equal(s.read().holdings.length,2);assert.equal(s.read().holdings[0].accountId,rows[0].accountId);
  assert.equal(s.save([]).code,'STORE_CLIENT_UPGRADE_REQUIRED');assert.equal(s.read().holdings.length,2);
  assert.equal(s.save([],{version:1}).success,true);const id=s.ctx.handleExternalHistory('alice-token').history[0].snapshotId;
  assert.equal(s.ctx.handleRestoreExternalHoldings('alice-token',id,s.read().revision,true).success,true);assert.equal(s.read().holdings[1].accountId,rows[1].accountId);
});
test('계좌 이름 저장: 쓰기 전에 오래된 보유 기록까지 모두 확인하고, 이름 보기는 최근 기록만 읽는다',()=>{
  const s=store(),names=(revision,accountName)=>s.ctx.handleSaveExternalAccountCatalog_('alice-token',[{id:'legacy-ISA',accountType:'ISA',accountName,broker:'Synthetic Broker'}],['Synthetic Broker'],revision,true);
  for(let i=0;i<40;i++)assert.equal(s.save([{...row('ISA'),quantity:i+1}]).success,true);
  const journal=s.sheet('AccountStoreV2'),whole=journal.getDataRange;let reads=0;journal.getDataRange=function(){reads++;return whole.call(this)};
  const catalog=s.ctx.handleExternalAccountCatalog_('alice-token');assert.equal(catalog.success,true);assert.equal(reads,0);
  const saved=names(catalog.revision,'Synthetic one');assert.equal(saved.success,true);assert.equal(reads,1);
  // 가장 오래된 저장의 본문만 망가뜨린다. 보기는 되지만 아무것도 새로 쓰지 않아야 한다.
  const first=journal.rows.find(r=>r[2]==='PREPARE');first[7]='[]';const size=journal.rows.length;
  const shown=s.ctx.handleExternalAccountCatalog_('alice-token');assert.equal(shown.success,true);assert.equal(shown.revision,saved.revision);assert.equal(s.read().holdings[0].quantity,40);
  const refused=names(shown.revision,'Synthetic two');assert.equal(refused.success,false);assert.equal(refused.code,'STORE_SCHEMA');
  const after=s.ctx.handleExternalAccountCatalog_('alice-token');assert.equal(after.revision,saved.revision);assert.equal(after.accounts[0].accountName,'Synthetic one');assert.equal(journal.rows.length,size);
});
test('legacy account aliases do not bypass per-account duplicate validation',()=>{
  const s=store();assert.equal(s.save([row('ISA'),{...row('ISA'),accountId:'legacy-ISA'}],{version:1}).code,'STORE_DUPLICATE');
  assert.equal(s.save([{...row('ISA'),accountId:'legacy-IRP'}],{version:1}).code,'STORE_INVALID');
});
for(const type of ['ISA','PENSION','IRP'])test(type+' save backs up, preserves other users, and supports restore/redo',()=>{
  const s=store();assert.equal(s.save([row(type)],{token:'bob-token'}).success,true);
  assert.equal(s.save([row(type)]).success,true);
  const before=s.read();assert.equal(s.save([]).success,true);
  const history=s.ctx.handleExternalHistory('alice-token').history;
  const selected=history.find(x=>x.holdings.length===1);
  const restored=s.ctx.handleRestoreExternalHoldings('alice-token',selected.snapshotId,s.read().revision,true);
  assert.equal(restored.success,true);assert.equal(s.read().holdings.length,1);
  assert.notEqual(s.read().revision,before.revision);assert.equal(s.read('bob-token').holdings.length,1);
  assert.ok(s.ctx.handleExternalHistory('alice-token').history.some(x=>x.reason==='restore'&&x.holdings.length===0));
});
test('missing confirmation and stale or missing revisions cannot overwrite saved data',()=>{
  const s=store();s.save([row('ISA')]);const before=s.read();
  assert.equal(s.save([],{confirm:false}).code,'STORE_CONFIRM');
  assert.equal(s.save([],{revision:'stale'}).code,'STORE_CONFLICT');
  assert.equal(s.save([],{revision:null}).code,'STORE_CONFLICT');
  assert.equal(s.read().revision,before.revision);
});
test('duplicate symbols within one account and invalid values are rejected before deletion',()=>{
  const s=store();s.save([row('ISA')]);const before=s.read().revision;
  assert.equal(s.save([row('ISA'),row('ISA')]).code,'STORE_DUPLICATE');
  for(const change of [{name:'현금'},{quantity:null},{avgPrice:null},{code:'35720'},{name:'=IMPORTXML(x)'},{source:'+formula'},{quantity:-1}])assert.equal(s.save([{...row('ISA'),...change}]).code,'STORE_INVALID');
  assert.equal(s.read().revision,before);
  assert.equal(s.save([row('ISA'),row('IRP'),row('PENSION')]).success,true);
});
test('unauthenticated access and another users snapshot ID cannot restore private records',()=>{
  const s=store();s.save([row('ISA')]);
  const id=s.ctx.handleExternalHistory('alice-token').history[0].snapshotId;
  assert.equal(s.ctx.handleExternalHistory('bad-token').success,false);
  assert.equal(s.ctx.handleRestoreExternalHoldings('bob-token',id,s.read('bob-token').revision,true).code,'STORE_NOT_FOUND');
  assert.equal(s.read('bad-token').success,false);
});
test('write failure rolls back only the caller and keeps a recovery snapshot',()=>{
  const s=store();s.save([row('ISA')]);s.save([row('IRP')],{token:'bob-token'});const before=s.read().revision;
  s.sheet('AccountStoreV2').failures=1;
  assert.equal(s.save([{...row('ISA'),quantity:202}]).code,'STORE_WRITE_FAILED');
  assert.equal(s.read().revision,before);assert.equal(s.read('bob-token').holdings.length,1);
  assert.equal(s.ctx.handleExternalHistory('alice-token').history.length,1);
});
test('repeated interrupted prepare writes preserve the last committed state without rollback',()=>{
  const s=store();s.save([row('ISA')]);const before=s.read();s.sheet('AccountStoreV2').failures=2;
  for(let i=0;i<2;i++)assert.equal(s.save([{...row('ISA'),quantity:202}]).code,'STORE_WRITE_FAILED');
  assert.equal(s.read().revision,before.revision);assert.equal(s.read().holdings[0].quantity,101);
});
test('history retention is bounded and preserves numeric leading-zero codes',()=>{
  const s=store();for(let i=0;i<8;i++)assert.equal(s.save([{...row('ISA'),quantity:101+i}]).success,true);
  assert.equal(s.ctx.handleExternalHistory('alice-token').history.length,5);
  const legacy=store();legacy.read();legacy.sheet('ExternalHoldings').appendRow(['alice','ISA',35720,'Synthetic',1,2,'saved','fixture']);
  assert.equal(legacy.read().holdings[0].code,'035720');
});
test('alphanumeric KRX codes survive save, delete, and restore without digit stripping',()=>{
  const s=store();assert.equal(s.save([{...row('ISA'),name:'에스엔시스',code:'0008Z0'}]).success,true);
  assert.equal(s.read().holdings[0].code,'0008Z0');s.save([]);
  const snapshot=s.ctx.handleExternalHistory('alice-token').history.find(x=>x.holdings.length===1);
  assert.equal(s.ctx.handleRestoreExternalHoldings('alice-token',snapshot.snapshotId,s.read().revision,true).success,true);
  assert.equal(s.read().holdings[0].code,'0008Z0');
});
test('recovery preserves legacy invalid codes for review without allowing them in new saves',()=>{
  const s=store();s.read();const sheet=s.sheet('ExternalHoldings');
  sheet.appendRow(['alice','ISA','35720','현금',0,0,'saved','fixture']);
  const before=s.read();assert.equal(s.save([]).success,true);
  const snapshot=s.ctx.handleExternalHistory('alice-token').history.find(x=>x.holdings.length===1);
  assert.equal(s.ctx.handleRestoreExternalHoldings('alice-token',snapshot.snapshotId,s.read().revision,true).success,true);
  assert.notEqual(s.read().revision,before.revision);
  assert.equal(s.save(s.read().holdings).code,'STORE_INVALID');
});
