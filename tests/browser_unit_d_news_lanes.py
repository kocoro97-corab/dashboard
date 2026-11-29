"""Packaged synthetic browser A/B with one delayed, malformed RSS response."""
import argparse, asyncio, json, shutil, subprocess, tempfile
from pathlib import Path
from urllib.parse import quote
from playwright.async_api import async_playwright
from browser_performance_phase1 import ENDPOINT, FIXED_TIME, Harness, ROOT, build, fixed_feeds

def url(q):
    return 'https://news.google.com/rss/search?q='+quote(q,safe="~()*!.'")+'&hl=ko&gl=KR&ceid=KR:ko'

FAST=url('코스피 OR 증시 OR 나스닥 when:2d')
SLOW=url('(삼성전자 OR SK하이닉스 OR 한미반도체 OR 알테오젠) when:2d')

async def run(browser,artifact,folder,candidate):
    sources=fixed_feeds()
    sources[FAST]={'text':'<rss><channel><item><title>Fast fixture article</title><link>https://example.com/fixture</link><source>Fixture</source><pubDate>Tue, 17 Nov 2026 01:00:00 GMT</pubDate></item></channel></rss>','delayMs':25}
    sources[SLOW]={'text':'<unclosed','delayMs':1700}
    h=await Harness(browser,artifact,sources,344).start_browser(folder);p=h.page
    try:
        await p.clock.set_fixed_time(FIXED_TIME)
        pending=asyncio.create_task(h.login('news'))
        await p.locator('#nl_mk .news').get_by_text('Fast fixture article').wait_for()
        slow=next(r for r in h.requests if r['url']==SLOW)
        early='endMs' not in slow
        assert early==candidate,(early,slow)
        await pending
        assert '원천 미수신' in await p.locator('#nst_hd').inner_text()
        assert await p.locator('#nl_mk .news').count()==1
        assert not h.errors,h.errors
        assert sum(r['url'] in (FAST,SLOW) for r in h.requests)==2
        assert not any(r['action'] in ('nhAccounts','nhExternalQuotes','nhStockQuotes','order') for r in h.requests)
        return {'healthy_article_visible_before_slow_completion':early,'rss_requests':2,'failed_source_independent':True,'real_provider_calls':0}
    finally:
        await h.close()

async def main(args):
    with tempfile.TemporaryDirectory() as tmp:
        c=Path(tmp)/'candidate';build(c,relay_endpoint=ENDPOINT)
        if args.candidate_only:
            async with async_playwright() as pw:
                b=await pw.chromium.launch(headless=True,executable_path=args.chromium)
                try:
                    result=await run(b,c,tmp,True)
                    print(json.dumps({'mode':'candidate-only','candidate':result},ensure_ascii=False,indent=2))
                finally:await b.close()
            return
        a=Path(tmp)/'baseline';shutil.copytree(c,a)
        (a/'js/market.js').write_bytes(subprocess.check_output(['git','show','6679aab:js/market.js'],cwd=ROOT))
        async with async_playwright() as pw:
            b=await pw.chromium.launch(headless=True,executable_path=args.chromium)
            try:print(json.dumps({'baseline':await run(b,a,tmp,False),'candidate':await run(b,c,tmp,True)},indent=2))
            finally:await b.close()

if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--chromium')
    parser.add_argument('--candidate-only',action='store_true')
    asyncio.run(main(parser.parse_args()))
