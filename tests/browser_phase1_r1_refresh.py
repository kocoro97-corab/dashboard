"""Reject stale success signals when existing US sector rows remain visible."""
import argparse
import asyncio
import json
import tempfile
from pathlib import Path

from playwright.async_api import async_playwright
from browser_performance_phase1 import BASE, ENDPOINT, FIXED_TIME, STATUS, UI_KEY, Harness, build, fixed_feeds, history_url, oracle, validate_output

TARGET = {'market':'US','scope':'industry','days':20}
SPY = history_url('SPY')


async def main(args):
    with tempfile.TemporaryDirectory() as tmp:
        artifact = Path(tmp)/'public'
        build(artifact,relay_endpoint=ENDPOINT)
        async with async_playwright() as pw:
            browser = await pw.chromium.launch(headless=True, executable_path=args.chromium)
            try:
                feeds = fixed_feeds()
                h = await Harness(browser,artifact,feeds,344).start_browser(tmp)
                try:
                    await h.page.clock.set_fixed_time(FIXED_TIME)
                    prefs=json.dumps({'market':'US','category':'industry','mode':'swing','period':'20d'})
                    await h.page.add_init_script(f"if(location.href.startsWith({json.dumps(BASE)})) "
                                                 f"localStorage.setItem({json.dumps(UI_KEY)},{json.dumps(prefs)});")
                    await h.login('sectors')
                    await h.page.wait_for_function("()=>document.querySelector('.stv2')?.dataset.analysisStage==='final'")
                    panel=h.page.locator('.stv2')
                    last=int(await panel.get_attribute('data-analysis-run'))
                    before=await h.page.evaluate(STATUS,TARGET)
                    assert before['valid'] and before['settled']
                    corrected=json.loads(feeds[SPY]['text'])
                    corrected['chart']['result'][0]['indicators']['quote'][0]['close'][-1]+=3
                    altered=dict(feeds)
                    altered[SPY]={'text':json.dumps(corrected),'delayMs':650}
                    report=[]
                    for fixture,expect in [(altered[SPY],'ready'),({'text':'{}','delayMs':650},'failed')]:
                        h.overrides[SPY]=fixture
                        await h.page.get_by_role('button',name='현재 시장 섹터·테마 새로고침',exact=True).click()
                        await h.page.wait_for_function("""old=>{const d=document.querySelector('.stv2')?.dataset;
                            return Number(d?.analysisRun)>old&&d.analysisStage==='started'}""",arg=last)
                        ident = int(await panel.get_attribute('data-analysis-run'))
                        pending=await h.page.evaluate(STATUS,TARGET)
                        assert pending['valid'] and not pending['settled']
                        assert pending['observed']==before['observed']
                        assert not await h.page.evaluate("id=>MYInvestWebPerformance.dataSnapshot().some(r=>r.analysisId===id)",ident)
                        row=await h.page.wait_for_function("""id=>{
                         const d=document.querySelector('.stv2')?.dataset;
                         return Number(d?.analysisRun)===id&&d.analysisStage==='final'&&
                           MYInvestWebPerformance.dataSnapshot().find(r=>r.analysisId===id);
                        }""",arg=ident)
                        row=await row.json_value()
                        assert row['status']==expect and row['existingValid'] is True and row['period']==20,row
                        assert row['analysisStartedAtMs']>=row['refreshRequestedAtMs']
                        assert 0<=row['analysisCompleteMs']<=row['finalDomMs']<=row['totalMs']
                        after=await h.page.evaluate(STATUS,TARGET)
                        if expect=='ready':
                            assert 0<=row['firstNewValidMs']<=row['finalDomMs']
                            assert after['observed']!=before['observed']
                            assert validate_output(after['observed'],oracle(altered,'US','industry',20))
                        else:
                            assert row['firstNewValidMs'] is None,row
                            assert after['observed']==before['observed']
                        report.append({'priorValidVisibleWhilePending':True,**row})
                        before,last=after,ident
                    assert not h.errors,h.errors
                    assert not any(r['action'] in {'nhAccounts','nhQuotes','order'} for r in h.requests)
                    print(json.dumps({'browser':browser.version,'width':344,'realProviderCalls':0,
                                      'measurements':report},indent=2))
                finally:
                    await h.close()
            finally:
                await browser.close()


if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('--chromium')
    asyncio.run(main(p.parse_args()))
