"""Offline development Pages HTML gate; approval pins must come from outside the artifact."""
import argparse
import base64
import hashlib
from html.parser import HTMLParser
import json
from pathlib import Path
import re


_SOURCE_SHA = re.compile(r'[0-9a-f]{40}')
_DIGEST = re.compile(r'[0-9a-f]{64}')
_SCRIPT_PATH = re.compile(r'js/[A-Za-z0-9_-]+\.js')
_SCRIPT_SRC = re.compile(r'(js/[A-Za-z0-9_-]+\.js)\?v=[A-Za-z0-9_-]+&dev=([0-9a-f]{12})')
_COACH_LOADER = 'js/page-invest-coach-v1.js'
_COACH_LAZY_ASSET = 'js/investment-review-panel-v1.js'
_COACH_INTEGRITY = re.compile(r'sha256-[A-Za-z0-9+/]{43}=')
_ANALYTICS_SCRIPTS = (
    'exchange-session-proof', 'sector-rotation-adapter', 'sector-rotation-engine',
    'sector-cache-rotation-bridge', 'page-sectors', 'page-stocks', 'market-regime-engine',
    'stock-setup-adapter', 'stock-setup-engine', 'integrated-strategy-engine',
    'integrated-event-adapter', 'opportunity-review-queue', 'cached-strategy-bridge',
    'analysis-integration-panel-v1', 'page-strategy',
)


def _json_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError('DEV_SMOKE_DUPLICATE_JSON_KEY')
        result[key] = value
    return result


def _read(root, name):
    candidate = root / name
    if candidate.is_symlink() or candidate.parent.is_symlink() or not candidate.is_file():
        raise ValueError('DEV_SMOKE_FILE_REQUIRED: ' + name)
    return candidate.read_bytes()


def _sha256(data):
    return hashlib.sha256(data).hexdigest()


class _HTMLScripts(HTMLParser):
    def __init__(self, short_sha):
        super().__init__()
        self.short_sha = short_sha
        self.scripts = {}
        self.coach_integrity = None

    def handle_starttag(self, tag, attributes):
        if tag == 'base':
            raise ValueError('DEV_SMOKE_BASE_NOT_ALLOWED')
        if tag != 'script':
            return
        attrs = dict(attributes)
        if len(attrs) != len(attributes):
            raise ValueError('DEV_SMOKE_DUPLICATE_SCRIPT_ATTRIBUTE')
        if not attrs:
            # Inline boot settings are covered by the externally pinned HTML digest.
            return
        match = _SCRIPT_SRC.fullmatch(attrs.get('src') or '')
        if not match:
            raise ValueError('DEV_SMOKE_SCRIPT_FORMAT')
        path, version = match.groups()
        if set(attrs) == {'src', 'defer', 'data-review-integrity'} and path == _COACH_LOADER:
            integrity = attrs.get('data-review-integrity') or ''
            if not _COACH_INTEGRITY.fullmatch(integrity):
                raise ValueError('DEV_SMOKE_COACH_INTEGRITY_FORMAT')
            self.coach_integrity = integrity
        elif set(attrs) != {'src', 'defer'}:
            raise ValueError('DEV_SMOKE_SCRIPT_FORMAT')
        if version != self.short_sha:
            raise ValueError('DEV_SMOKE_SCRIPT_REVISION')
        if path in self.scripts:
            raise ValueError('DEV_SMOKE_DUPLICATE_SCRIPT: ' + path)
        self.scripts[path] = len(self.scripts)

    def handle_startendtag(self, tag, attributes):
        if tag == 'script':
            raise ValueError('DEV_SMOKE_SELF_CLOSING_SCRIPT')
        self.handle_starttag(tag, attributes)


def validate_published_smoke(artifact_path, *, approved_source_sha, approved_manifest_sha256):
    """Validate a local artifact or offline served snapshot, without fetching anything."""
    if not isinstance(approved_source_sha, str) or not _SOURCE_SHA.fullmatch(approved_source_sha):
        raise ValueError('DEV_SMOKE_APPROVED_SOURCE_SHA_REQUIRED')
    if not isinstance(approved_manifest_sha256, str) or not _DIGEST.fullmatch(approved_manifest_sha256):
        raise ValueError('DEV_SMOKE_APPROVED_MANIFEST_SHA256_REQUIRED')
    root = Path(artifact_path)
    manifest_bytes = _read(root, 'asset-manifest.json')
    if _sha256(manifest_bytes) != approved_manifest_sha256:
        raise ValueError('DEV_SMOKE_MANIFEST_PIN_MISMATCH')
    manifest = json.loads(manifest_bytes, object_pairs_hook=_json_object)
    if not isinstance(manifest, dict):
        raise ValueError('DEV_SMOKE_MANIFEST_FORMAT')

    def verified(name):
        digest = manifest.get(name)
        if not isinstance(digest, str) or not _DIGEST.fullmatch(digest):
            raise ValueError('DEV_SMOKE_FILE_NOT_PINNED: ' + name)
        content = _read(root, name)
        if _sha256(content) != digest:
            raise ValueError('DEV_SMOKE_FILE_DIGEST_MISMATCH: ' + name)
        return content

    marker = json.loads(verified('development-only.json'), object_pairs_hook=_json_object)
    if (not isinstance(marker, dict) or marker.get('myinvestDevelopmentOnly') is not True
            or marker.get('sourceCommit') != approved_source_sha):
        raise ValueError('DEV_SMOKE_SOURCE_MARKER_MISMATCH')

    parser = _HTMLScripts(approved_source_sha[:12])
    parser.feed(verified('index.html').decode('utf-8'))
    parser.close()
    scripts = parser.scripts
    manifest_scripts = {name for name in manifest if _SCRIPT_PATH.fullmatch(name)}
    accounted = set(scripts)
    if parser.coach_integrity is not None:
        if _COACH_LAZY_ASSET in scripts:
            raise ValueError('DEV_SMOKE_COACH_LAZY_EAGER_CONFLICT')
        # The single optional asset must satisfy both the external manifest pin
        # and the explicit integrity annotation on the known same-origin loader.
        integrity = 'sha256-' + base64.b64encode(
            hashlib.sha256(verified(_COACH_LAZY_ASSET)).digest()
        ).decode('ascii')
        if parser.coach_integrity != integrity:
            raise ValueError('DEV_SMOKE_COACH_INTEGRITY_MISMATCH')
        accounted.add(_COACH_LAZY_ASSET)
    if accounted != manifest_scripts:
        raise ValueError('DEV_SMOKE_SCRIPT_MANIFEST_MISMATCH')

    expected_positions = [scripts.get(f'js/{name}.js', -1) for name in _ANALYTICS_SCRIPTS]
    if -1 in expected_positions or expected_positions != sorted(expected_positions):
        raise ValueError('DEV_SMOKE_ANALYTICS_SCRIPT_ORDER')
    for name in scripts:
        verified(name)
    return {'sourceCommit': approved_source_sha, 'manifestSha256': approved_manifest_sha256,
            'scriptCount': len(scripts)}


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('artifact')
    cli.add_argument('--approved-source-sha', required=True)
    cli.add_argument('--approved-manifest-sha256', required=True)
    args = cli.parse_args()
    try:
        result = validate_published_smoke(
            args.artifact, approved_source_sha=args.approved_source_sha,
            approved_manifest_sha256=args.approved_manifest_sha256,
        )
    except (ValueError, OSError) as error:
        cli.exit(1, f'{error}\n')
    print(json.dumps(result, sort_keys=True))


if __name__ == '__main__':
    main()
