import copy,json,sys,tempfile,unittest
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'tools'))
import review_private_sheets_upgrade as m
OLD='11111111-1111-4111-8111-111111111111'
NEW='22222222-2222-4222-8222-222222222222'
FOREIGN='33333333-3333-4333-8333-333333333333'
class OwnedReview(unittest.TestCase):
 def fixture(self,active=OLD,verify=None):
  old={'compatibility_date':'2026-11-01','bindings':[{'name':'GATE','type':'durable_object_namespace','class_name':'RelayGate','namespace_id':'synthetic'}],'logpush':False}
  current=copy.deepcopy(old);current['bindings'] += [{'name':'MYINVEST_NEWS_SHEETS_ENABLED','type':'plain_text','text':'true'},{'name':'MYINVEST_NEWS_ARCHIVE_SHEET_ID','type':'secret_text'}]
  doc={'phase':'CANDIDATE_UPLOADED','before':{'id':'original','version':OLD},'candidate':NEW,'settings':old,'result':{'sourceSha':m.ORIGINAL_SOURCE,'sheetsApiEnabled':True}}
  state={'active':active,'id':'initial','settings':current,'history':[{'id':NEW,'number':2},{'id':OLD,'number':1}],'calls':[]}
  modules={'worker.mjs':b'synthetic main','drive-archive.mjs':b'synthetic legacy'};raw,mime=m.upgrade.package.upload_body({},modules)
  def api(method,path,body=None,*args):
   state['calls'].append((method,path))
   if path.endswith('/deployments'):
    if method=='GET':return {'deployments':[{'id':state['id'],'versions':[{'version_id':state['active'],'percentage':100}]}]}
    state['active']=body['versions'][0]['version_id'];state['id']='deployment-'+str(len(state['calls']));return {}
   if path.endswith('/versions'):return {'items':state['history']}
   if path.endswith('/settings'):return copy.deepcopy(state['settings'])
   if path.endswith('/content/v2'):return {'body':raw,'contentType':mime}
   raise AssertionError(path)
  class Reader:
   originals=0
   def request(self,action):
    assert action=='appVersion'
    return {'success':True,'freshTestEnvironment':True,'testEnvironment':'nh-staging','developmentPrivateSheetsBriefings':state['active']==NEW}
   def original(self):self.originals+=1;return True
  reader=Reader()
  def call():
   with patch.object(m.upgrade,'modules',return_value=modules):return m.complete_owned(api,'/private',doc,reader,verify or (lambda:{'sheetsApiRead':'PASS'}))
  return state,doc,api,reader,call,modules
 def test_resume_previously_uploaded_candidate_without_new_versions_or_binding_writes(self):
  s,d,a,r,call,_=self.fixture();out=call();self.assertEqual(out['status'],'PASS');self.assertEqual(out['version'],NEW)
  self.assertEqual([(method,path) for method,path in s['calls'] if method!='GET'],[('POST','/private/deployments')])
 def test_already_active_candidate_is_verified_without_any_mutation(self):
  s,d,a,r,call,_=self.fixture(active=NEW);out=call();self.assertEqual(out['status'],'PASS');self.assertFalse(out['deploymentAttempted']);self.assertTrue(all(method=='GET' for method,path in s['calls']))
 def test_rollback_can_keep_latest_candidate_settings_view_and_proves_runtime_original(self):
  def fail():raise m.upgrade.Stop('PRIVATE_SELECTED_HASH_UNCONFIRMED')
  s,d,a,r,call,_=self.fixture(verify=fail);out=call();self.assertEqual(out['recovery'],'PASS_PREVIOUS_RUNTIME_AND_TXT_RESTORED');self.assertEqual(s['active'],OLD)
  self.assertFalse(m.worker.settings_equivalent(d['settings'],s['settings']));self.assertTrue(m.upgrade.unchanged(d['settings'],s['settings']));self.assertEqual(r.originals,1)
 def test_foreign_active_version_never_changes_anything(self):
  s,d,a,r,call,_=self.fixture(active=FOREIGN);out=call();self.assertEqual(out['status'],'PARTIAL');self.assertFalse(any(x=='POST' for x,p in s['calls']))
 def test_unrelated_protected_settings_diff_stops_before_activation(self):
  s,d,a,r,call,_=self.fixture();s['settings']['limits']={'cpu_ms':25};out=call();self.assertFalse(out['review']['readyForOwnedResume']);self.assertFalse(any(x=='POST' for x,p in s['calls']))
 def test_new_unowned_pending_version_stops_before_activation(self):
  s,d,a,r,call,_=self.fixture();s['history'].insert(0,{'id':FOREIGN,'number':3});out=call();self.assertFalse(out['review']['latestIsCandidate']);self.assertFalse(any(x=='POST' for x,p in s['calls']))
 def test_foreign_deployment_during_verification_is_not_rolled_back(self):
  def change():s['active']=FOREIGN;return {}
  s,d,a,r,call,_=self.fixture(verify=change);out=call();self.assertEqual(out['status'],'PARTIAL');self.assertEqual(s['active'],FOREIGN)
 def test_same_version_third_party_deployment_is_not_rolled_back(self):
  def change():s['id']='foreign-deployment';return {}
  s,d,a,r,call,_=self.fixture(verify=change);out=call();self.assertEqual(out['status'],'PARTIAL');self.assertEqual(s['active'],NEW)
  self.assertEqual(sum(method=='POST' for method,path in s['calls']),1)
 def test_edge_propagation_is_polled_bounded_without_redeploy(self):
  values=[False,False,True];pauses=[]
  class Reader:
   def request(self,action):return {'success':True,'freshTestEnvironment':True,'testEnvironment':'nh-staging','developmentPrivateSheetsBriefings':values.pop(0)}
  self.assertTrue(m.wait_runtime(Reader(),True,pause=pauses.append)['developmentPrivateSheetsBriefings']);self.assertEqual(pauses,[2,2])
 def test_edge_propagation_never_waits_indefinitely(self):
  calls=[];pauses=[]
  class Reader:
   def request(self,action):calls.append(action);return {'success':True,'freshTestEnvironment':True,'testEnvironment':'nh-staging'}
  with self.assertRaisesRegex(m.Stop,'CAPABILITY'):m.wait_runtime(Reader(),True,pause=pauses.append)
  self.assertEqual(len(calls),6);self.assertEqual(len(pauses),5)
 def test_checkpoint_requires_exact_original_source_and_confirmed_api(self):
  s,doc,*_=self.fixture()
  with tempfile.TemporaryDirectory() as t:
   root=Path(t);file=root/('sheets-reader-'+m.ORIGINAL_SOURCE[:12]+'.json');file.write_text(json.dumps(doc))
   with patch.object(m,'private_path',return_value=root):self.assertEqual(m.load_checkpoint(root)[2],doc)
   doc['result']['sourceSha']='a'*40;file.write_text(json.dumps(doc))
   with patch.object(m,'private_path',return_value=root),self.assertRaisesRegex(m.Stop,'RECORDED'):m.load_checkpoint(root)
 def test_inspect_api_cannot_write_and_recovery_api_cannot_upload(self):
  raw=lambda *args,**kwargs:None
  with patch.object(m.upgrade,'scoped_api',return_value=(raw,'/private')):
   inspect,base=m.restricted_api('x','y',inspect_only=True)
   with self.assertRaises(m.Stop):inspect('POST','/private/deployments',{})
   resume,base=m.restricted_api('x','y',inspect_only=False)
   with self.assertRaises(m.Stop):resume('POST','/private/versions?bindings_inherit=strict',b'code')
 def test_arbitrary_exception_text_never_enters_diagnostics(self):
  out=m.upgrade.safe_failure(Exception('PRIVATE_CANARY_TOKEN'))
  self.assertNotIn('PRIVATE_CANARY_TOKEN',json.dumps(out))

 def test_wrong_owner_cannot_trigger_rollback_of_an_active_candidate(self):
  class Reader:
   def request(self,*args,**kwargs):return {'success':False,'code':'PRIVATE_BRIEFING_FORBIDDEN'}
  with self.assertRaisesRegex(m.Stop,'OWNER_LOGIN'):m.attest_owner(Reader(),'CANDIDATE')
 def test_provider_error_after_owner_gate_is_distinguished_from_authorization_error(self):
  class Reader:
   def request(self,*args,**kwargs):return {'success':False,'code':'PRIVATE_BRIEFING_ARCHIVE_UNAVAILABLE'}
  m.attest_owner(Reader(),'CANDIDATE')
 def test_provider_stage_and_http_survive_without_untrusted_details(self):
  e=m.upgrade.Stop('PRIVATE_ARCHIVE_READ_REJECTED',http=200,archiveStage='SHEETS_INDEX',archiveHttp=403,responseCode='PRIVATE_BRIEFING_ARCHIVE_UNAVAILABLE',message='PRIVATE_CANARY')
  d=m.upgrade.safe_failure(e)
  self.assertEqual(d['archiveHttp'],403);self.assertEqual(d['archiveStage'],'SHEETS_INDEX');self.assertNotIn('PRIVATE_CANARY',json.dumps(d))

if __name__=='__main__':unittest.main()
