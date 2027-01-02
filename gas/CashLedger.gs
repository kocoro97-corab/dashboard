// User-scoped cash ledger (deposits, withdrawals, dividends, distributions,
// interest, lending fees) from reviewed broker files. Same shape as TradeLedger:
// append-only per import, duplicate event ids skipped, an import can be undone
// as a whole. No orders, no broker calls; values stored as text.
// The account (book) is encoded in the event id prefix, never an account number.
const CASH_LEDGER_COLUMNS=['userId','eventId','at','kind','listingId','currency','amountMinor','label','importId','importedAt'];
const CASH_LEDGER_LIMITS={rowsPerSave:2000,rowsPerUser:20000,analysis:10000};
const CASH_LEDGER_KINDS={DEPOSIT:1,WITHDRAW:-1,DIVIDEND:1,DISTRIBUTION:1,INTEREST:1,LENDING:1,TRANSFER:0,OTHER:0};
function createCashLedger_(io){
  const signed=v=>typeof v==='string'&&/^-?(0|[1-9]\d{0,19})$/.test(v)&&v!=='-0'?v:(()=>{throw Error('CASH_INVALID')})();
  function sheet(){return io.sheet('CashLedger',CASH_LEDGER_COLUMNS)}
  function cleanLabel(v){
    if(v===undefined||v===null)return '';
    if(typeof v!=='string'||v.length>30)throw Error('CASH_INVALID');
    // Plain text only; block spreadsheet formulas and control characters.
    const s=v.replace(/[\u0000-\u001f\u007f]/g,'').trim();
    return s.replace(/^[=+@\-\s]+/,'');
  }
  function validate(rows){
    if(!Array.isArray(rows)||rows.length<1||rows.length>CASH_LEDGER_LIMITS.rowsPerSave)throw Error('CASH_INVALID');
    const seen=new Set();
    return rows.map(x=>{
      if(!x||typeof x!=='object')throw Error('CASH_INVALID');
      const id=x.id;
      if(typeof id!=='string'||!/^[A-Za-z0-9._:-]{1,128}$/.test(id)||seen.has(id))throw Error('CASH_INVALID');seen.add(id);
      if(!Object.prototype.hasOwnProperty.call(CASH_LEDGER_KINDS,x.kind))throw Error('CASH_INVALID');
      const listing=x.listingId===undefined||x.listingId===null?'':x.listingId;
      if(typeof listing!=='string'||(listing&&!/^[A-Za-z0-9._:-]{1,128}$/.test(listing)))throw Error('CASH_INVALID');
      if(!['KRW','USD'].includes(x.currency))throw Error('CASH_INVALID');
      if(!Number.isSafeInteger(x.at)||x.at<0||x.at>io.clock()+300000)throw Error('CASH_INVALID');
      const amount=signed(x.amountMinor),dir=CASH_LEDGER_KINDS[x.kind],neg=amount.charAt(0)==='-';
      if(dir===1&&(neg||amount==='0'))throw Error('CASH_INVALID');
      if(dir===-1&&!neg)throw Error('CASH_INVALID');
      return {id,at:x.at,kind:x.kind,listingId:listing,currency:x.currency,amountMinor:amount,label:cleanLabel(x.label)};
    });
  }
  // Only the sheet read needs the script lock; parsing, sorting and hashing run after it is released.
  function raw(s){return (s||sheet()).getDataRange().getValues()}
  function parse(user,values,first){
    return values.map((r,i)=>({r,index:i+first})).filter(x=>String(x.r[0])===user).map(({r,index})=>({index,
      id:String(r[1]),at:Number(r[2]),kind:String(r[3]),listingId:String(r[4]||''),currency:String(r[5]),amountMinor:String(r[6]),label:String(r[7]||''),importId:String(r[8]),importedAt:String(r[9])}));
  }
  function records(user,s){return parse(user,raw(s).slice(1),2)}
  function snapshot(user){const values=io.lock(()=>raw());return parse(user,values.slice(1),2)}
  // Adjacent rows are removed in one call, bottom first, so later row numbers stay valid.
  function removeRows(s,indexes){
    const list=indexes.slice().sort((a,b)=>b-a);
    for(let i=0;i<list.length;){let n=1;while(i+n<list.length&&list[i+n]===list[i]-n)n++;s.deleteRows(list[i]-n+1,n);i+=n}
  }
  function revision(user,rows){return io.hash('cash|'+user+'|'+rows.length+'|'+rows.map(x=>x.importId+':'+x.id).join(','))}
  function summary(user,rows){
    const imports=new Map();for(const x of rows){const e=imports.get(x.importId)||{importId:x.importId,importedAt:x.importedAt,count:0};e.count++;imports.set(x.importId,e)}
    return {revision:revision(user,rows),total:rows.length,imports:[...imports.values()].sort((a,b)=>b.importedAt.localeCompare(a.importedAt)).slice(0,10)};
  }
  function state(user){return summary(user,snapshot(user))}
  function save(user,input,expectedRevision,confirm){
    if(/^\s*[=+@-]/.test(user))throw Error('CASH_INVALID');
    const rows=validate(input);
    return io.lock(()=>{
      if(confirm!==true)throw Error('CASH_CONFIRM');
      const s=sheet(),existing=records(user,s);if(expectedRevision!==revision(user,existing))throw Error('CASH_CONFLICT');
      const known=new Set(existing.map(x=>x.id)),fresh=rows.filter(x=>!known.has(x.id));
      if(existing.length+fresh.length>CASH_LEDGER_LIMITS.rowsPerUser)throw Error('CASH_LIMIT');
      const importId='cim-'+io.uuid(),importedAt=io.now();
      let added=[];
      if(fresh.length){
        const start=s.getLastRow()+1,values=fresh.map(x=>[user,x.id,String(x.at),x.kind,x.listingId,x.currency,x.amountMinor,x.label,importId,importedAt]);
        s.getRange(start,1,values.length,CASH_LEDGER_COLUMNS.length).setNumberFormat('@');
        s.getRange(start,1,values.length,CASH_LEDGER_COLUMNS.length).setValues(values);io.flush();
        // Read back only the rows just written. Nothing else can change while the lock is held.
        added=parse(user,s.getRange(start,1,values.length,CASH_LEDGER_COLUMNS.length).getValues(),start);
      }
      if(added.length!==fresh.length||added.some((x,i)=>x.id!==fresh[i].id||x.importId!==importId))throw Error('CASH_WRITE_FAILED');
      const after=existing.concat(added);
      return {success:true,added:fresh.length,skipped:rows.length-fresh.length,importId:fresh.length?importId:null,...summary(user,after)};
    });
  }
  function undo(user,importId,expectedRevision,confirm){
    if(typeof importId!=='string'||!/^cim-[A-Za-z0-9-]{8,48}$/.test(importId))throw Error('CASH_INVALID');
    return io.lock(()=>{
      if(confirm!==true)throw Error('CASH_CONFIRM');
      const s=sheet(),existing=records(user,s);if(expectedRevision!==revision(user,existing))throw Error('CASH_CONFLICT');
      const targets=existing.filter(x=>x.importId===importId).map(x=>x.index);
      if(!targets.length)throw Error('CASH_NOT_FOUND');
      removeRows(s,targets);io.flush();
      const after=records(user,s);if(after.some(x=>x.importId===importId))throw Error('CASH_WRITE_FAILED');
      return {success:true,removed:targets.length,...summary(user,after)};
    });
  }
  // Whole ledger for in-browser calculation (memory only on the client).
  function all(user){
    const rows=snapshot(user).sort((a,b)=>a.at-b.at||a.id.localeCompare(b.id)),recent=rows.slice(-CASH_LEDGER_LIMITS.analysis);
    return {success:true,schemaVersion:1,...summary(user,rows),truncated:recent.length<rows.length,asOf:io.clock(),
      events:recent.map(x=>({id:x.id,at:x.at,kind:x.kind,listingId:x.listingId||null,currency:x.currency,amountMinor:x.amountMinor,label:x.label}))};
  }
  return {validate,save,undo,all,state};
}
let CASH_LEDGER_INSTANCE;
function cashLedger_(){
  if(!CASH_LEDGER_INSTANCE)CASH_LEDGER_INSTANCE=createCashLedger_({
    sheet:externalStoreSheet_,
    hash:text=>Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,text).map(b=>('0'+(b&255).toString(16)).slice(-2)).join(''),
    uuid:()=>Utilities.getUuid(),now:()=>new Date().toISOString(),clock:()=>Date.now(),lock:securityWithLock_,
    flush:()=>{if(typeof SpreadsheetApp!=='undefined')SpreadsheetApp.flush()}
  });
  return CASH_LEDGER_INSTANCE;
}
function cashLedgerError_(error){
  const messages={CASH_CONFIRM:'저장 전 확인이 필요합니다.',CASH_CONFLICT:'다른 화면에서 입출금 기록이 바뀌었습니다. 다시 조회한 뒤 저장하세요.',CASH_LIMIT:'입출금 기록 저장 한도를 넘었습니다.',CASH_INVALID:'저장할 입출금 형식이 올바르지 않습니다. 기존 기록은 유지됩니다.',CASH_NOT_FOUND:'되돌릴 업로드를 찾지 못했습니다.'};
  const raw=String(error&&error.message||''),code=Object.prototype.hasOwnProperty.call(messages,raw)?raw:'CASH_WRITE_FAILED';
  return jsonResponse({success:false,code:code,layer:'storage',message:messages[code]||'입출금 기록 처리 실패. 다시 조회해 확인하세요.'});
}
function handleCashLedger_(action,body){
  const user=sessionUser_(body.token);if(!user)return jsonResponse({success:false,code:'AUTH_REQUIRED',message:'다시 로그인하세요.'});
  try{
    const ledger=cashLedger_();
    if(action==='cashLedgerState')return jsonResponse({success:true,...ledger.state(user)});
    if(action==='cashLedgerAll')return jsonResponse(ledger.all(user));
    if(action==='cashLedgerSave')return jsonResponse(ledger.save(user,body.events,body.expectedRevision,body.confirmReplace));
    if(action==='cashLedgerUndo')return jsonResponse(ledger.undo(user,body.importId,body.expectedRevision,body.confirmReplace));
    return jsonResponse({success:false,code:'CASH_INVALID'});
  }catch(error){return cashLedgerError_(error)}
}

