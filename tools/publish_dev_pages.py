"""Publish public frontend assets to the fixed, separate, free development repo.
Uses the owner's existing GitHub login. Never changes dashboard Pages settings.
"""
import argparse
import base64
import hashlib
import io
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import time
from http.client import HTTPException
from urllib.error import HTTPError
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener
from build_dev_pages import build, ROOT, PAGE
from dev_ci_gate import CIRejected, positive, require_green
from dev_public_asset_gate import (EntryLinks, bound_asset, checked_manifest, managed_name, preserve_reference_pair,
                                   receipt_plan, receipt_url, require_calendar_non_regression, safe_path, snapshot_public_data)
from dev_artifact_recovery_rehearsal import verify as verify_staged_artifact

REPO = 'kocoro97-corab/dashboard-v2-dev'
BRANCH = 'dev-pages'
DESCRIPTION = 'Isolated MY INVEST V2 development login and HTTPS validation. No credentials or financial data.'
SOURCE_BRANCH = 'feat/nh-integration-v2'
PREVIEW_BRANCH = 'fix/visible-first-market-20261125'
PREVIEW_PR = 10
NEXT_PREVIEW_BRANCH = 'fix/visible-first-data-20261125'
NEXT_PREVIEW_PR = 11
TIMING_PREVIEW_BRANCH = 'fix/relay-timing-diagnostics-20261125'
TIMING_PREVIEW_PR = 12
RETRY_PREVIEW_BRANCH = 'fix/relay-retry-isolation-preview-20261126'
RETRY_PREVIEW_PR = 13
UI_PREVIEW_BRANCH = 'feat/mobile-sector-news-calendar-ui-20261126'
UI_PREVIEW_PR = 14
QUERY_PREVIEW_BRANCH = 'fix/verified-query-performance-20261126'
VALIDATED_BRANCH = 'fix/validated-candidate-20261129'
SHEETS_BRANCH = 'fix/private-briefing-sheets-20261202'
VALIDATED_BASE_BRANCH = 'verify/synthetic-ci-base-20261129'
APPROVED_SOURCE_BRANCHES = (SOURCE_BRANCH,PREVIEW_BRANCH,NEXT_PREVIEW_BRANCH,TIMING_PREVIEW_BRANCH,RETRY_PREVIEW_BRANCH,UI_PREVIEW_BRANCH,QUERY_PREVIEW_BRANCH,VALIDATED_BRANCH,SHEETS_BRANCH)
# Accept the already deployed reader profile only as a prior marker, not as
# a newly publishable branch through this tool.
PRIOR_SOURCE_BRANCHES = APPROVED_SOURCE_BRANCHES + ('feat/private-original-briefing-read-20261126',)


class Stop(Exception):pass


class PushUncertain(Stop):
    """Push was dispatched, but acceptance could not be confirmed."""


def api(path, method='GET', data=None, optional=False, *, timeout=30):
    args = ['gh', 'api', '--method', method, path]
    if data is not None:args += ['--input', '-']
    result = subprocess.run(args, input=json.dumps(data) if data is not None else None,
                            text=True, capture_output=True, timeout=timeout)
    if result.returncode:
        if optional and '(HTTP 404)' in result.stderr:return None
        raise Stop('OWNER_GITHUB_REPO_PERMISSION_REQUIRED')
    return json.loads(result.stdout) if result.stdout.strip() else {}


def git(args, cwd):
    env = dict(os.environ, GIT_TERMINAL_PROMPT='0')
    result = subprocess.run(['git', *args], cwd=cwd, env=env, text=True, capture_output=True, timeout=60)
    if result.returncode:raise Stop('DEV_GIT_OPERATION_STOP')
    return result.stdout.strip()


def verified_source_commit(expected_source_sha=None, source_branch=SOURCE_BRANCH):
    """Fail closed when the owner's checkout differs from the intended V2 branch/commit."""
    branch = git(['branch', '--show-current'], ROOT)
    if source_branch not in APPROVED_SOURCE_BRANCHES or branch != source_branch:raise Stop('DEV_SOURCE_BRANCH_MISMATCH')
    commit = git(['rev-parse', 'HEAD'], ROOT)
    if expected_source_sha and commit != expected_source_sha:
        raise Stop('DEV_SOURCE_SHA_MISMATCH')
    return commit


