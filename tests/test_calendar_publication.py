"""Synthetic freshness/privacy checks for development calendar republishing."""
import datetime,json,sys,tempfile,unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'tools'))
from build_dev_pages import build,ROOT
class CalendarPublication(unittest.TestCase):
 def test_newer_public_snapshot_is_kept_without_resetting_failed_collection_status(self):
  with tempfile.TemporaryDirectory() as temp:
   folder=Path(temp);data=folder/'existing/data';data.mkdir(parents=True)
   row=json.loads((ROOT/'data/earnings-events.json').read_text());row['retrievedAt']=datetime.datetime.now(datetime.timezone.utc).isoformat();(data/'earnings-events.json').write_text(json.dumps(row))
   (data.parent/'calendar-data-status.json').write_text(json.dumps([{'file':'earnings-events.json','status':'FAILED','retrievedAt':row['retrievedAt']}]))
   build(folder/'public',public_data=data)
   self.assertEqual(json.loads((folder/'public/data/earnings-events.json').read_text())['retrievedAt'],row['retrievedAt'])
   self.assertEqual(next(x for x in json.loads((folder/'public/calendar-data-status.json').read_text()) if x['file']=='earnings-events.json')['status'],'FAILED')
 def test_private_fields_in_existing_data_cannot_reach_a_new_public_artifact(self):
  with tempfile.TemporaryDirectory() as temp:
   folder=Path(temp);data=folder/'existing/data';data.mkdir(parents=True)
   row=json.loads((ROOT/'data/earnings-events.json').read_text());row['retrievedAt']=datetime.datetime.now(datetime.timezone.utc).isoformat();row['events'][0]['accountNumber']='SYNTHETIC_PRIVATE_CANARY';(data/'earnings-events.json').write_text(json.dumps(row));build(folder/'public',public_data=data)
   self.assertNotIn('SYNTHETIC_PRIVATE_CANARY',(folder/'public/data/earnings-events.json').read_text())
if __name__=='__main__':unittest.main()

class CalendarUnavailablePublication(unittest.TestCase):
 def test_failed_validation_exports_unavailable_status_not_unverified_rows(self):
  import subprocess
  from unittest.mock import patch
  original=subprocess.run
  def refused(args,*positional,**kwargs):
   if isinstance(args,list) and args[0]=='node':return subprocess.CompletedProcess(args,2,stdout=b'',stderr=b'SYNTHETIC_VALIDATION_REFUSAL')
   return original(args,*positional,**kwargs)
  with tempfile.TemporaryDirectory() as temp,patch('build_dev_pages.subprocess.run',side_effect=refused):
   root=Path(temp)/'public';build(root)
   for name in ['economic-events.json','bea-events.json','bok-stats-events.json','earnings-events.json','policy-events.json']:
    row=json.loads((root/'data'/name).read_text());self.assertEqual(row['status'],'unavailable');self.assertIsNone(row['retrievedAt']);self.assertEqual(row['events'],[])

class PreservedBlsHistory(unittest.TestCase):
 def fixture(self,data,private=False):
  row=json.loads((ROOT/'data/economic-events.json').read_text())
  row['retrievedAt']=(datetime.datetime.now(datetime.timezone.utc)-datetime.timedelta(days=3)).isoformat()
  if private:row['events'][0]['accountNumber']='PRIVATE_CANARY'
  raw=json.dumps(row).encode();(data/'economic-events.json').write_bytes(raw);return row,raw
 def test_only_explicit_sheets_overlay_retains_expired_bytes_and_does_not_renew_time(self):
  with tempfile.TemporaryDirectory() as temp:
   root=Path(temp);data=root/'prior/data';data.mkdir(parents=True);row,raw=self.fixture(data)
   build(root/'public',public_data=data,source_branch='fix/private-briefing-sheets-20261202',preserve_verified_bls_history=True)
   self.assertEqual((root/'public/data/economic-events.json').read_bytes(),raw)
   status=next(r for r in json.loads((root/'public/calendar-data-status.json').read_text()) if r['file']=='economic-events.json')
   self.assertEqual(status['status'],'EXPIRED');self.assertTrue(status['expired']);self.assertEqual(status['retrievedAt'],row['retrievedAt'])
   # Runtime freshness validator remains unchanged and still rejects the old data.
   import subprocess
   result=subprocess.run(['node',str(ROOT/'scripts/validate-calendar-snapshots.cjs'),str(root/'public/data/economic-events.json')],capture_output=True)
   self.assertNotEqual(result.returncode,0)
 def test_historical_validation_still_rejects_private_or_corrupted_fields(self):
  with tempfile.TemporaryDirectory() as temp:
   root=Path(temp);data=root/'prior/data';data.mkdir(parents=True);self.fixture(data,private=True)
   build(root/'public',public_data=data,source_branch='fix/private-briefing-sheets-20261202',preserve_verified_bls_history=True)
   self.assertNotIn('PRIVATE_CANARY',(root/'public/data/economic-events.json').read_text())
 def test_existing_collection_failure_remains_failed_even_when_expired(self):
  with tempfile.TemporaryDirectory() as temp:
   root=Path(temp);data=root/'prior/data';data.mkdir(parents=True);row,raw=self.fixture(data)
   (data.parent/'calendar-data-status.json').write_text(json.dumps([{'file':'economic-events.json','status':'FAILED','retrievedAt':row['retrievedAt']}]))
   build(root/'public',public_data=data,source_branch='fix/private-briefing-sheets-20261202',preserve_verified_bls_history=True)
   status=next(r for r in json.loads((root/'public/calendar-data-status.json').read_text()) if r['file']=='economic-events.json')
   self.assertEqual(status['status'],'FAILED');self.assertTrue(status['expired'])
