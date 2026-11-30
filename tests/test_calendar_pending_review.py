import copy
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
SPEC=importlib.util.spec_from_file_location('pending',Path(__file__).resolve().parents[1]/'tools/calendar_pending_review.py')
pending=importlib.util.module_from_spec(SPEC);SPEC.loader.exec_module(pending)
ACTIVE=pending.EXPECTED_ACTIVE
CANDIDATE='5687c074-e99d-4083-8473-29d1edea9915'
DEPLOY='00000000-0000-4000-8000-000000000001'
class ReviewTests(unittest.TestCase):
    def fixture(self):
        docs={'/deployments':{'deployments':[{'id':DEPLOY,'versions':[{'version_id':ACTIVE,'percentage':100}]}]},'/versions':{'items':[{'id':CANDIDATE,'number':2},{'id':ACTIVE,'number':1}]},'/settings':{'bindings':[]}}
        for v in [ACTIVE,CANDIDATE]:docs['/versions/'+v]={'id':v,'resources':{'bindings':[{'name':'GOOGLE_CALENDAR_CLIENT_SECRET','type':'secret_text'},{'name':'GOOGLE_CALENDAR_ENABLED','type':'plain_text','text':'false'}],'script':{'etag':'PRIVATE_ETAG_'+v}}}
        docs['/versions/'+CANDIDATE]['resources']['bindings'][1]['text']='PRIVATE_CANARY_VALUE'
        return docs
    def test_sanitized_metadata_review_never_claims_activation(self):
        docs=self.fixture();r=pending.review(lambda p:copy.deepcopy(docs[p]),'/missing')
        self.assertEqual(r['knownChangedBindingNames'],['GOOGLE_CALENDAR_ENABLED']);self.assertFalse(r['readyForActivation']);self.assertNotIn('PRIVATE_CANARY_VALUE',json.dumps(r));self.assertNotIn('PRIVATE_ETAG_',json.dumps(r));self.assertFalse(r['calendarCheckpointMatchesCandidate'])
    def test_unknown_active_does_not_inspect_or_write_candidate(self):
        docs=self.fixture();docs['/deployments']['deployments'][0]['versions'][0]['version_id']=CANDIDATE
        calls=[]
        def read(path):calls.append(path);return docs[path]
        with self.assertRaisesRegex(pending.Stop,'ACTIVE_VERSION_CHANGED'):pending.review(read)
        self.assertEqual(calls,['/deployments'])
    def test_concurrent_change_is_not_called_stable(self):
        docs=self.fixture();calls={}
        def read(path):
            calls[path]=calls.get(path,0)+1
            r=copy.deepcopy(docs[path])
            if path=='/deployments' and calls[path]>1:r['deployments'][0]['id']='00000000-0000-4000-8000-000000000002'
            return r
        with self.assertRaisesRegex(pending.Stop,'CONCURRENT_CHANGE'):pending.review(read,'/missing')
    def test_checkpoint_match_uses_existing_private_plan_without_key_output(self):
        with tempfile.TemporaryDirectory() as tmp:
            p=Path(tmp)/'calendar-connect-test';p.mkdir();(p/'private-checkpoint.json').write_text(json.dumps({'candidate':CANDIDATE,'active':{'version':ACTIVE},'keys':{'secret':'PRIVATE_CANARY'}}))
            result=pending.checkpoint_summary(tmp,CANDIDATE,ACTIVE);self.assertTrue(result['calendarCheckpointMatchesCandidate']);self.assertNotIn('PRIVATE_CANARY',json.dumps(result))
    def test_duplicate_checkpoint_is_not_unique(self):
        with tempfile.TemporaryDirectory() as tmp:
            for name in ['a','b']:
                p=Path(tmp)/('calendar-connect-'+name);p.mkdir();(p/'private-checkpoint.json').write_text(json.dumps({'candidate':CANDIDATE,'active':{'version':ACTIVE}}))
            self.assertFalse(pending.checkpoint_summary(tmp,CANDIDATE,ACTIVE)['calendarCheckpointMatchesCandidate'])
    def test_reader_denies_every_non_metadata_route_before_network(self):
        class Opener:
            def open(self,*a,**kw):raise AssertionError('network should not run')
        read=pending.reader('0'*32,'synthetic-token',Opener())
        for path in ['/content/v2','/secrets','/deployments?activate=true','/versions/not-uuid','https://unrelated.invalid','/versions/../settings']:
            with self.assertRaisesRegex(pending.Stop,'READ_ONLY_ROUTE_DENIED'):read(path)
    def test_duplicate_version_history_rejected(self):
        with self.assertRaisesRegex(pending.Stop,'VERSION_HISTORY_INVALID'):pending.history({'items':[{'id':ACTIVE,'number':1},{'id':ACTIVE,'number':2}]})
    def test_no_pending_never_becomes_ready_to_activate(self):
        docs=self.fixture();docs['/versions']['items']=docs['/versions']['items'][1:];r=pending.review(lambda p:docs[p]);self.assertFalse(r['readyForActivation']);self.assertEqual(r['phase'],'NO_PENDING_VERSION_READ_ONLY')
if __name__=='__main__':unittest.main()