def checked_dev_head(observed, expected=None):
    """Verify that the existing development Pages checkout has not moved."""
    if expected and observed != expected:raise Stop('DEV_PAGES_HEAD_CHANGED')


def remote_dev_head(checkout):
    ref = 'refs/heads/' + BRANCH
    parts = git(['ls-remote', '--refs', 'origin', ref], checkout).split()
    if not parts:
        raise Stop('DEV_PAGES_HEAD_CHANGED')
    if len(parts) != 2 or parts[1] != ref or not re.fullmatch(r'[0-9a-f]{40}', parts[0]):
        raise Stop('DEV_PAGES_REMOTE_HEAD_UNCONFIRMED')
    return parts[0]


def advance_dev_head(checkout, expected, candidate):
    """Update only the development branch, and only by one fast-forward commit."""
    if any(not isinstance(sha,str) or not re.fullmatch(r'[0-9a-f]{40}',sha)
           for sha in (expected,candidate)):raise Stop('DEV_EXPECTED_SHA_INVALID')
    checked_dev_head(remote_dev_head(checkout), expected)
    if candidate == expected:
        return
    parents = git(['--no-replace-objects','rev-list','--parents','-n','1',candidate], checkout).split()
    if parents != [candidate,expected]:
        raise Stop('DEV_PAGES_NOT_DIRECT_ADVANCE')
    ref = 'refs/heads/' + BRANCH
    # An explicit lease covers the race after ls-remote, including deletion
    # and a reset to an ancestor. The parent check above forbids history rewrites.
    try:
        pushed = git(['-c', 'credential.helper=!gh auth git-credential', 'push',
                      '--porcelain', '--no-follow-tags', '--force-with-lease='+ref+':'+expected,
                      'origin', candidate+':'+ref], checkout)
        updates = [row.split('\t') for row in pushed.splitlines() if '\t' in row]
        flags = [row[0] for row in updates if len(row) == 3 and row[1].endswith(':'+ref)]
        if flags == ['=']:raise PushUncertain('DEV_PAGES_HEAD_CHANGED')
        if flags != [' ']:raise PushUncertain('DEV_PAGES_UPDATE_UNCONFIRMED')
    except PushUncertain:
        raise
    except (Exception,KeyboardInterrupt) as error:
        # Even when the ref still looks unchanged, the server may process
        # an interrupted request later. Never write again or claim no action.
        try:
            checked_dev_head(remote_dev_head(checkout), expected)
            code = 'DEV_PAGES_UPDATE_UNCONFIRMED'
        except Stop as observed:
            code = str(observed)
        except (Exception,KeyboardInterrupt):
            code = 'DEV_PAGES_UPDATE_UNCONFIRMED'
        raise PushUncertain(code) from error



def remove_obsolete_assets(checkout, old, new):
    """Stage removal of assets present in the old manifest but absent from a new build."""
    if not isinstance(old, dict):raise Stop('DEV_MANIFEST_INVALID')
    for name in old:
        if not managed_name(name):
            raise Stop('DEV_MANIFEST_PATH_INVALID')
        try:
            path = safe_path(checkout,name)
        except ValueError as error:
            raise Stop('DEV_MANIFEST_PATH_INVALID') from error
        if name not in new and path.is_file():
            git(['rm', '--', name], checkout)


def require_green_ci(source_sha, source_branch=SOURCE_BRANCH, *, approved_id=None, expected_pr=None):
    """Require fresh, verified synthetic Push and PR checks for the exact source."""
    try:
        return require_green(api, source_sha, source_branch, approved_id, expected_pr)
    except CIRejected as error:
        raise Stop('DEV_CI_NOT_GREEN') from error


