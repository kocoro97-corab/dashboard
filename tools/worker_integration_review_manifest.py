"""Hash review inputs separately from the immutable Worker deployment pins."""
import argparse
import hashlib
import json
from pathlib import Path

import build_market_saved_worker_bridge as saved
import worker_code_only as approved

ROOT = Path(__file__).resolve().parents[1]
SEEDS = (
    'relay/worker/market-saved-review-worker.mjs',
    'relay/worker/market-index-dev-projection.cjs',
    'relay/worker/nh-saved-display-bridge.mjs',
    'server/market-collection-host-v1.cjs',
)

def sha(data):
    return hashlib.sha256(data).hexdigest()

def manifest(root=ROOT):
    # The existing deploy guard still refuses any altered approved bytes.
    approved_bundle = approved.bundle(root)
    queue = list(SEEDS)
    closure = {}
    import_rel = saved.re.compile(r"""\bfrom\s*['"]([^'"]+)['"]""")
    while queue:
        rel = queue.pop()
        if rel in closure:
            continue
        path = root / rel
        raw = path.read_bytes()
        closure[rel] = sha(raw)
        text = raw.decode('utf-8')
        specs = [m[2] for m in saved.DEP.finditer(text)] + import_rel.findall(text)
        for ref in specs:
            if not ref.startswith('.'):
                continue
            dep = (path.parent / ref).resolve().relative_to(root.resolve())
            if not (root / dep).is_file():
                raise ValueError('missing review module: ' + str(dep))
            queue.append(dep.as_posix())
    return {
        'mode': 'review-only-not-approved-for-deploy',
        'approvedWorkerSha256': approved.WORKER_HASH,
        'approvedPolicySha256': approved.POLICY_HASH,
        'approvedBundleSha256': sha(approved_bundle),
        'candidateEntrypoints': list(SEEDS),
        'candidateSourceSha256': dict(sorted(closure.items())),
        'reviewSavedBridgeBundleSha256': sha(saved.bundle(root).encode()),
        'deployedOrEnabled': False,
    }

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--check', type=Path)
    args = p.parse_args()
    output = json.dumps(manifest(), indent=2, sort_keys=True) + '\n'
    if args.check:
        if args.check.read_text(encoding='utf-8') != output:
            raise SystemExit('REVIEW_MANIFEST_MISMATCH')
    else:
        print(output, end='')

if __name__ == '__main__':
    main()
