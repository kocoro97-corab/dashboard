import copy
from pathlib import Path
import sys
import unittest
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'tools'))
import calendar_bls_evidence as m

OLD='5687c074-e99d-4083-8473-29d1edea9915'
NEW='11111111-1111-4111-8111-111111111111'
FOREIGN='22222222-2222-4222-8222-222222222222'

class Updates(unittest.TestCase):
    def fixture(self,verify=None):
        before={'version':OLD,'id':'original'}
        settings={'compatibility_date':'2026-11-20','compatibility_flags':['nodejs_compat'],'bindings':[]}
        state={'version':OLD,'latest':OLD,'settings':copy.deepcopy(settings),'calls':[],'history':[{'id':OLD,'number':1}]}
        def api(method,path,body=None,mime=None):
            state['calls'].append((method,path))
            if path.endswith('/deployments'):
                if method=='GET':return {'deployments':[{'id':state.get('deployment','original'),'versions':[{'version_id':state['version'],'percentage':100}]}]}
                state['version']=body['versions'][0]['version_id'];state['deployment']='new-deployment';return {}
            if path.endswith('/settings'):return copy.deepcopy(state['settings'])
            if path.endswith('/versions'):return {'items':state['history']}
            if path.endswith('/versions?bindings_inherit=strict'):
                state['latest']=NEW;state['history']=[{'id':NEW,'number':2},{'id':OLD,'number':1}];return {'id':NEW}
            if path.endswith('/content/v2'):return {'body':state.get('code',b'code'),'contentType':'application/javascript'}
            raise AssertionError(path)
        saved=[]
        def call():return m.code_update(api,'/test',before,settings,[],b'code',verify or (lambda:{'safe':True}),saved.append)
        return state,call,saved

    def test_verified_activation_preserves_settings(self):
        state,call,saved=self.fixture();r=call();self.assertEqual(r['status'],'PASS');self.assertEqual(state['version'],NEW);self.assertEqual(len(saved),2)
        self.assertFalse(any(method in ('PUT','PATCH','DELETE') for method,_ in state['calls']))

    def test_failed_live_check_restores_previous(self):
        def fail():raise m.connection.Stop('LIVE_TEST_FAILED')
        state,call,_=self.fixture(fail);r=call();self.assertEqual(r['recovery'],'PASS_PREVIOUS_VERSION_RESTORED');self.assertEqual(state['version'],OLD)

    def test_concurrent_before_upload_stops_without_write(self):
        state,call,_=self.fixture();state['latest']=FOREIGN;state['history']=[{'id':FOREIGN,'number':2},{'id':OLD,'number':1}]
        with self.assertRaisesRegex(Exception,'CONCURRENT'):call()
        self.assertFalse(any(method=='POST' for method,_ in state['calls']))

    def test_candidate_bytes_must_match_before_activation(self):
        state,call,_=self.fixture();state['code']=b'foreign'
        with self.assertRaisesRegex(Exception,'BYTES_UNCONFIRMED'):call()
        self.assertEqual(state['version'],OLD)

    def test_third_party_activation_never_blind_rollback(self):
        def fail():state['version']=FOREIGN;raise m.connection.Stop('LIVE_TEST_FAILED')
        state,call,_=self.fixture(fail)
        with self.assertRaisesRegex(Exception,'MANUAL_RECOVERY'):call()
        self.assertEqual(state['version'],FOREIGN)

    def test_changed_settings_never_blind_rollback(self):
        def fail():state['settings']['limits']={'cpu_ms':42};raise m.connection.Stop('LIVE_TEST_FAILED')
        state,call,_=self.fixture(fail)
        with self.assertRaisesRegex(Exception,'MANUAL_RECOVERY'):call()
        self.assertEqual(state['settings']['limits'],{'cpu_ms':42})

if __name__=='__main__':unittest.main()
