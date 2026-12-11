/* Reuse the existing private SQLite transaction port (get/put/delete).
   Never bind this adapter to an unmetered D1 port or invoke expiry on startup. */
import {createHash} from 'node:crypto';
const hash=x=>createHash('sha256').update(x).digest('hex');
const stamp=x=>Number.isSafeInteger(x)&&x>0;
const rev=x=>typeof x==='string'&&/^[\w:-]{1,96}$/.test(x);
const validKey=k=>typeof k==='string'&&k.length<=512&&/^\["sector-movers-v1","[\w:-]{1,96}","(?:KR|US)","(?:NH|NAVER|DAUM|YAHOO|KRX)","\d{4}-\d\d-\d\d","regular"\]$/.test(k);
const seal=(markerKey,expiredAt,version)=>hash(JSON.stringify([markerKey,'retention-expired',expiredAt,version]));
const checked=(record,key,t,maxBytes)=>{
 if(record?.key!==key||!stamp(record.retainUntil)||!stamp(record.storedAt)||!stamp(record.observedAt)||
  record.observedAt>record.storedAt||record.storedAt>t||record.storedAt>=record.retainUntil||!rev(record.revision)||
  typeof record.payload!=='string'||Buffer.byteLength(record.payload)>maxBytes||hash(record.payload)!==record.sha256)return false;
 try{const {schema,retainUntil,snapshot}=JSON.parse(record.payload);
  const [,,market,source,tradingDay,session]=JSON.parse(key);
  return schema===2&&retainUntil===record.retainUntil&&snapshot?.final===true&&snapshot.market===market&&snapshot.source===source&&
   snapshot.tradingDay===tradingDay&&snapshot.session===session&&snapshot.revision===record.revision&&
   snapshot.observedAt===record.observedAt&&stamp(snapshot.receivedAt)&&snapshot.receivedAt>=record.observedAt&&snapshot.receivedAt<=record.storedAt;
 }catch{return false}
};
export function createMoversRetentionStore(storage,{authorize,now=Date.now,maxBytes=65536}={}){
 if(typeof storage?.transaction!=='function'||typeof authorize!=='function'||typeof now!=='function'||
    !Number.isSafeInteger(maxBytes)||maxBytes<1||maxBytes>12*1024*1024)throw new TypeError('MOVERS_RETENTION_CONFIG');
 async function perform(op,key,{authorize:guard}={},incoming,visit){
  const status=s=>({key,status:s});
  const read=state=>visit?visit(state):state;
  if(!validKey(key))return status('denied');
  const suffix=hash(key),payloadKey='sector-movers-close-v1:'+suffix,markerKey='sector-movers-expiry-v1:'+suffix;
  const rollback=Symbol();
  try{return await storage.transaction(async tx=>{
   const stop=s=>{throw {rollback,s};};
   if(typeof tx?.get!=='function'||op!=='read'&&typeof tx.put!=='function'||op==='expire'&&typeof tx.delete!=='function')stop('unavailable');
   async function gate(){
    if((op!=='expire'||guard!==undefined)&&guard?.()!==true)stop('denied');
    const at=now(), p=await authorize({op,key,at});
    const t=now();
    if(!stamp(at)||!stamp(t)||!p||p.approved!==true||p.enforcementVerified!==true||!rev(p.version)||
      !stamp(p.validUntil)||t>=p.validUntil||!stamp(p.retainUntil)||
      (op!=='expire'||guard!==undefined)&&guard?.()!==true)stop('denied');
    if(op==='expire'&&p.eraseApproved!==true)stop('denied');
    return {p,t};
   }
   const first=await gate();
   const old=await tx.get(payloadKey), marker=await tx.get(markerKey), {p,t}=await gate();
   if(first.p.version!==p.version)stop('denied');
   if(marker!==undefined){
    if(old!==undefined||marker?.schemaVersion!==1||!stamp(marker.expiredAt)||marker.expiredAt>t||!rev(marker.policyVersion)||
     marker.seal!==seal(markerKey,marker.expiredAt,marker.policyVersion))stop('corrupt');
    return op==='read'?read(status('retention-expired')):status('retention-expired');
   }
   if(old!==undefined&&!checked(old,key,t,maxBytes))stop('corrupt');
   if(op==='expire'){
    if(old===undefined)return status('missing');
    if(t<Math.min(old.retainUntil,p.retainUntil))stop('not-expired');
    await tx.put(markerKey,{schemaVersion:1,expiredAt:t,policyVersion:p.version,seal:seal(markerKey,t,p.version)});
    await tx.delete(payloadKey);
    const final=await gate();
    if(final.p.version!==p.version||final.t<Math.min(old.retainUntil,final.p.retainUntil))stop('denied');
    return op==='read'?read(status('retention-expired')):status('retention-expired');
   }
   if(t>=Math.min(p.retainUntil,old?.retainUntil??Infinity))return op==='read'?read(status('retention-expired')):status('retention-expired');
   if(op==='read')return read({...status(old===undefined?'missing':'present'),recoverUntil:Math.min(p.retainUntil,old?.retainUntil??Infinity),...(old===undefined?{}:{record:old})});
   const record={...incoming,storedAt:t};
   if(record.retainUntil>p.retainUntil||!checked(record,key,t,maxBytes))stop('denied');
   if(old!==undefined){
    if(old.sha256===record.sha256)return {...old,status:'reused'};
    if(old.revision===record.revision||old.observedAt>record.observedAt||old.retainUntil<record.retainUntil)stop('conflict');
   }
   await tx.put(payloadKey,record);
   const final=await gate();
   if(final.p.version!==p.version||record.retainUntil>final.p.retainUntil||final.t>=record.retainUntil)stop('denied');
   return {...record,status:'stored'};
  });}catch(e){return status(e?.rollback===rollback?e.s:'unavailable');}
 }
 return Object.freeze({maxBytes,
  readFinalState:(key,options)=>perform('read',key,options),
  withFinalState:(key,options,visit)=>typeof visit==='function'?perform('read',key,options,undefined,visit):Promise.resolve({key,status:'denied'}),
  commitFinal:(record,options)=>perform('write',record?.key,options,record),
  expireFinal:(key,options)=>perform('expire',key,options)});
}