def require_reviewed_preview(source_sha, source_branch):
    """Never allow a generic feature branch to publish by relaxing this gate."""
    if source_branch == SOURCE_BRANCH:return
    reviewed = {
        PREVIEW_BRANCH:(PREVIEW_PR,SOURCE_BRANCH),
        NEXT_PREVIEW_BRANCH:(NEXT_PREVIEW_PR,PREVIEW_BRANCH),
        TIMING_PREVIEW_BRANCH:(TIMING_PREVIEW_PR,NEXT_PREVIEW_BRANCH),
        RETRY_PREVIEW_BRANCH:(RETRY_PREVIEW_PR,TIMING_PREVIEW_BRANCH),
        UI_PREVIEW_BRANCH:(UI_PREVIEW_PR,RETRY_PREVIEW_BRANCH),
    }
    if source_branch in (QUERY_PREVIEW_BRANCH, VALIDATED_BRANCH, SHEETS_BRANCH):
        from urllib.parse import urlencode
        expected_base = VALIDATED_BRANCH if source_branch == SHEETS_BRANCH else VALIDATED_BASE_BRANCH if source_branch == VALIDATED_BRANCH else UI_PREVIEW_BRANCH
        candidates = api('repos/kocoro97-corab/dashboard/pulls?' + urlencode({
            'state':'open', 'head':'kocoro97-corab:' + source_branch,
            'base':expected_base}))
        if not isinstance(candidates,list) or len(candidates)!=1:
            raise Stop('DEV_PREVIEW_PR_MISMATCH')
        pr = candidates[0]
    else:
        if source_branch not in reviewed:raise Stop('DEV_SOURCE_BRANCH_NOT_APPROVED')
        pr_id,expected_base = reviewed[source_branch]
        pr = api('repos/kocoro97-corab/dashboard/pulls/' + str(pr_id))
    if not isinstance(pr,dict) or pr.get('state') != 'open' or pr.get('draft') is not True or pr.get('merged_at') is not None:
        raise Stop('DEV_PREVIEW_PR_MISMATCH')
    head=pr.get('head') or {}
    base=pr.get('base') or {}
    repository=head.get('repo') or {}
    if head.get('ref') != source_branch or head.get('sha') != source_sha or        repository.get('full_name') != 'kocoro97-corab/dashboard' or base.get('ref') != expected_base:
        raise Stop('DEV_PREVIEW_PR_MISMATCH')
    if source_branch in (QUERY_PREVIEW_BRANCH, VALIDATED_BRANCH, SHEETS_BRANCH):
        number = pr.get('number')
        if type(number) is not int or number <= 0:
            raise Stop('DEV_PREVIEW_PR_MISMATCH')
        return number
    return pr_id


def source_snapshot(source_sha, output, *, repo=ROOT):
    """Materialize only verified git blobs from the exact approved commit."""
    if not re.fullmatch(r'[0-9a-f]{40}', source_sha):
        raise Stop('DEV_EXPECTED_SHA_INVALID')
    output.mkdir()
    try:
        entries = subprocess.check_output(['git','--no-replace-objects','ls-tree','-rz','--full-tree',source_sha],cwd=repo,timeout=60)
        blobs = {}
        for item in entries.split(b'\0')[:-1]:
            metadata, name = item.split(b'\t', 1)
            mode, kind, oid = metadata.split()
            path = name.decode('utf-8')
            parts = path.split('/')
            if mode not in (b'100644',b'100755') or kind != b'blob' or not re.fullmatch(rb'[0-9a-f]{40}',oid):
                raise Stop('DEV_SOURCE_TREE_UNSUPPORTED')
            if any(not part or part.casefold() in ('.','..','.git') for part in parts) or '\\' in path or ':' in path:
                raise Stop('DEV_SOURCE_TREE_UNSUPPORTED')
            blobs[path] = oid
        archive = subprocess.check_output(['git','--no-replace-objects','archive','--format=tar',source_sha],cwd=repo,timeout=60)
        with tarfile.open(fileobj=io.BytesIO(archive),mode='r:') as snapshot:
            for member in snapshot:
                if member.isdir():
                    continue
                if not member.isreg() or member.name not in blobs:
                    raise Stop('DEV_SOURCE_SNAPSHOT_MISMATCH')
                data = snapshot.extractfile(member).read()
                # Detect archive substitutions, omitted files or other changes
                # to the stored blob before the exporter can read any input.
                git_blob = hashlib.sha1(b'blob '+str(len(data)).encode()+b'\0'+data).hexdigest().encode()
                if git_blob != blobs.pop(member.name):
                    raise Stop('DEV_SOURCE_SNAPSHOT_MISMATCH')
                target = output.joinpath(*PurePosixPath(member.name).parts)
                target.parent.mkdir(parents=True,exist_ok=True)
                with target.open('xb') as fd:
                    fd.write(data)
        if blobs:
            raise Stop('DEV_SOURCE_SNAPSHOT_MISMATCH')
    except (OSError, ValueError, subprocess.SubprocessError, tarfile.TarError) as error:
        raise Stop('DEV_SOURCE_SNAPSHOT_FAILED') from error