// Upload format patterns per user: column names -> standard fields, summary
// labels -> categories, image header words. Rules only, never account values.
// One row per user, JSON stored as text, revision-checked.
const IMPORT_PATTERN_COLUMNS=['userId','revision','updatedAt','patterns'];
const IMPORT_PATTERN_LIMITS={patterns:30,bytes:40000,headers:40,rules:40,words:20,accounts:10,text:40};
function createImportPatterns_(io){
  const TEXT=/^[^=+@\-\u0000-\u001f][^\u0000-\u001f]{0,39}$/,ID=/^[A-Za-z0-9-]{1,64}$/;
  const FIELDS={trade:['date','side','code','name','qty','price','gross','fee','tax','settle','realDate'],hold:['name','code','qty','avg','cost','market','currency']};
  const KINDS=['BUY','SELL','CANCEL','deposit','withdraw','dividend','distribution','interest','lending','transfer','other','IGNORE'];
  const text=(v,optional)=>{if(optional&&(v===''||v===undefined))return '';if(typeof v!=='string'||!TEXT.test(v))throw Error('PATTERN_INVALID');return v};
  const list=(v,max,f)=>{if(v===undefined)return [];if(!Array.isArray(v)||v.length>max)throw Error('PATTERN_INVALID');return v.map(f)};
  function cleanOne(p){
    if(!p||typeof p!=='object'||Array.isArray(p))throw Error('PATTERN_INVALID');
    if(typeof p.id!=='string'||!/^u-[a-z0-9]{6,20}$/.test(p.id))throw Error('PATTERN_INVALID');
    const kind=p.kind==='image'?'image':p.kind==='file'?'file':null,type=p.type==='hold'?'hold':p.type==='trade'?'trade':null;if(!kind||!type)throw Error('PATTERN_INVALID');
    const out={id:p.id,kind,type,broker:text(p.broker,true),title:text(p.title,true),accountIds:list(p.accountIds,IMPORT_PATTERN_LIMITS.accounts,x=>{if(typeof x!=='string'||!ID.test(x))throw Error('PATTERN_INVALID');return x}),
      updatedAt:Number.isSafeInteger(p.updatedAt)&&p.updatedAt>0?p.updatedAt:(()=>{throw Error('PATTERN_INVALID')})()};
    if(kind==='image'){out.words=list(p.words,IMPORT_PATTERN_LIMITS.words,x=>text(x));return out}
    out.headers=list(p.headers,IMPORT_PATTERN_LIMITS.headers,x=>text(x));
    const map={};for(const k of Object.keys(p.map||{})){if(!FIELDS[type].includes(k))throw Error('PATTERN_INVALID');const v=p.map[k];map[k]=Array.isArray(v)?list(v,4,x=>text(x)):text(v)}
    out.map=map;const rules={},keys=Object.keys(p.rules||{});if(keys.length>IMPORT_PATTERN_LIMITS.rules)throw Error('PATTERN_INVALID');
    for(const k of keys){text(k);if(!KINDS.includes(p.rules[k]))throw Error('PATTERN_INVALID');rules[k]=p.rules[k]}
    out.rules=rules;return out;
  }
  function sheet(){return io.sheet('ImportPatterns',IMPORT_PATTERN_COLUMNS)}
  function row(user){const values=sheet().getDataRange().getValues();for(let i=1;i<values.length;i++)if(String(values[i][0])===user)return {index:i+1,revision:String(values[i][1]),patterns:String(values[i][3]||'[]')};return null}
  function read(user){return io.lock(()=>{const r=row(user);let patterns=[];try{patterns=r?JSON.parse(r.patterns):[]}catch{patterns=[]}return {success:true,revision:r?r.revision:'none',patterns:Array.isArray(patterns)?patterns:[]}})}
  function save(user,input,expectedRevision,confirm){
    if(/^\s*[=+@-]/.test(user))throw Error('PATTERN_INVALID');
    if(!Array.isArray(input)||input.length>IMPORT_PATTERN_LIMITS.patterns)throw Error('PATTERN_INVALID');
    const patterns=input.map(cleanOne);if(new Set(patterns.map(x=>x.id)).size!==patterns.length)throw Error('PATTERN_INVALID');
    const json=JSON.stringify(patterns);if(json.length>IMPORT_PATTERN_LIMITS.bytes)throw Error('PATTERN_INVALID');
    return io.lock(()=>{
      if(confirm!==true)throw Error('PATTERN_CONFIRM');
      const r=row(user);if((r?r.revision:'none')!==expectedRevision)throw Error('PATTERN_CONFLICT');
      const revision=io.hash(user+'|'+json+'|'+io.now()).slice(0,24),values=[[user,revision,io.now(),json]],s=sheet(),at=r?r.index:s.getLastRow()+1;
      s.getRange(at,1,1,IMPORT_PATTERN_COLUMNS.length).setNumberFormat('@');s.getRange(at,1,1,IMPORT_PATTERN_COLUMNS.length).setValues(values);io.flush();
      const after=row(user);if(!after||after.revision!==revision)throw Error('PATTERN_WRITE_FAILED');
      return {success:true,revision,count:patterns.length};
    });
  }
  return {read,save,cleanOne};
}
let IMPORT_PATTERNS_INSTANCE;
function importPatterns_(){
  if(!IMPORT_PATTERNS_INSTANCE)IMPORT_PATTERNS_INSTANCE=createImportPatterns_({
    sheet:externalStoreSheet_,
    hash:text=>Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,text).map(b=>('0'+(b&255).toString(16)).slice(-2)).join(''),
    now:()=>new Date().toISOString(),lock:securityWithLock_,flush:()=>{if(typeof SpreadsheetApp!=='undefined')SpreadsheetApp.flush()}
  });
  return IMPORT_PATTERNS_INSTANCE;
}
function handleImportPatterns_(action,body){
  const user=sessionUser_(body.token);if(!user)return jsonResponse({success:false,code:'AUTH_REQUIRED',message:'다시 로그인하세요.'});
  try{
    if(action==='importPatternsRead')return jsonResponse(importPatterns_().read(user));
    if(action==='importPatternsSave')return jsonResponse(importPatterns_().save(user,body.patterns,body.expectedRevision,body.confirmReplace));
    return jsonResponse({success:false,code:'PATTERN_INVALID'});
  }catch(error){
    const messages={PATTERN_CONFIRM:'저장 전 확인이 필요합니다.',PATTERN_CONFLICT:'다른 화면에서 형식 패턴이 바뀌었습니다.',PATTERN_INVALID:'형식 패턴이 올바르지 않습니다.'};
    const raw=String(error&&error.message||''),code=Object.prototype.hasOwnProperty.call(messages,raw)?raw:'PATTERN_WRITE_FAILED';
    return jsonResponse({success:false,code:code,layer:'storage',message:messages[code]||'형식 패턴 저장 실패'});
  }
}
