"""Standalone owner-run READ-ONLY review of the existing isolated calendar candidate.
GET version/settings/deployment metadata; --verify-code additionally compares the
existing isolated pending code to its private local candidate, in memory only.
No production source, keys, Google/NH, activation, deletion or settings write.
Never prints private source or provider values.
"""
import argparse
import copy
import getpass
import hashlib
import json
import re
import sys
import urllib.error
import urllib.request
import urllib.parse
from pathlib import Path
from email.parser import BytesParser
from email.policy import default as email_policy

NAME = 'myinvest-v2-dev-relay'
EXPECTED_ACTIVE = '4d4f3cd7-02b5-427a-80aa-35217a5ce2cb'
UUID = re.compile(r'[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\Z')
KNOWN = {'GOOGLE_CALENDAR_CLIENT_ID', 'GOOGLE_CALENDAR_CLIENT_SECRET',
         'CALENDAR_IDENTITY_BRIDGE_KEY', 'GOOGLE_CALENDAR_ENCRYPTION_KEY',
         'GOOGLE_CALENDAR_ENABLED', 'MYINVEST_EXPECTED_METADATA', 'GATE'}

class Stop(Exception):
    def __init__(self, code, http=None):
        self.code, self.http = code, http

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def reader(account, token, opener=None, *, include_code=False):
    if not re.fullmatch(r'[a-fA-F0-9]{32}', account or ''):
        raise Stop('ACCOUNT_ID_INVALID')
    if not isinstance(token, str) or not token or len(token) > 2048 or any(ord(c) < 33 or ord(c) > 126 for c in token):
        raise Stop('TOKEN_FORMAT_INVALID')
    base = 'https://api.cloudflare.com/client/v4/accounts/' + account + '/workers/scripts/' + NAME
    opener = opener or urllib.request.build_opener(NoRedirect())

    def read(suffix):
        if not (include_code and suffix == '/content/v2') and suffix not in ('/settings', '/deployments', '/versions') and not (
                suffix.startswith('/versions/') and UUID.fullmatch(suffix[len('/versions/'):])):
            raise Stop('READ_ONLY_ROUTE_DENIED')
        request = urllib.request.Request(base + suffix, method='GET', headers={
            'Authorization': 'Bearer ' + token, 'Accept': 'application/json',
            'User-Agent': 'MYInvest-Calendar-Pending-ReadOnly/1.0'})
        try:
            with opener.open(request, timeout=30) as response:
                raw = response.read(2097153)
                if len(raw) > 2097152:
                    raise Stop('RESPONSE_TOO_LARGE')
                if suffix == '/content/v2':
                    return {'body':raw,'contentType':response.headers.get('Content-Type',''),'entrypoint':response.headers.get('cf-entrypoint')}
                result = json.loads(raw)
        except urllib.error.HTTPError as error:
            raise Stop('READ_ONLY_HTTP_REJECTED', error.code) from None
        except Stop:
            raise
        except Exception:
            raise Stop('READ_ONLY_RESPONSE_UNCONFIRMED') from None
        if not isinstance(result, dict) or result.get('success') is not True:
            raise Stop('READ_ONLY_API_REJECTED')
        return result.get('result')
    return read


def deployment(doc):
    rows = doc.get('deployments') if isinstance(doc, dict) else None
    if not isinstance(rows, list) or not rows or not isinstance(rows[0], dict):
        raise Stop('DEPLOYMENT_INVALID')
    row = rows[0]
    versions = row.get('versions')
    if not isinstance(versions, list) or len(versions) != 1 or not UUID.fullmatch(versions[0].get('version_id', '')) or versions[0].get('percentage') != 100:
        raise Stop('SINGLE_ACTIVE_VERSION_REQUIRED')
    if not UUID.fullmatch(row.get('id', '')):
        raise Stop('DEPLOYMENT_INVALID')
    return row['id'], versions[0]['version_id']


def history(doc):
    rows = doc.get('items') if isinstance(doc, dict) else doc
    if not isinstance(rows, list) or not rows:
        raise Stop('VERSION_HISTORY_INVALID')
    ids, numbers = set(), set()
    for row in rows:
        if not isinstance(row, dict) or not UUID.fullmatch(row.get('id', '')) or type(row.get('number')) is not int or row['number'] < 1 or row['id'] in ids or row['number'] in numbers:
            raise Stop('VERSION_HISTORY_INVALID')
        ids.add(row['id']); numbers.add(row['number'])
    return sorted(rows, key=lambda r: r['number'], reverse=True)


def bindings(version):
    resources = version.get('resources')
    rows = resources.get('bindings') if isinstance(resources, dict) else None
    if not isinstance(rows, list):
        raise Stop('VERSION_BINDINGS_UNAVAILABLE')
    result = {}
    for row in rows:
        if not isinstance(row, dict) or not isinstance(row.get('name'), str) or row['name'] in result:
            raise Stop('VERSION_BINDINGS_INVALID')
        result[row['name']] = row
    return result


