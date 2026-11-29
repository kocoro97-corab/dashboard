"""Actual packaged Macro UI with synthetic relay/provider; no live connections."""
import argparse
import asyncio
import hashlib
import json
import shutil
import subprocess
import tempfile
from collections import Counter
from datetime import datetime
from pathlib import Path

from playwright.async_api import async_playwright
from browser_performance_phase1 import BASE, ENDPOINT, Harness, ROOT, UI_KEY, build, fixed_feeds, history_url
from browser_phase2_screen_reuse import end

KOSPI = history_url('^KS11')


async def run(browser, artifact, tmp, candidate):
    feeds=fixed_feeds()
    doc=json.loads(feeds[KOSPI]['text'])
    doc['chart']['result'][0]['meta']['regularMarketTime']=int(datetime.fromisoformat('2026-11-17T02:59:00+00:00').timestamp())
    feeds[KOSPI]['text']=json.dumps(doc)
    h = await Harness(browser, artifact, feeds, 344).start_browser(tmp)
    await h.page.clock.set_fixed_time('2026-11-17T03:00:50Z')
    ui = json.dumps(dict(market='KR', category='industry', mode='swing', period='20d'))
    await h.page.add_init_script(f"if(location.href.startsWith({json.dumps(BASE)})) localStorage.setItem({json.dumps(UI_KEY)}, {json.dumps(ui)});")
    p = h.page
    error_details = []
    p.on("pageerror", lambda e: error_details.append(str(e)))
    output = {}
    try:
        await h.login('sectors')
        await end(h, expect='ready')
        receipt = await p.evaluate('url=>MYInvestPublicOhlcvReceiptsV1.read(url)?.at ?? null', KOSPI)
        assert receipt
        await h.go('market')
        reverse=await p.evaluate("()=>typeof MYInvestPublicOhlcvReceiptsV1.readMacroDailyThrough==='function'")
        assert await p.evaluate('url=>MYInvestPublicOhlcvReceiptsV1.read(url)?.at ?? null', KOSPI) == receipt
        macro = p.locator('#workMacroLivePreview')
        status = macro.locator('.work-macro .macro-note[role="status"]')
        good = '기존 시장 데이터 연결'
        def record(start):
            reads = [r for r in h.requests[start:] if (r.get('url') or '').endswith('interval=1d&range=1y')]
            return {'lastYearRelay':len(reads), 'syntheticProvider':sum(r['syntheticProviderCalls'] for r in reads),
                    'kospiRelay':Counter(r['url'] for r in reads)[KOSPI]}
        async def settle():
            await status.get_by_text(good, exact=False).wait_for()
        async def open_macro(wait=True):
            await p.get_by_role('button', name='거시경제 분석', exact=True).click()
            await macro.get_by_role('button',name='거시경제 분석 · 실제 시세로 열기',exact=True).click()
            if wait:
                await settle()
        # At a different receive time, comparison must not silently re-date the reused observation.
        await p.clock.set_fixed_time('2026-11-17T03:01:00Z')
        mark = len(h.requests)
        await open_macro()
        output['open'] = record(mark)
        assert output['open'] == {'lastYearRelay':6 if candidate else 7,'syntheticProvider':6 if candidate else 7,'kospiRelay':0 if candidate else 1}
        result = await macro.evaluate('''m=>[...m.querySelectorAll('.macro-table tbody tr')].reverse()
            .filter(r=>r.cells.length===5&&r.cells[0].textContent==='코스피')
            .map(r=>Array.from(r.cells,td=>td.textContent))[0]''')
        assert result[0]=='코스피' and result[2]=='Yahoo Finance'
        cards = await macro.locator('.macro-card summary').all_text_contents()
        output['visibleValues'] = {'KOSPI': [c for c in cards if c.startswith('코스피')], 'provenance':result[:4]}
        assert output['visibleValues']['KOSPI'] and '299' in output['visibleValues']['KOSPI'][0]
        output['displayedReceiptTime'] = result[4]
        # Project all visible decisions/cards as well as the focal index, excluding
        # "received at" fields (the deliberate change) from the equivalence check.
        view = await macro.evaluate('''m=>[...m.querySelectorAll(
          '.macro-section > h3,.macro-lead,.macro-card summary,.macro-table tbody tr'
        )].map(n=>n.matches('tr')?Array.from(n.cells).slice(0,n.cells.length===5&&
          n.closest('table').tHead?.rows[0].cells[4].textContent==='수신 KST'?4:undefined)
          .map(c=>c.textContent).join('|'):n.textContent)''')
        output['visibleDecisionDigest'] = hashlib.sha256(json.dumps(view,ensure_ascii=False).encode()).hexdigest()
        # Compare the view's actual formatting instead of depending on machine locale defaults.
        expected = await p.evaluate("""n => {
          const time=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',dateStyle:'short',timeStyle:'short'});
          return time.format(n)
        }""", receipt if candidate else receipt + 10000)
        # A 1-minute boundary distinguishes the two receipt timestamps for the actual minute-only UI.
        assert result[4] == expected,(result[4],expected)
        mark = len(h.requests)
        await macro.get_by_role('button',name='새로고침',exact=True).click()
        await settle()
        output['manual'] = record(mark)
        assert output['manual']=={'lastYearRelay':7,'syntheticProvider':7,'kospiRelay':1}
        await p.locator('.miv-overlay').get_by_role('button',name='✕ 닫기',exact=True).click()
        await p.clock.set_fixed_time('2026-11-17T03:01:31Z')
        mark=len(h.requests)
        await open_macro()
        output['expired']=record(mark)
        assert output['expired']=={'lastYearRelay':7,'syntheticProvider':7,'kospiRelay':1}
        if candidate:
            await p.locator('.miv-overlay').get_by_role('button',name='✕ 닫기',exact=True).click()
            await p.clock.set_fixed_time('2026-11-17T03:01:32Z')
            # Generic receipt is well-formed but has an unusable macro observation time.
            bad=json.loads(h.feeds[KOSPI]['text'])
            bad['chart']['result'][0]['meta']['regularMarketTime']=9999999999
            assert await p.evaluate("""({url,body})=>MYInvestPublicOhlcvReceiptsV1.remember(
                url,JSON.stringify(body),MYInvestPublicOhlcvReceiptsV1.begin(),Date.now())""",{'url':KOSPI,'body':bad})
            mark=len(h.requests)
            await open_macro()
            output['invalidTimeFallback']=record(mark)
            assert output['invalidTimeFallback']=={'lastYearRelay':4 if reverse else 7,'syntheticProvider':4 if reverse else 7,'kospiRelay':1}
            await p.locator('.miv-overlay').get_by_role('button',name='✕ 닫기',exact=True).click()
            await p.clock.set_fixed_time('2026-11-17T03:02:03Z')
            assert await p.evaluate("({url,raw})=>MYInvestPublicOhlcvReceiptsV1.remember("
                "url,raw,MYInvestPublicOhlcvReceiptsV1.begin(),Date.now())",dict(url=KOSPI,raw=h.feeds[KOSPI]['text']))
            spx=history_url('^GSPC')
            h.overrides[spx]={**h.feeds[spx], 'delayMs':1000}
            mark=len(h.requests)
            await open_macro(wait=False)
            manual=macro.get_by_role('button',name='새로고침',exact=True)
            await manual.evaluate('b=>{b.click();b.click()}')
            await settle()
            output['queuedManualTwice']=record(mark)
            assert output['queuedManualTwice']=={'lastYearRelay':13,'syntheticProvider':13,'kospiRelay':1}
            await p.locator('.miv-overlay').get_by_role('button',name='✕ 닫기',exact=True).click()
            await p.clock.set_fixed_time('2026-11-17T03:02:35Z')
            mark=len(h.requests)
            await open_macro(wait=False)
            await p.wait_for_function("()=>DashboardTransport.readState().active>0")
            await manual.evaluate('b=>b.click()')
            await p.locator('.miv-overlay').get_by_role('button',name='✕ 닫기',exact=True).click()
            await p.wait_for_function("()=>{const s=DashboardTransport.readState();return !s.active&&!s.queued}")
            assert await macro.locator('.work-macro').count()==0
            output['closedWhileQueued']=record(mark)
            assert output['closedWhileQueued']['lastYearRelay']==1
        assert not h.errors,error_details
    finally:
        await h.close()
    return output


async def main(args):
    with tempfile.TemporaryDirectory() as tmp:
        candidate=Path(tmp)/'candidate'
        build(candidate,relay_endpoint=ENDPOINT)
        baseline=Path(tmp)/'baseline'
        shutil.copytree(candidate,baseline)
        for name in ('js/public-ohlcv-receipts-v1.js','js/work-macro-live-preview.js'):
            (baseline/name).write_bytes(subprocess.check_output(['git','show',f'{args.baseline}:{name}'],cwd=ROOT))
        async with async_playwright() as pw:
            browser=await pw.chromium.launch(headless=True,executable_path=args.chromium)
            try:
                a=await run(browser,baseline,tmp,False)
                b=await run(browser,candidate,tmp,True)
                assert a['visibleValues']==b['visibleValues'] and a['displayedReceiptTime']!=b['displayedReceiptTime'], (a,b)
                assert a['visibleDecisionDigest']==b['visibleDecisionDigest'], (a,b)
                print(json.dumps({'baseline':a,'candidate':b,'realProviderCalls':0},ensure_ascii=False,indent=2))
            finally:
                await browser.close()


if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('--chromium')
    p.add_argument('--baseline',default='0676e4c')
    asyncio.run(main(p.parse_args()))
