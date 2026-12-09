import copy,hashlib,io,json,sys,unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock,patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'tools'))
import upgrade_private_sheets_reader as m
OLD='11111111-1111-4111-8111-111111111111'
NEW='22222222-2222-4222-8222-222222222222'
FOREIGN='33333333-3333-4333-8333-333333333333'
class Upgrade(unittest.TestCase):
 def fixture(self,verify=None,pending_override=False,retain_latest_view=False):
  before={'id':'deployment','version':OLD};settings={'compatibility_date':'2026-11-01','bindings':[{'name':'EXISTING','type':'secret_text'}],'observability':{'enabled':False},'logpush':False}
  state={'active':OLD,'latest':OLD,'settings':copy.deepcopy(settings),'calls':[],'history':[{'id':OLD,'number':1}]}
  modules={'worker.mjs':b'synthetic code','drive-archive.mjs':b'synthetic reader'}
  payload,mime=m.package.upload_body({},modules)
  def api(method,path,body=None,kind=None):
   state['calls'].append((method,path))
   if path.endswith('/deployments'):
    if method=='GET':return {'deployments':[{'id':'deployment','versions':[{'version_id':state['active'],'percentage':100}]}]}
    state['active']=body['versions'][0]['version_id']
    if state['active']==OLD and not retain_latest_view:state['settings']=copy.deepcopy(settings)
    return {}
   if path.endswith('/settings'):return copy.deepcopy(state['settings'])
   if path.endswith('/versions'):return {'items':state['history']}
   if path.endswith('/versions?bindings_inherit=strict'):
    state['latest']=NEW;state['history']=[{'id':NEW,'number':2},{'id':OLD,'number':1}]
    if pending_override:state['settings']['bindings'].extend([{'name':'MYINVEST_NEWS_SHEETS_ENABLED','type':'plain_text','text':'true'},{'name':'MYINVEST_NEWS_ARCHIVE_SHEET_ID','type':'secret_text'}])
    return {'id':NEW}
   if path.endswith('/content/v2'):return {'body':payload,'contentType':mime}
   raise AssertionError(path)
  saved=[]
  def call():return m.update(api,'/private',before,settings,b'body','mime',modules,verify or (lambda:{'verified':True}),saved.append)
  return state,call
 def test_success_preserves_legacy_and_namespace_no_secret_api(self):
  s,call=self.fixture();self.assertEqual(call()['status'],'PASS');self.assertEqual(s['active'],NEW)
  self.assertFalse(any(x in ('PUT','PATCH','DELETE') or '/secrets' in p for x,p in s['calls']))
 def test_expected_pending_binding_overrides_are_not_a_foreign_change(self):
  s,call=self.fixture(pending_override=True);self.assertEqual(call()['status'],'PASS')
 def test_failed_verification_restores_previous_version(self):
  def fail():raise m.Stop('SHEETS_API_UNAVAILABLE',http=403)
  s,call=self.fixture(fail,pending_override=True);r=call();self.assertEqual(r['recovery'],'PASS_PREVIOUS_VERSION_RESTORED');self.assertEqual(r['http'],403);self.assertEqual(s['active'],OLD)
 def test_manual_recovery_preserves_original_and_recovery_errors(self):
  def fail():raise m.Stop('PRIVATE_SELECTED_HASH_UNCONFIRMED')
  state,call=self.fixture(fail,pending_override=True,retain_latest_view=True)
  with self.assertRaises(m.Stop) as caught:call()
  self.assertEqual(str(caught.exception),'PRIVATE_MANUAL_RECOVERY_REQUIRED')
  self.assertEqual(caught.exception.safe['failure']['code'],'PRIVATE_SELECTED_HASH_UNCONFIRMED')
  self.assertEqual(caught.exception.safe['recoveryFailure']['code'],'PRIVATE_RECOVERY_UNCONFIRMED')
  self.assertEqual(state['active'],OLD)
 def test_foreign_pending_never_uploads(self):
  s,call=self.fixture();s['history']=[{'id':FOREIGN,'number':2},{'id':OLD,'number':1}]
  with self.assertRaisesRegex(m.Stop,'CONCURRENT'):call()
  self.assertFalse(any(x=='POST' for x,p in s['calls']))
 def test_foreign_activation_never_blind_rolls_back(self):
  def fail():s['active']=FOREIGN;raise m.Stop('VERIFY_FAILED')
  s,call=self.fixture(fail)
  with self.assertRaisesRegex(m.Stop,'MANUAL_RECOVERY'):call()
  self.assertEqual(s['active'],FOREIGN)
 def test_foreign_protected_setting_never_blind_rolls_back(self):
  def fail():s['settings']['limits']={'cpu_ms':25};raise m.Stop('VERIFY_FAILED')
  s,call=self.fixture(fail)
  with self.assertRaisesRegex(m.Stop,'MANUAL_RECOVERY'):call()
  self.assertEqual(s['settings']['limits'],{'cpu_ms':25})
 def test_module_packaging_imports_all_seven_modules_without_network(self):
  modules=m.modules();self.assertEqual(len(modules),7);m.package.validate_package(modules)
 def test_multipart_rejects_unknown_or_duplicate_module(self):
  raw,mime=m.package.upload_body({}, {'worker.mjs':b'x','secret.mjs':b'CANARY'})
  with self.assertRaises(m.Stop):m.parse_modules({'body':raw,'contentType':mime})
 def test_market_or_primary_worker_api_routes_denied(self):
  api,base=m.scoped_api('a'*32,'synthetic-token')
  for method,path in [('POST','/accounts/'+'a'*32+'/workers/scripts/myinvest-v2-dev-relay/deployments'),('PUT',base+'/settings'),('PUT',base+'/secrets')]:
   with self.assertRaisesRegex(m.Stop,'SCOPE_DENIED'):api(method,path,{})
 def test_sheet_identifier_must_match_approved_hash(self):
  with self.assertRaisesRegex(m.Stop,'APPROVED_ARCHIVE'):m.metadata({'compatibility_date':'2026-11-01'},{},'SYNTHETIC_TEST_SHEET',True)
 def test_disable_preserves_stored_sheet_identifier_without_reading_value(self):
  rows={'GATE':{},'MYINVEST_NEWS_ARCHIVE_SHEET_ID':{'type':'secret_text'},'MYINVEST_NEWS_SHEETS_ENABLED':{'text':'true'}}
  d=m.metadata({'compatibility_date':'2026-11-01'},rows,None,False)
  self.assertIn({'name':'MYINVEST_NEWS_ARCHIVE_SHEET_ID','type':'inherit','version_id':'latest'},d['bindings'])
  self.assertNotIn('migrations',d)
 def test_api_already_enabled_does_not_enable_again(self):
  run=Mock(return_value=SimpleNamespace(returncode=0,stdout='sheets.googleapis.com\n'))
  self.assertFalse(m.api_ready(run)['sheetsApiEnableAttempted']);self.assertEqual(run.call_count,1)
 def test_enable_only_exact_free_api_in_existing_project(self):
  run=Mock(side_effect=[SimpleNamespace(returncode=0,stdout=''),SimpleNamespace(returncode=0,stdout=''),SimpleNamespace(returncode=0,stdout='sheets.googleapis.com')])
  self.assertTrue(m.api_ready(run)['sheetsApiEnableAttempted'])
  self.assertTrue(all('--project' in args[0] and 'my-invest-v2-calendar' in args[0] for args,k in run.call_args_list))
  self.assertIn('sheets.googleapis.com',run.call_args_list[1].args[0]);self.assertNotIn('iam',str(run.call_args_list))
 def test_missing_gcloud_permission_does_not_request_new_roles(self):
  with self.assertRaisesRegex(m.Stop,'PROJECT_ACCESS'):m.api_ready(Mock(return_value=SimpleNamespace(returncode=1,stdout='PRIVATE_CANARY')))
 def test_reader_never_allows_order_or_account_routes(self):
  r=m.Reader()
  for action in ('nhAccounts','nhQuotes','saveExternalHoldings','publicFetch'):
   with self.assertRaisesRegex(m.Stop,'ACTION_DENIED'):r.request(action)

