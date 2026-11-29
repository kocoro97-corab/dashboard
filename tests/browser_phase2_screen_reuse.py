"""Use packaged dashboard and synthetic loopback Worker, not the cache-only harness."""
import argparse
import asyncio
import json
import tempfile
from collections import Counter
from pathlib import Path

from playwright.async_api import async_playwright
from browser_performance_phase1 import (
    BASE, ENDPOINT, FIXED_TIME, Harness, STATUS, TRACE, UI_KEY, add_formula_probe,
    build, fixed_feeds, history_url, oracle, validate_output,
)


async def setup(browser, artifact, tmp, category, market='US'):
    feeds=fixed_feeds()
    if market=='KR' and category=='industry':
        k='https://m.stock.naver.com/api/stocks/industry/285?page=1&pageSize=100'
        group=json.loads(feeds[k]['text'])
        group['stocks'].append({**group['stocks'][0],'itemCode':'035720','stockName':'테스트 카카오'})
        group['totalCount']=3
        feeds[k]['text']=json.dumps(group)
    h=await Harness(browser,artifact,feeds,344).start_browser(tmp)
    await h.page.clock.set_fixed_time(FIXED_TIME)
    await h.page.add_init_script(TRACE+'={windowRequests:0,pairAlignments:0,comparisonWindows:0}')
    settings=json.dumps(dict(market=market,category=category,period='20d',mode='swing'))
    await h.page.add_init_script(f"if(location.href.startsWith({json.dumps(BASE)})) "
                                 f"localStorage.setItem({json.dumps(UI_KEY)},{json.dumps(settings)});")
    return h


async def end(h, greater=0, expect=None):
    predicate='''({greater,expect})=>{
      const node=document.querySelector('.stv2');
      const id=Number(node?.dataset.analysisRun);
      if(!(id>greater)||node.dataset.analysisStage!=='final')return null;
      const row=MYInvestWebPerformance.dataSnapshot().find(x=>x.analysisId===id);
      return row&&(!expect||row.status===expect)?row:null;
    }'''
    js=await h.page.wait_for_function(predicate,arg={'greater':greater,'expect':expect})
    return await js.json_value()


def chart_requests(h, after=0):
    return Counter(r['url'] for r in h.requests[after:] if 'finance/chart/' in (r['url'] or ''))


async def readout(h, group):
    optimistic={'market':'US','scope':group,'days':20}
    state=await h.page.evaluate(STATUS,optimistic)
    assert validate_output(state['observed'],oracle(h.feeds,'US',group,20)),state
    return state


async def stored_preview(browser, artifact, tmp):
    h=await setup(browser,artifact,tmp,'theme')
    try:
        await h.login('sectors');first=await end(h,expect='ready')
        await readout(h,'theme')
        cold=sum(chart_requests(h).values())
        assert cold==31
        c={'market':'US','group':'theme','period':'20d'}
        await h.page.wait_for_function('async c=>Boolean(await MYInvestFinalPublicSeriesIdbV1.readPreview(c))',arg=c)
        await h.page.clock.set_fixed_time('2026-11-17T03:10:01Z')
        prior=len(h.requests)
        spy=history_url('SPY')
        h.overrides[spy]={**h.feeds[spy],'delayMs':900}
        await h.page.reload(wait_until='domcontentloaded')
        pane=h.page.locator('.stv2-saved-preview')
        await pane.wait_for()
        assert '투자전략에 미반영' in await pane.inner_text()
        assert await h.page.evaluate(TRACE)=={'windowRequests':0,'pairAlignments':0,'comparisonWindows':0}
        assert await h.page.evaluate("()=>MYInvestWebPerformance.dataSnapshot().every(x=>x.status!=='ready')")
        refreshed=await end(h,expect='ready')
        assert await pane.count()==0
        await readout(h,'theme')
        assert sum(chart_requests(h,prior).values())==31
        traces=await h.page.evaluate(TRACE)
        assert [traces['pairAlignments'],traces['comparisonWindows']]==[0,0]
        assert refreshed['firstNewValidMs'] is not None
        assert not h.errors,h.errors
        return {'case':'expired ordinary inputs still queried, identical math reused',
                'restorePreview':1,'coldChartRequests':cold,'reloadChartRequests':31,
                'reloadCompute':traces,'actualExternalCalls':0}
    finally:
        await h.close()


