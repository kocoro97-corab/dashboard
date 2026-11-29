"""Serve freshly built development bytes on loopback only; no auth guard bypass."""
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import mimetypes
from pathlib import Path
import sys
import tempfile
import threading
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/'tools'))
from build_dev_pages import build


def main():
    with tempfile.TemporaryDirectory() as tmp:
        artifact = Path(tmp)/'artifact'
        manifest = build(artifact, use_public_config=False)
        allowed = set(manifest) | {'asset-manifest.json'}
        seen = set()

        class Static(BaseHTTPRequestHandler):
            def do_GET(self):
                name = urlsplit(self.path).path.removeprefix('/')
                name = 'index.html' if not name else name
                if name not in allowed:
                    self.send_error(404)
                    return
                body = (artifact/name).read_bytes()
                seen.add(name)
                self.send_response(200)
                self.send_header('Content-Type', mimetypes.guess_type(name)[0] or 'application/octet-stream')
                self.send_header('Content-Length', str(len(body)))
                self.send_header('Cache-Control', 'no-store')
                self.end_headers()
                self.wfile.write(body)

            def log_message(self, *_):
                pass

        with ThreadingHTTPServer(('127.0.0.1', 0), Static) as server:
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            base = f'http://127.0.0.1:{server.server_port}'
            blocked = []
            try:
                with sync_playwright() as pw:
                    browser = pw.chromium.launch(headless=True)
                    try:
                        context = browser.new_context(service_workers='block')
                        def route(request):
                            if request.request.url.startswith(base+'/'):
                                request.continue_()
                            else:
                                blocked.append(urlsplit(request.request.url).hostname)
                                request.abort()
                        context.route('**/*', route)
                        page = context.new_page()
                        errors = []
                        page.on('pageerror', lambda error: errors.append(str(error)))
                        assert page.goto(base+'/').status == 200
                        assert page.evaluate("typeof DashboardShell?.getStatus==='function'")
                        assert page.evaluate("!DashboardShell.getStatus().page && !LS('invest_session_token')")
                        shell = page.request.get(base+'/js/app-shell.js')
                        assert shell.ok and hashlib.sha256(shell.body()).hexdigest() == manifest['js/app-shell.js']
                        assert page.request.get(base+'/.git/config').status == 404
                        assert not errors, errors
                        assert {'index.html', 'js/app-shell.js', 'js/auth.js'} <= seen, seen
                    finally:
                        browser.close()
            finally:
                server.shutdown()
                thread.join()
        print(json.dumps({'mode':'loopback-static','realAuthenticationTested':False,
                          'servedPaths':len(seen),'nonLoopbackAttemptsBlocked':len(blocked),
                          'remoteServiceCalls':0}))


if __name__ == '__main__':
    main()