def checkpoint_summary(owner, pending, active):
    # Only inspect the existing calendar tool's bounded private checkpoint layout.
    root = Path(owner)
    result = {'calendarCheckpointMatchesCandidate': False, 'matchingCheckpointCount': 0}
    if not root.is_dir() or root.is_symlink():
        return result
    paths = list(root.glob('calendar-connect-*/private-checkpoint.json'))
    if len(paths) > 40:
        raise Stop('CHECKPOINT_REVIEW_LIMIT')
    for path in paths:
        if path.is_symlink() or path.parent.is_symlink() or not path.is_file() or path.stat().st_size > 2097152:
            raise Stop('PRIVATE_CHECKPOINT_INVALID')
        try:
            doc = json.loads(path.read_text())
        except Exception:
            raise Stop('PRIVATE_CHECKPOINT_INVALID') from None
        if doc.get('candidate') == pending and doc.get('active', {}).get('version') == active:
            result['matchingCheckpointCount'] += 1
    result['calendarCheckpointMatchesCandidate'] = result['matchingCheckpointCount'] == 1
    return result


def private_file(path, limit=2097152):
    path = Path(path)
    if path.is_symlink() or not path.is_file() or path.stat().st_size > limit:
        raise Stop('PRIVATE_CANDIDATE_FILE_INVALID')
    return path.read_bytes()


def code_bytes(content):
    raw = content.get('body'); kind = content.get('contentType', '')
    if not isinstance(raw, bytes) or len(raw)>2097152 or content.get('entrypoint') not in (None, 'worker.mjs'):
        raise Stop('CANDIDATE_MODULE_UNCONFIRMED')
    if kind.lower().startswith('multipart/'):
        message=BytesParser(policy=email_policy).parsebytes(('Content-Type: '+kind+'\r\nMIME-Version: 1.0\r\n\r\n').encode()+raw)
        if not message.is_multipart() or message.defects:
            raise Stop('CANDIDATE_MODULE_UNCONFIRMED')
        modules=[]
        for part in message.iter_parts():
            name=part.get_filename() or part.get_param('name', header='content-disposition')
            if name=='metadata': continue
            if name!='worker.mjs' or part.is_multipart() or part.defects:
                raise Stop('CANDIDATE_MODULE_UNCONFIRMED')
            modules.append(part.get_payload(decode=True))
        if len(modules)!=1: raise Stop('CANDIDATE_MODULE_UNCONFIRMED')
        raw=modules[0]
    if not raw: raise Stop('CANDIDATE_MODULE_UNCONFIRMED')
    return raw


def logical(folder):
    root=Path(folder)
    if root.is_symlink() or not root.is_dir(): raise Stop('PRIVATE_SOURCE_LAYOUT_INVALID')
    result={}
    for p in root.iterdir():
        if p.is_symlink() or not p.is_file(): raise Stop('PRIVATE_SOURCE_LAYOUT_INVALID')
        if p.name=='.clasp.json': continue
        raw=private_file(p).decode('utf-8')
        if p.name=='appsscript.json': key='appsscript'; value=json.dumps(json.loads(raw),sort_keys=True)
        elif p.suffix in ('.gs','.js'): key=p.stem; value=raw.replace('\r\n','\n').strip()
        else: raise Stop('PRIVATE_SOURCE_LAYOUT_INVALID')
        if key in result: raise Stop('PRIVATE_SOURCE_LAYOUT_INVALID')
        result[key]=value
    return result


