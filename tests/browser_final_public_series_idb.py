"""Local-only Chromium test for the public finalized price cache."""
import argparse
import asyncio
import json
from pathlib import Path
from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parents[1]
ORIGIN = 'http://localhost:18771/'
SCRIPTS = ('exchange-session-proof', 'data-freshness-policy-v1', 'final-public-series-policy-v1',
           'final-public-series-record-v1', 'final-public-analysis-record-v1', 'final-daily-revision-v2',
           'final-public-ohlcv-record-v1', 'final-public-series-idb-v1')
FIXTURE = r"""() => {
 const closeAt=Date.parse('2026-11-27T18:00:00Z');
 const session={market:'US',date:'2026-11-27',kind:'early-close',verified:true,source:'NYSE',closeAt};
 const expectedDates=['2026-11-25','2026-11-27'];
 const criteria={market:'US',symbol:'SPY',latestSession:session,expectedDates,
  sourceRevision:'r1',analysisVersion:'s1'};
 const series={market:'US',symbol:'SPY',schedule:session,receivedAt:closeAt+300000,
  meta:{symbol:'SPY',currency:'USD',exchangeName:'PCX',instrumentType:'ETF',exchangeTimezoneName:'America/New_York',
   regularMarketTime:closeAt/1000,currentTradingPeriod:{regular:{start:closeAt/1000-12600,end:closeAt/1000}},
   regularMarketPrice:999},timestamps:expectedDates.map(d=>Date.parse(d+'T14:30:00Z')/1000),
  closes:[100,110],holdings:['synthetic-private-data']};
 globalThis.fr={criteria,series,cache:MYInvestFinalPublicSeriesIdbV1,
  options:r=>({...criteria,sourceRevision:r})};
}"""
INSPECT = r"""(alter)=>new Promise((resolve,reject)=>{
 const req=indexedDB.open('myinvest-v2-public-final-series-v1',1);
 req.onsuccess=()=>{
  const db=req.result,tx=db.transaction('verified-daily-close',alter?'readwrite':'readonly');
  const store=tx.objectStore('verified-daily-close');
  const rows=store.getAll();let output;
  rows.onsuccess=()=>{
   output=rows.result.filter(x=>x.wire);
   if(alter){
    const target=output.find(x=>x.key.includes('"r1"'));
    const wire=JSON.parse(target.wire);wire.body=wire.body.replace('[100,110]','[100,150]');
    store.put({...target,wire:JSON.stringify(wire)});
   }
  };
  tx.oncomplete=()=>{db.close();resolve(output)};
  tx.onabort=()=>{db.close();reject(tx.error)};
 };
 req.onerror=()=>reject(req.error);
})"""

async def setup(page):
    await page.goto(ORIGIN)
    await page.evaluate(FIXTURE)