async def valid_ordinary_reload(browser, artifact, tmp):
    h=await setup(browser,artifact,tmp,'theme')
    try:
        await h.login('sectors');await end(h,expect='ready')
        cold_state=await readout(h,'theme')
        cold=len(chart_requests(h))
        assert cold==31
        await h.page.wait_for_function('async()=>Boolean(await MYInvestFinalPublicSeriesIdbV1.readGeneralSector({market:"US",group:"theme"}))')
        before=len(h.requests)
        await h.page.reload(wait_until='domcontentloaded')
        reload=await end(h,expect='ready')
        ordinary=h.page.locator('.stv2-ordinary-cache')
        assert '거래소 확정·정정 승인 아님' in await ordinary.inner_text()
        assert await h.page.locator('.stv2').get_attribute('data-restored-series')=='31'
        assert await h.page.locator('.stv2').get_attribute('data-reused-pairs')=='30'
        after=await readout(h,'theme')
        assert sorted(after['observed'])==sorted(cold_state['observed'])
        assert not chart_requests(h,before)
        assert json.loads(await h.page.locator('.stv2').get_attribute('data-chart-fallback-reads')) == {}
        evidence=await h.page.evaluate("()=>MYInvestPublicSectorEvidenceV1.read({market:'US',period:'20d',symbol:'TSLA'})")
        assert len(evidence)==1 and evidence[0]['kind']=='ordinary-app-validated' and evidence[0]['period']=='20d'
        assert evidence[0]['inputsReceivedAt']==evidence[0]['analysisAt']
        trace=await h.page.evaluate(TRACE)
        assert [trace['pairAlignments'],trace['comparisonWindows']]==[0,0]
        for days in (5,60,20):
            before=len(h.requests)
            await h.page.get_by_role('button',name=f'{days}일',exact=True).click()
            target={'market':'US','scope':'theme','days':days}
            await h.page.wait_for_function('arg=>('+STATUS+')(arg).settled',arg=target)
            actual=await h.page.evaluate(STATUS,target)
            assert validate_output(actual['observed'],oracle(h.feeds,'US','theme',days))
            assert not chart_requests(h,before)
        after_switch=await h.page.evaluate(TRACE)
        assert [after_switch['pairAlignments'],after_switch['comparisonWindows']]==[0,0]
        last=await h.page.locator('.stv2').get_attribute('data-analysis-run')
        before=len(h.requests)
        await h.page.get_by_role('button',name='현재 시장 섹터·테마 새로고침',exact=True).click()
        await end(h,greater=int(last),expect='ready')
        force=await h.page.evaluate(TRACE)
        assert sum(chart_requests(h,before).values())==31
        fallback=json.loads(await h.page.locator('.stv2').get_attribute('data-chart-fallback-reads'))
        assert fallback=={'manual-no-verified-delta':31},fallback
        assert [force['pairAlignments'],force['comparisonWindows']]==[0,0]
        await readout(h,'theme')
        await h.go('market')
        await h.page.get_by_role('button',name='한국장 표시 · 미국장 전환',exact=True).click()
        await h.page.get_by_role('button',name='투자 대응 · 단타 / 스윙',exact=True).click()
        await h.page.locator('.miv-dialog').get_by_role('button',name='스윙',exact=True).click()
        count_before=len(h.requests)
        await h.page.get_by_text('산업·테마 관측 근거',exact=True).click()
        exposed=h.page.locator('.miv-public-sector-evidence')
        await exposed.get_by_text('공개 시장 관측자료',exact=False).wait_for()
        assert '(SPY)' in await exposed.inner_text()
        assert not any(r['url'] and ('TSLA?' in r['url'] or 'stocks/theme/' in r['url']) for r in h.requests[count_before:])
        assert not h.errors,h.errors
        return {'case':'valid ordinary data actual page reload and manual validation',
                'coldChartRequests':31,'reloadChartRequests':0,'reloadRestoreCount':31,
                'reloadPairComputations':0,'reloadComparisonWindows':0,
                'reloadFirstNewValidMs':reload['firstNewValidMs'],'reloadFinalDomMs':reload['finalDomMs'],
                'switchChartRequests':0,'switchPairComputations':0,'manualChartRequests':31,
                'manualUnchangedPairComputations':0,'fallbackReasons':fallback,'restoredPublicEvidence':evidence,'externalCalls':0}
    finally:
        await h.close()


