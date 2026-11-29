"""Isolated real IndexedDB coverage for verified synthetic OHLCV receipts."""
import argparse
import asyncio
import json
from pathlib import Path
from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parents[1]
ORIGIN='http://localhost:18782/'
SCRIPTS=('exchange-session-proof','data-freshness-policy-v1','final-public-series-policy-v1',
         'final-public-series-record-v1','final-public-analysis-record-v1','sector-public-preview-v1',
         'final-daily-revision-v2','final-public-ohlcv-record-v1','final-public-series-idb-v1')

FIXTURE = r'''() => {
 const codec=MYInvestFinalPublicOhlcvRecordV1,db=MYInvestFinalPublicSeriesIdbV1;
 const subject={market:'US',instrument:'XNAS:FIXTURE',currency:'USD',source:'fixture-verifier'};
 const row=(d,n,v=10)=>({day:'2026-11-'+d,open:n,high:n+1,low:n-1,close:n,volume:v});
 const marks={correctionConfirmed:true,adjustmentConfirmed:true,fullBasisRebuild:true};
 const make=async(revision,rows,other={})=>{
  const data=await codec.canonical({...subject,revision,rows,basis:'raw',adjustmentVersion:'v1',...other});
  return {data,receipt:{verified:true,subject:MYInvestFinalDailyRevisionV2.scope(data),digest:data.digest,
    revision,basis:data.basis,adjustmentVersion:data.adjustmentVersion,tradingDays:data.rows.map(x=>x.day)}};
 };
 globalThis.fi={codec,db,subject,row,marks,make};
}'''

