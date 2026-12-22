"""Real browser check of the changed-files-only cache on loopback: synthetic site, no external host."""
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import threading
import time
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
SITE, LOG = {}, []


def publish(commit, files):
    tag = '&dev=' + commit[:12]
    page = '<!doctype html><title>t</title><script>window.ran=[]</script>' + ''.join(
        f'<script defer src="{name}?v=1{tag}"></script>' for name in files if name.startswith('js/'))
    out = {name: body for name, body in files.items()}
    out['asset-cache-sw.js'] = (ROOT/'asset-cache-sw.js').read_bytes()
    out['index.html'] = page.encode()
    out['development-only.json'] = json.dumps({'sourceCommit': commit}).encode()
    out['asset-manifest.json'] = json.dumps({k: hashlib.sha256(v).hexdigest() for k, v in out.items()}).encode()
    SITE.clear()
    SITE.update(out)


class Static(BaseHTTPRequestHandler):
    def do_GET(self):
        name = urlsplit(self.path).path.removeprefix('/') or 'index.html'
        LOG.append(name)
        body = SITE.get(name)
        self.send_response(200 if body is not None else 404)
        kind = 'text/html' if name.endswith('.html') else 'application/json' if name.endswith('.json') else 'text/javascript'
        self.send_header('Content-Type', kind + '; charset=utf-8')
        self.send_header('Content-Length', str(len(body or b'')))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(body or b'')

    def log_message(self, *_):
        pass


def main():
    own = (ROOT/'js/asset-cache-v1.js').read_bytes()
    first = {'js/asset-cache-v1.js': own, 'js/same.js': b'ran.push("same")', 'js/moves.js': b'ran.push("old")'}
    second = {**first, 'js/moves.js': b'ran.push("new")'}
    publish('a'*40, first)
    with ThreadingHTTPServer(('127.0.0.1', 0), Static) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        base = f'http://127.0.0.1:{server.server_port}/'
        try:
            with sync_playwright() as pw:
                browser = pw.chromium.launch(headless=True)
                try:
                    page = browser.new_context().new_page()
                    page.goto(base)
                    page.wait_for_function('window.MYInvestAssetCacheV1&&MYInvestAssetCacheV1.state==="installed"', timeout=30000)
                    # evaluate() awaits the promise; an async wait_for_function predicate may count as true before it settles.
                    stored, deadline = 0, time.monotonic() + 30
                    while stored != 3 and time.monotonic() < deadline:
                        page.wait_for_timeout(100)
                        stored = page.evaluate('async()=>(await (await caches.open("mi-assets-v1")).keys()).length')
                    assert stored == 3, (stored, LOG)
                    LOG.clear()
                    page.goto(base + '?again=1')
                    assert page.evaluate('ran') == ['same', 'old']
                    assert not [x for x in LOG if x.startswith('js/')], LOG
                    publish('b'*40, second)
                    LOG.clear()
                    page.goto(base + '?published=1')
                    assert page.evaluate('ran') == ['same', 'new'], page.evaluate('ran')
                    assert [x for x in LOG if x.startswith('js/')] == ['js/moves.js'], LOG
                    assert 'index.html' in LOG
                finally:
                    browser.close()
        finally:
            server.shutdown()
    print('PASS asset cache: unchanged files reused, changed file fetched once')


if __name__ == '__main__':
    main()