async def one_expired_input(browser,artifact,tmp):
    h=await setup(browser,artifact,tmp,'theme')
    try:
        await h.login('sectors');await end(h,expect='ready')
        await h.page.wait_for_function('async()=>Boolean(await MYInvestFinalPublicSeriesIdbV1.readGeneralSector({market:"US",group:"theme"}))')
        await h.page.clock.set_fixed_time('2026-11-17T03:00:01Z')
        outcome=await h.page.evaluate('''async()=>{
          const c={market:'US',group:'theme'},db=MYInvestFinalPublicSeriesIdbV1,old=await db.readGeneralSector(c);
          const stale=old.series.map(x=>x.series.symbol==='TSLA'?{...x,readAt:x.readAt-1}:x);
          const reject=await db.rememberGeneralSector({...old,series:stale,at:Date.now()},c);
          // Advance every receipt except one, modeling a genuinely staggered build.
          const updated=old.series.map(x=>x.series.symbol==='TSLA'?x:{...x,readAt:Date.now()});
          const store=await db.rememberGeneralSector({...old,series:updated,at:Date.now()},c);
          return {reject:reject.status,store:store.status};
        }''')
        assert outcome=={'reject':'older-input','store':'stored'},outcome
        await h.page.clock.set_fixed_time('2026-11-17T03:10:00Z')
        prior=len(h.requests)
        await h.page.reload(wait_until='domcontentloaded')
        await end(h,expect='ready')
        assert chart_requests(h,prior)=={history_url('TSLA'):1},chart_requests(h,prior)
        assert await h.page.locator('.stv2').get_attribute('data-restored-series')=='30'
        trace=await h.page.evaluate(TRACE)
        assert [trace['pairAlignments'],trace['comparisonWindows']]==[0,0]
        await readout(h,'theme')
        return {'case':'expired receipt for one of 31 histories','reloadChartRequests':1,'ordinaryRecordsRestored':30,
                'newPairComputations':0,'externalCalls':0}
    finally:
        await h.close()


async def targeted_retry(browser, artifact, tmp):
    h=await setup(browser,artifact,tmp,'industry')
    try:
        broken=history_url('XLK')
        h.overrides[broken]={'text':'{}','delayMs':25}
        await h.login('sectors')
        first=await end(h,expect='partial')
        assert await h.page.locator('.stv2-table').first.locator('tr:has(td)').count()==10
        initial=await h.page.evaluate(TRACE)
        assert sum(chart_requests(h).values())==12
        await h.go('news')
        await h.page.wait_for_function("()=>!DashboardTransport.readState().running")
        h.overrides[broken]=h.feeds[broken]
        prior=len(h.requests)
        await h.go('sectors')
        await end(h,greater=first['analysisId'],expect='ready')
        assert await h.page.locator('.stv2-table').first.locator('tr:has(td)').count()==11
        assert chart_requests(h,prior)=={broken:1},chart_requests(h,prior)
        await readout(h,'industry')
        new=await h.page.evaluate(TRACE)
        delta={k:v-initial[k] for k,v in new.items()}
        assert delta=={'windowRequests':1,'pairAlignments':1,'comparisonWindows':4},delta
        assert not h.errors,h.errors
        return {'case':'real app revisit and targeted ETF recovery','initialRows':10,'recoveredRows':11,
                'revisitChartRequests':1,'revisitComputeDelta':delta,'actualExternalCalls':0}
    finally:
        await h.close()


async def subsequent_provider_change(browser, artifact, tmp):
    h=await setup(browser,artifact,tmp,'theme')
    try:
        await h.login('sectors');first=await end(h,expect='ready')
        await h.page.wait_for_function('async()=>Boolean(await MYInvestFinalPublicSeriesIdbV1.readGeneralSector({market:"US",group:"theme"}))')
        previous={'market':'US','period':'5d','symbol':'TSLA'}
        await h.page.get_by_role('button',name='5일',exact=True).click()
        await h.page.wait_for_function("c=>MYInvestPublicSectorEvidenceV1.read(c).length>0",arg=previous)
        recent=await end(h,greater=first['analysisId'],expect='ready')
        await h.page.get_by_role('button',name='20일',exact=True).click()
        await h.page.wait_for_function('arg=>('+STATUS+')(arg).settled',arg={'market':'US','scope':'theme','days':20})
        mark=await h.page.evaluate(TRACE)
        await h.page.clock.set_fixed_time('2026-11-17T03:00:01Z')
        key=history_url('TSLA')
        changed=json.loads(h.feeds[key]['text'])
        changed['chart']['result'][0]['indicators']['quote'][0]['volume'][-1]+=5
        changed['chart']['result'][0]['meta']['priceBasis']='split-adjusted'
        h.overrides[key]={'text':json.dumps(changed),'delayMs':25}
        prior=len(h.requests)
        await h.page.get_by_role('button',name='현재 시장 섹터·테마 새로고침',exact=True).click()
        await end(h,greater=recent['analysisId'],expect='ready')
        fresh=await h.page.evaluate(TRACE)
        assert sum(chart_requests(h,prior).values())==31
        assert fresh['pairAlignments']-mark['pairAlignments']==1 and fresh['comparisonWindows']-mark['comparisonWindows']==4
        await readout(h,'theme')
        old=await h.page.evaluate("c=>MYInvestPublicSectorEvidenceV1.read({...c,includeStale:true})",previous)
        ready=await h.page.evaluate("c=>MYInvestPublicSectorEvidenceV1.read({...c,period:'20d'})",previous)
        assert old[0]['state']=='source-changed' and not old[0]['rows'],old
        assert ready[0]['state']=='ready' and ready[0]['inputVersions']['TSLA']==1,ready
        return {'case':'one revalidated volume and basis change',
                'chartRequests':31,'otherPairsReused':29,'newPairComputations':1,'newComparisonWindows':4,
                'externalCalls':0,'dependentFiveDayEvidence':old[0]['state'],'readmittedTwentyDayEvidence':ready[0]['state']}
    finally:
        await h.close()


