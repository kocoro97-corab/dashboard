"""Offline build preservation of known calendar collection failures."""
from datetime import datetime,timedelta,timezone
import json
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'tools'))
from build_dev_pages import build

FILE='economic-events.json'
SOURCE='https://www.bls.gov/schedule/news_release/bls.ics'


class CalendarStatusPreservationTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.addCleanup(self.tmp.cleanup)
        self.base=Path(self.tmp.name);self.prior=self.base/'prior';(self.prior/'data').mkdir(parents=True)
        self.at=datetime.now(timezone.utc).isoformat().replace('+00:00','Z')

    def status(self,**fields):
        row={'file':FILE,'source':'BLS','status':'FAILED','retrievedAt':None,'attemptedAt':self.at,**fields}
        (self.prior/'calendar-data-status.json').write_text(json.dumps([row]));return row

    def snapshot(self):
        date=(datetime.now(timezone.utc)+timedelta(days=1)).date().isoformat();starts=date+'T13:30:00Z'
        data={'schemaVersion':1,'source':'BLS','retrievedAt':self.at,'events':[{
            'id':'bls-CPI-'+starts,'date':date,'title':'SYNTHETIC CPI fixture',
            'publisher':'BLS','type':'CPI','sourceUrl':SOURCE,'startsAt':starts,'verified':True}]}
        (self.prior/'data'/FILE).write_text(json.dumps(data))

    def artifact(self,name='artifact'):
        out=self.base/name;build(out,public_data=self.prior/'data',use_public_config=False,source_revision='a'*40)
        rows=json.loads((out/'calendar-data-status.json').read_text())
        return out,next(r for r in rows if r['file']==FILE)

    def test_failed_missing_snapshot_retains_failure_and_original_attempt_time(self):
        self.status();out,row=self.artifact()
        self.assertEqual(row['status'],'FAILED');self.assertEqual(row['source'],'BLS')
        self.assertIsNone(row['retrievedAt']);self.assertEqual(row['attemptedAt'],self.at)
        payload=json.loads((out/'data'/FILE).read_text())
        self.assertEqual(payload['status'],'unavailable');self.assertEqual(payload['events'],[])

    def test_failed_valid_snapshot_retains_data_bytes_and_attempt_time(self):
        self.snapshot();self.status(retrievedAt=self.at)
        out,row=self.artifact()
        self.assertEqual(row['status'],'FAILED');self.assertEqual(row['attemptedAt'],self.at)
        self.assertEqual((out/'data'/FILE).read_bytes(),(self.prior/'data'/FILE).read_bytes())

    def test_old_failure_does_not_taint_a_newer_receipt(self):
        self.snapshot();old=(datetime.now(timezone.utc)-timedelta(hours=1)).isoformat()
        self.status(retrievedAt=old)
        out,row=self.artifact()
        self.assertEqual(row['status'],'VERIFIED');self.assertNotIn('attemptedAt',row)

    def test_new_valid_receipt_recovers_previously_missing_failed_snapshot(self):
        self.status(retrievedAt=None)
        self.snapshot()
        out,row=self.artifact()
        self.assertEqual(row['status'],'VERIFIED')
        self.assertEqual(row['retrievedAt'],self.at)
        self.assertNotIn('attemptedAt',row)
        self.assertEqual((out/'data'/FILE).read_bytes(),(self.prior/'data'/FILE).read_bytes())

    def test_no_previous_attempt_stays_unavailable(self):
        _,row=self.artifact();self.assertEqual(row['status'],'UNAVAILABLE')
        self.assertNotIn('attemptedAt',row)

    def test_untrusted_status_fields_are_never_copied(self):
        self.status(source='SYNTHETIC_PRIVATE_CANARY',message='SYNTHETIC_PRIVATE_CANARY',secret='SYNTHETIC_PRIVATE_CANARY')
        _,row=self.artifact();self.assertEqual(row['source'],'BLS')
        self.assertNotIn('SYNTHETIC_PRIVATE_CANARY',json.dumps(row))

    def test_invalid_attempt_times_are_omitted_without_hiding_failure(self):
        for i,value in enumerate([None,12,'not-a-date','2026-11-29T12:00:00','2026-11-29\n12:00:00+00:00']):
            with self.subTest(value=value):
                self.status(attemptedAt=value);_,row=self.artifact('invalid-'+str(i))
                self.assertEqual(row['status'],'FAILED');self.assertNotIn('attemptedAt',row)


if __name__=='__main__':unittest.main()
