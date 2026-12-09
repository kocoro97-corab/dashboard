import json
from pathlib import Path
import subprocess
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
MANIFEST = ROOT / 'relay/worker/review-integration-manifest.json'

class WorkerIntegrationReviewManifest(unittest.TestCase):
    def test_candidate_and_approved_inputs_are_independently_pinned(self):
        subprocess.run([sys.executable, str(ROOT / 'tools/worker_integration_review_manifest.py'),
                        '--check', str(MANIFEST)], check=True)
        m = json.loads(MANIFEST.read_text())
        self.assertIs(m['deployedOrEnabled'], False)
        self.assertNotEqual(m['approvedWorkerSha256'], m['candidateSourceSha256']['relay/worker/market-saved-review-worker.mjs'])
        for entry in ('relay/worker/market-index-d1-project.cjs',
                      'server/market-index-projection-run-v1.cjs', 'server/market-collection-host-v1.cjs'):
            self.assertIn(entry, m['candidateSourceSha256'])