def build_approved_artifact(artifact, checkout, source_sha, source_branch):
    with tempfile.TemporaryDirectory() as tmp:
        source,prior = Path(tmp) / 'source',Path(tmp) / 'prior'
        source_snapshot(source_sha, source)
        try:
            snapshot_public_data(checkout,prior)
        except (ValueError,OSError,TypeError) as error:
            raise Stop('DEV_PINNED_PUBLIC_DATA_UNVERIFIED') from error
        manifest = build_with_preserved_calendar(
            artifact, prior, source_branch, root=source, source_revision=source_sha)
        try:
            marker = json.loads((artifact / 'development-only.json').read_text())
        except (OSError, ValueError) as error:
            raise Stop('DEV_ARTIFACT_SOURCE_MISMATCH') from error
        if (not isinstance(marker,dict) or marker.get('myinvestDevelopmentOnly') is not True
                or marker.get('sourceBranch') != source_branch or marker.get('sourceCommit') != source_sha):
            raise Stop('DEV_ARTIFACT_SOURCE_MISMATCH')
        try:
            require_calendar_non_regression(artifact,prior,manifest)
            return preserve_reference_pair(artifact,prior,manifest)
        except (ValueError,OSError,TypeError) as error:
            raise Stop('DEV_PUBLIC_DATA_OVERLAY_UNVERIFIED') from error


def build_with_preserved_calendar(artifact, checkout, source_branch=SOURCE_BRANCH, **source):
    """Retain newer validated public calendar snapshots already on dev-pages.

    The exporter independently validates each snapshot, compares retrievedAt,
    and preserves verified previous collection-failure status. Never copies
    private files or accepts raw unchecked provider responses.
    """
    if source_branch == SOURCE_BRANCH:
        return build(artifact, public_data=checkout / 'data', **source)
    if source_branch == SHEETS_BRANCH:
        return build(artifact, public_data=checkout / 'data', source_branch=source_branch,
                     relay_endpoint='https://myinvest-v2-dev-relay.kocoro97.workers.dev/api',
                     private_briefing_endpoint='https://myinvest-v2-private-original-preview.kocoro97.workers.dev/api',
                     preserve_verified_bls_history=True, **source)
    if source_branch == VALIDATED_BRANCH:
        return build(artifact, public_data=checkout / 'data', source_branch=source_branch,
                     relay_endpoint='https://myinvest-v2-dev-relay.kocoro97.workers.dev/api',
                     private_briefing_endpoint='https://myinvest-v2-private-original-preview.kocoro97.workers.dev/api', **source)
    if source_branch in (PREVIEW_BRANCH,NEXT_PREVIEW_BRANCH,TIMING_PREVIEW_BRANCH,RETRY_PREVIEW_BRANCH,UI_PREVIEW_BRANCH,QUERY_PREVIEW_BRANCH):
        return build(artifact, public_data=checkout / 'data', source_branch=source_branch, **source)
    raise Stop('DEV_SOURCE_BRANCH_NOT_APPROVED')


def public_file_expectations(artifact, manifest):
    """Require every managed file, its manifest, and each actual entry URL."""
    try:
        return receipt_plan(artifact,manifest)
    except (ValueError,OSError,TypeError) as error:
        raise Stop('DEV_PUBLIC_FILE_UNCONFIRMED') from error


