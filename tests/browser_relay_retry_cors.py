"""Loopback-only two-origin Fetch regression for relay quota backoff."""
import argparse
from contextlib import ExitStack, contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright

SOURCE = Path(__file__).resolve().parents[1] / 'js' / 'transport.js'

@contextmanager
def start(handler):
    with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server:
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield f'http://127.0.0.1:{server.server_port}'
        finally:
            server.shutdown()
            thread.join()


def run(browser, form):
    calls = []
    page_origin = ''
    endpoint = ''

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_args):
            pass

        def respond(self, status, body=b'', headers=None):
            self.send_response(status)
            for key, value in (headers or {}).items():
                self.send_header(key, value)
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            if body:
                self.wfile.write(body)

    class Relay(Handler):
        def cors(self):
            assert self.headers.get('Origin') == page_origin
            return {'Access-Control-Allow-Origin': page_origin}

        def do_OPTIONS(self):
            self.respond(204, headers={**self.cors(), 'Access-Control-Allow-Methods': 'POST',
                                       'Access-Control-Allow-Headers': 'content-type, authorization'})

        def do_POST(self):
            assert self.path == '/api'
            calls.append(json.loads(self.rfile.read(int(self.headers['Content-Length']))))
            headers = {**self.cors(), 'Content-Type': 'application/json'}
            if len(calls) == 1:
                headers['Retry-After'] = 'Thu, 01 Jan 2026 00:01:00 GMT' if form == 'date' else '60'
                if form != 'hidden':
                    headers['Access-Control-Expose-Headers'] = 'Retry-After'
                self.respond(429, b'{"success":false,"code":"RELAY_RATE_LIMIT","layer":"relay"}', headers)
            else:
                self.respond(200, b'{"success":true,"text":"ok"}', headers)

    class Page(Handler):
        def do_GET(self):
            if self.path == '/transport.js':
                self.respond(200, SOURCE.read_bytes(), {'Content-Type': 'text/javascript'})
                return
            config = json.dumps({'mode':'relay', 'endpoint':endpoint,
                                 'persistentRelay':True, 'development':True})
            html = f"""<!doctype html><script>
            window.MYINVEST_TRANSPORT_CONFIG={config};
            window.MYINVEST_PERSISTENT_RELAY={{endpoint:{json.dumps(endpoint)}}};
            window.LS=()=>null;
            </script><script src="/transport.js"></script>"""
            self.respond(200, html.encode(), {'Content-Type': 'text/html'})

    with ExitStack() as stack:
        endpoint = stack.enter_context(start(Relay)) + '/api'
        page_origin = stack.enter_context(start(Page))
        page = browser.new_page()
        try:
            page.clock.install(time='2026-01-01T00:00:00Z')
            page.goto(page_origin + '/#/home')
            # Wall-clock installation is followed by a deterministic Date to
            # keep the HTTP-date test independent of setup activity.
            got = page.evaluate("""async () => {
              window.realNow=Date.now;Date.now=()=>Date.parse('2026-01-01T00:00:00Z');
              const response=await DashboardTransport.post({action:'publicFetch',url:'https://example.invalid/quote'});
              const result={header:response.headers.get('Retry-After'),...DashboardTransport.readState()};
              Date.now=window.realNow;
              return result;
            }""")
            assert (got['header'] is None) == (form == 'hidden'), got
            assert got['backpressureMs'] >= 59800, got
            for route in ('news', 'home', 'market', 'home'):
                page.evaluate("""route=>{location.hash='#/'+route;DashboardTransport.cancelReads();
                  window.result=DashboardTransport.publicRead('https://example.invalid/quote').catch(e=>e.code)}""", route)
            page.clock.run_for(30001)
            assert len(calls) == 1, calls
            page.evaluate('DashboardTransport.cancelReads()')
            assert page.evaluate('window.result') == 'SESSION_CHANGED'
            page.clock.run_for(35000)
            assert len(calls) == 1, calls
            state = page.evaluate('DashboardTransport.readState()')
            assert (state['active'], state['queued']) == (0, 0), state
            assert page.evaluate("""async()=>await (await DashboardTransport.publicRead('https://example.invalid/quote')).text()""") == 'ok'
            assert len(calls) == 2, calls
        finally:
            page.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--chromium', required=True)
    args = parser.parse_args()
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=args.chromium, args=[
            '--proxy-server=http://127.0.0.1:1', '--proxy-bypass-list=127.0.0.1',
            '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
            '--disable-background-networking'])
        try:
            for form in ('seconds', 'date', 'hidden'):
                run(browser, form)
                print(f'PASS {form}')
        finally:
            browser.close()