def candidate_proof(read, owner, pending, active):
    root=Path(owner)
    if not checkpoint_summary(root,pending,active)['calendarCheckpointMatchesCandidate']:
        raise Stop('UNIQUE_MATCHING_CALENDAR_CHECKPOINT_REQUIRED')
    matches=[]
    for path in root.glob('calendar-connect-*/private-checkpoint.json'):
        doc=json.loads(private_file(path).decode('utf-8'))
        if doc.get('candidate')==pending and doc.get('active',{}).get('version')==active:
            matches.append((path.parent,doc))
    folder,cp=matches[0]
    candidate=private_file(folder/'calendar-worker.mjs')
    actual=code_bytes(read('/content/v2'))
    if actual!=candidate: raise Stop('PENDING_CANDIDATE_CODE_MISMATCH')
    if private_file(folder/'calendar-worker.mjs')!=candidate: raise Stop('CONCURRENT_PRIVATE_CANDIDATE_CHANGE')
    plan=json.loads(private_file(root/'fresh-plan.json').decode('utf-8'))
    if cp.get('oldPlan')!=plan: raise Stop('OWNER_PLAN_CHANGED_REVIEW_REQUIRED')
    original=logical(folder/'original'); target=logical(folder/'target')
    if logical(root/'bundle')!=original: raise Stop('OWNER_BUNDLE_CHANGED_REVIEW_REQUIRED')
    changed={key for key in original.keys()|target.keys() if original.get(key)!=target.get(key)}
    if not changed or changed-{'StagingBridge','CalendarIdentityBridge'} or original.get('appsscript')!=target.get('appsscript'):
        raise Stop('UNRELATED_GAS_OR_SCOPE_DIFFERENCE')
    phase=cp.get('phase')
    allowed={'CANDIDATE_UPLOADED','GAS_PUSH_ATTEMPTED','GAS_DEPLOYED','IDENTITY_CONFIGURED','WORKER_ACTIVATION_ATTEMPTED','WORKER_ACTIVE','REMOTE_VERIFIED','COMPLETE'}
    return {'candidateCodeBytesMatchPrivateCheckpoint':True,'ownerPlanUnchanged':True,
            'ownerBundleMatchesOriginalCheckpoint':True,'localPlannedGasModules':sorted(changed),
            'localAuthManifestUnchanged':True,'checkpointPhase':phase if phase in allowed else 'OTHER',
            'liveGasSourceVerified':False,'liveIdentityConfigurationVerified':False,
            'candidateBuiltFromReviewedSource':'NOT_RECOMPILED_IN_THIS_READ_ONLY_CHECK'}


class IsolatedRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, request, fp, code, message, headers, url):
        u=urllib.parse.urlsplit(url)
        if u.scheme!='https' or u.hostname not in ('script.google.com','script.googleusercontent.com') or u.username or u.password or u.port not in (None,443):
            raise Stop('ISOLATED_METADATA_REDIRECT_DENIED')
        return super().redirect_request(request,fp,code,message,headers,url)


def isolated_metadata(plan, opener=None):
    # An appVersion request only. No session, identity initialization, scopes or NH.
    script=plan.get('scriptId',''); url=plan.get('url','')
    if not re.fullmatch(r'[A-Za-z0-9_-]{20,200}',script) or script=='1WwqTZuH36L3sYdwmz8POXLmW-1Xw4oC4AGkFPSeueaEVBMB31ua_CkYL':
        raise Stop('ISOLATED_PLAN_TARGET_REQUIRED')
    m=re.fullmatch(r'https://script\.google\.com/macros/s/([A-Za-z0-9_-]+)/exec',url)
    denied={'AKfycbxySfUKUai418Ar7C8RI6gwBJpjSZXH4y8EX2JhJZG9nGz7RVB0WCZGl3H1wHxOWGVd'}
    if not m or m[1] in denied: raise Stop('ISOLATED_PLAN_TARGET_REQUIRED')
    if not re.fullmatch(r'[a-f0-9]{64}',plan.get('sourceDigest','')) or not re.fullmatch(r'[a-f0-9]{64}',plan.get('sheetHash','')) or not re.fullmatch(r'[a-f0-9]{40}',plan.get('revision','')):
        raise Stop('ISOLATED_PLAN_TARGET_REQUIRED')
    request=urllib.request.Request(url,method='POST',data=b'{"action":"appVersion"}',headers={'Content-Type':'text/plain;charset=utf-8','User-Agent':'MYInvest-Isolated-Calendar-Readiness/1.0'})
    try:
        with (opener or urllib.request.build_opener(IsolatedRedirect())).open(request,timeout=30) as response:
            raw=response.read(1048577)
            if len(raw)>1048576: raise Stop('ISOLATED_METADATA_UNCONFIRMED')
            meta=json.loads(raw)
    except Stop: raise
    except Exception: raise Stop('ISOLATED_METADATA_UNCONFIRMED') from None
    if not isinstance(meta,dict) or meta.get('success') is not True or meta.get('freshTestEnvironment') is not True or meta.get('testEnvironment')!='nh-staging' or meta.get('scriptHash')!=hashlib.sha256(script.encode()).hexdigest() or meta.get('sheetHash')!=plan['sheetHash']:
        raise Stop('ISOLATED_METADATA_TARGET_MISMATCH')
    return {'liveIsolatedMetadataVerified':True,
            'liveGasMatchesOriginalPlan':meta.get('revision')==plan['revision'] and meta.get('sourceDigest')==plan.get('sourceDigest'),
            'liveCalendarIdentityVersion1':meta.get('calendarIdentityVersion')==1,
            'liveCalendarIdentityConfigured':meta.get('calendarIdentityConfigured') is True,
            'liveServerHourPolicy':meta.get('sessionIdleMs')==3600000,
            'liveGasSourceVerified':False}


