"""Packaged NH/external account UI through a synthetic Worker and GAS."""
import argparse
import asyncio
from collections import Counter
import json
import os
from pathlib import Path
import tempfile
from playwright.async_api import async_playwright

from browser_performance_phase1 import ENDPOINT, Harness, build, fixed_feeds


async def run(browser, artifact, tmp, width):
    h=await Harness(browser,artifact,fixed_feeds(),width,private_reads=True).start_browser(tmp)
    p=h.page
    try:
        await p.clock.install(time='2026-11-27T03:00:00Z')
        await h.login('accounts/nh')
        await p.wait_for_function("()=>NH_ACCOUNT_FETCHED_AT>0&&EXT_MASTER?.byCode?.has('035720')")
        assert sum(x['action']=='nhAccounts' for x in h.requests)==1
        q=p.locator('#nhQuoteBtn')
        rows=p.locator('#nhAccountRows tr')
        async def financials():
            return [await row.locator('td').evaluate_all('(cs)=>cs.slice(7).map(c=>c.textContent)') for row in await rows.all()]
        old=await financials()
        assert old==[['400','100','33.33%'],['600','-200','—'],['400','100','33.33%'],['400','100','33.33%']],old
        start=len(h.requests)
        await q.click()
        await p.wait_for_function("()=>document.getElementById('nhQuoteStatus').textContent.startsWith('별도 조회 확인')")
        assert not [x for x in h.requests[start:] if x['action']=='nhExternalQuotes']
        assert await p.get_by_text('별도 시세 100 KRW',exact=True).count()==2
        assert await p.get_by_text('별도 시세 100 KRW',exact=True).first.is_visible()
        await p.clock.fast_forward(31000)
        await p.get_by_text('별도 시세 100 KRW',exact=True).first.wait_for(state='detached')
        await p.evaluate("()=>window.syntheticBeforeQuoteRows=[...document.querySelectorAll('#nhAccountRows tr')]")
        await q.click()
        await p.wait_for_function("()=>!NH_HOLDING_QUOTE_JOB&&[...document.querySelectorAll('[data-nh-quote-code]')].filter(x=>x.textContent==='별도 시세 200 KRW').length===2")
        assert await financials()==old
        assert await p.evaluate("()=>[...document.querySelectorAll('#nhAccountRows tr')].every((row,i)=>row===window.syntheticBeforeQuoteRows[i])")
        await p.evaluate("""()=>{EXT_ASSETS=[{name:'카카오',code:'035720',quantity:2,avgPrice:80,accountType:'ISA',source:'manual'}];renderExternalAssets()}""")
        await p.locator('[data-account-tab="ocr"]').click()
        await p.get_by_role('button',name='↻ 현재가 새로고침',exact=True).click()
        await p.wait_for_function("()=>!EXT_PRICE_BUSY&&EXT_PRICES['035720']?.price===200")
        quote_only=Counter(x['action'] for x in h.requests[start:])
        assert quote_only['nhExternalQuotes']==1 and not any(quote_only[x] for x in ('nhAccounts','externalHoldings','saveExternalHoldings','restoreExternalHoldings','order')),quote_only
        await p.locator('[data-account-tab="nh"]').click()
        # A balance button is intentionally still an explicit override and
        # must not fan out into an external quote request.
        start=len(h.requests)
        await p.locator('#nhAccountBtn').click()
        await p.wait_for_function("()=>!NH_ACCOUNT_BUSY")
        override=Counter(x['action'] for x in h.requests[start:])
        assert override['nhAccounts']==1 and override['nhExternalQuotes']==0,override
        assert await financials()==old
        assert not h.errors,h.errors
        return {'emulated_css_width':width,'separate_quote_calls_then_external_tab':quote_only['nhExternalQuotes'],
            'balance_calls_in_quote_flow':0,'manual_balance_calls':override['nhAccounts'],
            'quote_fanout_on_manual_balance':0,'same_financial_cells':True,'wrong_identity_or_currency_excluded':True,
            'quote_expiry_verified':True,'holdings_row_replacements':0}
    finally:
        await h.close()


async def main(args):
    os.environ['MYINVEST_TEST_NH_QUOTE_LANE']='1'
    with tempfile.TemporaryDirectory() as tmp:
        artifact=Path(tmp)/'candidate'
        build(artifact,relay_endpoint=ENDPOINT)
        async with async_playwright() as pw:
            browser=await pw.chromium.launch(headless=True,executable_path=args.chromium)
            try:
                rows=[await run(browser,artifact,tmp,w) for w in (344,1440)]
                print(json.dumps({'synthetic':True,'liveProviderCalls':0,'cases':rows},ensure_ascii=False,indent=2))
            finally:
                await browser.close()


if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('--chromium')
    asyncio.run(main(p.parse_args()))
