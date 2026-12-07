// DEV opt-in only. Call from the existing authenticated private archive branch.
import {createSheetsArchiveReader,createCombinedArchiveReader} from './sheets-archive-reader.mjs';
const ID=/^[A-Za-z0-9_-]{20,128}$/;
export function sheetsEnabled(env,{dedicated,loginOwner}={}) {
 const flag=env.MYINVEST_NEWS_SHEETS_ENABLED;
 if(flag===undefined||flag==='false')return false;
 if(flag!=='true'||!dedicated||!loginOwner||env.MYINVEST_PRIVATE_BRIEFINGS!=='true'||!ID.test(env.MYINVEST_NEWS_ARCHIVE_SHEET_ID??'')||env.MYINVEST_NEWS_ARCHIVE_SHEET_ID===env.MYINVEST_NEWS_FOLDER_ID)throw new Error('RELAY_CONFIG_INVALID');
 return true;
}
// A single request-wide bound for the opt-in combined reader. No persistent
// signal shared across users or requests. The existing Worker auth/GATE flow
// remains outside this archive-only bound. An in-flight shared token mint can
// finish independently; the timed-out request cannot use it or start new GETs.
const unavailable=()=>({success:false,layer:'gas',code:'PRIVATE_BRIEFING_ARCHIVE_UNAVAILABLE'});
const ARCHIVE_DEADLINE_MS=25000;
function abortable(operation,signal){
 if(signal.aborted)return Promise.reject(signal.reason);
 return new Promise((resolve,reject)=>{
  const aborted=()=>reject(signal.reason);
  signal.addEventListener('abort',aborted,{once:true});
  Promise.resolve().then(()=>{if(signal.aborted)throw signal.reason;return operation()}).then(resolve,reject).finally(()=>signal.removeEventListener('abort',aborted));
 });
}
export function createConfiguredArchiveReader({env,config,fetcher=fetch,getToken,legacyFactory,sheetsFactory=createSheetsArchiveReader,now=Date.now,deadlineMs=ARCHIVE_DEADLINE_MS}={}) {
 if(typeof legacyFactory!=='function'||typeof getToken!=='function')throw new TypeError('archive configuration');
 const enabled=sheetsEnabled(env,config);
 const opts={folderId:env.MYINVEST_NEWS_FOLDER_ID,fetcher,getToken,now};
 if(!enabled)return legacyFactory(opts);
 if(!Number.isSafeInteger(deadlineMs)||deadlineMs<1||deadlineMs>ARCHIVE_DEADLINE_MS)throw new TypeError('archive deadline');
 return async function read(request){
  const controller=new AbortController(),signal=controller.signal;
  const timer=setTimeout(()=>controller.abort(new Error('archive deadline')),deadlineMs);
  const scoped={...opts,getToken:()=>abortable(getToken,signal),fetcher:(url,init={})=>abortable(()=>fetcher(url,{...init,signal:init.signal?AbortSignal.any([signal,init.signal]):signal}),signal)};
  try{
   return await abortable(async()=>{
    const legacy=legacyFactory(scoped);
    const sheets=sheetsFactory({...scoped,spreadsheetId:env.MYINVEST_NEWS_ARCHIVE_SHEET_ID,sheetId:0,tab:'Archive'});
    return createCombinedArchiveReader({legacy,sheets})(request);
   },signal);
  }catch{return unavailable()}
  finally{clearTimeout(timer);controller.abort(new Error('archive request closed'))}
 };
}
