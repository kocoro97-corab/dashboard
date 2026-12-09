'use strict';
const {createDailySeriesStore}=require('./daily-series-store.cjs');
const {createDailyCadenceStore}=require('./daily-cadence-store.cjs');
const {createUnifiedDailyHost}=require('./unified-daily-host.cjs');

// Reuse private transactional store. No delete is exposed by this service.
function withoutDelete(storage){
 return {transaction(fn){return storage.transaction(tx=>{
  if(typeof tx?.get!=='function'||typeof tx.put!=='function')throw Error('DAILY_STORAGE_PORT');
  return fn(Object.freeze({get:k=>tx.get(k),put:(k,v)=>tx.put(k,v),
   async getMany(keys){
    if(!Array.isArray(keys)||keys.length>32)throw Error('DAILY_STORAGE_RANGE');
    if(typeof tx.getMany==='function')return tx.getMany(keys);
    const rows=[];for(const k of keys)rows.push(await tx.get(k));return rows;
   }
  }));
 });}};
}
function createDailyCollectionService(storage,options={}){
 if(options.enabled!==true)return Object.freeze({
  async tick(){return {status:'disabled',results:[]};},
  async readSaved(){return {status:'denied'};}
 });
 const {now=Date.now,authorizeSeries,authorizeCadence,loadNhRetention,...host}=options;
 if(typeof storage?.transaction!=='function'||typeof authorizeSeries!=='function'||typeof authorizeCadence!=='function'||
    host.readNhRange!==undefined&&typeof loadNhRetention!=='function')throw Error('DAILY_AUTHORIZED_PORTS_REQUIRED');
 const adapter=withoutDelete(storage);
 const store=createDailySeriesStore(adapter,{now,authorize:authorizeSeries,loadNhRetention});
 const cadenceStore=createDailyCadenceStore(adapter,{now,authorize:authorizeCadence,
  verifyStored:(tx,key,proof,_,claim)=>store.verifyStored(tx,key,proof,claim.lastAttemptAt)});
 return createUnifiedDailyHost({...host,enabled:true,now,store,cadenceStore});
}
module.exports=Object.freeze({createDailyCollectionService});
