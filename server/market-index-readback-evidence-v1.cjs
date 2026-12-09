'use strict';
// Review-only correlation. The trusted host supplies the response from its
// existing authenticated reader and the exact row observed by that request.
// This comparator does not authenticate, query, serve HTTP, or persist data.
const {createHash}=require('node:crypto');
const {snapshotKey}=require('./routed-macro-collection-v1.cjs');
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const instant=x=>Number.isSafeInteger(x)&&x>0;
const digest=x=>createHash('sha256').update(x).digest('hex');
const same=(a,b,keys)=>keys.every(k=>a?.[k]===b?.[k]);
const dimensions=['kind','market','venue','listing','currency','basis'];
const scopeOf=t=>JSON.stringify([t.market,t.venue,t.listing,t.currency,t.basis,t.sessionId,t.tradingDay]);
const result=(status)=>Object.freeze({status});
function correlateIndexReadback({writer,target,httpStatus,view,snapshot,at}={}){
 if(httpStatus===401||httpStatus===403)return result('AUTH_DENIED');
 if(httpStatus===undefined||httpStatus===null)return result('NOT_OBSERVED');
 if(httpStatus!==200)return result('READ_UNVERIFIED');
 if(writer?.receiptRecorded!==true||writer.status!=='saved'||writer.evidence?.receiptVerified!==true||
    writer.evidence?.storageVerified!==true)return result('WRITER_RECEIPT_UNVERIFIED');
 const w=writer.evidence;
 if(!target||target.kind!=='index'||!['KR','US'].includes(target.market)||target.session!=='regular'||
    ![...dimensions,'sessionId','tradingDay'].every(k=>typeof target[k]==='string'&&target[k].length>0&&target[k].length<=96)||
    !instant(at)||!instant(w.scheduledAt)||!instant(w.storedAt)||w.storedAt<w.scheduledAt||w.storedAt>at||
    !instant(w.receivedAt)||w.receivedAt>w.storedAt||
    !hex(w.sha256)||!hex(w.sourceContentHash)||w.revision!==w.sha256||w.kind!=='index-conditional-write'||
    w.cadenceScope!==scopeOf(target)||w.tradingDay!==target.tradingDay||
    !/^[A-Za-z0-9._:-]{1,96}$/.test(w.runId??''))return result('SCOPE_UNVERIFIED');
 if(view?.success!==true||view.canonical!==false||view.status!=='saved-reference'||view.dataset!=='indices'||
    view.market!==target.market||!Array.isArray(view.data?.items)||view.data.items.length>12)
  return result('READ_UNVERIFIED');
 const matches=view.data.items.filter(item=>same(item?.target,target,dimensions));
 if(matches.length!==1||!matches[0].data||!snapshot)return result('READ_NOT_OBSERVED');
 if(snapshot.key!==snapshotKey(target)||!hex(snapshot.sha256)||typeof snapshot.payload!=='string'||
    Buffer.byteLength(snapshot.payload,'utf8')>4096||digest(snapshot.payload)!==snapshot.sha256)return result('INTEGRITY_UNVERIFIED');
 let row;
 try{row=JSON.parse(snapshot.payload);}catch{return result('INTEGRITY_UNVERIFIED');}
 if(!row||row.verified!==true||!same(row,target,[...dimensions,'session','sessionId','tradingDay']))
  return result('SCOPE_UNVERIFIED');
 const {target:display,data}=matches[0];
 if(display.session!=='REGULAR'||display.sessionId!==row.sessionId||
    !same(data,row,['provider','price','observedAt','receivedAt','storedAt','tradingDay']))
  return result('DISPLAY_UNVERIFIED');
 if(snapshot.sha256!==w.sha256)return result('DIFFERENT_REVISION');
 const {receivedAt,storedAt,...source}=row;
 if(!instant(row.observedAt)||!instant(receivedAt)||!instant(storedAt)||
    row.observedAt>receivedAt||receivedAt>storedAt||storedAt>w.storedAt||receivedAt!==w.receivedAt||
    digest(JSON.stringify(source))!==w.sourceContentHash)return result('INTEGRITY_UNVERIFIED');
 return result('MATCHED');
}
module.exports=Object.freeze({correlateIndexReadback});
