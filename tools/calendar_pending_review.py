"""Standalone owner-run READ-ONLY review of the existing isolated calendar candidate.
GET version/settings/deployment metadata only; no script source, keys, Google/NH,
activation, deletion, rollback or settings write. Never prints provider values.
"""
import copy
import getpass
import json
import re
import sys
import urllib.error
import urllib.request
from pathlib import Path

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


def reader(account, token, opener=None):
    if not re.fullmatch(r'[a-fA-F0-9]{32}', account or ''):
        raise Stop('ACCOUNT_ID_INVALID')
    if not isinstance(token, str) or not token or len(token) > 2048 or any(ord(c) < 33 or ord(c) > 126 for c in token):
        raise Stop('TOKEN_FORMAT_INVALID')
    base = 'https://api.cloudflare.com/client/v4/accounts/' + account + '/workers/scripts/' + NAME
    opener = opener or urllib.request.build_opener(NoRedirect())

    def read(suffix):
        if suffix not in ('/settings', '/deployments', '/versions') and not (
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


def review(read, owner='/home/kocoro97/myinvest-v2-fresh-private-r2'):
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
            **checks, 'readyForActivation': False,
            'nextGate': 'VERIFY_CANDIDATE_CODE_AND_MATCHING_PRIVATE_PLAN_BEFORE_ANY_ACTIVATION'}


def main():
    counters = {'deploymentAttempted': False, 'settingsWriteCalls': 0, 'secretWriteCalls': 0,
                'gasCalls': 0, 'googleCalls': 0, 'nhCalls': 0, 'accountCalls': 0,
                'orderCalls': 0, 'credentialsIncluded': False}
    try:
        if not sys.stdin.isatty():
            raise Stop('HIDDEN_OWNER_TERMINAL_REQUIRED')
        account = getpass.getpass('Existing Cloudflare Account ID (hidden): ')
        token = getpass.getpass('Existing Cloudflare API token (hidden): ')
        result = review(reader(account, token))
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