def require_candidate_gate(artifact, source_sha, manifest):
    from dev_published_smoke_gate import validate_published_smoke
    try:
        raw,approved = checked_manifest(artifact)
        if approved!=manifest:
            raise ValueError('STAGED_MANIFEST_NOT_APPROVED')
        manifest_hash = hashlib.sha256(raw).hexdigest()
        verify_staged_artifact(artifact,source_sha,manifest_hash)
        validate_published_smoke(artifact, approved_source_sha=source_sha,
                                 approved_manifest_sha256=manifest_hash)
    except (OSError,ValueError,TypeError) as error:
        raise Stop('DEV_PUBLISHED_SMOKE_GATE_FAILED') from error


def verify_committed_assets(checkout, previous, commit, artifact, old_manifest, manifest):
    """Verify managed git blobs after checkout filters/hooks, before push."""
    paths = set(manifest)|{'asset-manifest.json'}
    changed=git(['--no-replace-objects','diff','--no-ext-diff','--no-renames','--name-only','-z',
                 previous,commit,'--'],checkout)
    if not set(changed.rstrip('\0').split('\0') if changed else ())<=paths|set(old_manifest):
        raise Stop('DEV_STAGED_UNMANAGED_CHANGE')
    tree=git(['--no-replace-objects','ls-tree','-r',commit,'--',*sorted(paths)],checkout)
    obsolete=set(old_manifest)-set(manifest)
    if obsolete and git(['--no-replace-objects','ls-tree','-r',commit,'--',*sorted(obsolete)],checkout):
        raise Stop('DEV_STAGED_OBSOLETE_ASSET_RETAINED')
    entries={}
    for entry in tree.splitlines():
        try:
            details,name=entry.split('\t',1)
            mode,kind,oid=details.split()
        except ValueError as error:
            raise Stop('DEV_STAGED_TREE_MISMATCH') from error
        if name not in paths or name in entries or mode!='100644' or kind!='blob':
            raise Stop('DEV_STAGED_TREE_MISMATCH')
        entries[name]=oid
    if entries.keys()!=paths:
        raise Stop('DEV_STAGED_TREE_MISMATCH')
    for name,oid in entries.items():
        data=(artifact/name).read_bytes()
        actual=hashlib.sha1(b'blob '+str(len(data)).encode()+b'\0'+data).hexdigest()
        if actual!=oid:
            raise Stop('DEV_STAGED_TREE_MISMATCH')


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def public_read(url, maximum):
    # No application credentials, redirects or cache-busting aliases. Keep
    # the environment's managed network route and normal TLS verification.
    # maximum=None asserts the *actual* public response reports 404/410.
    if not url.startswith(PAGE) or not receipt_url(url[len(PAGE):]):
        return None
    request = Request(url,headers={'Cache-Control':'no-cache','Accept-Encoding':'identity'})
    try:
        with build_opener(ProxyHandler(),NoRedirect()).open(request,timeout=4) as response:
            if response.status != 200 or response.geturl() != url or maximum is None:
                return None
            return response.read(maximum)
    except HTTPError as error:
        with error:
            if maximum is None and error.code in (404,410) and error.geturl()==url:
                return True
        return None


def removed_public_routes(checkout, old, new):
    """Check removed paths and their formerly published versioned aliases."""
    obsolete = set(old)-set(new)
    if not obsolete:
        return ()
    try:
        links=EntryLinks()
        links.feed(bound_asset(checkout,old,'index.html').decode('utf-8'))
        return tuple(sorted(obsolete|{url for url,name in links.links if name in obsolete}))
    except (OSError,ValueError) as error:
        raise Stop('DEV_PRIOR_PUBLIC_ROUTES_UNCONFIRMED') from error


