"""Receipt verification tests against a real local socket, no external service."""
from hashlib import sha256
import json
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
from dev_offline_served_rehearsal import Pin, ReceiptRejected, Reply, inspect, plan, rejected


class ServedReceiptTests(unittest.TestCase):
    def setUp(self):
        home = tempfile.TemporaryDirectory()
        self.addCleanup(home.cleanup)
        self.root = Path(home.name)

    def fixture(self, script='js/nav.js?cache=fixture&amp;tag=1'):
        files = {'index.html': f'<script src="{script}"></script>'.encode(),
                 '.nojekyll': b'', 'robots.txt': b'robots', 'calendar-data-status.json': b'[]',
                 'js/auth.js': b'const DEFAULT_GAS_URL=""; const LEGACY_GAS_URL="";',
                 'js/nav.js': b'approved nav',
                 'development-only.json': json.dumps({
                     'sourceCommit': 'a'*40, 'myinvestDevelopmentOnly': True,
                     'nhAccountQueries': False, 'storageWrites': False,
                 }).encode()}
        for name, body in files.items():
            dest = self.root / name
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(body)
        manifest = json.dumps({name: sha256(body).hexdigest() for name, body in files.items()}).encode()
        (self.root / 'asset-manifest.json').write_bytes(manifest)
        return Pin('fixture', 'a'*40, sha256(manifest).hexdigest())

    def test_all_assets_manifest_and_html_versioned_url_are_verified(self):
        pin = self.fixture()
        urls = plan(self.root, pin)
        self.assertIn('/js/nav.js?cache=fixture&tag=1', urls)
        self.assertIn('/asset-manifest.json', urls)
        self.assertEqual(inspect(self.root, urls), {'uniqueAssets': 8, 'verifiedUrls': 10})

    def test_equal_size_stale_script_and_redirect_are_never_accepted(self):
        pin = self.fixture()
        urls = plan(self.root, pin)
        key = '/js/nav.js?cache=fixture&tag=1'
        self.assertEqual(rejected(self.root, urls, key, Reply(200, b'outdated nav'),
                                  'HTTP_DIGEST_MISMATCH'), 'HTTP_DIGEST_MISMATCH:' + key)
        self.assertEqual(rejected(self.root, urls, key, Reply(302, b'', '/index.html'),
                                  'HTTP_STATUS_MISMATCH'), 'HTTP_STATUS_MISMATCH:' + key)

    def test_unmanifested_entry_file_or_wrong_approved_revision_are_denied(self):
        pin = self.fixture('js/missing.js?cache=fixture')
        with self.assertRaisesRegex(ReceiptRejected, 'LOCAL_ASSET_ABSENT_FROM_MANIFEST'):
            plan(self.root, pin)
        with self.assertRaisesRegex(ValueError, 'INVALID_DEVELOPMENT_MARKER'):
            plan(self.root, Pin(pin.release, 'b'*40, pin.manifest))
