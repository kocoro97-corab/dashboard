"""Offline tests for distinguishing a built deployment from verified public bytes."""
from hashlib import sha256
import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import selectors
import subprocess
import threading
import time
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import MagicMock, patch
from urllib.error import HTTPError

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'tools'))
import publish_dev_pages as pub


COMMIT = 'd'*40
TARGET = 'repos/'+pub.REPO
FILES = {'':b'entry index', 'index.html':b'entry index', 'development-only.json':b'new marker',
         'js/auth.js?v=16&dev=new':b'login js',
         'js/app-shell.js?v=7&dev=new':b'shell js'}
EXPECTED = {url:(len(body),sha256(body).hexdigest()) for url,body in FILES.items()}
BUILT = {'commit':COMMIT,'status':'built'}


class PublicReceiptTests(unittest.TestCase):
    def setUp(self):
        probe=patch.object(pub,'run_public_probe',side_effect=lambda expected,removed,timeout:
                           pub._probe_public_files(expected,removed))
        probe.start()
        self.addCleanup(probe.stop)

    def reader(self, stale=None):
        def read(url, maximum):
            self.assertTrue(url.startswith(pub.PAGE),url)
            key = url.removeprefix(pub.PAGE)
            self.assertEqual(maximum,len(FILES[key])+1)
            if key == stale:
                # Same length so this exercises the digest, not just size.
                return b'x'*len(FILES[key])
            return FILES[key]
        return read

    def test_built_with_any_stale_resource_does_not_pass(self):
        for stale in FILES:
            with self.subTest(stale=stale),patch.object(pub,'api',return_value=BUILT),patch.object(pub,'public_read',side_effect=self.reader(stale)):
                report = pub.await_dev_publication(TARGET,COMMIT,EXPECTED,attempts=1)
                self.assertEqual(report['status'],'NOT_VERIFIED')
                self.assertEqual(report['code'],'DEV_PUBLIC_FILES_NOT_CURRENT')
                self.assertEqual(report['developmentCommit'],COMMIT)

    def test_built_with_all_matching_files_reports_pass_only_after_readback(self):
        with (patch.object(pub,'api',return_value=BUILT),
              patch.object(pub,'current_publication',return_value=None),
              patch.object(pub,'public_read',side_effect=self.reader()) as read):
            report = pub.await_dev_publication(TARGET,COMMIT,EXPECTED,attempts=1)
            self.assertEqual(report['status'],'PASS')
            self.assertEqual(report['publicFilesVerified'],5)
            self.assertEqual([call.args[0] for call in read.call_args_list],[pub.PAGE+url for url in FILES])

    def test_stale_then_current_waits_without_republishing(self):
        reader = self.reader()
        results = iter([b'old index', *FILES.values()])
        def read(url,max_size):
            if url != pub.PAGE:
                reader(url,max_size)
            return next(results)
        with (patch.object(pub,'api',return_value=BUILT) as api,
              patch.object(pub,'public_read',side_effect=read),
              patch.object(pub,'current_publication',return_value=None),
              patch.object(pub.time,'sleep') as sleep):
            report = pub.await_dev_publication(TARGET,COMMIT,EXPECTED,attempts=2)
            self.assertEqual(report['status'],'PASS')
            sleep.assert_called_once_with(5)
            self.assertEqual(api.call_count,2)
            self.assertTrue(all(call.args==(TARGET+'/pages/builds/latest',) for call in api.call_args_list))

    def test_moves_or_cannot_confirm_public_ref_during_readback(self):
        base={'ref':'refs/heads/'+pub.BRANCH,'object':{'type':'commit','sha':COMMIT}}
        moved={**base,'object':{'type':'commit','sha':'e'*40}}
        for response,expected in [(moved,'DEV_PUBLICATION_REF_MOVED'),
                                  (None,'DEV_PUBLICATION_REF_UNCONFIRMED')]:
            with (self.subTest(expected=expected),
                  patch.object(pub,'api',side_effect=[BUILT,BUILT,response]),
                  patch.object(pub,'public_read',side_effect=self.reader())):
                self.assertEqual(pub.await_dev_publication(TARGET,COMMIT,EXPECTED,attempts=1)['code'],expected)

    def test_never_trust_other_build_or_probe_failed_build(self):
        scenarios = [({'commit':'b'*40,'status':'built'},'DEV_PAGES_BUILD_PENDING'),
                     ({'commit':COMMIT,'status':'errored'},'DEV_PAGES_BUILD_FAILED')]
        for row,code in scenarios:
            with (self.subTest(code=code),patch.object(pub,'api',return_value=row),
                  patch.object(pub,'public_read') as read):
                self.assertEqual(pub.await_dev_publication(TARGET,COMMIT,EXPECTED,attempts=1)['code'],code)
                read.assert_not_called()

    def test_http_errors_and_partial_or_oversized_files_fail(self):
        for item in (HTTPError(pub.PAGE,302,'redirect',{},None), TimeoutError(), b'', b'entry index extra'):
            kwargs = {'side_effect':item} if isinstance(item,Exception) else {'return_value':item}
            with self.subTest(item=item),patch.object(pub,'public_read',**kwargs):
                self.assertFalse(pub.verify_public_files(EXPECTED))

    def test_uses_no_cache_and_blocks_redirects(self):
        response=MagicMock(status=200)
        response.geturl.return_value=pub.PAGE
        response.read.return_value=b'entry index'
        opener=MagicMock()
        opener.open.return_value.__enter__.return_value=response
        with patch.object(pub,'build_opener',return_value=opener) as open_fn:
            self.assertEqual(pub.public_read(pub.PAGE,12),b'entry index')
        request=opener.open.call_args.args[0]
        self.assertEqual(request.full_url,pub.PAGE)
        self.assertEqual(request.get_header('Cache-control'),'no-cache')
        self.assertIsNone(request.get_header('Authorization'))
        self.assertIsNone(open_fn.call_args.args[1].redirect_request(None,None,302,None,None,'https://other.invalid'))

    def test_public_receipt_retains_managed_route_without_application_authorization(self):
        response=MagicMock(status=200)
        response.geturl.return_value=pub.PAGE
        response.read.return_value=b'entry index'
        opener=MagicMock()
        opener.open.return_value.__enter__.return_value=response
        with patch.object(pub,'ProxyHandler') as proxy,patch.object(pub,'build_opener',return_value=opener):
            self.assertEqual(pub.public_read(pub.PAGE,12),b'entry index')
            proxy.assert_called_once_with()
        request=opener.open.call_args.args[0]
        self.assertEqual(request.full_url,pub.PAGE)
        self.assertIsNone(request.get_header('Authorization'))

    def test_expectations_bind_index_urls_to_manifest_bytes(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp);(root/'js').mkdir()
            index=''.join('<script defer src="'+url+'"></script>' for url in FILES if url.startswith('js/'))
            files={'index.html':index.encode(),'development-only.json':FILES['development-only.json'],
                   'js/auth.js':b'login js','js/app-shell.js':b'shell js'}
            for name,data in files.items():
                (root/name).write_bytes(data)
            manifest={name:sha256(data).hexdigest() for name,data in files.items()}
            (root/'asset-manifest.json').write_text(json.dumps(manifest))
            self.assertEqual(set(pub.public_file_expectations(root,manifest)),
                             set(FILES)|{'asset-manifest.json','js/auth.js','js/app-shell.js'})
            (root/'js/auth.js').write_bytes(b'old auth')
            with self.assertRaisesRegex(pub.Stop,'DEV_PUBLIC_FILE_UNCONFIRMED'):
                pub.public_file_expectations(root,manifest)


