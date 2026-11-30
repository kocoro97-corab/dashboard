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

class CandidateProofTests(unittest.TestCase):
    def fixture(self, root):
        root=Path(root);folder=root/'calendar-connect-synthetic';folder.mkdir()
        plan={'revision':'a'*40,'sourceDigest':'b'*64,'scriptId':'SYNTHETIC_ONLY'}
        cp={'candidate':CANDIDATE,'active':{'version':ACTIVE},'oldPlan':plan,'phase':'CANDIDATE_UPLOADED','keys':{'bridge':'PRIVATE_NEVER_OUTPUT'}}
        (folder/'private-checkpoint.json').write_text(json.dumps(cp));(root/'fresh-plan.json').write_text(json.dumps(plan))
        (folder/'calendar-worker.mjs').write_bytes(b'/* synthetic private candidate */')
        for name in ['original','target']:
            p=folder/name;p.mkdir();(p/'appsscript.json').write_text('{"oauthScopes":[]}');(p/'StagingBridge.gs').write_text('/* old */' if name=='original' else '/* identity hook */')
        (folder/'target'/'CalendarIdentityBridge.gs').write_text('/* synthetic identity */')
        import shutil
        shutil.copytree(folder/'original',root/'bundle')
        return folder,cp
    def test_exact_candidate_and_unchanged_private_plan_are_read_only_proof(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder,cp=self.fixture(tmp);calls=[]
            def read(path):calls.append(path);return {'body':(folder/'calendar-worker.mjs').read_bytes(),'contentType':'application/javascript','entrypoint':'worker.mjs'}
            r=pending.candidate_proof(read,tmp,CANDIDATE,ACTIVE)
            self.assertTrue(r['candidateCodeBytesMatchPrivateCheckpoint']);self.assertEqual(calls,['/content/v2']);self.assertEqual(r['localPlannedGasModules'],['CalendarIdentityBridge','StagingBridge']);self.assertFalse(r['liveGasSourceVerified']);self.assertNotIn('PRIVATE_NEVER_OUTPUT',json.dumps(r))
    def test_different_uploaded_bytes_stop_before_plan_trust(self):
        with tempfile.TemporaryDirectory() as tmp:
            self.fixture(tmp)
            with self.assertRaisesRegex(pending.Stop,'CODE_MISMATCH'):pending.candidate_proof(lambda p:{'body':b'other','contentType':'application/javascript'},tmp,CANDIDATE,ACTIVE)
    def test_unrelated_local_gas_change_is_not_approved(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder,cp=self.fixture(tmp);(folder/'target'/'NhGatewayV2.gs').write_text('/* unreviewed */')
            with self.assertRaisesRegex(pending.Stop,'UNRELATED_GAS'):pending.candidate_proof(lambda p:{'body':(folder/'calendar-worker.mjs').read_bytes(),'contentType':'application/javascript'},tmp,CANDIDATE,ACTIVE)
    def test_changed_owner_plan_requires_review(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder,cp=self.fixture(tmp);(Path(tmp)/'fresh-plan.json').write_text('{}')
            with self.assertRaisesRegex(pending.Stop,'OWNER_PLAN_CHANGED'):pending.candidate_proof(lambda p:{'body':(folder/'calendar-worker.mjs').read_bytes(),'contentType':'application/javascript'},tmp,CANDIDATE,ACTIVE)
    def test_single_module_multipart_and_extra_module_rejection(self):
        body=b'--synthetic\r\nContent-Disposition: form-data; name="worker.mjs"; filename="worker.mjs"\r\nContent-Type: application/javascript\r\n\r\nSYNTHETIC\r\n--synthetic--\r\n'
        self.assertEqual(pending.code_bytes({'body':body,'contentType':'multipart/form-data; boundary=synthetic'}),b'SYNTHETIC')
        bad=body.replace(b'filename="worker.mjs"',b'filename="other.mjs"')
        with self.assertRaisesRegex(pending.Stop,'MODULE_UNCONFIRMED'):pending.code_bytes({'body':bad,'contentType':'multipart/form-data; boundary=synthetic'})



class IsolatedReadinessTests(unittest.TestCase):
    def fixture(self, changes=None):
        import hashlib
        plan={'scriptId':'SYNTHETIC_ISOLATED_SCRIPT_12345','sheetHash':'1'*64,'sourceDigest':'2'*64,'revision':'3'*40,'url':'https://script.google.com/macros/s/SYNTHETIC_DEPLOYMENT/exec'}
        doc={'success':True,'freshTestEnvironment':True,'testEnvironment':'nh-staging','scriptHash':hashlib.sha256(plan['scriptId'].encode()).hexdigest(),'sheetHash':plan['sheetHash'],'sourceDigest':plan['sourceDigest'],'revision':plan['revision'],'sessionIdleMs':3600000}
        doc.update(changes or {})
        class Response:
            def __enter__(self):return self
            def __exit__(self,*args):pass
            def read(self,n):return json.dumps(doc).encode()
        class Opener:
            calls=[]
            def open(self,request,timeout):self.calls.append(request);return Response()
        return plan,Opener()
    def test_only_metadata_action_and_no_secrets_while_bridge_is_unconfigured(self):
        plan,opener=self.fixture();r=pending.isolated_metadata(plan,opener)
        self.assertTrue(r['liveGasMatchesOriginalPlan']);self.assertFalse(r['liveCalendarIdentityConfigured']);self.assertFalse(r['liveGasSourceVerified']);self.assertTrue(r['liveServerHourPolicy'])
        self.assertEqual(json.loads(opener.calls[0].data),{'action':'appVersion'});self.assertNotIn('token',dict(opener.calls[0].header_items()));self.assertNotIn(plan['scriptId'],json.dumps(r))
    def test_wrong_live_identity_is_not_a_pass(self):
        plan,opener=self.fixture({'scriptHash':'WRONG'})
        with self.assertRaisesRegex(pending.Stop,'TARGET_MISMATCH'):pending.isolated_metadata(plan,opener)
    def test_no_redirect_to_arbitrary_host_or_credentials(self):
        from urllib.request import Request
        guard=pending.IsolatedRedirect()
        for url in ['http://script.google.com/','https://unrelated.invalid/','https://user:pass@script.google.com/']:
            with self.assertRaisesRegex(pending.Stop,'REDIRECT_DENIED'):guard.redirect_request(Request('https://script.google.com/'),None,302,'',{},url)
    def test_unverified_or_production_target_is_refused_before_network(self):
        plan,opener=self.fixture();plan['url']='https://unrelated.invalid/'
        with self.assertRaisesRegex(pending.Stop,'ISOLATED_PLAN_TARGET_REQUIRED'):pending.isolated_metadata(plan,opener)
        self.assertEqual(opener.calls,[])

if __name__=='__main__':unittest.main()
