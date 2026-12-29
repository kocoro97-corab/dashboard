"""Packaged home and market usability/regression check with synthetic feeds only."""
import argparse
import asyncio
import json
from pathlib import Path
import tempfile

from playwright.async_api import async_playwright
from browser_performance_phase1 import ENDPOINT, Harness, build, fixed_feeds

ROOT = Path(__file__).resolve().parents[1]
FIXED = '2026-11-27T03:00:00Z'


async def check(browser, artifact, directory, route):
    h = await Harness(browser, artifact, fixed_feeds(), 344).start_browser(directory)
    p = h.page
    try:
        await p.clock.set_fixed_time(FIXED)
        await h.login(route, allow_partial_market=(route == 'market'))
        await p.evaluate("()=>{window.testReleaseForeground=MYInvestForegroundRead()}")
        await p.wait_for_function("()=>Q['^KS11']?.p>0&&DashboardTransport.readState().active===0&&DashboardTransport.readState().queued===0")
        market = route == 'market'
        selector = '.miv-grid' if market else '.homev4-main'
        scope = p.locator('.miv-market' if market else '.homev4')
        coverage = scope.locator('.miv-coverage' if market else '.homev4-coverage')
        assert '마감/이전 참고' in await coverage.inner_text()
        assert '수신 유효' in await coverage.inner_text()
        widths = {}
        # Home packs compact quote cells densely (auto-fill); market keeps its three-column grid.
        for width, cols in ([(344, 2), (690, 4), (1440, 6)] if market else [(344, 2), (690, 5), (1440, 7)]):
            await p.set_viewport_size({'width': width, 'height': 960})
            # Device layout re-applies on the resize event, which Chromium dispatches before the next frame.
            await p.evaluate('()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))')
            size = await p.locator(selector).evaluate("""el=>({
              cols:getComputedStyle(el).gridTemplateColumns.split(' ').length,
              fits:el.scrollWidth<=el.clientWidth+1&&el.getBoundingClientRect().right<=innerWidth+1
            })""")
            assert size == {'cols': cols, 'fits': True}, (route, width, size)
            widths[width] = size
        mark = len(h.requests)
        if market:
            await scope.get_by_role('button', name='지표 편집', exact=True).click()
            editor = scope.get_by_role('dialog')
            before = await scope.locator('.miv-name').all_inner_texts()
            await editor.locator('.miv-edit-row').nth(1).get_by_role('button', name='▲').click()
            await editor.get_by_role('button', name='순서 저장').click()
            after = await scope.locator('.miv-name').all_inner_texts()
            assert after[:2] == before[:2][::-1], (before, after)
            assert await scope.get_by_role('group', name='시장 해석 및 대응').is_visible()
        else:
            await scope.get_by_role('button', name='한국', exact=True).click()
            await scope.get_by_role('button', name='한국', exact=True).click()
            assert await scope.get_by_role('button', name='한국', exact=True).get_attribute('aria-pressed') == 'true'
        await p.evaluate('()=>new Promise(requestAnimationFrame)')
        assert h.requests[mark:] == [], h.requests[mark:]
        assert not h.errors, h.errors
        return {'route': route, 'widths': widths, 'extraRelayRequests': 0}
    finally:
        await h.close()


async def radar_us(browser):
    """미국 레이더: 접은 폭은 거래대금 위 급등 아래, 펼친 폭은 좌우. 한 종목 한 줄이고 가로로 넘치지 않으며 등락률이 보인다. 가상 값만 쓴다."""
    measure = """()=>{const box=document.querySelector('.ldr-usbox'),lists=[...box.querySelectorAll('.ldr-uslist')],r=e=>e.getBoundingClientRect(),edge=r(box).right;
      const rows=[...box.querySelectorAll('.ldr-uslist button')];
      return {side:Math.abs(r(lists[0]).top-r(lists[1]).top)<2,first:lists[0].querySelector('h4').textContent,order:r(lists[0]).top<=r(lists[1]).top&&r(lists[0]).left<=r(lists[1]).left,
        wide:document.documentElement.scrollWidth<=innerWidth,count:rows.length,tall:Math.max(...rows.map(b=>r(b).height)),
        shown:rows.every(b=>{const x=b.querySelector('.ldr-usrate'),v=b.querySelector('.ldr-usval'),n=b.querySelector('.ldr-usname');return x.scrollWidth<=x.clientWidth+1&&v.scrollWidth<=v.clientWidth+1&&r(v).right<=edge&&r(n).width>=60&&r(n).right<=r(x).left+1})}}"""
    result = []
    for width, side in ((344, False), (412, False), (673, True), (884, True), (1280, True)):
        page = await browser.new_page(viewport={'width': width, 'height': 900})
        try:
            await page.set_content('<!doctype html><meta name="viewport" content="width=device-width"><body style="margin:8px"><div id="host"></div>')
            for name in ('us-top-v1.js', 'leader-radar-v1.js'):
                await page.add_script_tag(path=str(ROOT / 'js' / name))
            await page.evaluate("""()=>{const src=Array.from({length:20},(_,i)=>({s:'SYN'+String.fromCharCode(65+i),n:'Synthetic Very Long Company Name '+i+' Holdings, Inc.',p:100,c:i%3?123.45-i:-3.21,v:9e8-i*1e7,av:1e8,t:'EQ'}));
              const u=window.MYInvestUsTopV1;window.MYInvestLeaderRadarV1.renderUsRadar(document.getElementById('host'),{us:u,value:{ok:true,at:Date.now(),session:'open',stale:false,src:'Y',rows:u.rows({rows:src})},held:new Set(['SYNA'])})}""")
            seen = await page.evaluate(measure)
            assert seen['side'] is side, (width, seen)
            assert seen['first'] == '거래대금 상위' and seen['order'] and seen['wide'] and seen['shown'], (width, seen)
            assert seen['count'] == 16 and seen['tall'] <= 40, (width, seen)
            result.append({'width': width, 'side': side})
        finally:
            await page.close()
    return {'radarUs': result}


async def main(executable):
    with tempfile.TemporaryDirectory() as directory:
        artifact = Path(directory) / 'artifact'
        build(artifact, relay_endpoint=ENDPOINT)
        async with async_playwright() as pw:
            browser = await pw.chromium.launch(headless=True, executable_path=executable)
            try:
                print(json.dumps([await check(browser, artifact, directory, r) for r in ('home','market')] + [await radar_us(browser)], ensure_ascii=False))
            finally:
                await browser.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--chromium')
    asyncio.run(main(parser.parse_args().chromium))
