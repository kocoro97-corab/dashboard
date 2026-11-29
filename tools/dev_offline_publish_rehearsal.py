"""Build two approved local Git snapshots and rehearse publication and recovery.

The CLI writes only inside a new temporary directory. It never runs GitHub,
a real publisher, a network request, or a financial/provider operation.
"""
import argparse
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
import json
import os
from pathlib import Path
import shutil
import tempfile
from threading import Barrier, Lock

from build_dev_pages import ROOT, build
from dev_artifact_recovery_rehearsal import digest, verify
from publish_dev_pages import source_snapshot

TEST_RELAY = 'https://fixture-my-invest.synthetic.workers.dev/api'


@dataclass(frozen=True)
class Receipt:
    revision: str
    manifest: str


@dataclass(frozen=True)
class Lease:
    generation: int
    receipt: Receipt


class OfflinePublication:
    """Single-process simulation, not a server or a real deployment primitive."""

    def __init__(self, root, initial, receipt):
        self.root = Path(root)
        self.root.mkdir()
        self.lock = Lock()
        self.stage(initial, receipt)
        self._switch(Lease(0, receipt))

    def target(self, receipt):
        return self.root / ('release-' + receipt.revision)

    def stage(self, source, receipt):
        verify(source, receipt.revision, receipt.manifest)
        with tempfile.TemporaryDirectory(dir=self.root, prefix='stage-') as temp:
            scratch = Path(temp) / 'payload'
            shutil.copytree(source, scratch, symlinks=True)
            verify(scratch, receipt.revision, receipt.manifest)
            with self.lock:
                target = self.target(receipt)
                if target.exists():
                    verify(target, receipt.revision, receipt.manifest)
                else:
                    scratch.replace(target)

    def _switch(self, lease, *, interrupt=False):
        with tempfile.TemporaryDirectory(dir=self.root, prefix='pointer-') as temp:
            pending = Path(temp) / 'active.json'
            pending.write_text(json.dumps({
                'generation': lease.generation, 'revision': lease.receipt.revision,
                'manifest': lease.receipt.manifest,
            }), encoding='utf-8')
            if interrupt:
                raise InterruptedError('SIMULATED_BEFORE_POINTER_SWITCH')
            pending.replace(self.root / 'active.json')

    def current(self):
        doc = json.loads((self.root / 'active.json').read_text(encoding='utf-8'))
        return Lease(doc['generation'], Receipt(doc['revision'], doc['manifest']))

    def read_verified(self):
        lease = self.current()
        receipt = lease.receipt
        return verify(self.target(receipt), receipt.revision, receipt.manifest)

    def activate(self, expected, incoming, *, interrupt=False):
        with self.lock:
            if expected != self.current():
                raise ValueError('STALE_PUBLISH_LEASE')
            verify(self.target(incoming), incoming.revision, incoming.manifest)
            lease = Lease(expected.generation + 1, incoming)
            self._switch(lease, interrupt=interrupt)
            return lease


def build_local(repo, root, name, revision):
    source, output = root / (name + '-source'), root / (name + '-artifact')
    source_snapshot(revision, source, repo=repo)
    build(output, root=source, source_revision=revision, relay_endpoint=TEST_RELAY,
          use_public_config=False)
    receipt = Receipt(revision, digest(output / 'asset-manifest.json'))
    return output, receipt


def expect_error(call, error_type, code):
    try:
        call()
    except error_type as error:
        if str(error) == code:
            return code
        raise
    raise RuntimeError('EXPECTED_REHEARSAL_FAILURE_MISSING: ' + code)


