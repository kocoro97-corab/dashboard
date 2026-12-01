"""Replay previously verified public snapshots with synthetic auth, no network."""
import asyncio
import datetime
import json
import os
from pathlib import Path
import re
import tempfile

from playwright.async_api import async_playwright,expect
from public_integration_support import Harness,synthetic_feeds,ENDPOINT
from build_dev_pages import build


async def main():
    captured=Path(os.environ['MYINVEST_PUBLIC_CALENDAR_FIXTURE'])
    bls_state=os.environ.get('MYINVEST_BLS_REPLAY_STATE','FAILED')
    if bls_state not in ('FAILED','VERIFIED'):raise ValueError('Unknown BLS replay state')
    bls_ready=bls_state=='VERIFIED'
    rows=json.loads((captured/'calendar-data-status.json').read_text())
    expected={r['source']:len(json.loads((captured/'data'/r['file']).read_text())['events']) for r in rows if r['status']=='VERIFIED'}
    assert set(expected)=={'BEA','BOK','VERIFIED_EARNINGS','OFFICIAL_POLICY'}
    if bls_ready:expected['BLS']=len(json.loads((captured/'data/economic-events.json').read_text())['events'])
    checktime=datetime.datetime.fromisoformat(max(r['receivedAtUtc'] for r in json.loads((captured.parent/'live-read-results.json').read_text())))
    with tempfile.TemporaryDirectory(prefix='mipc-') as temporary:
        artifact=Path(temporary)/'artifact'
        build(artifact,relay_endpoint=ENDPOINT,public_data=captured/'data')
        output=json.loads((artifact/'calendar-data-status.json').read_text())
        assert next(r for r in output if r['file']=='economic-events.json')['status']==bls_state
        async with async_playwright() as pw:
            browser=await pw.chromium.launch(headless=True)
            try:
                for width in (1440,690,344):
                    h=await Harness(browser,artifact,synthetic_feeds(),width).start_browser(temporary)
                    reads=[]
                    h.page.on('request',lambda r:reads.append(r.url) if '/data/' in r.url or 'calendar-data-status.json' in r.url else None)
                    try:
                        await h.page.clock.install(time=checktime)
                        await h.login('news')
                        await h.page.get_by_role('button',name='투자 캘린더',exact=True).click()
                        dialog=h.page.get_by_role('dialog',name='투자 일정 캘린더')
                        await dialog.wait_for()
                        await h.page.wait_for_function('''ready=>MYInvestEconomicCalendar.current().status===(ready?'ready':'unavailable')&&
                          [MYInvestBeaCalendar,MYInvestBokStatsCalendar,MYInvestEarningsCalendar,MYInvestOfficialPolicyCalendar].every(x=>x.current().status==='ready')&&
                          MYInvestEventContext.collectionStatus().some(x=>x.source==='BLS'&&x.status===(ready?'VERIFIED':'FAILED'))''',arg=bls_ready)
                        actual=await h.page.evaluate('''()=>({BEA:MYInvestBeaCalendar.current().events.length,
                          BOK:MYInvestBokStatsCalendar.current().events.length,
                          VERIFIED_EARNINGS:MYInvestEarningsCalendar.current().events.length,
                          OFFICIAL_POLICY:MYInvestOfficialPolicyCalendar.current().events.length})''')
                        if bls_ready:actual['BLS']=await h.page.evaluate('MYInvestEconomicCalendar.current().events.length')
                        assert actual==expected,(actual,expected)
                        await dialog.get_by_text('설명·연동·설정 보기',exact=True).click()
                        if bls_ready:
                            await expect(dialog.get_by_text(re.compile('BLS 최근 수집 실패'))).to_have_count(0)
                            await expect(dialog).to_contain_text('BLS '+str(expected['BLS'])+'건')
                        else:await expect(dialog.get_by_text(re.compile('BLS 최근 수집 실패'))).to_be_visible()
                        assert await dialog.evaluate('e=>e.querySelector(".nev5-modal").scrollWidth<=e.querySelector(".nev5-modal").clientWidth+1')
                        if not bls_ready:assert await h.page.evaluate('MYInvestEventContext.assessment({mode:"swing"}).incomplete')
                        before=len(reads)
                        await h.page.keyboard.press('Escape')
                        await h.page.get_by_role('button',name='투자 캘린더',exact=True).click()
                        await dialog.wait_for();await h.page.wait_for_timeout(150)
                        assert len(reads)==before,'reopen should reuse captured receipts, including failed ones'
                        await h.page.keyboard.press('Escape')
                        await h.go('strategy')
                        assert await h.page.evaluate('MYInvestEventContext.assessment({mode:"swing"}).coverage.BLS') is bls_ready
                        await h.page.evaluate('logout()')
                        await h.page.wait_for_function('()=>DashboardShell.getStatus().page===null')
                        assert await h.page.get_by_role('dialog').count()==0
                        assert not h.errors,h.errors
                        assert not any(str(r['action']).startswith(('nh','googleCalendar')) or 'order' in str(r['action']).lower() for r in h.requests)
                        print(json.dumps({'width':width,'status':'PASS','data':'CAPTURED_PUBLIC_SNAPSHOT_REPLAY','authentication':'SYNTHETIC',
                          'eventCounts':actual,'blsCollectionState':bls_state,'blsFailureVisible':not bls_ready,
                          'localRecoveryNotPublished':bls_ready,'reopenNoExtraReads':True,'logoutCleanup':True,'actualApiCalls':0}),flush=True)
                    finally:await h.close()
            finally:await browser.close()


if __name__=='__main__':asyncio.run(main())
