"""Packaged dev browser/real IDB, no external providers or accounts."""
import argparse
import asyncio
import json
import tempfile
from pathlib import Path
from playwright.async_api import async_playwright
from browser_phase2_screen_reuse import setup, end, chart_requests
from browser_performance_phase1 import build, ENDPOINT

SCRIPT="""async()=>{
 const codec=MYInvestSectorPublicPreviewV1,store=MYInvestFinalPublicSeriesIdbV1;
 const c={market:'US',group:'theme',period:'20d'};
 codec.clearGeneralMemo();
 const result=await Promise.all(['5d','20d','60d'].map(period=>store.readGeneralSector({...c,period})));
 if(result.some(x=>!x)||result.some(x=>x!==result[0]))throw Error('miss');
 const validated=codec.generalMemoCounts();
 const bind=await Promise.all(result.map(x=>codec.evidenceBinding(x.series)));
 const binding=codec.generalMemoCounts();
 const key=codec.generalKey(c);
 // Rewrite only this synthetic browser's IndexedDB, simulating another tab.
 const idb=await new Promise((ok,bad)=>{const request=indexedDB.open('myinvest-v2-public-final-series-v1');request.onsuccess=()=>ok(request.result);request.onerror=bad});
 await new Promise((ok,bad)=>{
  const tx=idb.transaction('verified-daily-close','readwrite'),table=tx.objectStore('verified-daily-close'),read=table.get(key);
  read.onsuccess=()=>table.put({...read.result,wire:read.result.wire+'broken'});
  tx.oncomplete=ok;tx.onerror=bad;
 });
 idb.close();
 const corrupted=await store.readGeneralSector(c);
 const packed=structuredClone(result[0]);packed.at+=1000;
 const put=IDBObjectStore.prototype.put;
 let denied;
 try{
  IDBObjectStore.prototype.put=function(value,key){
   if(value?.key===codec.generalKey(c))throw new DOMException('fixture quota','QuotaExceededError');
   return put.call(this,value,key);
  };
  denied=await store.rememberGeneralSector(packed,c);
 }finally{IDBObjectStore.prototype.put=put}
 const storage=await store.storageStatus();
 const written=await store.rememberGeneralSector(packed,c),recovered=await store.storageStatus();
 return {validated,binding,rejectedCorruption:corrupted===null,sameBinding:bind.every(x=>x===bind[0]),
  quotaReported:denied.status==='quota'&&storage.latestOrdinaryIssue==='quota'&&storage.latestWrite===null,
  recoveryReported:written.status==='stored'&&!recovered.latestOrdinaryIssue&&recovered.blockedOrdinaryKinds===0};
}"""

REPAIR="""async()=>{
 const codec=MYInvestSectorPublicPreviewV1,store=MYInvestFinalPublicSeriesIdbV1;
 const criteria={market:'US',group:'theme'},key=codec.generalKey(criteria);
 const original=await store.readGeneralSector(criteria,{now:Date.now()+1000});
 const db=await new Promise((ok,bad)=>{const request=indexedDB.open('myinvest-v2-public-final-series-v1');request.onsuccess=()=>ok(request.result);request.onerror=bad});
 const get=()=>new Promise((ok,bad)=>{
  const req=db.transaction('verified-daily-close').objectStore('verified-daily-close').get(key);
  req.onsuccess=()=>ok(req.result);req.onerror=bad;
 });
 const write=row=>new Promise((ok,bad)=>{
  const tx=db.transaction('verified-daily-close','readwrite');
  tx.objectStore('verified-daily-close').put(row);tx.oncomplete=ok;tx.onerror=bad;
 });
 try{
  const intact=await get(), candidate=structuredClone(original);
  const elevated={...intact,received:original.at+86400000};
  await write(elevated);
  const blocked=await store.rememberGeneralSector(candidate,criteria);
  const intactPreserved=blocked.status==='unchanged'&&(await get()).wire===intact.wire;
  await write({...elevated,wire:JSON.stringify({body:'tampered',hash:'0'.repeat(64)})});
  const miss=(await store.readGeneralSector(criteria))===null;
  const recovered=await store.rememberGeneralSector(candidate,criteria);
  const repaired=recovered.status==='stored'&&(await store.readGeneralSector(criteria,{now:Date.now()+1000}))?.at===candidate.at;
  const poison={...elevated,wire:JSON.stringify({body:'checksum_failure',hash:'0'.repeat(64)})};
  await write(poison);
  const originalDigest=crypto.subtle.digest;
  let indeterminate;
  try{
   crypto.subtle.digest=function(kind,bytes){
    if(new TextDecoder().decode(bytes)==='checksum_failure')return Promise.reject(Error('fixture digest unavailable'));
    return originalDigest.call(this,kind,bytes);
   };
   indeterminate=await store.rememberGeneralSector(candidate,criteria);
  }finally{crypto.subtle.digest=originalDigest}
  const hashFailurePreserved=indeterminate.status==='unchanged'&&(await get()).wire===poison.wire;
  let raced;
  try{
   crypto.subtle.digest=async function(kind,bytes){
    if(new TextDecoder().decode(bytes)==='checksum_failure')
     await write(elevated); // Simulates a second tab winning between read and CAS.
    return originalDigest.call(this,kind,bytes);
   };
   raced=await store.rememberGeneralSector(candidate,criteria);
  }finally{crypto.subtle.digest=originalDigest}
  return {intactPreserved, miss, repaired, hashFailurePreserved,racedPreserved:raced.status==='repair-raced'&&(await get()).wire===elevated.wire};
 }finally{db.close()}
}"""

async def main(args):
 with tempfile.TemporaryDirectory() as tmp:
  artifact=Path(tmp)/'candidate';build(artifact,relay_endpoint=ENDPOINT)
  async with async_playwright() as pw:
   browser=await pw.chromium.launch(headless=True,executable_path=args.chromium)
   h=await setup(browser,artifact,tmp,'theme')
   try:
    await h.login('sectors');await end(h,expect='ready')
    await h.page.wait_for_function("async()=>!!await MYInvestFinalPublicSeriesIdbV1.readGeneralSector({market:'US',group:'theme'})")
    offset=len(h.requests)
    stats=await h.page.evaluate(SCRIPT)
    assert stats['validated']['validationRuns']==1 and stats['validated']['memoHits']==2,stats
    assert stats['binding']['bindingRuns']==1 and stats['binding']['bindingHits']==2,stats
    assert stats['rejectedCorruption'] and stats['sameBinding'] and stats['quotaReported'] and stats['recoveryReported'],stats
    repairs=await h.page.evaluate(REPAIR)
    assert all(repairs.values()),repairs
    assert not chart_requests(h,offset),h.requests[offset:]
    print(json.dumps({'synthetic':True,'realProviderCalls':0,**stats,'repair':repairs},indent=2))
   finally:
    await h.close();await browser.close()

if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('--chromium')
 asyncio.run(main(p.parse_args()))