def exercise(root, previous, candidate):
    old, old_receipt = previous
    new, new_receipt = candidate
    if old_receipt.revision == new_receipt.revision:
        raise ValueError('DISTINCT_RECOVERY_REVISION_REQUIRED')
    view = OfflinePublication(root / 'preview', old, old_receipt)
    starting = view.current()
    before = view.read_verified()
    verified_candidate = verify(new, new_receipt.revision, new_receipt.manifest)
    view.stage(new, new_receipt)
    failures = {}
    failures['interrupted'] = expect_error(
        lambda: view.activate(starting, new_receipt, interrupt=True),
        InterruptedError, 'SIMULATED_BEFORE_POINTER_SWITCH')
    if view.current() != starting or view.read_verified() != before:
        raise RuntimeError('INTERRUPTION_CHANGED_ACTIVE')

    path = view.target(new_receipt) / 'index.html'
    html = path.read_bytes()
    path.unlink()
    failures['partial_missing'] = expect_error(
        lambda: view.activate(starting, new_receipt), ValueError, 'ARTIFACT_REQUIRED_FILE_MISSING')
    path.write_bytes(html + b'\n<!-- synthetic partial change -->')
    failures['partial_changed'] = expect_error(
        lambda: view.activate(starting, new_receipt), ValueError, 'ARTIFACT_CONTENT_MISMATCH')
    path.write_bytes(html)
    if view.current() != starting or view.read_verified() != before:
        raise RuntimeError('UNVERIFIED_FILES_CHANGED_ACTIVE')

    barrier = Barrier(2, timeout=5)
    def same_lease():
        barrier.wait()
        try:
            return view.activate(starting, new_receipt)
        except ValueError as exc:
            if str(exc) != 'STALE_PUBLISH_LEASE':
                raise
            return str(exc)

    with ThreadPoolExecutor(max_workers=2) as workers:
        one = workers.submit(same_lease)
        two = workers.submit(same_lease)
        results = (one.result(), two.result())
    winners = [r for r in results if isinstance(r, Lease)]
    if len(winners) != 1 or 'STALE_PUBLISH_LEASE' not in results:
        raise RuntimeError('CONCURRENT_ACTIVATION_NOT_EXCLUSIVE')
    published = winners[0]
    if view.read_verified() != verified_candidate:
        raise RuntimeError('WRONG_CANDIDATE_AFTER_ACTIVATION')

    failures['stale'] = expect_error(
        lambda: view.activate(starting, old_receipt), ValueError, 'STALE_PUBLISH_LEASE')
    # Even if an active candidate is damaged after activation, recover from a
    # separately verified predecessor. Normal readback detects the corruption.
    path.write_bytes(html + b'\n<!-- synthetic readback corruption -->')
    failures['damaged_readback'] = expect_error(
        view.read_verified, ValueError, 'ARTIFACT_CONTENT_MISMATCH')
    restored = view.activate(published, old_receipt)
    if view.read_verified() != before or restored.generation != 2:
        raise RuntimeError('EXACT_PREDECESSOR_NOT_RESTORED')
    failures['stale_after_rollback'] = expect_error(
        lambda: view.activate(starting, old_receipt), ValueError, 'STALE_PUBLISH_LEASE')
    verify(old, old_receipt.revision, old_receipt.manifest)
    verify(new, new_receipt.revision, new_receipt.manifest)
    return {'status': 'PASS', 'scope': 'OFFLINE_TEMPORARY_REHEARSAL',
            'before': before, 'candidate': verified_candidate,
            'restored': view.read_verified(), 'rejections': failures,
            'concurrent': {'winnerCount': len(winners), 'rejectedCount': 1},
            'generation': restored.generation, 'deployPerformed': False,
            'remoteChanges': False, 'liveNHCalls': 0}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--previous-sha', required=True)
    parser.add_argument('--candidate-sha', required=True)
    args = parser.parse_args()
    # A partial-clone checkout must fail on a missing blob, not lazy-fetch
    # it from its promisor remote. No Git transport protocol is necessary.
    os.environ['GIT_NO_LAZY_FETCH'] = '1'
    os.environ['GIT_ALLOW_PROTOCOL'] = ''
    with tempfile.TemporaryDirectory(prefix='dev-offline-publication-') as temp:
        root = Path(temp)
        previous = build_local(ROOT, root, 'previous', args.previous_sha)
        candidate = build_local(ROOT, root, 'candidate', args.candidate_sha)
        result = exercise(root, previous, candidate)
    print(json.dumps(result, indent=2))


if __name__ == '__main__':
    main()
