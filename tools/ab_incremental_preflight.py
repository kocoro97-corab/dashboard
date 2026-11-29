"""Report AB patch overlap with the local candidate, without applying anything."""
import argparse
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import subprocess

ROOT = Path(__file__).resolve().parents[1]
SHA = re.compile(r'[0-9a-f]{40}')
DIGEST = re.compile(r'[0-9a-f]{64}')
# Attention gates, not assertions that the not-yet-delivered patch touches these.
CONTRACTS = {
    'provider-and-budget': ('server/provider-', 'server/collection-', 'server/adaptive-read-', 'server/shared-market-'),
    'scheduling-and-snapshots': ('server/market-', 'server/durable-', 'server/priority-quote-', '.github/', 'relay/'),
    'public-news-and-filings': ('js/page-news.js', 'js/market.js', 'data/', 'scripts/'),
    'analysis-and-opportunities': ('js/sector-', 'js/page-sectors.js', 'js/page-strategy.js', 'server/analysis-'),
    'frontend-and-release': ('js/app-shell.js', 'js/app-context.js', 'js/transport.js', 'tools/build_dev_pages.py', 'tools/publish_dev_pages.py'),
}
SENSITIVE = ('.github/', 'gas/', 'relay/', 'config/', 'tools/publish_', 'tools/nh_')


def safe_path(path):
    posix = PurePosixPath(path)
    if (not path or posix.is_absolute() or '\\' in path or
        any(part in {'','.','..','.git'} for part in path.split('/')) or
        any(ord(c)<32 for c in path)):
        raise ValueError('UNSAFE_PATCH_PATH')
    return path


def split_paths(raw):
    if not raw:
        return []
    if not raw.endswith(b'\0'):
        raise ValueError('INVALID_Z_PATH_LIST')
    return raw[:-1].decode('utf-8').split('\0')


def read_numstat(raw):
    # git apply --numstat -z may include an original and destination path
    # after a NUL separator for a rename/copy.
    rows=iter(split_paths(raw))
    changed=set()
    for row in rows:
        cols=row.split('\t',2)
        if len(cols)!=3 or not all(re.fullmatch(r'\d+|-', x) for x in cols[:2]):
            raise ValueError('INVALID_PATCH_NUMSTAT')
        wanted=[cols[2]] if cols[2] else [next(rows,''),next(rows,'')]
        changed.update(map(safe_path,wanted))
    if not changed:
        raise ValueError('EMPTY_INCREMENTAL_PATCH')
    return changed


def run_git(repo, args, payload=None):
    return subprocess.run(['git','--no-replace-objects',*args],cwd=repo,
                          input=payload,capture_output=True,check=True,timeout=30,
                          env=dict(os.environ,GIT_NO_LAZY_FETCH='1',GIT_ALLOW_PROTOCOL='')).stdout


def preflight(repo, base, candidate, patch=None, expected_patch_sha=None):
    if not all(SHA.fullmatch(pin) for pin in (base,candidate)):
        raise ValueError('FULL_REVISION_PINS_REQUIRED')
    run_git(repo,['merge-base','--is-ancestor',base,candidate])
    local_names=set(map(safe_path,split_paths(run_git(repo,
                  ['diff','--no-ext-diff','--name-only','--no-renames','-z',base,candidate,'--']))))
    result={'base':base,'localCandidate':candidate,'localChangedPaths':sorted(local_names),
            'state':'WAITING_FOR_PATCH','mergePerformed':False,'remoteChanges':False,
            'contractPathsToReview':CONTRACTS}
    if patch is None:
        if expected_patch_sha is not None:
            raise ValueError('PATCH_REQUIRED_FOR_SHA')
        return result
    if not expected_patch_sha or not DIGEST.fullmatch(expected_patch_sha):
        raise ValueError('PINNED_PATCH_SHA_REQUIRED')
    actual=hashlib.sha256(patch).hexdigest()
    if actual!=expected_patch_sha:
        raise ValueError('PATCH_SHA_MISMATCH')
    paths=read_numstat(run_git(repo,['apply','--numstat','-z','-'],patch))
    return {**result,'state':'REVIEW_ONLY','patchSha256':actual,
            'patchPaths':sorted(paths),'pathIntersections':sorted(paths & local_names),
            'sensitivePatchPaths':sorted(name for name in paths if name.startswith(SENSITIVE)),
            'changedContractPaths':{kind:sorted(name for name in paths if name.startswith(prefixes))
                                    for kind,prefixes in CONTRACTS.items()}}


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--base',required=True)
    p.add_argument('--candidate',required=True)
    p.add_argument('--patch',type=Path)
    p.add_argument('--patch-sha256')
    a=p.parse_args()
    result=preflight(ROOT,a.base,a.candidate,a.patch.read_bytes() if a.patch else None,a.patch_sha256)
    print(json.dumps(result,indent=2))


if __name__=='__main__':
    main()