async def main(chromium):
    outcomes = []
    async with async_playwright() as p:
        browser = await p.chromium.launch(executable_path=chromium, headless=True)
        try:
            ctx = await browser.new_context(service_workers='block')
            async def route(r):
                url = r.request.url
                if url == ORIGIN:
                    html = ''.join(f'<script src="/{s}.js"></script>' for s in SCRIPTS)
                    await r.fulfill(content_type='text/html', body=html)
                elif url in (ORIGIN + s + '.js' for s in SCRIPTS):
                    await r.fulfill(content_type='application/javascript',
                                    body=(ROOT / 'js' / url.removeprefix(ORIGIN)).read_bytes())
                else:
                    await r.abort()
            await ctx.route('**/*', route)
            page = await ctx.new_page()
            await setup(page)
            assert await page.evaluate("async()=>await fr.cache.remember(fr.series,fr.criteria)") == {'status':'stored'}
            await page.reload()
            await page.evaluate(FIXTURE)
            read = await page.evaluate("async()=>await fr.cache.read(fr.criteria)")
            assert read['status'] == 'hit' and read['record']['closes'] == [100,110]
            assert await page.evaluate("async()=>await fr.cache.read({...fr.criteria,force:true})") == {'status':'miss'}
            outcomes.append('reload-and-manual-refresh')
            second = await ctx.new_page()
            await setup(second)
            conflict = await second.evaluate("""async()=>[
             await fr.cache.remember(fr.series,fr.criteria),
             await fr.cache.remember({...fr.series,closes:[100,111]},fr.criteria)]""")
            assert conflict == [{'status':'unchanged'}, {'status':'conflict'}]
            statuses = await asyncio.gather(*(tab.evaluate(
                """async value=>await fr.cache.remember({...fr.series,closes:[100,value]},fr.options('r2'))""", val)
                for tab, val in ((page,115), (second,116))))
            assert sorted(x['status'] for x in statuses) == ['conflict','stored']
            rows = await page.evaluate(INSPECT, True)
            assert 'synthetic-private-data' not in str(rows) and 'regularMarketPrice' not in str(rows)
            assert await second.evaluate("async()=>await fr.cache.read(fr.criteria)") == {'status':'miss'}
            assert await second.evaluate("async()=>await fr.cache.read(fr.options('r3'))") == {'status':'miss'}
            outcomes.append('atomic-cross-tab-conflict-and-tamper-miss')
            limits = await page.evaluate("""async()=>{
             const {cache,series,options}=fr;
             const statuses=[];const real=Date.now;const t=real();
             Date.now=()=>t;
             try{
              for(let i=0;i<65;i++)statuses.push((await cache.remember(series,options('x'+i))).status);
              Date.now=()=>t+61000;
              for(let i=0;i<64;i++)await cache.remember(series,options('y'+i));
              Date.now=()=>t+122000;
              for(let i=0;i<4;i++)await cache.remember(series,options('z'+i));
              return [statuses.filter(x=>x==='stored').length,statuses.slice(-3)];
             }finally{Date.now=real}
            }""")
            assert limits == [62,['write-limit']*3], limits
            rows = await page.evaluate(INSPECT, False)
            assert len(rows) == 128 and {r['ordinal'] for r in rows} == set(range(5,133))
            outcomes.append('persisted-write-budget-and-atomic-fifo-cap')
            await page.evaluate("""()=>{
             const proto=IDBObjectStore.prototype,add=proto.add,now=Date.now;
             globalThis.restoreQuotaTest=()=>{proto.add=add;Date.now=now};
             Date.now=()=>now()+183000;
             proto.add=function(value){
              if(this.name==='verified-daily-close')throw new DOMException('fixture quota','QuotaExceededError');
              return add.call(this,value);
             };
            }""")
            try:
                outcome = await page.evaluate("async()=>await fr.cache.remember(fr.series,fr.options('quota'))")
                assert outcome == {'status':'quota'}, outcome
                remaining = await page.evaluate(INSPECT, False)
                assert len(remaining) == 128 and {r['ordinal'] for r in remaining} == set(range(5,133))
                outcomes.append('injected-quota-real-transaction-rollback')
            finally:
                await page.evaluate("restoreQuotaTest()")
            # Browser availability failures are misses, not swallowed market errors.
            await page.evaluate("Object.defineProperty(window,'indexedDB',{get(){throw Error('fixture blocked')}})")
            assert await page.evaluate("async()=>await fr.cache.read(fr.criteria)") == {'status':'miss'}
            assert await page.evaluate("async()=>await fr.cache.remember(fr.series,fr.criteria)") == {'status':'unavailable'}
            outcomes.append('blocked-storage-safe-fallback')
            isolated = await browser.new_context(service_workers='block')
            provider_calls=[]
            async def route_analysis(r):
                if r.request.url.startswith(ORIGIN+'fixture/chart/'):
                    provider_calls.append(r.request.url.rsplit('/',1)[-1])
                    await r.fulfill(content_type='application/json',body='{"close":100}')
                else:
                    await route(r)
            await isolated.route('**/*',route_analysis)
            cache_page=await isolated.new_page()
            await cache_page.goto(ORIGIN)
            reset = r'''() => {
             const criteria={market:'US',group:'theme',day:'2026-11-27',verified:true,
               sessionMarket:'US',sessionDay:'2026-11-27',manifestDigest:'d'.repeat(64),analysisVersion:'a1',
               closedAt:1795802400000,expected:[['tech'],['tech'],['tech'],['tech']]};
             const value={market:'US',group:'theme',day:criteria.day,manifestDigest:criteria.manifestDigest,
              analysisVersion:criteria.analysisVersion,status:'ready',producedAt:criteria.closedAt+300000,
              privateAccountNumber:'fixture-private',windows:[1,5,20,60].map(period=>({period,expectedCount:1,
               rows:[{id:'tech',change:period/10,relative:period/20,observedCount:5,asOf:criteria.day,accountName:'fixture-private'}]})),
              features:[{id:'XNAS:TEST',inputDigest:'a'.repeat(64),lastClose:100,lastVolume:12}]};
             globalThis.storedAnalysis={criteria,value,store:MYInvestFinalPublicSeriesIdbV1};
            }'''
            await cache_page.evaluate(reset)
            run = r'''async (trigger)=>{
             const {criteria,value,store}=storedAnalysis;
             const result=await store.readAnalysis({...criteria,trigger});
             if(result.status==='hit')return [0,result.record.windows.map(w=>w.rows[0].change)];
             // Test-only handler using synthetic chart responses, not a change to
             // the live dashboard or an actual vendor request.
             const raw=await Promise.all(Array.from({length:31},(_,i)=>fetch('/fixture/chart/'+i).then(r=>r.json())));
             if(raw.length!==31)throw Error('FIXTURE_INCOMPLETE');
             await store.rememberAnalysis(value,criteria);
             return [4,value.windows.map(w=>w.rows[0].change)];
            }'''
            assert await cache_page.evaluate(run,'entry')==[4,[.1,.5,2,6]]
            assert len(provider_calls)==31
            await cache_page.reload()
            await cache_page.evaluate(reset)
            assert await cache_page.evaluate(run,'reload')==[0,[.1,.5,2,6]]
            assert len(provider_calls)==31
            await cache_page.evaluate('''async()=>{
             const {criteria,value,store}=storedAnalysis;
             const miss=await store.readAnalysis({...criteria,market:'KR',sessionMarket:'KR'});
             const changed=await store.readAnalysis({...criteria,manifestDigest:'a'.repeat(64)});
             const unknown=await store.readAnalysis({...criteria,verified:false});
             const incomplete=await store.rememberAnalysis({...value,status:'partial'},criteria);
             const wrong=await store.rememberAnalysis(value,{...criteria,expected:[['other'],...criteria.expected.slice(1)]});
             const hit=await store.readAnalysis(criteria);
             if([miss,changed,unknown].some(x=>x.status!=='miss')||incomplete.status!=='ineligible'||wrong.status!=='ineligible'||
                hit.status!=='hit'||JSON.stringify(hit).includes('fixture-private')||!Object.isFrozen(hit.record.windows[0].rows[0]))
              throw Error('ANALYSIS_CACHE_VALIDATION_FAILED')
            }''')
            assert await cache_page.evaluate(run,'manual')==[4,[.1,.5,2,6]]
            assert len(provider_calls)==62
            await isolated.close()
            outcomes.append('analysis-bundle-reload-zero-with-confirmed-manifest')
            return {'chromium':browser.version,'synthetic':True,'passed':outcomes,
                    'analysisHarness':{'chartRequests':{'cold':31,'reload':0,'manual':31},
                    'windowAnalyses':{'cold':4,'reload':0,'manual':4},'realVendorRequests':0}}
        finally:
            await browser.close()

if __name__ == '__main__':
    arg = argparse.ArgumentParser()
    arg.add_argument('--chromium')
    opts = arg.parse_args()
    print(json.dumps(asyncio.run(main(opts.chromium))))
