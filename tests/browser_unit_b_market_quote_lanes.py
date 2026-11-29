"""Packaged market on a synthetic US holiday, with a stalled Korean quote."""
import argparse
import asyncio
import json
import shutil
import subprocess
import tempfile
from pathlib import Path

from playwright.async_api import async_playwright
from browser_performance_phase1 import BASE, ENDPOINT, Harness, ROOT, build, fixed_feeds, history_url

KR='https://polling.finance.naver.com/api/realtime/domestic/index/KOSPI'
FX=history_url('KRW=X','1d','1d')
FUTURE=history_url('NQ=F','1d','1d')


async def run(browser,artifact,tmp,candidate):
    feeds=fixed_feeds()
    feeds[KR]={'text':json.dumps([{'closePrice':'2500','compareToPreviousClosePrice':'20'}]),'delayMs':1850}
    h=await Harness(browser,artifact,feeds,344).start_browser(tmp)
    p=h.page
    await p.clock.set_fixed_time('2026-11-26T05:10:00Z')
    pref=json.dumps({'KR':['^KS11','^KQ11','KRW=X','NQ=F','^IXIC','^GSPC','^SOX','k3','^VIX']})
    await p.add_init_script(f"if(location.href.startsWith({json.dumps(BASE)})) "
                            f"localStorage.setItem('myinvest_market_priority_v2',{json.dumps(pref)});")
    try:
        settled=asyncio.create_task(h.login('market'))
        cards=p.locator('.miv-indicator')
        await cards.filter(has_text='USD/KRW').first.locator('.miv-value').get_by_text('199',exact=True).wait_for()
        fx_visible=p.locator('.miv-indicator').filter(has_text='NASDAQ 선물').first
        await fx_visible.locator('.miv-value').get_by_text('199',exact=True).wait_for()
        slow=next(r for r in h.requests if r['url']==KR)
        if candidate: assert 'endMs' not in slow
        else: assert 'endMs' in slow
        await settled
        request=lambda u:next(r for r in h.requests if r['url']==u)
        fx,fu,kr=map(request,(FX,FUTURE,KR))
        expected={'fx_before_kr':candidate,'futures_before_kr':candidate}
        fact={'fx_before_kr':fx['endMs']<kr['endMs'],'futures_before_kr':fu['endMs']<kr['endMs']}
        assert fact==expected,(fact,fx,fu,kr)
        # The existing idle sector warmer may run after market ready. Exclude it.
        assert not any(r['url'] in {history_url('KRW=X'),history_url('NQ=F')} for r in h.requests)
        prices=await p.evaluate("()=>[Q['^KS11']?.p,Q['KRW=X']?.p,Q['NQ=F']?.p]")
        assert prices==[2500,199,199],prices
        mark=len(h.requests)
        await h.go('news')
        await p.wait_for_function("()=>document.querySelector('#pageStatus').textContent.startsWith('연결됨')")
        assert any('news.google.com' in (r['url'] or '') for r in h.requests[mark:]),h.requests[mark:]
        assert not h.errors,h.errors
        return {**fact,'before_news_quote_requests':sum(r['action']=='publicFetch' and 'range=1d' in (r['url'] or '') for r in h.requests[:mark]),
                'news_independent':True,'prices':prices,'fx_from_request_ms':fx['endMs']-fx['startMs'],
                'fx_after_kr_start_ms':fx['endMs']-kr['startMs'],'kr_duration_ms':kr['endMs']-kr['startMs']}
    finally:
        await h.close()


async def main(args):
    with tempfile.TemporaryDirectory() as temp:
        c=Path(temp)/'candidate';build(c,relay_endpoint=ENDPOINT)
        b=Path(temp)/'baseline';shutil.copytree(c,b)
        for name in ('js/page-market.js','js/market.js'):
            (b/name).write_bytes(subprocess.check_output(['git','show',f'27870ec:{name}'],cwd=ROOT))
        async with async_playwright() as pw:
            browser=await pw.chromium.launch(headless=True,executable_path=args.chromium)
            try:
                baseline=await run(browser,b,temp,False)
                candidate=await run(browser,c,temp,True)
                assert baseline['before_news_quote_requests']==candidate['before_news_quote_requests']
                print(json.dumps(dict(baseline=baseline,candidate=candidate,real_provider_calls=0),indent=2))
            finally:
                await browser.close()


if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('--chromium')
    asyncio.run(main(p.parse_args()))
