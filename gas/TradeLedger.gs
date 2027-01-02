// User-scoped trade ledger from reviewed broker files. Append-only per import,
// duplicate trade ids skipped, an import can be undone as a whole. No orders,
// no broker calls; values are stored as text to block spreadsheet formulas.
const TRADE_LEDGER_COLUMNS=['userId','tradeId','at','listingId','currency','side','quantity','priceMinor','grossMinor','feeMinor','taxMinor','importId','importedAt'];
const TRADE_LEDGER_LIMITS={rowsPerSave:2000,rowsPerUser:20000,page:25,analysis:5000};
function createTradeLedger_(io){
  const minor=v=>v===null||v===undefined||v===''?null:typeof v==='string'&&/^(0|[1-9]\d{0,19})$/.test(v)?v:(()=>{throw Error('LEDGER_INVALID')})();
  function sheet(){return io.sheet('TradeLedger',TRADE_LEDGER_COLUMNS)}
  function validate(rows){
    if(!Array.isArray(rows)||rows.length<1||rows.length>TRADE_LEDGER_LIMITS.rowsPerSave)throw Error('LEDGER_INVALID');
    const seen=new Set();
    return rows.map(x=>{
      if(!x||typeof x!=='object')throw Error('LEDGER_INVALID');
      const id=x.id,listing=x.listingId;
      if(typeof id!=='string'||!/^[A-Za-z0-9._:-]{1,128}$/.test(id)||seen.has(id))throw Error('LEDGER_INVALID');seen.add(id);
      if(typeof listing!=='string'||!/^[A-Za-z0-9._:-]{1,128}$/.test(listing))throw Error('LEDGER_INVALID');
      if(!['KRW','USD'].includes(x.currency)||!['BUY','SELL'].includes(x.side))throw Error('LEDGER_INVALID');
      if(!Number.isSafeInteger(x.at)||x.at<0||x.at>io.clock()+300000)throw Error('LEDGER_INVALID');
      if(!Number.isSafeInteger(x.quantity)||x.quantity<1)throw Error('LEDGER_INVALID');
      const gross=minor(x.grossMinor);if(gross===null||gross==='0')throw Error('LEDGER_INVALID');
      return {id,at:x.at,listingId:listing,currency:x.currency,side:x.side,quantity:x.quantity,priceMinor:minor(x.priceMinor),grossMinor:gross,feeMinor:minor(x.feeMinor),taxMinor:minor(x.taxMinor)};
    });
  }
  // Only the sheet read needs the script lock; parsing, sorting and hashing run after it is released.
  function raw(s){return (s||sheet()).getDataRange().getValues()}
  function parse(user,values,first){
    return values.map((r,i)=>({r,index:i+first})).filter(x=>String(x.r[0])===user).map(({r,index})=>({index,
      id:String(r[1]),at:Number(r[2]),listingId:String(r[3]),currency:String(r[4]),side:String(r[5]),quantity:Number(r[6]),
      priceMinor:r[7]===''?null:String(r[7]),grossMinor:String(r[8]),feeMinor:r[9]===''?null:String(r[9]),taxMinor:r[10]===''?null:String(r[10]),importId:String(r[11]),importedAt:String(r[12])}));
  }
  function records(user,s){return parse(user,raw(s).slice(1),2)}
  function snapshot(user){const values=io.lock(()=>raw());return parse(user,values.slice(1),2)}
  // Adjacent rows are removed in one call, bottom first, so later row numbers stay valid.
  function removeRows(s,indexes){
    const list=indexes.slice().sort((a,b)=>b-a);
    for(let i=0;i<list.length;){let n=1;while(i+n<list.length&&list[i+n]===list[i]-n)n++;s.deleteRows(list[i]-n+1,n);i+=n}
  }
  function revision(user,rows){return io.hash(user+'|'+rows.length+'|'+rows.map(x=>x.importId+':'+x.id).join(','))}
  function summary(user,rows){
    const imports=new Map();for(const x of rows){const e=imports.get(x.importId)||{importId:x.importId,importedAt:x.importedAt,count:0};e.count++;imports.set(x.importId,e)}
    return {revision:revision(user,rows),total:rows.length,imports:[...imports.values()].sort((a,b)=>b.importedAt.localeCompare(a.importedAt)).slice(0,10)};
  }
  function state(user){return summary(user,snapshot(user))}
  function save(user,input,expectedRevision,confirm){
    if(/^\s*[=+@-]/.test(user))throw Error('LEDGER_INVALID');
    const rows=validate(input);
    return io.lock(()=>{
      if(confirm!==true)throw Error('LEDGER_CONFIRM');
      const s=sheet(),existing=records(user,s);if(expectedRevision!==revision(user,existing))throw Error('LEDGER_CONFLICT');
      const known=new Set(existing.map(x=>x.id)),fresh=rows.filter(x=>!known.has(x.id));
      if(existing.length+fresh.length>TRADE_LEDGER_LIMITS.rowsPerUser)throw Error('LEDGER_LIMIT');
      const importId='imp-'+io.uuid(),importedAt=io.now();
      let added=[];
      if(fresh.length){
        const start=s.getLastRow()+1,values=fresh.map(x=>[user,x.id,String(x.at),x.listingId,x.currency,x.side,String(x.quantity),x.priceMinor??'',x.grossMinor,x.feeMinor??'',x.taxMinor??'',importId,importedAt]);
        s.getRange(start,1,values.length,TRADE_LEDGER_COLUMNS.length).setNumberFormat('@');
        s.getRange(start,1,values.length,TRADE_LEDGER_COLUMNS.length).setValues(values);io.flush();
        // Read back only the rows just written. Nothing else can change while the lock is held.
        added=parse(user,s.getRange(start,1,values.length,TRADE_LEDGER_COLUMNS.length).getValues(),start);
      }
      if(added.length!==fresh.length||added.some((x,i)=>x.id!==fresh[i].id||x.importId!==importId))throw Error('LEDGER_WRITE_FAILED');
      const after=existing.concat(added);
      return {success:true,added:fresh.length,skipped:rows.length-fresh.length,importId:fresh.length?importId:null,...summary(user,after)};
    });
  }
  function undo(user,importId,expectedRevision,confirm){
    if(typeof importId!=='string'||!/^imp-[A-Za-z0-9-]{8,48}$/.test(importId))throw Error('LEDGER_INVALID');
    return io.lock(()=>{
      if(confirm!==true)throw Error('LEDGER_CONFIRM');
      const s=sheet(),existing=records(user,s);if(expectedRevision!==revision(user,existing))throw Error('LEDGER_CONFLICT');
      const targets=existing.filter(x=>x.importId===importId).map(x=>x.index);
      if(!targets.length)throw Error('LEDGER_NOT_FOUND');
      removeRows(s,targets);io.flush();
      const after=records(user,s);if(after.some(x=>x.importId===importId))throw Error('LEDGER_WRITE_FAILED');
      return {success:true,removed:targets.length,...summary(user,after)};
    });
  }
  function filtered(rows,filters){
    const f=filters&&typeof filters==='object'?filters:{};
    const from=Number.isSafeInteger(f.from)?f.from:0,to=Number.isSafeInteger(f.to)?f.to:8640000000000000;
    const side=['BUY','SELL'].includes(f.side)?f.side:null,market=['KR','US'].includes(f.market)?f.market:null,listing=typeof f.listingId==='string'&&f.listingId?f.listingId:null;
    return rows.filter(x=>x.at>=from&&x.at<to&&(!side||x.side===side)&&(!market||(market==='KR'?x.currency==='KRW':x.currency==='USD'))&&(!listing||x.listingId===listing)).sort((a,b)=>b.at-a.at||a.id.localeCompare(b.id));
  }
  function read(user,{offset=0,pageSize=TRADE_LEDGER_LIMITS.page,filters={},revision:expected}={}){
    if(!Number.isSafeInteger(offset)||offset<0||pageSize!==TRADE_LEDGER_LIMITS.page)throw Error('LEDGER_INVALID');
    const all=snapshot(user),rev=io.hash(revision(user,all)+'|'+JSON.stringify(filters||{}));
    if(offset&&expected!==rev)return {success:true,status:'stale',reason:'REVISION_CHANGED'};
    const rows=filtered(all,filters),asOf=io.clock(),page=rows.slice(offset,offset+pageSize);
    return {success:true,status:'ready',schemaVersion:1,revision:rev,total:rows.length,asOf,expiresAt:asOf+30000,nextOffset:offset+page.length<rows.length?offset+page.length:null,
      rows:page.map(x=>({id:x.id,at:x.at,listingId:x.listingId,currency:x.currency,side:x.side,quantity:x.quantity,priceMinor:null,grossMinor:x.grossMinor,feeMinor:x.feeMinor,taxMinor:x.taxMinor}))};
  }
  // Whole ledger for in-browser analysis (memory only on the client).
  function all(user){
    const rows=snapshot(user).sort((a,b)=>a.at-b.at||a.id.localeCompare(b.id)),recent=rows.slice(-TRADE_LEDGER_LIMITS.analysis);
    return {success:true,schemaVersion:1,...summary(user,rows),truncated:recent.length<rows.length,asOf:io.clock(),trades:recent.map(x=>({id:x.id,at:x.at,listingId:x.listingId,currency:x.currency,side:x.side,quantity:x.quantity,priceMinor:x.priceMinor,grossMinor:x.grossMinor,feeMinor:x.feeMinor,taxMinor:x.taxMinor,importId:x.importId}))};
  }
  return {validate,save,undo,read,all,state};
}
let TRADE_LEDGER_INSTANCE;
function tradeLedger_(){
  if(!TRADE_LEDGER_INSTANCE)TRADE_LEDGER_INSTANCE=createTradeLedger_({
    sheet:externalStoreSheet_,
    hash:text=>Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,text).map(b=>('0'+(b&255).toString(16)).slice(-2)).join(''),
    uuid:()=>Utilities.getUuid(),now:()=>new Date().toISOString(),clock:()=>Date.now(),lock:securityWithLock_,
    flush:()=>{if(typeof SpreadsheetApp!=='undefined')SpreadsheetApp.flush()}
  });
  return TRADE_LEDGER_INSTANCE;
}
function tradeLedgerError_(error){
  const messages={LEDGER_CONFIRM:'저장 전 확인이 필요합니다.',LEDGER_CONFLICT:'다른 화면에서 원장이 바뀌었습니다. 다시 조회한 뒤 저장하세요.',LEDGER_LIMIT:'원장 저장 한도를 넘었습니다.',LEDGER_INVALID:'저장할 체결 형식이 올바르지 않습니다. 기존 원장은 유지됩니다.',LEDGER_NOT_FOUND:'되돌릴 업로드를 찾지 못했습니다.'};
  const raw=String(error&&error.message||''),code=Object.prototype.hasOwnProperty.call(messages,raw)?raw:'LEDGER_WRITE_FAILED';
  return jsonResponse({success:false,code:code,layer:'storage',message:messages[code]||'원장 처리 실패. 기존 원장을 다시 조회해 확인하세요.'});
}
function handleTradeLedger_(action,body){
  const user=sessionUser_(body.token);if(!user)return jsonResponse({success:false,code:'AUTH_REQUIRED',message:'다시 로그인하세요.'});
  try{
    const ledger=tradeLedger_();
    if(action==='tradeLedgerState')return jsonResponse({success:true,...ledger.state(user)});
    if(action==='tradeLedgerRead')return jsonResponse(ledger.read(user,{offset:body.offset,pageSize:body.pageSize,filters:body.filters,revision:body.revision}));
    if(action==='tradeLedgerAll')return jsonResponse(ledger.all(user));
    if(action==='tradeLedgerSave')return jsonResponse(ledger.save(user,body.trades,body.expectedRevision,body.confirmReplace));
    if(action==='tradeLedgerUndo')return jsonResponse(ledger.undo(user,body.importId,body.expectedRevision,body.confirmReplace));
    return jsonResponse({success:false,code:'LEDGER_INVALID'});
  }catch(error){return tradeLedgerError_(error)}
}