def review(read, owner='/home/kocoro97/myinvest-v2-fresh-private-r2', *, verify_code=False, verify_readiness=False, metadata_reader=isolated_metadata):
    before = copy.deepcopy(read('/deployments')); identity = deployment(before)
    if identity[1] != EXPECTED_ACTIVE:
        raise Stop('ACTIVE_VERSION_CHANGED_REVIEW_REQUIRED')
    versions = history(read('/versions')); pending = versions[0]['id']
    if pending == identity[1]:
        return {'status': 'PASS', 'phase': 'NO_PENDING_VERSION_READ_ONLY', 'activeVersion': identity[1], 'readyForActivation': False}
    old = read('/versions/' + identity[1]); new = read('/versions/' + pending)
    if old.get('id') != identity[1] or new.get('id') != pending:
        raise Stop('VERSION_ID_MISMATCH')
    settings = copy.deepcopy(read('/settings'))
    a, b = bindings(old), bindings(new)
    changed = {name for name in a.keys() | b.keys() if a.get(name) != b.get(name)}
    old_script = old.get('resources', {}).get('script', {})
    new_script = new.get('resources', {}).get('script', {})
    same_code = bool(old_script.get('etag')) and bool(new_script.get('etag')) and old_script['etag'] == new_script['etag']
    checks = checkpoint_summary(owner, pending, identity[1])
    proof=candidate_proof(read,owner,pending,identity[1]) if verify_code or verify_readiness else {}
    live=metadata_reader(json.loads(private_file(Path(owner)/'fresh-plan.json').decode('utf-8'))) if verify_readiness else {}
    after = read('/deployments'); after_history = history(read('/versions'))
    if after != before or after_history != versions or settings != read('/settings'):
        raise Stop('CONCURRENT_CHANGE_NO_WRITE')
    return {'status': 'PASS', 'phase': 'CALENDAR_PENDING_VERSION_REVIEW_READ_ONLY',
            'activeVersion': identity[1], 'pendingVersion': pending,
            'candidateImmediatelyFollowsActive': len(versions) > 1 and versions[1]['id'] == identity[1],
            'activeVersionUnchanged': True, 'deploymentIdUnchanged': True,
            'knownChangedBindingNames': sorted(changed & KNOWN),
            'otherChangedBindingCount': len(changed - KNOWN),
            'bindingNamesUnchanged': a.keys() == b.keys(),
            'versionScriptEtagsAvailable': bool(old_script.get('etag')) and bool(new_script.get('etag')),
            'versionScriptEtagsEqual': same_code,
            'comparisonScope': 'PROVIDER_VERSION_METADATA_ONLY_NOT_SECRET_VALUES_OR_CODE_BYTES',
            **checks, **proof, **live, 'readyForActivation': False,
            'nextGate': ('REVIEW_COORDINATED_ISOLATED_IDENTITY_CONNECTION_PLAN' if verify_readiness else 'VERIFY_LIVE_ISOLATED_METADATA_BEFORE_ANY_ACTIVATION' if verify_code else 'VERIFY_CANDIDATE_CODE_AND_MATCHING_PRIVATE_PLAN_BEFORE_ANY_ACTIVATION')}


def main():
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--verify-readiness',action='store_true',help='Compare existing candidate and read isolated appVersion only; never activate');parser.add_argument('--verify-code',action='store_true',help='Also compare latest uploaded code to the existing private candidate; never deploy');args=parser.parse_args()
    counters = {'deploymentAttempted': False, 'settingsWriteCalls': 0, 'secretWriteCalls': 0,
                'gasCalls': 'NOT_ATTEMPTED_OR_UNCONFIRMED' if args.verify_readiness else 0, 'googleCalls': 0, 'nhCalls': 0, 'accountCalls': 0,
                'orderCalls': 0, 'credentialsIncluded': False}
    try:
        if not sys.stdin.isatty():
            raise Stop('HIDDEN_OWNER_TERMINAL_REQUIRED')
        account = getpass.getpass('Existing Cloudflare Account ID (hidden): ')
        token = getpass.getpass('Existing Cloudflare API token (hidden): ')
        result = review(reader(account, token, include_code=args.verify_code or args.verify_readiness), verify_code=args.verify_code, verify_readiness=args.verify_readiness)
        if args.verify_readiness:counters['gasCalls']=1 if result.get('liveIsolatedMetadataVerified') else 0
    except Stop as error:
        result = {'status': 'NOT_RUN', 'code': error.code}
        if error.http is not None:
            result['http'] = error.http
    except Exception:
        result = {'status': 'NOT_RUN', 'code': 'PENDING_REVIEW_UNCONFIRMED'}
    print(json.dumps({**result, **counters}))
    return 0 if result.get('status') == 'PASS' else 1

if __name__ == '__main__':
    raise SystemExit(main())
