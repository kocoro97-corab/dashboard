"""One healthy general-news source renders even if the sibling relay returns 502."""
import asyncio
import json
import tempfile
from pathlib import Path
from playwright.async_api import async_playwright
from browser_performance_phase1 import BASE, ENDPOINT, FIXED_TIME, Harness, build, fixed_feeds
from browser_unit_d_news_lanes import FAST, SLOW

class PartialHarness(Harness):
    async def _route(self, route):
        if route.request.url==self.endpoint and route.request.method=='POST':
            body=json.loads(route.request.post_data or '{}')
            if body.get('action')=='publicFetch' and body.get('url')==SLOW:
                self.requests.append({'action':'publicFetch','url':SLOW,'http':502})
                await asyncio.sleep(.4)
                await route.fulfill(status=502,headers={'Access-Control-Allow-Origin':'https://kocoro97-corab.github.io'},
                    content_type='application/json',body='{"success":false,"code":"RELAY_PUBLIC_FAILED","layer":"relay"}')
                return
        await super()._route(route)

async def main():
    feeds=fixed_feeds()
    feeds[FAST]={'text':'<rss><channel><item><title>Healthy fixture article</title><link>https://example.com/fixture</link><source>Fixture</source><pubDate>Tue, 17 Nov 2026 01:00:00 GMT</pubDate></item></channel></rss>'}
    with tempfile.TemporaryDirectory() as tmp:
        artifact=Path(tmp)/'site';build(artifact,relay_endpoint=ENDPOINT)
        async with async_playwright() as pw:
            browser=await pw.chromium.launch(headless=True)
            h=await PartialHarness(browser,artifact,feeds,344).start_browser(tmp)
            try:
                p=h.page;await p.clock.set_fixed_time(FIXED_TIME)
                await p.goto(BASE+'index.html#/news',wait_until='domcontentloaded')
                await p.locator('#authId').fill('synthetic')
                await p.locator('#authPw').fill('SYNTHETIC_PRIVATE_PASSWORD')
                await p.locator('#authSubmitBtn').click()
                await p.get_by_text('일부 뉴스 원천 미수신 · 비공개 브리핑 조회는 별도',exact=True).wait_for()
                assert await p.locator('#nl_mk .news').get_by_text('Healthy fixture article').is_visible()
                assert '원천 미수신' in await p.locator('#nst_hd').inner_text()
                assert '일부 최신 자료 미수신' in await p.locator('#pageStatus').inner_text()
                assert sum(row.get('url') in (FAST,SLOW) for row in h.requests)==2
                assert not h.errors,h.errors
                print('PASS: synthetic HTTP 502 preserves the healthy article; route remains partial')
            finally:
                await h.close();await browser.close()

asyncio.run(main())
