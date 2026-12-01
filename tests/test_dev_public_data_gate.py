"""Safety checks for the approved current development checkout's public overlays."""

from hashlib import sha256
import json
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
from dev_public_asset_gate import (REFERENCES, checked_manifest, preserve_reference_pair,
    require_calendar_non_regression, snapshot_public_data)


ROOT = Path(__file__).resolve().parents[1]


class PublicDataGateTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.checkout = self.root / 'checkout'
        self.checkout.mkdir()
        self.artifact = self.root / 'artifact'
        self.artifact.mkdir()
        self.prior = self.root / 'prior'
        self.prior.mkdir()

    def put(self, root, files):
        manifest={}
        for name, body in files.items():
            file=root/name
            file.parent.mkdir(parents=True,exist_ok=True)
            file.write_bytes(body)
            manifest[name]=sha256(body).hexdigest()
        (root/'asset-manifest.json').write_text(json.dumps(manifest,sort_keys=True))
        return manifest

    def test_digest_bound_reference_pair_stays_together(self):
        old={name:(ROOT/name).read_bytes() for name in REFERENCES}
        latest={}
        for name,blob in old.items():
            doc=json.loads(blob)
            doc['retrievedAt']='2026-11-19T00:00:00Z'
            latest[name]=json.dumps(doc).encode()
        self.put(self.checkout,latest)
        manifest=self.put(self.artifact,old)
        snapshot_public_data(self.checkout,self.prior)
        approved=preserve_reference_pair(self.artifact,self.prior,manifest)
        self.assertEqual(approved,{name:sha256(blob).hexdigest() for name,blob in latest.items()})
        self.assertEqual(checked_manifest(self.artifact)[1],approved)
        (self.checkout/REFERENCES[0]).write_bytes(b'unbound change')
        with self.assertRaisesRegex(ValueError,'PUBLIC_ASSET_DIGEST_MISMATCH'):
            snapshot_public_data(self.checkout,self.root/'unbound')

    def test_no_reference_split_or_private_fields_in_overlay(self):
        original={name:(ROOT/name).read_bytes() for name in REFERENCES}
        for fault,code in [('split','PUBLIC_REFERENCE_PAIR_INCONSISTENT'),
                           ('unapproved-field','PUBLIC_REFERENCE_LISTING_INVALID')]:
            with self.subTest(fault=fault):
                edited=dict(original)
                listing=json.loads(edited[REFERENCES[0]])
                if fault=='split':
                    listing['retrievedAt']='2026-11-19T00:00:00Z'
                else:
                    listing['instruments'][0]['unapprovedField']='fixture'
                edited[REFERENCES[0]]=json.dumps(listing).encode()
                self.put(self.prior,edited)
                with self.assertRaisesRegex(ValueError,code):
                    preserve_reference_pair(self.artifact,self.prior,self.put(self.artifact,original))

    def test_refuse_to_drop_later_calendar_or_its_failed_refresh_status(self):
        k='data/economic-events.json'
        status='calendar-data-status.json'
        when='2026-11-19T00:00:00Z'
        payload=json.dumps({'retrievedAt':when}).encode()
        self.put(self.prior,{k:payload,status:json.dumps([
            {'file':'economic-events.json','status':'FAILED','retrievedAt':when}]).encode()})
        cases=[({k:b'{"retrievedAt":null}',status:b'[]'},'ACTIVE_CALENDAR_WOULD_BE_DROPPED'),
               ({k:payload,status:b'[]'},'ACTIVE_CALENDAR_FAILURE_STATUS_WOULD_BE_DROPPED')]
        for files,code in cases:
            with self.subTest(code=code):
                with self.assertRaisesRegex(ValueError,code):
                    require_calendar_non_regression(self.artifact,self.prior,
                                                    self.put(self.artifact,files))

    def test_prior_manifest_cannot_designate_workflow_as_public(self):
        self.put(self.checkout,{'.github/workflows/public.yml':b'fixture only'})
        with self.assertRaisesRegex(ValueError,'INVALID_PUBLIC_MANIFEST'):
            checked_manifest(self.checkout)