class RemovedAndDeadlineTests(unittest.TestCase):
    def test_removed_path_and_former_alias_must_be_absent(self):
        removed=('js/retired.js','js/retired.js?v=7&dev=old')
        def read(url,maximum):
            key=url.removeprefix(pub.PAGE)
            return FILES[key] if maximum is not None else True
        with patch.object(pub,'public_read',side_effect=read):
            self.assertTrue(pub._probe_public_files(EXPECTED,removed))
        for present in (None,b'stale body'):
            with patch.object(pub,'public_read',side_effect=lambda url,maximum:
                              present if url.endswith(removed[1]) else read(url,maximum)):
                self.assertFalse(pub._probe_public_files(EXPECTED,removed))

    def test_removed_http_status_must_be_unredirected_404_or_410(self):
        url=pub.PAGE+'js/retired.js'
        for code in (200,301,403,404,410,500):
            with self.subTest(code=code), patch.object(pub,'build_opener') as opener:
                if code==200:
                    resp=opener.return_value.open.return_value.__enter__.return_value
                    resp.status=200
                    resp.geturl.return_value=url
                else:
                    opener.return_value.open.side_effect=HTTPError(url,code,'mock',{},None)
                self.assertEqual(pub.public_read(url,None) is True,code in (404,410))

    def test_worker_hard_deadline_cancels_slow_headers_and_dribbling_body(self):
        class Handler(BaseHTTPRequestHandler):
            def log_message(self,*args): pass
            def do_GET(self):
                try:
                    self.send_response(200)
                    self.send_header('Content-Length','100')
                    if self.server.delay_headers:
                        self.server.arrived.set()
                        self.server.release.wait(10)
                    self.end_headers()
                    self.wfile.write(b'x')
                    self.wfile.flush()
                    self.server.arrived.set()
                    self.server.release.wait(10)
                except OSError:
                    pass
        for headers in (False,True):
            with self.subTest(delayedHeaders=headers), ThreadingHTTPServer(('127.0.0.1',0),Handler) as server:
                server.arrived=threading.Event()
                server.release=threading.Event()
                server.delay_headers=headers
                server_thread=threading.Thread(target=server.serve_forever,daemon=True)
                server_thread.start()
                def loopback(argv,*,input,timeout,cwd,**_):
                    # Only the fixture splits startup from the HTTP stall. The
                    # production subprocess keeps its single overall budget.
                    prefix=(f'import publish_dev_pages; publish_dev_pages.PAGE={("http://127.0.0.1:"+str(server.server_port)+"/")!r}; '
                            'print("READY",flush=True); ')
                    local=[*argv[:2],prefix+argv[2]]
                    with subprocess.Popen(local,cwd=cwd,stdin=subprocess.PIPE,stdout=subprocess.PIPE,
                                          stderr=subprocess.DEVNULL,text=True) as process:
                        try:
                            with selectors.DefaultSelector() as ready:
                                ready.register(process.stdout,selectors.EVENT_READ)
                                self.assertTrue(ready.select(10),'probe process did not start')
                                self.assertEqual(process.stdout.readline().strip(),'READY')
                            # First observe the request independently of machine scheduling.
                            process.stdin.write(input);process.stdin.close();process.stdin=None
                            self.assertTrue(server.arrived.wait(10),'started probe did not request loopback')
                            self.assertEqual(timeout,0.6)
                            process.wait(timeout=timeout)
                            self.fail('HTTP stall returned instead of exceeding the probe budget')
                        finally:
                            if process.poll() is None: process.kill()
                            process.wait(timeout=10)
                try:
                    with patch.object(pub.subprocess,'run',side_effect=loopback):
                        self.assertFalse(pub.verify_public_files({'':(100,sha256(b'x'*100).hexdigest())},timeout=0.6))
                finally:
                    server.release.set()
                    server.shutdown()
                    server_thread.join()

    def test_probe_charges_worker_startup_to_same_budget(self):
        # A subprocess startup timeout is also a closed verification result;
        # do not add a second independent budget outside of the HTTP test.
        with patch.object(pub.subprocess,'run',side_effect=subprocess.TimeoutExpired('mock worker',0.6)) as run:
            self.assertFalse(pub.verify_public_files(EXPECTED,timeout=0.6))
        self.assertEqual(run.call_count,1)
        self.assertEqual(run.call_args.kwargs['timeout'],0.6)

    def test_end_to_end_deadline_is_shared_across_api_wait_and_asset_retries(self):
        seconds = 0
        timeouts = []

        def now():
            return seconds

        def advance(amount):
            nonlocal seconds
            seconds += amount

        def api(path, *, optional, timeout):
            self.assertEqual(path, TARGET+'/pages/builds/latest')
            self.assertTrue(optional)
            timeouts.append(('api', timeout))
            advance(30)
            return BUILT

        def read(expected, *, removed, timeout):
            self.assertEqual(expected, EXPECTED)
            timeouts.append(('assets', timeout))
            advance(timeout)
            return False

        with (patch.object(pub.time,'monotonic',side_effect=now),
              patch.object(pub.time,'sleep',side_effect=advance),
              patch.object(pub,'api',side_effect=api),
              patch.object(pub,'verify_public_files',side_effect=read)):
            report = pub.await_dev_publication(TARGET,COMMIT,EXPECTED)
        self.assertEqual(timeouts,[('api',30),('assets',75),('api',30),('assets',10)])
        self.assertEqual(seconds,150)
        self.assertEqual((report['status'],report['publicationState'],report['code']),
                         ('NOT_VERIFIED','PARTIAL_OR_UNKNOWN','DEV_PUBLIC_FILES_NOT_CURRENT'))

    def test_late_successful_api_read_does_not_authorize_public_receipt(self):
        seconds = 0

        def now():
            return seconds

        def api(path, *, optional, timeout):
            nonlocal seconds
            if seconds < 145:
                self.assertEqual(timeout,30)
                seconds += 30
            else:
                self.assertEqual(timeout,5)
                seconds += timeout
            return BUILT

        def read(*args, **kwargs):
            nonlocal seconds
            seconds = 145
            return True

        with (patch.object(pub.time,'monotonic',side_effect=now),
              patch.object(pub,'api',side_effect=api) as requests,
              patch.object(pub,'verify_public_files',side_effect=read)):
            report = pub.await_dev_publication(TARGET,COMMIT,EXPECTED)
        self.assertEqual(requests.call_count,2)
        self.assertEqual(seconds,150)
        self.assertEqual((report['status'],report['publicationState'],report['code']),
                         ('NOT_VERIFIED','PARTIAL_OR_UNKNOWN','DEV_PUBLICATION_REF_UNCONFIRMED'))
