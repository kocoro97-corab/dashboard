"""No network, no application of the proposed AB patch."""
import hashlib
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'tools'))
from ab_incremental_preflight import preflight, read_numstat


class ABPreflightTests(unittest.TestCase):
    def test_empty_or_unsafe_paths_are_rejected(self):
        for raw in (b'',b'1\t2\t../outside\0',b'1\t2\t.git/config\0',b'1\t2\tbad\\asset\0'):
            with self.subTest(raw=raw), self.assertRaises(ValueError):
                read_numstat(raw)

    def test_numstat_path_overlap_and_no_apply(self):
        with tempfile.TemporaryDirectory() as tmp:
            repo=Path(tmp)
            def git(*args):
                return subprocess.check_output(['git',*args],cwd=repo).decode().strip()
            git('init','-q')
            git('config','user.name','Synthetic fixture')
            git('config','user.email','synthetic@example.invalid')
            path=repo/'tools/offline_browser_review.py'
            path.parent.mkdir()
            path.write_text('base\n')
            git('add','.')
            git('commit','-qm','baseline')
            base=git('rev-parse','HEAD')
            path.write_text('local\n')
            git('commit','-qam','candidate')
            candidate=git('rev-parse','HEAD')
            self.assertEqual(preflight(repo,base,candidate)['state'],'WAITING_FOR_PATCH')
            patch=b'diff --git a/tools/offline_browser_review.py b/tools/offline_browser_review.py\n--- a/tools/offline_browser_review.py\n+++ b/tools/offline_browser_review.py\n@@ -1 +1 @@\n-base\n+candidate AB\n'
            with self.assertRaisesRegex(ValueError,'PATCH_SHA_MISMATCH'):
                preflight(repo,base,candidate,patch,'a'*64)
            result=preflight(repo,base,candidate,patch,hashlib.sha256(patch).hexdigest())
            self.assertEqual(result['pathIntersections'],['tools/offline_browser_review.py'])
            self.assertFalse(result['mergePerformed'])
            self.assertEqual(path.read_text(),'local\n')
            self.assertEqual(git('status','--porcelain'),'')


if __name__=='__main__':
    unittest.main()