def _probe_public_files(expectations, removed):
    # This runs inside a killable worker: socket inactivity timeouts cannot
    # stop DNS, slow headers, or an indefinitely dribbling response body.
    for relative,(size,digest) in expectations.items():
        if not receipt_url(relative):
            return False
        try:
            body = public_read(PAGE+relative,size+1)
            if not isinstance(body,bytes) or len(body) != size or hashlib.sha256(body).hexdigest() != digest:
                return False
        except (OSError, HTTPException):
            return False
    for relative in removed:
        if (not relative or relative in expectations or not receipt_url(relative)
                or not managed_name(relative.split('?',1)[0])):
            return False
        try:
            if public_read(PAGE+relative,None) is not True:
                return False
        except (OSError, HTTPException):
            return False
    return bool(expectations)


def run_public_probe(expectations, removed, timeout):
    # The isolated worker accepts only approved public development-host URLs
    # and cannot initiate a publish. subprocess.run kills/reaps it on timeout.
    worker = ('import json,sys; from publish_dev_pages import _probe_public_files; '
              'args=json.load(sys.stdin); sys.exit(0 if _probe_public_files(*args) else 2)')
    done=subprocess.run([sys.executable,'-c',worker],cwd=Path(__file__).resolve().parent,
                        input=json.dumps([expectations,removed]),text=True,
                        stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=timeout)
    return done.returncode==0


def verify_public_files(expectations, *, removed=(), timeout=75):
    if timeout<=0:
        return False
    end=time.monotonic()+timeout
    try:
        return run_public_probe(expectations,removed,timeout) and time.monotonic()<end
    except (OSError,subprocess.SubprocessError):
        return False


def readback_api(path,deadline):
    remaining=deadline-time.monotonic()
    if remaining<=0:
        raise TimeoutError('DEV_PUBLICATION_DEADLINE')
    result=api(path,optional=True,timeout=min(30,remaining))
    if time.monotonic()>=deadline:
        raise TimeoutError('DEV_PUBLICATION_DEADLINE')
    return result


def current_publication(target,deployed,deadline):
    """Read both pins again after checking a potentially long response set."""
    try:
        latest = readback_api(target+'/pages/builds/latest',deadline)
        ref = readback_api(target+'/git/ref/heads/'+BRANCH,deadline)
        obj = ref.get('object') if isinstance(ref,dict) and ref.get('ref')=='refs/heads/'+BRANCH else None
        if (not isinstance(latest,dict) or not isinstance(obj,dict) or obj.get('type')!='commit'
                or not isinstance(obj.get('sha'),str) or not re.fullmatch(r'[a-f0-9]{40}',obj['sha'])):
            return 'DEV_PUBLICATION_REF_UNCONFIRMED'
        if latest.get('commit')!=deployed or latest.get('status')!='built' or obj['sha']!=deployed:
            return 'DEV_PUBLICATION_REF_MOVED'
        return None
    except (Stop,OSError,ValueError,TypeError,subprocess.SubprocessError):
        return 'DEV_PUBLICATION_REF_UNCONFIRMED'


def await_dev_publication(target, deployed, expectations, *, attempts=12, removed=()):
    report = {'page':PAGE,'developmentCommit':deployed,'productionChanged':False,
              'publicationState':'PARTIAL_OR_UNKNOWN'}
    built = False
    deadline=time.monotonic()+150
    for attempt in range(attempts):
        if time.monotonic()>=deadline:
            break
        try:
            latest = readback_api(target+'/pages/builds/latest',deadline)
        except (Stop,OSError,ValueError,TypeError,subprocess.SubprocessError):
            return dict(report,status='NOT_VERIFIED',code='DEV_PAGES_BUILD_UNCONFIRMED')
        if latest is not None and not isinstance(latest,dict):
            return dict(report,status='NOT_VERIFIED',code='DEV_PAGES_BUILD_UNCONFIRMED')
        if latest and latest.get('commit') == deployed:
            if latest.get('status') == 'errored':
                return dict(report,status='NOT_VERIFIED',code='DEV_PAGES_BUILD_FAILED')
            if latest.get('status') == 'built':
                built = True
                if verify_public_files(expectations,removed=removed,timeout=min(75,deadline-time.monotonic())):
                    problem=current_publication(target,deployed,deadline)
                    if problem:
                        return dict(report,status='NOT_VERIFIED',code=problem)
                    receipt = {'publicFilesVerified':len(expectations),'removedUrlsVerified':len(removed)}
                    if 'asset-manifest.json' in expectations:
                        receipt['publicManifestSha256'] = expectations['asset-manifest.json'][1]
                    return dict(report,status='PASS',publicationState='VERIFIED',**receipt)
        if attempt+1 < attempts and time.monotonic()+5<deadline:
            time.sleep(5)
    return dict(report,status='NOT_VERIFIED',
                code='DEV_PUBLIC_FILES_NOT_CURRENT' if built else 'DEV_PAGES_BUILD_PENDING')


