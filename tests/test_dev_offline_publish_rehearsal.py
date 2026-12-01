from hashlib import sha256
import json
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
from dev_offline_publish_rehearsal import OfflinePublication, Receipt, exercise


class TestOfflinePublishRehearsal(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)

    def artifact(self, name, commit):
        site = self.root / name
        (site / 'js').mkdir(parents=True)
        for filename in ('.nojekyll', 'index.html', 'robots.txt', 'calendar-data-status.json'):
            (site / filename).write_text(name)
        (site / 'js/auth.js').write_text('const DEFAULT_GAS_URL=""; const LEGACY_GAS_URL="";')
        (site / 'development-only.json').write_text(json.dumps({
            'sourceCommit': commit, 'myinvestDevelopmentOnly': True,
            'nhAccountQueries': False, 'storageWrites': False,
        }))
        manifest = site / 'asset-manifest.json'
        manifest.write_text(json.dumps({p.relative_to(site).as_posix(): sha256(p.read_bytes()).hexdigest()
                                        for p in site.rglob('*') if p.is_file()}))
        return site, Receipt(commit, sha256(manifest.read_bytes()).hexdigest())

    def test_full_recovery_with_interruption_partial_stale_and_concurrent_attempts(self):
        old = self.artifact('old', 'a'*40)
        new = self.artifact('new', 'b'*40)
        result = exercise(self.root, old, new)
        self.assertEqual(result['status'], 'PASS')
        self.assertEqual(result['concurrent'], {'winnerCount': 1, 'rejectedCount': 1})
        self.assertEqual(result['rejections'], {
            'interrupted': 'SIMULATED_BEFORE_POINTER_SWITCH',
            'partial_missing': 'ARTIFACT_REQUIRED_FILE_MISSING',
            'partial_changed': 'ARTIFACT_CONTENT_MISMATCH',
            'stale': 'STALE_PUBLISH_LEASE',
            'damaged_readback': 'ARTIFACT_CONTENT_MISMATCH',
            'stale_after_rollback': 'STALE_PUBLISH_LEASE',
        })
        self.assertEqual((result['before'], result['generation']), (result['restored'], 2))
        self.assertEqual(result['restored']['manifestSha256'], old[1].manifest)
        self.assertFalse(result['remoteChanges'])
        self.assertFalse(result['deployPerformed'])
        self.assertEqual(result['liveNHCalls'], 0)

    def test_corrupt_staged_copy_cannot_activate_even_if_source_is_intact(self):
        old = self.artifact('old', 'a'*40)
        new = self.artifact('new', 'b'*40)
        view = OfflinePublication(self.root / 'preview', *old)
        view.stage(*new)
        lease = view.current()
        (view.target(new[1]) / 'asset-manifest.json').write_text('{}')
        with self.assertRaisesRegex(ValueError, 'UNTRUSTED_ARTIFACT_MANIFEST'):
            view.activate(lease, new[1])
        self.assertEqual(lease, view.current())

    def test_same_revision_is_not_accepted_as_verified_predecessor(self):
        old = self.artifact('old', 'a'*40)
        with self.assertRaisesRegex(ValueError, 'DISTINCT_RECOVERY_REVISION_REQUIRED'):
            exercise(self.root, old, old)
