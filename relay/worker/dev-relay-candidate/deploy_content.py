#!/usr/bin/env python3
"""Dev relay candidate (trade ledger allowlist): replace only module content, keeping bindings, secrets and cron.

Uses Cloudflare `PUT /accounts/{account}/workers/scripts/{name}/content` with the same
27-module layout and entry path as the live script. Needs a token with Workers Scripts
Edit, given as CLOUDFLARE_API_TOKEN (or injected by a proxy). Default is --check only.
"""
import argparse, hashlib, json, os, sys, urllib.request, uuid
from pathlib import Path

NAME = 'myinvest-v2-dev-relay'
ENTRY = 'myinvest-index-close-worker-local/worker/krx-pilot-entry-candidate.mjs'
# Live after the 2026-12-11 03:36 logout-revoke upload (version 66bf252e, ETag 1fd0bf39…).
EXPECTED_ETAG_PREFIX = '1fd0bf39'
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
    names = [line.split()[1] for line in SUMS.read_text().splitlines() if line.strip()]
    if len(names) != 27 or ENTRY not in names:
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