def publish(expected_source_sha=None, expected_dev_head=None, source_branch=SOURCE_BRANCH, *, approved_ci_workflow_id=None):
    # Never publish without both an exact approved source and a dev-pages lease.
    if not expected_source_sha or not expected_dev_head:raise Stop('DEV_APPROVED_SHA_REQUIRED')
    if any(not isinstance(value,str) or not re.fullmatch(r'[0-9a-f]{40}',value)
           for value in (expected_source_sha,expected_dev_head)):raise Stop('DEV_EXPECTED_SHA_INVALID')
    if not positive(approved_ci_workflow_id):raise Stop('DEV_APPROVED_CI_WORKFLOW_ID_REQUIRED')
    if not shutil.which('gh'):raise Stop('OWNER_GITHUB_CLI_REQUIRED')
    if git(['status', '--porcelain', '--untracked-files=no'], ROOT):raise Stop('DEV_TRACKED_SOURCE_DIRTY')
    source_sha=verified_source_commit(expected_source_sha, source_branch)
    expected_pr = require_reviewed_preview(source_sha, source_branch)
    ci_proof = require_green_ci(source_sha, source_branch, approved_id=approved_ci_workflow_id, expected_pr=expected_pr)
    if api('user').get('login') != 'kocoro97-corab':raise Stop('OWNER_GITHUB_ACCOUNT_MISMATCH')
    target = 'repos/' + REPO
    repo = api(target, optional=True)
    if repo is None:raise Stop('DEV_REPOSITORY_MISSING')
    if repo.get('full_name') != REPO or repo.get('private') is not False:
        raise Stop('DEV_REPOSITORY_IDENTITY_MISMATCH')
    previous = api(target + '/contents/development-only.json?ref=' + BRANCH, optional=True)
    if previous is not None:
        marker = json.loads(base64.b64decode(previous['content']))
        if marker.get('myinvestDevelopmentOnly') is not True or marker.get('sourceBranch') not in PRIOR_SOURCE_BRANCHES:
            raise Stop('DEV_REPOSITORY_MARKER_MISMATCH')
    elif not (repo.get('size', 0) == 0 and repo.get('description') == DESCRIPTION):
        raise Stop('DEV_REPOSITORY_NOT_EMPTY_OR_OURS')
    existing_pages = api(target + '/pages', optional=True)
    if (not isinstance(existing_pages,dict) or existing_pages.get('build_type') != 'legacy'
            or existing_pages.get('source') != {'branch': BRANCH, 'path': '/'}
            or existing_pages.get('cname') or existing_pages.get('https_enforced') is not True):
        raise Stop('DEV_PAGES_SETTINGS_CONFLICT')
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
        folder = Path(tmp)
        artifact = folder / 'artifact'
        checkout = folder / 'checkout'
        checkout.mkdir()
        git(['init', '--initial-branch=' + BRANCH], checkout)
        git(['config', 'user.name', 'MY INVEST development'], checkout)
        git(['config', 'user.email', 'development@users.noreply.github.com'], checkout)
        git(['remote', 'add', 'origin', 'https://github.com/' + REPO + '.git'], checkout)
        if previous is None:raise Stop('DEV_PAGES_HEAD_CHANGED')
        git(['fetch', '--depth=1', 'origin', BRANCH], checkout)
        checked_dev_head(git(['rev-parse', 'FETCH_HEAD'], checkout), expected_dev_head)
        git(['checkout', '-B', BRANCH, 'FETCH_HEAD'], checkout)
        manifest = build_approved_artifact(artifact, checkout, source_sha, source_branch)
        require_candidate_gate(artifact,source_sha,manifest)
        expectations = public_file_expectations(artifact, manifest)
        # Old files must be removed *before* adding the new manifest. This was
        # previously unreachable inside an elif that always raised.
        try:
            _,old = checked_manifest(checkout)
        except (OSError,ValueError) as error:
            raise Stop('DEV_PINNED_PUBLIC_DATA_UNVERIFIED') from error
        removed=removed_public_routes(checkout,old,manifest)
        remove_obsolete_assets(checkout,old,manifest)
        for source in artifact.rglob('*'):
            if source.is_file():
                try:
                    dest = safe_path(checkout,source.relative_to(artifact).as_posix())
                except ValueError as error:
                    raise Stop('DEV_STAGED_TREE_MISMATCH') from error
                dest.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(source, dest)
        git(['add', '--', *manifest, 'asset-manifest.json'], checkout)
        staged = subprocess.run(['git', 'diff', '--cached', '--quiet'], cwd=checkout)
        if staged.returncode == 1:
            git(['commit', '-m', 'Publish isolated V2 development frontend'], checkout)
        elif staged.returncode != 0:raise Stop('DEV_GIT_OPERATION_STOP')
        deployed = git(['rev-parse', 'HEAD'], checkout)
        verify_committed_assets(checkout,expected_dev_head,deployed,artifact,old,manifest)
        # CI may be rerunning by the time the local build is ready.
        if require_green_ci(source_sha, source_branch, approved_id=approved_ci_workflow_id, expected_pr=expected_pr) != ci_proof:
            raise Stop('DEV_CI_NOT_GREEN')
        try:
            advance_dev_head(checkout, expected_dev_head, deployed)
        except PushUncertain as error:
            return {'status':'NOT_VERIFIED','publicationState':'PARTIAL_OR_UNKNOWN',
                    'code':str(error),'developmentCommit':deployed,'productionChanged':False}
        if deployed==expected_dev_head:
            return {'status':'NOT_RUN','publicationState':'NO_ACTION','code':'DEV_ALREADY_STAGED',
                    'developmentCommit':deployed,'productionChanged':False}
        # After acceptance even local finalization errors must never be
        # reported as a pre-write stop. Verify inside the temporary context.
        try:
            return await_dev_publication(target,deployed,expectations,removed=removed)
        except (Exception,KeyboardInterrupt):
            return {'status':'NOT_VERIFIED','publicationState':'PARTIAL_OR_UNKNOWN',
                    'code':'DEV_POST_PUSH_VERIFICATION_ERROR',
                    'developmentCommit':deployed,'productionChanged':False}


