"""Actual native Chromium IndexedDB, two tabs, synthetic data only."""
import argparse
import asyncio
import json
from playwright.async_api import async_playwright
from browser_final_public_ohlcv import FIXTURE, ORIGIN, ROOT, SCRIPTS

JS = """() => {
 const db=MYInvestFinalPublicSeriesIdbV1,tech=MYInvestPublicTechnicalIndicatorsV1,now=Date.parse('2026-11-27T14:35Z'),
 day=86400000,prefix=MYInvestPublicDailyTechnicalRecordV1.FAMILY;
 function make(i,at=now-1000){
  const symbol='TEST'+i,bars=Array.from({length:25},(_,j)=>({t:now-(26-j)*day,o:10,h:22+j,l:9,c:10+j,v:100+j}));
  const dto={symbol,provider:symbol,currency:'USD',exchange:'NMS',basis:'unspecified',sessionProof:{status:'unavailable'},
   startedAt:at-500,receivedAt:at,observedAt:bars.at(-1).t,bars,analysisVersion:tech.VERSION};
  return {...dto,metrics:tech.create().detail(bars,{...dto,session:'unverified'})};
 }
 async function edit(i,transform){
  const live=await new Promise((ok,bad)=>{const r=indexedDB.open('myinvest-v2-public-final-series-v1');r.onsuccess=()=>ok(r.result);r.onerror=bad});
  try{await new Promise((ok,bad)=>{
   const tx=live.transaction('verified-daily-close','readwrite'),store=tx.objectStore('verified-daily-close'),r=store.get(prefix+'TEST'+i);
   r.onsuccess=()=>store.put(transform(r.result));tx.oncomplete=ok;tx.onerror=bad;tx.onabort=bad;
  })}finally{live.close()}
 }
 globalThis.fx={db,now,day,make,edit,prefix};
}"""


async def main(executable):
    scripts=(*SCRIPTS,'public-technical-indicators-v1','public-daily-technical-record-v1')
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(headless=True,executable_path=executable)
        try:
            ctx=await browser.new_context(service_workers='block')
            async def route(r):
                url=r.request.url
                if url==ORIGIN:
                    await r.fulfill(content_type='text/html',body=''.join(f'<script src="/{n}.js"></script>' for n in scripts))
                elif url in (ORIGIN+n+'.js' for n in scripts):
                    await r.fulfill(content_type='application/javascript',body=(ROOT/'js'/url.removeprefix(ORIGIN)).read_bytes())
                else:await r.abort()
            await ctx.route('**/*',route)
            a,b=await ctx.new_page(),await ctx.new_page()
            for tab in (a,b):
                await tab.goto(ORIGIN)
                await tab.clock.set_fixed_time('2026-11-27T14:35:00Z')
                await tab.evaluate(JS);await tab.evaluate(FIXTURE)
            results=await a.evaluate("""async()=>{
              const {db,make,now,day,edit,prefix}=fx,{make:archive,row}=fi;
              const reserved=await archive(1,[row(23,100),row(25,200)]);
              if((await db.rememberOhlcv(reserved.data,reserved.receipt)).status!=='stored')throw Error('seed archive');
              globalThis.reserved=reserved;
              for(let i=0;i<64;i++){
               const r=await db.rememberStockTechnical(make(i,i===0?now-day-1:now-1000));
               if(r.status!=='stored')throw Error(JSON.stringify([i,r]));
              }
              const put=IDBObjectStore.prototype.put;
              let quota;
              try{
               IDBObjectStore.prototype.put=function(value){if(value?.key===prefix+'TEST64')throw new DOMException('fixture quota','QuotaExceededError');return put.call(this,value)};
               quota=(await db.rememberStockTechnical(make(64,now))).status;
              }finally{IDBObjectStore.prototype.put=put}
              const recovered=(await db.rememberStockTechnical(make(64,now))).status;
              const capacity=(await db.rememberStockTechnical(make(65,now))).status;
              // A stale outer watermark on a current intact wire is not permission to evict it.
              await edit(1,r=>({...r,receivedAt:now-day-1000}));
              const tamperedCapacity=(await db.rememberStockTechnical(make(65,now))).status;
              const protectedStamp=Boolean(await db.readStockTechnical('TEST1','TEST1'));
              await edit(2,r=>({...r,wire:r.wire+'broken',receivedAt:now+1000}));
              const corruptBefore=(await db.readStockTechnical('TEST2','TEST2'))===null;
              const repaired=(await db.rememberStockTechnical(make(2,now))).status;
              const repairedRead=Boolean(await db.readStockTechnical('TEST2','TEST2'));
              const stat=await db.storageStatus(),prior=(await db.readOhlcv(fi.subject,reserved.receipt)).status;
              return {quota,recovered,capacity,tamperedCapacity,protectedStamp,corruptBefore,repaired,repairedRead,prior,stat};
            }""")
            expected=dict(quota='quota',recovered='stored',capacity='capacity-limit',tamperedCapacity='capacity-limit',
                          protectedStamp=True,corruptBefore=True,repaired='stored',repairedRead=True,prior='hit')
            assert all(results[k]==v for k,v in expected.items()),results
            assert results['stat']['technical']==64 and results['stat']['verified']==1,results
            await a.evaluate("""async()=>{
              const {db,make,edit,now}=fx;
              await edit(3,r=>({...r,wire:JSON.stringify({body:'race-corrupt',checksum:'0'.repeat(64)}),receivedAt:now+1000}));
              const digest=SubtleCrypto.prototype.digest;
              let release;const gate=new Promise(r=>release=r);
              globalThis.release=release;
              SubtleCrypto.prototype.digest=async function(alg,buf){
               if(new TextDecoder().decode(buf)==='race-corrupt'){globalThis.inRepair=true;await gate}
               return digest.call(this,alg,buf);
              };
              globalThis.race=db.rememberStockTechnical(make(3,now));
            }""")
            await a.wait_for_function('globalThis.inRepair===true')
            assert (await b.evaluate("()=>fx.db.rememberStockTechnical(fx.make(3,fx.now-100))"))['status']=='stored'
            assert (await a.evaluate('async()=>{release();return race}'))['status']=='repair-raced'
            assert await b.evaluate("async()=>(await fx.db.readStockTechnical('TEST3','TEST3'))?.data.receivedAt===fx.now-100")
            print(json.dumps(dict(results=results,two_tab_newer_write_preserved=True,real_provider_calls=0),indent=2))
        finally:
            await browser.close()


if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--chromium');asyncio.run(main(p.parse_args().chromium))
