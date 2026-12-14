#!/usr/bin/env python3
"""Dev relay candidate (trade ledger allowlist): replace only module content, keeping bindings, secrets and cron.

Uses Cloudflare `PUT /accounts/{account}/workers/scripts/{name}/content` with the same
27-module layout of the live script plus the KRX stock daily module, same entry path. Needs a token with Workers Scripts
Edit, given as CLOUDFLARE_API_TOKEN (or injected by a proxy). Default is --check only.
"""
import argparse, hashlib, json, os, sys, urllib.request, uuid
from pathlib import Path

NAME = 'myinvest-v2-dev-relay'
ENTRY = 'myinvest-index-close-worker-local/worker/krx-pilot-entry-candidate.mjs'
# Live after the 2026-12-14 Daum daily upload (version 4889ceed, ETag 3399f718…).
EXPECTED_ETAG_PREFIX = '3c05fae2'
# 2026-12-12: KRX 전 종목 일별 시세(krxStockDaily) 읽기 모듈, 일봉 보관(krx-stock-history)·장중 수집(krx-intraday-collect) 모듈 추가 → 30모듈.
EXTRA_MODULES = ['myinvest-index-close-worker-local/worker/krx-stock-daily-read.mjs', 'myinvest-index-close-worker-local/worker/krx-stock-history.mjs', 'myinvest-index-close-worker-local/worker/krx-intraday-collect.mjs',
    # 2026-12-14: 알림(krx-alerts)·ETF 일별(krx-etf-daily)·공개 시세 저장본(public-snap) 모듈 추가 → 33모듈.
    'myinvest-index-close-worker-local/worker/krx-alerts.mjs', 'myinvest-index-close-worker-local/worker/krx-etf-daily.mjs', 'myinvest-index-close-worker-local/worker/public-snap.mjs']
SUMS = Path(__file__).resolve().parent.parent / 'krx-deployed-snapshot' / 'DEPLOYED_SHA256SUMS'
ROOT = Path(__file__).resolve().parent
API = 'https://api.cloudflare.com/client/v4'


def call(method, url, data=None, headers=None):
    h = {'Authorization': 'Bearer ' + os.environ.get('CLOUDFLARE_API_TOKEN', 'proxy-injected')}
    h.update(headers or {})
    req = urllib.request.Request(url, data=data, headers=h, method=method)
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.status, dict(r.headers), r.read()


def modules():
    names = [line.split()[1] for line in SUMS.read_text().splitlines() if line.strip()] + EXTRA_MODULES
    if len(names) != 33 or ENTRY not in names or len(set(names)) != len(names):
        sys.exit('MODULE_SET_CHANGED')
    return [(n, (ROOT / n).read_bytes()) for n in names]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--account', required=True)
    ap.add_argument('--deploy', action='store_true', help='actually upload (default: check only)')
    a = ap.parse_args()
    base = f'{API}/accounts/{a.account}/workers/scripts/{NAME}'
    _, headers, _ = call('GET', base + '/content/v2')
    etag = headers.get('Etag', '').strip('"')
    print('live etag', etag)
    if not etag.startswith(EXPECTED_ETAG_PREFIX):
        sys.exit('LIVE_SCRIPT_CHANGED: re-read the live script before deploying')
    mods = modules()
    for n, b in mods:
        print(hashlib.sha256(b).hexdigest()[:12], n)
    if not a.deploy:
        print('CHECK_ONLY: nothing uploaded')
        return
    boundary = uuid.uuid4().hex
    parts = [('metadata', 'metadata.json', 'application/json', json.dumps({'main_module': ENTRY}).encode())]
    parts += [(n, n, 'application/javascript+module', b) for n, b in mods]
    body = b''.join(
        f'--{boundary}\r\nContent-Disposition: form-data; name="{field}"; filename="{fname}"\r\nContent-Type: {ctype}\r\n\r\n'.encode() + data + b'\r\n'
        for field, fname, ctype, data in parts) + f'--{boundary}--\r\n'.encode()
    status, _, out = call('PUT', base + '/content', body, {'Content-Type': 'multipart/form-data; boundary=' + boundary})
    result = json.loads(out)
    print('upload', status, result.get('success'), [e.get('code') for e in result.get('errors', [])])
    if not result.get('success'):
        sys.exit(1)


if __name__ == '__main__':
    main()
