from hashlib import sha256
import json
from pathlib import Path
import tempfile
import unittest

from tools.dev_artifact_recovery_rehearsal import verify, rehearse

class TestRecoveryRehearsal(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.base=Path(self.temp.name)

    def artifact(self,name,revision,*,write=False):
        root=self.base/name
        (root/'js').mkdir(parents=True)
        for filename in ('.nojekyll','index.html','robots.txt','calendar-data-status.json'):
            (root/filename).write_text(name)
        (root/'js/auth.js').write_text('const DEFAULT_GAS_URL=""; const LEGACY_GAS_URL="";')
        (root/'development-only.json').write_text(json.dumps(dict(sourceCommit=revision,myinvestDevelopmentOnly=True,
                                                                  nhAccountQueries=False,storageWrites=write)))
        manifest=root/'asset-manifest.json'
        manifest.write_text(json.dumps({p.relative_to(root).as_posix():sha256(p.read_bytes()).hexdigest()
                                        for p in root.rglob('*') if p.is_file()}))
        return root,revision,sha256(manifest.read_bytes()).hexdigest()

    def test_recovery_restores_exact_predecessor_without_touching_either_origin(self):
        candidate=self.artifact('new','a'*40); old=self.artifact('old','b'*40)
        result=rehearse(candidate,old)
        self.assertEqual(result['verifiedRestored']['revision'],old[1])
        self.assertFalse(result['deployPerformed'])
        verify(*candidate);verify(*old)

    def test_tamper_unknown_file_and_direct_production_shape_fail(self):
        a=self.artifact('new','a'*40)
        target=a[0]/'index.html';old=target.read_text()
        target.write_text('tampered')
        with self.assertRaisesRegex(ValueError,'ARTIFACT_CONTENT_MISMATCH'):verify(*a)
        target.write_text(old)
        (a[0]/'extra.txt').write_text('unexpected')
        with self.assertRaisesRegex(ValueError,'UNEXPECTED_ARTIFACT_PATH'):verify(*a)
        writable=self.artifact('writable','b'*40,write=True)
        with self.assertRaisesRegex(ValueError,'INVALID_DEVELOPMENT_MARKER'):verify(*writable)

    def test_manifest_replacement_never_passes_original_trusted_hash(self):
        a=self.artifact('new','a'*40)
        (a[0]/'asset-manifest.json').write_text('{}')
        with self.assertRaisesRegex(ValueError,'UNTRUSTED_ARTIFACT_MANIFEST'):verify(*a)
