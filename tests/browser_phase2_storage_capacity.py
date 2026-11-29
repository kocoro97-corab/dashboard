"""Measure existing bounded local storage, without changing retention or contacting a market."""
import argparse
import asyncio
import json
from pathlib import Path

from playwright.async_api import async_playwright

from browser_final_public_ohlcv import ROOT, ORIGIN, SCRIPTS

SEED = r"""symbols => {
 const codec=MYInvestFinalPublicOhlcvRecordV1, db=MYInvestFinalPublicSeriesIdbV1;
 const start=Date.UTC(2024,0,1);
 const rows=Array.from({length:400},(_,i)=>({day:new Date(start+i*86400000).toISOString().slice(0,10),
   open:129.2712,high:131.7624,low:127.2343,close:129.9674,volume:365847283+i}));
 const identities=[...symbols.map(instrument=>({market:'US',instrument,currency:'USD'})),
  ...Array.from({length:60},(_,i)=>({market:'KR',currency:'KRW',instrument:'KRX:'+String(i+1).padStart(6,'0')})),
  {market:'KR',currency:'KRW',instrument:'KRX:^KS11'}];
 const make=async(subject,revision=1)=>{
  const data=await codec.canonical({...subject,revision,source:'fixture-archive',basis:'raw',
    adjustmentVersion:'a1',rows:revision===1?rows:rows.map((row,i)=>i===0?{...row,volume:row.volume+1}:row)});
  const proof={verified:true,subject:MYInvestFinalDailyRevisionV2.scope(data),digest:data.digest,revision,
   basis:data.basis,adjustmentVersion:data.adjustmentVersion,tradingDays:data.rows.map(r=>r.day),
   correctionConfirmed:revision>1};
  return {data,proof};
 };
 window.capacity={identities,make,db};
}"""


async def main(chromium):
    universe=json.loads((ROOT/'data/us-theme-instruments.json').read_text())
    symbols=sorted({'SPY',*('XNAS:'+r['symbol'] for theme in universe['themes'] for r in theme['instruments']),
                    *'XLK XLF XLE XLV XLI XLY XLP XLC XLU XLB XLRE'.split()})
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(executable_path=chromium,headless=True)
        try:
            ctx=await browser.new_context(service_workers='block')
            async def route(r):
                url=r.request.url
                if url==ORIGIN:
                    await r.fulfill(content_type='text/html',body=''.join(f'<script src="/{s}.js"></script>' for s in SCRIPTS))
                elif url in (ORIGIN+s+'.js' for s in SCRIPTS):
                    await r.fulfill(content_type='application/javascript',body=(ROOT/'js'/url.removeprefix(ORIGIN)).read_bytes())
                else:
                    await r.abort()
            await ctx.route('**/*',route)
            page=await ctx.new_page()
            await page.goto(ORIGIN);await page.evaluate(SEED,symbols)
            first=await page.evaluate('''async()=>{
             const {identities,make,db}=capacity,now=Date.now,t=now(),results=[],pending=[];
             try {
              Date.now=()=>t;
              for(const id of identities){
               const {data,proof}=await make(id);
               const s=(await db.rememberOhlcv(data,proof)).status;results.push(s);
               if(s==='write-limit')pending.push(id);
              }
              Date.now=()=>t+61000;
              const drained=[];
              for(const id of pending){
               const {data,proof}=await make(id);
               drained.push((await db.rememberOhlcv(data,proof)).status);
              }
              Date.now=()=>t+122000;
              const versions=[];
              for(const id of [identities[0],identities.at(-1)]){
               const {data,proof}=await make(id,2);
               versions.push((await db.rememberOhlcv(data,proof)).status);
              }
              return {first:results.filter(x=>x==='stored').length,deferred:pending.length,
               drained:drained.filter(x=>x==='stored').length,versions};
             } finally {Date.now=now}
            }''')
            assert first=={'first':64,'deferred':39,'drained':39,'versions':['stored','stored']},first
            await page.reload();await page.evaluate(SEED,symbols)
            reopened=await page.evaluate('''async()=>{
             const {identities,make,db}=capacity;
             const active=await Promise.all(identities.map(async(id,i)=>{
              const {data,proof}=await make(id,i===0||i===identities.length-1?2:1);
              const got=await db.readOhlcv(data,proof);
              return got.record?.rows.length===400&&got.record.digest===data.digest;
             }));
             const old=await Promise.all([identities[0],identities.at(-1)].map(async(id)=>{
              const {data,proof}=await make(id);
              const got=await db.readOhlcv(data,proof,{priorOnly:true});
              return got.record?.digest===data.digest;
             }));
             return {intact:active.filter(Boolean).length,rollback:old.filter(Boolean).length};
            }''')
            assert reopened=={'intact':103,'rollback':2},reopened
            return {'chromium':browser.version,'fixtureRowsPerHistory':400,'realProviderCalls':0,
                    'calibration':'mixed-market identity-bound fixture; simulated minute boundaries',
                    'writes':first,'reopen':reopened}
        finally:
            await browser.close()


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--chromium')
    print(json.dumps(asyncio.run(main(parser.parse_args().chromium)),indent=2))
