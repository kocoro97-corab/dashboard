"""Offline Chromium smoke for the exact development build and optional coach entry."""
from contextlib import contextmanager
from functools import partial
import hashlib
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import re
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from threading import Thread
from playwright.sync_api import sync_playwright
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from tools.build_dev_pages import build

@contextmanager
def serve(root):
    import os
    os.environ['NO_PROXY']='localhost,127.0.0.1'
    server=ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=root))
    thread=Thread(target=server.serve_forever,daemon=True)
    thread.start()
    try: yield f'http://127.0.0.1:{server.server_port}'
    finally: server.shutdown();server.server_close();thread.join()

with TemporaryDirectory() as tmp:
    root=Path(tmp); manifest=build(root)
    html=(root/'index.html').read_text()
    target='js/investment-review-panel-v1.js'
    assert target not in html and manifest[target]==hashlib.sha256((root/target).read_bytes()).hexdigest()
    tag=re.search(r'<script defer data-review-integrity="[^"]+" src="js/page-invest-coach-v1\.js\?[^"]+"></script>',html)[0]
    (root/'coach-test.html').write_text('<!doctype html><meta charset="utf-8"><div id="view"></div>'+tag)
    with serve(root) as origin, sync_playwright() as p:
        browser=p.chromium.launch()
        page=browser.new_page()
        page.add_init_script("""window.DashboardPages={register(name,fn){window.coach=fn}};
        window.calls=0;window.authorized=false;
        window.MYInvestReviewHostV1={enabled:true,currentScope:()=> 'test-only',
          readSaved:async()=>{calls++;return null},subscribeInvalidation:()=>()=>{}};
        window.openCoach=()=>{window.view=window.coach();window.view.mount(document.getElementById('view'),{authenticated:()=>authorized});};""")
        reads=[]
        page.on('request',lambda req: reads.append(req.url) if target in req.url else None)
        page.goto(origin+'/coach-test.html')
        assert not reads and page.evaluate('typeof window.MYInvestReviewPanelV1')=='undefined'
        page.evaluate('authorized=true;openCoach()')
        assert not reads
        page.route('**/investment-review-panel-v1.js?*',lambda r:r.abort())
        assert page.evaluate('view.refresh()')['dataState']=='unavailable'
        assert page.evaluate('calls')==0 and len(reads)==1
        page.unroute('**/investment-review-panel-v1.js?*')
        assert page.evaluate('Promise.all([view.refresh(),view.refresh()])')==[{'dataState':'unavailable'}]*2
        assert len(reads)==2 and page.evaluate('calls')==1
        assert page.get_by_role('heading',name='투자 판단 및 코치').is_visible(), (page.locator('#view').inner_text(), page.evaluate('document.characterSet'))
        page.evaluate('view.unmount()')
        assert not page.get_by_role('heading',name='투자 판단 및 코치').count()
        page.reload()
        page.evaluate('authorized=true;openCoach()')
        def revoke(route):
            page.evaluate('authorized=false;view.unmount()')
            route.continue_()
        page.route('**/investment-review-panel-v1.js?*',revoke)
        assert page.evaluate('view.refresh()')['dataState']=='unavailable'
        assert page.evaluate('calls')==0 and not page.locator('#view').inner_text()
        page.unroute('**/investment-review-panel-v1.js?*')
        page.reload()
        page.clock.install()
        page.evaluate('authorized=true;openCoach()')
        withheld=[]
        page.route('**/investment-review-panel-v1.js?*',lambda route: withheld.append(route))
        page.evaluate("() => { window.haltedVerdict=null; view.refresh().then(v=>{window.haltedVerdict=v}); }")
        page.wait_for_function('document.querySelector("script[integrity]") !== null')
        for _ in range(20):
            if withheld: break
            page.wait_for_timeout(50)
        assert len(withheld)==1
        page.clock.fast_forward(8001)
        assert page.evaluate('window.haltedVerdict?.dataState')=='unavailable'
        assert page.evaluate('calls')==0
        assert page.get_by_role('status').inner_text()=='투자코치 저장 화면을 불러오지 못했습니다. 다시 조회해 주세요.'
        try:
            withheld[0].abort()
        except Exception as exc:
            if 'already handled' not in str(exc): raise
        page.unroute_all(behavior='ignoreErrors')
        page.evaluate('view.refresh()')
        assert page.evaluate('calls')==1
        assert page.get_by_role('heading',name='투자 판단 및 코치').is_visible(), (page.locator('#view').inner_text(), page.evaluate('document.characterSet'))
        browser.close()
print('PASS: offline Chromium, pinned-asset build, retry, request deduplication, session invalidation')