async def group_retry(browser, artifact, tmp, market, group, symbol):
    h=await setup(browser,artifact,tmp,group,market)
    try:
        url=history_url(symbol)
        h.overrides[url]={'text':'{}','delayMs':25}
        await h.login('sectors');first=await end(h,expect='partial')
        initial=await h.page.evaluate(TRACE)
        await h.go('news')
        h.overrides[url]=h.feeds[url]
        prior=len(h.requests)
        await h.go('sectors')
        await end(h,greater=first['analysisId'],expect='ready')
        assert chart_requests(h,prior)=={url:1},chart_requests(h,prior)
        state=await h.page.evaluate(STATUS,{'market':market,'scope':group,'days':20})
        assert validate_output(state['observed'],oracle(h.feeds,market,group,20)),state
        fresh=await h.page.evaluate(TRACE)
        assert fresh['pairAlignments']-initial['pairAlignments']==1
        assert fresh['comparisonWindows']-initial['comparisonWindows']==4
        return {'case':'targeted retry '+market+' '+group,'chartRequests':1,'newPairComputations':1,
                'newComparisonWindows':4,'externalCalls':0}
    finally:
        await h.close()


async def stale_quote_new_day(browser, artifact, tmp):
    h=await setup(browser,artifact,tmp,'industry')
    try:
        await h.login('sectors');first=await end(h,expect='ready')
        before=await readout(h,'industry')
        spy=history_url('SPY')
        payload=json.loads(h.feeds[spy]['text'])
        r=payload['chart']['result'][0]
        q=r['indicators']['quote'][0]
        for field in ('close','open','high','low','volume'):
            q[field].append(q[field][-1])
        q['close'][-2]=50
        q['volume'][-2]=10
        r['timestamp'].append(r['timestamp'][-1]+86400)
        r['meta']['regularMarketTime']-=60
        h.overrides[spy]={'text':json.dumps(payload),'delayMs':30}
        prior=len(h.requests)
        await h.page.get_by_role('button',name='현재 시장 섹터·테마 새로고침',exact=True).click()
        terminal=await end(h,greater=first['analysisId'],expect='failed')
        after=await readout(h,'industry')
        assert before['observed']==after['observed'] and terminal['firstNewValidMs'] is None
        assert chart_requests(h,prior)=={spy:1}
        assert '최신 확인 필요' in await h.page.locator('.stv2').inner_text()
        assert not h.errors,h.errors
        return {'case':'real app stale quote with later bar and altered history',
                'protectedRows':len(after['observed']),'newValuesPublished':0,
                'refreshChartRequests':1,'actualExternalCalls':0}
    finally:
        await h.close()


async def main(args):
    with tempfile.TemporaryDirectory() as tmp:
        artifact=Path(tmp)/'public'
        build(artifact,relay_endpoint=ENDPOINT)
        add_formula_probe(artifact)
        async with async_playwright() as pw:
            browser=await pw.chromium.launch(headless=True,executable_path=args.chromium)
            try:
                result={'chromium':browser.version,'width':344,'synthetic':True,
                        'cases':[await valid_ordinary_reload(browser,artifact,tmp),
                                 await stored_preview(browser,artifact,tmp),
                                 await one_expired_input(browser,artifact,tmp),
                                 await targeted_retry(browser,artifact,tmp),
                                 await stale_quote_new_day(browser,artifact,tmp),
                                 await subsequent_provider_change(browser,artifact,tmp),
                                 await group_retry(browser,artifact,tmp,'US','theme','TSLA'),
                                 await group_retry(browser,artifact,tmp,'KR','industry','005930.KS'),
                                 await group_retry(browser,artifact,tmp,'KR','theme','005930.KS')]}
                print(json.dumps(result,indent=2))
            finally:
                await browser.close()


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--chromium')
    asyncio.run(main(parser.parse_args()))
