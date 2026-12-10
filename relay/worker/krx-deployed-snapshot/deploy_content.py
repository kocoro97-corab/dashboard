#!/usr/bin/env python3
"""Replace only the module content of the dev Worker, keeping bindings, secrets and cron.

Uses Cloudflare `PUT /accounts/{account}/workers/scripts/{name}/content` with the same
27-module layout and entry path as the live script. Needs a token with Workers Scripts
Edit, given as CLOUDFLARE_API_TOKEN (or injected by a proxy). Default is --check only.
"""
import argparse, hashlib, json, os, sys, urllib.request, uuid
from pathlib import Path

NAME = 'myinvest-v2-dev-relay'
ENTRY = 'myinvest-index-close-worker-local/worker/krx-pilot-entry-candidate.mjs'
# Live after the 2026-12-10 06:02 UTC KRX retry deploy (previous: 3184c0e2…, snapshot 5e42cd0).
EXPECTED_ETAG = '97ea8edff3f88db19bc9725cb4b05a142c3077302a5a73f75f610765d83e0a5f'
ROOT = Path(__file__).resolve().parent
API = 'https://api.cloudflare.com/client/v4'


def call(method, url, data=None, headers=None):
    h = {'Authorization': 'Bearer ' + os.environ.get('CLOUDFLARE_API_TOKEN', 'proxy-injected')}
    h.update(headers or {})
    req = urllib.request.Request(url, data=data, headers=h, method=method)
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.status, dict(r.headers), r.read()


def modules():
    names = [line.split()[1] for line in (ROOT / 'DEPLOYED_SHA256SUMS').read_text().splitlines() if line.strip()]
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
    if etag != EXPECTED_ETAG:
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