class ReaderTransportContract(unittest.TestCase):
 def opener(self):
  self.requests=[]
  def open(request,timeout):
   self.requests.append(request)
   action=json.loads(request.data)['action'];bearer=request.get_header('Authorization')
   # Exact existing Worker contract: metadata/login reject bearer; private reads
   # and logout require it. No relaxed server or real credential is used.
   bad=(action in ('appVersion','login') and bearer is not None) or (action in ('logout','privateMorningBriefing') and bearer is None)
   response=io.BytesIO(json.dumps({'success':not bad,**({'code':'RELAY_BAD_REQUEST'} if bad else {})}).encode());response.code=400 if bad else 200
   return response
  return SimpleNamespace(open=open)
 def test_metadata_remains_public_after_login_and_does_not_send_token(self):
  reader=m.Reader();reader.token='a'*64
  with patch.object(m.urllib.request,'build_opener',return_value=self.opener()):self.assertTrue(reader.request('appVersion')['success'])
  self.assertIsNone(self.requests[0].get_header('Authorization'));self.assertEqual(json.loads(self.requests[0].data),{'action':'appVersion'})
 def test_login_never_forwards_a_previous_sessions_token(self):
  reader=m.Reader();reader.token='a'*64
  with patch.object(m.urllib.request,'build_opener',return_value=self.opener()):self.assertTrue(reader.request('login',user='synthetic',**{'pass':'SYNTHETIC_PASSWORD'})['success'])
  self.assertIsNone(self.requests[0].get_header('Authorization'))
 def test_private_reads_and_logout_still_require_existing_bearer(self):
  reader=m.Reader();reader.token='a'*64
  with patch.object(m.urllib.request,'build_opener',return_value=self.opener()):
   self.assertTrue(reader.request('privateMorningBriefing',mode='list')['success']);self.assertTrue(reader.request('logout')['success'])
  for request in self.requests:self.assertEqual(request.get_header('Authorization'),'Bearer '+'a'*64);self.assertNotIn('token',json.loads(request.data))
 def test_identified_owner_client_header_is_preserved(self):
  reader=m.Reader()
  with patch.object(m.urllib.request,'build_opener',return_value=self.opener()):reader.request('appVersion')
  self.assertEqual(self.requests[0].get_header('User-agent'),'MYInvest-Private-Sheets-Owner/1.0')

if __name__=='__main__':unittest.main()
