import copy
import hashlib
import json
from pathlib import Path
import sys
import unittest
import tempfile
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'tools'))
import calendar_news_pin as m
OLD='00000000-0000-4000-8000-000000000001';NEW='00000000-0000-4000-8000-000000000002';OTHER='00000000-0000-4000-8000-000000000003'
BASE='/accounts/'+'a'*32+'/workers/scripts/'+m.NAME
class NewsPinTests(unittest.TestCase):
    def settings(self):return {'compatibility_date':'2026-11-01','compatibility_flags':['nodejs_compat'],'logpush':False,'bindings':[{'name':'MYINVEST_ROLE','type':'plain_text','text':m.package.ROLE},{'name':'GATE','type':'durable_object_namespace','class_name':'RelayGate','namespace_id':'synthetic-existing'},{'name':'MYINVEST_EXPECTED_METADATA','type':'secret_text'},{'name':'MYINVEST_NEWS_READER_PEM','type':'secret_text'}]}
    def expected(self):return dict(freshTestEnvironment=True,testEnvironment='nh-staging',scriptHash='a'*64,sheetHash='b'*64,sourceDigest='c'*64,revision='d'*40,gatewayVersion=2,storeEngine='account-store-v2',storeVersion=2)
    def fixture(self):
        state={'active':OLD,'latest':OLD};calls=[];original={'worker.mjs':b'/* synthetic main */','drive-archive.mjs':b'/* synthetic archive */'};settings=self.settings()
        def api(method,path,body=None,mime=None):
            calls.append((method,path,body))
            if path.endswith('/deployments'):
                if method=='POST':state['active']=body['versions'][0]['version_id'];return {}
                return {'deployments':[{'id':OLD,'versions':[{'version_id':state['active'],'percentage':100}]}]}
            if path.endswith('/versions'):return {'items':[{'id':state['latest'],'number':2 if state['latest']!=OLD else 1}]+([{'id':OLD,'number':1}] if state['latest']!=OLD else [])}
            if path.endswith('/settings'):return copy.deepcopy(settings)
            if path.endswith('/script-settings'):return {'logpush':False}
            if path.endswith('/secrets'):return [{'name':'MYINVEST_NEWS_READER_PEM','type':'secret_text'}]
            if path.endswith('/content/v2'):
                body,kind=m.package.upload_body({},original);return {'body':body,'contentType':kind,'entrypoint':'worker.mjs'}
            if method=='POST' and path.endswith('/versions?bindings_inherit=strict'):state['latest']=NEW;return {'id':NEW}
            raise AssertionError('Unexpected path')
        return state,calls,original,api
    def construct(self,api,original,record_path=None):
        with patch.object(m,'scoped_api',return_value=(api,BASE)),patch.object(m.package,'worker_modules',return_value=original),patch.object(m,'request',return_value=self.expected()):return m.Dependency('a'*32,'synthetic-token',self.expected(),'e'*40,'f'*64,record_path=record_path)
    def test_metadata_changes_only_expected_pin_and_inherits_reader_key(self):
        body=m.inherited_metadata(self.settings(),[{'name':'MYINVEST_NEWS_READER_PEM','type':'secret_text','text':'PRIVATE_KEY_CANARY'}],self.expected())
        explicit=[r for r in body['bindings'] if r['type']!='inherit'];self.assertEqual(len(explicit),1);self.assertEqual(explicit[0]['name'],'MYINVEST_EXPECTED_METADATA');self.assertNotIn('PRIVATE_KEY_CANARY',json.dumps(body));self.assertEqual(body['logpush'],False)
    def test_original_module_bytes_are_preserved_through_metadata_stage_activation_restore(self):
        state,calls,original,api=self.fixture();d=self.construct(api,original)
        with patch.object(m.package,'worker_modules',return_value=original):
            d.stage();self.assertEqual(state['active'],OLD);self.assertEqual(d.candidate,NEW);d.activate();self.assertEqual(state['active'],NEW);d.restore();self.assertEqual(state['active'],OLD)
            upload=[r for r in calls if r[0]=='POST' and r[1].endswith('strict')][0]
            self.assertIn(original['worker.mjs'],upload[2]);self.assertIn(original['drive-archive.mjs'],upload[2])
    def test_existing_pending_private_version_stops_before_any_upload(self):
        state,calls,original,api=self.fixture();state['latest']=OTHER
        with self.assertRaisesRegex(m.Stop,'PENDING_VERSION'):self.construct(api,original)
        self.assertFalse(any(r[0]=='POST' for r in calls))
    def test_concurrent_private_actor_is_never_rolled_back(self):
        state,calls,original,api=self.fixture();d=self.construct(api,original);state['active']=OTHER;state['latest']=OTHER
        with self.assertRaisesRegex(m.Stop,'CONCURRENT_NO_ROLLBACK'):d.restore()
        self.assertFalse(any(r[0]=='POST' for r in calls))
    def test_unknown_module_code_is_not_replaced_with_a_local_copy(self):
        original={'worker.mjs':b'unknown','drive-archive.mjs':b'unknown'};body,kind=m.package.upload_body({},original)
        with self.assertRaisesRegex(m.Stop,'CODE_REVIEW_REQUIRED'):m.modules({'body':body,'contentType':kind})
    def test_logging_change_or_unrelated_binding_change_is_not_preserved_silently(self):
        old=self.settings();new=copy.deepcopy(old);new['logpush']=True;self.assertFalse(m.unchanged_settings(old,new));new=copy.deepcopy(old);new['bindings'][1]['namespace_id']='different';self.assertFalse(m.unchanged_settings(old,new))
    def test_private_original_hash_is_exact_and_whitespace_is_not_normalized(self):
        text='Synthetic\n';digest=hashlib.sha256(text.encode()).hexdigest();original={'date':'2026-11-27','bytes':len(text.encode()),'sha256':digest};payload={'success':True,'cacheable':False,'report':{'date':original['date'],'content':text,'contentSha256':digest}}
        with patch.object(m,'ORIGINAL',original),patch.object(m,'request',return_value=payload):self.assertEqual(m.original_receipt('synthetic'),original)
        payload['report']['content']=text+' '
        with patch.object(m,'ORIGINAL',original),patch.object(m,'request',return_value=payload):
            with self.assertRaisesRegex(m.Stop,'HASH_MISMATCH'):m.original_receipt('synthetic')
    def test_request_cannot_override_action_or_select_other_report(self):
        for action,values in [('appVersion',{'action':'nhQuotes'}),('privateMorningBriefing',{'mode':'date','date':'2026-11-28'})]:
            with self.assertRaises(m.Stop):m.request(action,values)
    def test_scope_denies_secret_writes_other_worker_and_calendar_changes(self):
        calls=[]
        with patch.object(m.worker,'api_client',return_value=lambda *args:calls.append(args)):
            api,_=m.scoped_api('a'*32,'synthetic')
            for method,path in [('PUT',BASE),('PATCH',BASE+'/settings'),('PUT',BASE+'/secrets'),('GET',BASE+'/secrets/name'),('POST',BASE+'/subdomain'),('GET',BASE.replace(m.NAME,'production')+'/settings')]:
                with self.assertRaisesRegex(m.Stop,'SCOPE_DENIED'):api(method,path)
        self.assertEqual(calls,[])

    def test_owned_metadata_candidate_is_reused_after_rollback_without_new_upload(self):
        with tempfile.TemporaryDirectory() as tmp:
            record=Path(tmp)/'ownership.json';state,calls,original,api=self.fixture();d=self.construct(api,original,record)
            with patch.object(m.package,'worker_modules',return_value=original):d.stage();d.restore()
            self.assertEqual(state['active'],OLD);self.assertEqual(state['latest'],NEW)
            count=sum(r[0]=='POST' and r[1].endswith('strict') for r in calls)
            resumed=self.construct(api,original,record)
            with patch.object(m.package,'worker_modules',return_value=original):resumed.stage()
            self.assertEqual(resumed.candidate,NEW);self.assertFalse(resumed.upload_attempted)
            self.assertEqual(sum(r[0]=='POST' and r[1].endswith('strict') for r in calls),count)
            self.assertNotIn('PRIVATE_KEY_CANARY',record.read_text())
    def test_unrelated_pending_id_cannot_use_an_ownership_record(self):
        with tempfile.TemporaryDirectory() as tmp:
            record=Path(tmp)/'ownership.json';state,calls,original,api=self.fixture();d=self.construct(api,original,record)
            with patch.object(m.package,'worker_modules',return_value=original):d.stage();d.restore()
            state['latest']=OTHER
            with self.assertRaisesRegex(m.Stop,'PENDING_VERSION'):self.construct(api,original,record)

    def test_anonymous_and_logged_out_denial_probe_never_accepts_success(self):
        class Response:
            status=401
            def __enter__(self):return self
            def __exit__(self,*a):pass
            def read(self,n):return b'{"success":false,"code":"AUTH_REQUIRED"}'
        class Opener:
            def open(self,*a,**kw):return Response()
        self.assertTrue(m.blocked_receipt(opener=Opener())['blocked'])
        self.assertTrue(m.blocked_receipt('revoked-synthetic',opener=Opener())['blocked'])
        with patch.object(Response,'read',return_value=b'{"success":true}'):
            with self.assertRaisesRegex(m.Stop,'NOT_VERIFIED'):m.blocked_receipt(opener=Opener())

    def test_expanded_disabled_provider_observability_is_equivalent_but_enabled_is_denied(self):
        old=self.settings();new=copy.deepcopy(old);new['observability']={'enabled':False,'head_sampling_rate':1,'logs':{'enabled':True}};self.assertTrue(m.unchanged_settings(old,new));new['observability']['enabled']=True;self.assertFalse(m.unchanged_settings(old,new))

if __name__=='__main__':unittest.main()
