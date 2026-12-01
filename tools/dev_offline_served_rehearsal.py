"""Verify complete simulated Pages receipts over IPv4 loopback only."""

import argparse
from dataclasses import dataclass
import hashlib
from html.parser import HTMLParser
import http.client
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import tempfile
import threading
from urllib.parse import urlsplit

from build_dev_pages import ROOT
from dev_artifact_recovery_rehearsal import unique_document, verify
from dev_multiprocess_publish_rehearsal import Pin, Preview, rehearse
from publish_dev_pages import source_snapshot


class ReceiptRejected(RuntimeError):
    """The simulated site did not serve the approved bytes."""


@dataclass(frozen=True)
class Entry:
    name: str
    size: int
    sha256: str


class LocalAssetLinks(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.urls = set()

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        url = (attrs.get('src') if tag == 'script' else
               attrs.get('href') if tag == 'link' and attrs.get('rel') == 'stylesheet' else None)
        if url and not url.startswith(('https://', 'http://', '//')):
            parts = urlsplit(url)
            if parts.scheme or parts.netloc or parts.fragment or not parts.path:
                raise ReceiptRejected('INVALID_LOCAL_ASSET_URL')
            self.urls.add((url, parts.path))


def plan(root, pin):
    """Create a trusted request plan from a known revision and manifest digest."""
    root = Path(root)
    verify(root, pin.revision, pin.manifest)
    manifest = unique_document(root / 'asset-manifest.json')
    entries = {name: Entry(name, (root / name).stat().st_size, value)
               for name, value in manifest.items()}
    entries['asset-manifest.json'] = Entry('asset-manifest.json',
                                           (root / 'asset-manifest.json').stat().st_size,
                                           pin.manifest)
    urls = {'/' + name: entry for name, entry in entries.items()}
    urls['/'] = entries['index.html']
    parser = LocalAssetLinks()
    parser.feed((root / 'index.html').read_text(encoding='utf-8'))
    for url, name in parser.urls:
        if name not in entries:
            raise ReceiptRejected('LOCAL_ASSET_ABSENT_FROM_MANIFEST')
        urls['/' + url] = entries[name]
    return urls


@dataclass(frozen=True)
class Reply:
    status: int
    body: bytes
    location: str | None = None


class LocalReceiptServer(ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self, root, urls, variants):
        self.root, self.urls, self.variants = root, urls, variants
        super().__init__(('127.0.0.1', 0), LocalReceiptHandler)

    def handle_error(self, request, client_address):
        # Expected early close when the checker rejects a non-200 response.
        pass


class LocalReceiptHandler(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def do_GET(self):
        target = self.path
        if target not in self.server.urls:
            self.send_error(404)
            return
        try:
            supplied = self.server.variants.get(target)
            if supplied is None:
                supplied = Reply(200, (self.server.root / self.server.urls[target].name).read_bytes())
            self.send_response(supplied.status)
            if supplied.location is not None:
                self.send_header('Location', supplied.location)
            self.send_header('Content-Length', str(len(supplied.body)))
            self.end_headers()
            self.wfile.write(supplied.body)
        except FileNotFoundError:
            self.send_error(404)


def read_loopback(port, urls):
    for url, expected in sorted(urls.items()):
        connection = http.client.HTTPConnection('127.0.0.1', port, timeout=5)
        try:
            connection.request('GET', url, headers={'Accept-Encoding': 'identity'})
            response = connection.getresponse()
            if response.status != 200:
                raise ReceiptRejected('HTTP_STATUS_MISMATCH:' + url)
            if response.getheader('Content-Length') != str(expected.size):
                raise ReceiptRejected('HTTP_SIZE_MISMATCH:' + url)
            body = response.read(expected.size + 1)
            if len(body) != expected.size or hashlib.sha256(body).hexdigest() != expected.sha256:
                raise ReceiptRejected('HTTP_DIGEST_MISMATCH:' + url)
        except (OSError, http.client.HTTPException) as error:
            raise ReceiptRejected('HTTP_READ_FAILED:' + url) from error
        finally:
            connection.close()


def inspect(root, urls, *, variants=None):
    # The server binds an OS-assigned loopback port; there is no external URL,
    # proxy handler or redirect handling. It serves only the pinned path set.
    root = Path(root)
    with LocalReceiptServer(root, urls, variants or {}) as server:
        thread = threading.Thread(target=server.serve_forever,
                                  kwargs={'poll_interval': .05}, daemon=True)
        thread.start()
        try:
            read_loopback(server.server_port, urls)
        finally:
            server.shutdown()
            thread.join(5)
    return {'uniqueAssets': len(set(urls.values())), 'verifiedUrls': len(urls)}


def rejected(root, urls, key, reply, reason):
    try:
        inspect(root, urls, variants={key: reply})
    except ReceiptRejected as exc:
        if str(exc) == reason + ':' + key:
            return str(exc)
        raise
    raise RuntimeError('UNEXPECTED_OFFLINE_RECEIPT_ACCEPTANCE')


def exercise(root, previous_source, previous_sha, candidate_source, candidate_sha):
    simulated = rehearse(root, previous_source, previous_sha, candidate_source, candidate_sha)
    preview = Preview(root)
    visible = preview.current().pin
    restored = Pin(**simulated['recovered'])
    if visible.revision != candidate_sha or restored.revision != previous_sha:
        raise RuntimeError('UNEXPECTED_VERIFIED_RELEASE')
    candidate_root, restored_root = preview.path(visible), preview.path(restored)
    urls = plan(candidate_root, visible)
    restored_urls = plan(restored_root, restored)
    fresh = inspect(candidate_root, urls)
    recovered = inspect(restored_root, restored_urls)

    key = '/data/us-instruments.json'
    current = (candidate_root / key.lstrip('/')).read_bytes()
    old = (restored_root / key.lstrip('/')).read_bytes()
    if old == current:
        raise RuntimeError('BROKEN_STALE_DATA_FIXTURE')
    negative = {'staleReference': rejected(
        candidate_root, urls, key, Reply(200, old),
        'HTTP_DIGEST_MISMATCH' if len(old) == len(current) else 'HTTP_SIZE_MISMATCH'),
        'oversizedAsset': rejected(candidate_root, urls, key, Reply(200, current+b'\n'),
                                  'HTTP_SIZE_MISMATCH'),
        'redirect': rejected(candidate_root, urls, key, Reply(302, b'', '/index.html'),
                             'HTTP_STATUS_MISMATCH')}
    return {'status': 'PASS', 'scope': 'OFFLINE_LOOPBACK_RECEIPT_ONLY',
            'previousSource': previous_sha, 'candidateSource': candidate_sha,
            'candidateManifest': visible.manifest, 'recoveredManifest': restored.manifest,
            'candidateHttp': fresh, 'recoveredHttp': recovered, 'rejected': negative,
            'externalProviderCalls': 0, 'remoteChanges': False, 'deployPerformed': False}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--previous-sha', required=True)
    parser.add_argument('--candidate-sha', required=True)
    args = parser.parse_args()
    os.environ['GIT_NO_LAZY_FETCH'] = '1'
    os.environ['GIT_ALLOW_PROTOCOL'] = ''
    with tempfile.TemporaryDirectory(prefix='dev-served-receipt-') as temp:
        root = Path(temp)
        old, new = root / 'previous', root / 'candidate'
        source_snapshot(args.previous_sha, old, repo=ROOT)
        source_snapshot(args.candidate_sha, new, repo=ROOT)
        site = root / 'site'
        site.mkdir()
        result = exercise(site, old, args.previous_sha, new, args.candidate_sha)
        print(json.dumps(result, indent=2))


if __name__ == '__main__':
    main()