async def main(executable):
    async with async_playwright() as p:
        browser=await p.chromium.launch(headless=True,executable_path=executable)
        try:
            ctx=await browser.new_context(service_workers='block')
            async def route(r):
                url=r.request.url
                if url==ORIGIN:
                    await r.fulfill(content_type='text/html',
                        body=''.join(f'<script src="/{name}.js"></script>' for name in SCRIPTS))
                elif url in (ORIGIN+name+'.js' for name in SCRIPTS):
                    await r.fulfill(content_type='application/javascript',
                        body=(ROOT/'js'/url.removeprefix(ORIGIN)).read_bytes())
                else:
                    await r.abort()
            await ctx.route('**/*',route)
            one=await ctx.new_page()
            two=await ctx.new_page()
            for tab in (one,two):
                await tab.goto(ORIGIN);await tab.evaluate(FIXTURE)
            seeded=await one.evaluate('''async()=>{
              const {db,make,subject,row}=fi;
              const first=await make(1,[row(23,100),row(25,200)]);
              const s=await db.rememberOhlcv({...first.data,quoteObservedAt:7,accountId:'private-fixture'},first.receipt);
              const added=[row(24,150),row(27,300)];
              const second=await make(2,[first.data.rows[0],added[0],first.data.rows[1],added[1]]);
              const d=await db.rememberOhlcvDelta(subject,{baseRevision:1,baseDigest:first.data.digest,rows:added},second.receipt);
              const stale=await make(3,[row(23,50),row(24,60),row(25,200),row(27,300),row(30,400)]);
              const rejected=await db.rememberOhlcv(stale.data,stale.receipt);
              const stored=await db.readOhlcv(subject,second.receipt);
              const back=await db.readOhlcv(subject,first.receipt,{priorOnly:true});
              return {s:s.status,decision:d.decision.changes.map(x=>x.kind),rejected:rejected.reason,
                current:stored.record.rows.map(x=>x.close),prior:back.record.rows.map(x=>x.close),
                missingProof:(await db.readOhlcv(subject,null)).status,
                wrongDigest:(await db.readOhlcv(subject,{...second.receipt,digest:'1'.repeat(64)})).status,
                force:(await db.readOhlcv(subject,second.receipt,{force:true})).status,
                privateLeak:JSON.stringify(stored).includes('private-fixture')};
            }''')
            assert seeded=={'s':'stored','decision':['fill','append'],'rejected':'CORRECTION_UNCONFIRMED',
               'current':[100,150,200,300],'prior':[100,200],'missingProof':'miss',
               'wrongDigest':'miss','force':'miss','privateLeak':False},seeded
            await one.reload();await one.evaluate(FIXTURE)
            await one.evaluate('''async()=>{
              const {db,make,row}=fi;
              const data=await make(3,[row(23,100,21),row(24,150),row(25,200),row(27,300)]);
              const old=SubtleCrypto.prototype.digest;
              let release;
              const wait=new Promise(resolve=>release=resolve);
              globalThis.releaseRace=release;
              SubtleCrypto.prototype.digest=async function(name,raw){
                const body=new TextDecoder().decode(raw);
                if(body.startsWith('{"schema":1,')&&JSON.parse(body).current?.revision===3){
                  globalThis.delayedRevisionReady=true;await wait;
                }
                return old.call(this,name,raw);
              };
              globalThis.race=db.rememberOhlcv(data.data,{...data.receipt,correctionConfirmed:true});
            }''')
            await one.wait_for_function('window.delayedRevisionReady===true')
            winner=await two.evaluate('''async()=>{
              const {db,make,row}=fi;
              const c=await make(4,[row(23,100,99),row(24,150),row(25,200),row(27,300)]);
              return db.rememberOhlcv(c.data,{...c.receipt,correctionConfirmed:true});
            }''')
            assert winner['status']=='stored' and winner['decision']['changes'][0]['fields']==['volume'],winner
            loser=await one.evaluate('async()=>{releaseRace();return race}')
            assert loser=={'status':'conflict'},loser
            restored=await two.evaluate('''async()=>{
              const {db,make,row,subject,marks}=fi;
              const old=await make(2,[row(23,100),row(24,150),row(25,200),row(27,300)]);
              const fourth=await make(4,[row(23,100,99),row(24,150),row(25,200),row(27,300)]);
              const fifth=await make(5,[row(23,50,99),row(24,75),row(25,100),row(27,150)],
                 {basis:'split-adjusted',adjustmentVersion:'split-a2'});
              const conflict=await db.rememberOhlcv(old.data,old.receipt);
              const stable=await db.readOhlcv(subject,fourth.receipt);
              const prior=await db.readOhlcv(subject,old.receipt,{priorOnly:true});
              const blocked=await db.rememberOhlcv(fifth.data,{...fifth.receipt,correctionConfirmed:true});
              const basis=await db.rememberOhlcv(fifth.data,{...fifth.receipt,...marks});
              const wrongMarket=await db.readOhlcv({...subject,market:'KR',currency:'KRW'},fifth.receipt);
              return {rollback:conflict.reason,currentVolume:stable.record.rows[0].volume,
                previousVolume:prior.record.rows[0].volume,unconfirmedBasis:blocked.reason,
                basis:basis.decision.status,crossMarket:wrongMarket.status};
            }''')
            assert restored=={'rollback':'SOURCE_REVISION_REGRESSION','currentVolume':99,'previousVolume':10,
                  'unconfirmedBasis':'BASIS_CHANGE_UNCONFIRMED','basis':'rebase','crossMarket':'miss'},restored
            await one.reload();await one.evaluate(FIXTURE)
            archive=await one.evaluate('''async()=>{
              const {db,make,subject}=fi;
              const clean={...subject,instrument:'XNAS:LONG'};
              const rows=Array.from({length:401},(_,i)=>{
                const n=100+i;return {day:new Date(Date.UTC(2024,0,1+i)).toISOString().slice(0,10),
                  open:n,high:n+1,low:n-1,close:n,volume:1000+i}
              });
              const prior=await make(1,rows.slice(0,400),clean),next=await make(2,rows,clean);
              const old=await db.rememberOhlcv(prior.data,prior.receipt);
              const newState=await db.rememberOhlcvDelta(clean,{baseRevision:1,baseDigest:prior.data.digest,rows:rows.slice(400)},next.receipt);
              window.longTest={clean,prior:prior.receipt,next:next.receipt};
              return [old.status,newState.status,newState.decision?.changes?.[0]?.kind];
            }''')
            assert archive==['stored','stored','append'],archive
            receipt=await one.evaluate('window.longTest')
            await two.reload();await two.evaluate(FIXTURE)
            after=await two.evaluate('''async({clean,prior,next})=>{
              const {db}=fi;
              const a=await db.readOhlcv(clean,next),b=await db.readOhlcv(clean,prior,{priorOnly:true});
              return [a.status,a.record.rows.length,a.record.rows.at(-1).day,b.status,b.record.rows.length,
                (await db.readOhlcv(clean,null)).status];
            }''',receipt)
            assert after==['hit',401,'2025-02-04','prior-only',400,'miss'],after
            await two.clock.install()
            await two.clock.fast_forward(120001)
            budget=await two.evaluate('''async()=>{
              const {db,make,row,subject}=fi;
              for(let i=0;i<db.MAX_WRITES_PER_MINUTE;i++){
                const v=await make(1,[row(25,100)],{...subject,instrument:'XNAS:FILL'+i});
                if((await db.rememberOhlcv(v.data,v.receipt)).status!=='stored') return ['fill-failed',i];
              }
              const target=await make(1,[row(25,100)],{...subject,instrument:'XNAS:RETRY'});
              const cancel=await make(1,[row(25,100)],{...subject,instrument:'XNAS:CANCEL'});
              const denied=await db.rememberOhlcv(target.data,target.receipt);
              const timer=window.setTimeout;
              window.waitingWrites=0;
              window.setTimeout=function(fn,ms,...args){
                if(ms>5000)waitingWrites++;
                return timer(fn,ms,...args);
              };
              window.retryJob=db.rememberOhlcv(target.data,target.receipt,{retryOnBudget:true});
              window.cancelSignal=new AbortController();
              window.cancelJob=db.rememberOhlcv(cancel.data,cancel.receipt,{retryOnBudget:true,signal:cancelSignal.signal});
              window.dbTargets={subject:cancel.data,proof:cancel.receipt};
              return [denied.status,denied.retryAfterMs>0,denied.retryAfterMs<=60000];
            }''')
            assert budget==['write-limit',True,True],budget
            await two.wait_for_function('()=>window.waitingWrites===2')
            await two.evaluate('cancelSignal.abort()')
            assert (await two.evaluate('window.cancelJob'))['status']=='cancelled'
            await two.clock.fast_forward(60001)
            retry_result=await two.evaluate('window.retryJob')
            cancelled=await two.evaluate('async()=>fi.db.readOhlcv(dbTargets.subject,dbTargets.proof)')
            assert retry_result['status']=='stored' and cancelled['status']=='miss',(retry_result,cancelled)
            await two.clock.fast_forward(60001)
            protection=await two.evaluate('''async({clean,prior,next})=>{
              const {db,make,row,subject}=fi;
              let stored=0,last;
              for(let i=0;i<db.MAX_WRITES_PER_MINUTE;i++){
                const v=await make(1,[row(25,100)],{...subject,instrument:'XNAS:OVER'+i});
                last=await db.rememberOhlcv(v.data,v.receipt);
                if(last.status==='capacity-limit')break;
                if(last.status!=='stored')return {unexpected:last};
                stored++;
              }
              return {stored,nextNewKey:last.status,kept:(await db.readOhlcv(clean,next)).record.rows.length,
                 recovery:(await db.readOhlcv(clean,prior,{priorOnly:true})).record.rows.length};
            }''',receipt)
            assert protection['nextNewKey']=='capacity-limit' and protection['kept']==401 and protection['recovery']==400,protection
            diagnostics=await two.evaluate('()=>fi.db.storageStatus()')
            assert diagnostics['verified']==128 and diagnostics['latestWrite']=='capacity-limit',diagnostics
            lost=await browser.new_context(service_workers='block')
            await lost.route('**/*',route)
            blank=await lost.new_page()
            await blank.goto(ORIGIN);await blank.evaluate(FIXTURE)
            isolated=await blank.evaluate('''async({clean,next})=>{
              const {db,make}=fi;
              const before=await db.readOhlcv(clean,next),empty=await db.storageStatus();
              const rows=Array.from({length:1600},(_,i)=>{
                const n=100+i;return {day:new Date(Date.UTC(2020,0,1+i)).toISOString().slice(0,10),
                  open:n,high:n+1,low:n-1,close:n,volume:1000+i};
              });
              const actual=await make(1,rows,clean);
              const unproven=await db.rememberOhlcv(actual.data,null);
              const recovered=await db.rememberOhlcv(actual.data,actual.receipt);
              const hit=await db.readOhlcv(clean,actual.receipt);
              return {empty:empty.verified,missing:before.status,unproven:unproven.status,
                recovered:recovered.status,count:hit.record.rows.length};
            }''',receipt)
            assert isolated=={'empty':0,'missing':'miss','unproven':'ineligible','recovered':'stored','count':1600},isolated
            await lost.close()
            return {'chromium':browser.version,'realProviderRequests':0,'fixtureReceipts':True,
                    'seedDeltaAndReject':seeded,'crossTab':{'winner':winner,'loser':loser},'basisAndRestore':restored,'archive401':{'write':archive,'reload':after},'retryWriteBudget':{'first':budget,'retry':retry_result['status'],'cancel':cancelled['status']},'capacityProtection':protection,'storageDiagnostics':diagnostics,'newProfile':isolated}
        finally:
            await browser.close()


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--chromium')
    print(json.dumps(asyncio.run(main(parser.parse_args().chromium)),indent=2))
