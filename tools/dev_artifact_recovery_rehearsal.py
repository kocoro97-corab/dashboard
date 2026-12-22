"""Verify exact development artifacts and rehearse recovery in a local temp directory only."""
import argparse
import hashlib
import json
import re
import shutil
import tempfile
from pathlib import Path

ROOT_FILES = {'.nojekyll', 'index.html', 'robots.txt', 'development-only.json',
              'calendar-data-status.json', 'asset-manifest.json'}
# Present only in builds whose source has it (changed-files-only cache helper).
OPTIONAL_ROOT_FILES = {'asset-cache-sw.js'}
DATA = {'krx-instruments.json', 'us-theme-instruments.json', 'us-instruments.json',
        'account-test-holdings.json', 'economic-events.json', 'bea-events.json',
        'bok-stats-events.json', 'earnings-events.json', 'policy-events.json'}
DIRS = {'js', 'css', 'data', 'vendor', 'vendor/ocr'}
PATTERNS = [r'js/[A-Za-z0-9_-]+\.js', r'css/[A-Za-z0-9_-]+\.css',
            r'vendor/ocr/[A-Za-z0-9._-]+\.(?:js|txt|gz|md|json)']


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def unique_document(path):
    def pairs(items):
        value = dict(items)
        if len(value) != len(items):
            raise ValueError('DUPLICATE_MANIFEST_KEY')
        return value
    return json.loads(path.read_text(encoding='utf-8'), object_pairs_hook=pairs)


def verify(root, revision, expected_manifest):
    root = Path(root)
    if root.is_symlink() or not root.is_dir():
        raise ValueError('INVALID_ARTIFACT_ROOT')
    if not re.fullmatch(r'[0-9a-f]{40}', revision) or not re.fullmatch(r'[0-9a-f]{64}', expected_manifest):
        raise ValueError('TRUSTED_IDENTITY_REQUIRED')
    paths = {}
    for file in root.rglob('*'):
        name = file.relative_to(root).as_posix()
        if file.is_symlink():
            raise ValueError('UNSAFE_SYMLINK')
        if file.is_dir():
            if name not in DIRS:
                raise ValueError('UNEXPECTED_DIRECTORY')
            continue
        if not file.is_file() or not (name in ROOT_FILES|OPTIONAL_ROOT_FILES or name in {'data/'+d for d in DATA}
                                      or any(re.fullmatch(regex, name) for regex in PATTERNS)):
            raise ValueError('UNEXPECTED_ARTIFACT_PATH')
        paths[name] = file
    if not ROOT_FILES.issubset(paths) or 'js/auth.js' not in paths:
        raise ValueError('ARTIFACT_REQUIRED_FILE_MISSING')
    manifest_path = paths.pop('asset-manifest.json')
    if digest(manifest_path) != expected_manifest:
        raise ValueError('UNTRUSTED_ARTIFACT_MANIFEST')
    manifest = unique_document(manifest_path)
    if not isinstance(manifest, dict) or manifest.keys() != paths.keys():
        raise ValueError('ARTIFACT_FILE_SET_MISMATCH')
    if any(digest(file) != manifest[name] for name, file in paths.items()):
        raise ValueError('ARTIFACT_CONTENT_MISMATCH')
    marker = unique_document(paths['development-only.json'])
    if (marker.get('sourceCommit') != revision or marker.get('myinvestDevelopmentOnly') is not True
        or marker.get('nhAccountQueries') is not False or marker.get('storageWrites') is not False):
        raise ValueError('INVALID_DEVELOPMENT_MARKER')
    auth = paths['js/auth.js'].read_text(encoding='utf-8')
    if any(not re.search(r'const '+name+r'="";', auth) for name in ('DEFAULT_GAS_URL','LEGACY_GAS_URL')):
        raise ValueError('DEVELOPMENT_DIRECT_GAS_FALLBACK')
    return {'revision':revision,'manifestSha256':expected_manifest,'verifiedFiles':len(paths)+1}


def rehearse(candidate, prior):
    c, p = verify(*candidate), verify(*prior)
    if c['revision'] == p['revision']:
        raise ValueError('DISTINCT_RECOVERY_REVISION_REQUIRED')
    with tempfile.TemporaryDirectory(prefix='dev-artifact-rehearsal-') as temp:
        destination = Path(temp)/'mock-view'
        shutil.copytree(candidate[0], destination)
        verify(destination, *candidate[1:])
        shutil.rmtree(destination)
        shutil.copytree(prior[0], destination)
        restored = verify(destination, *prior[1:])
    return {'status':'PASS','scope':'LOCAL_REHEARSAL_ONLY','candidate':c,'verifiedRestored':restored,
            'deployPerformed':False,'remoteChanges':False,'liveNHCalls':0}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for n in ('candidate','previous'):
        parser.add_argument('--'+n,type=Path,required=True)
        parser.add_argument('--'+n+'-revision',required=True)
        parser.add_argument('--'+n+'-manifest-sha256',required=True)
    a=parser.parse_args()
    result=rehearse((a.candidate,a.candidate_revision,a.candidate_manifest_sha256),
                    (a.previous,a.previous_revision,a.previous_manifest_sha256))
    print(json.dumps(result,indent=2))

if __name__=='__main__':
    main()