def publication_report(expected_source_sha,expected_dev_head,source_branch, *, approved_ci_workflow_id=None):
    """Emit a no-action state for failures before dispatch only."""
    try:
        return publish(expected_source_sha,expected_dev_head,source_branch,
                       approved_ci_workflow_id=approved_ci_workflow_id)
    except Stop as error:
        return {'status':'NOT_RUN','publicationState':'NO_ACTION',
                'code':str(error),'productionChanged':False}
    except Exception:
        return {'status':'NOT_RUN','publicationState':'NO_ACTION',
                'code':'DEV_PAGES_SETUP_STOP','productionChanged':False}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--publish-dev-pages', action='store_true', required=True)
    parser.add_argument('--expect-source-sha', metavar='SHA40',required=True)
    parser.add_argument('--expect-dev-head', metavar='SHA40',required=True)
    parser.add_argument('--expect-ci-workflow-id', metavar='ID', type=int, required=True)
    parser.add_argument('--source-branch', choices=APPROVED_SOURCE_BRANCHES,default=SOURCE_BRANCH)
    args=parser.parse_args()
    report = publication_report(args.expect_source_sha,args.expect_dev_head,args.source_branch,
                                approved_ci_workflow_id=args.expect_ci_workflow_id)
    print(json.dumps(report))
    raise SystemExit(0 if report['status'] == 'PASS' else 2)
