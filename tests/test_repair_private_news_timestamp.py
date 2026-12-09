import copy,hashlib,json,sys,tempfile,unittest
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'tools'))
import repair_private_news_timestamp as m
import test_review_private_sheets_upgrade as fixtures
OLD,NEW,FOREIGN=fixtures.OLD,fixtures.NEW,fixtures.FOREIGN
META={'success':True,'freshTestEnvironment':True,'testEnvironment':'nh-staging','scriptHash':'a'*64,'sheetHash':'b'*64,'sourceDigest':'c'*64}
class Reply:
 def __init__(self,data,http=200,cors=True):self.data=data;self.code=http;self.headers={'Access-Control-Allow-Origin':'https://kocoro97-corab.github.io' if cors else 'other'}
 def read(self,n):return json.dumps(self.data).encode()[:n]
 def __enter__(self):return self
 def __exit__(self,*a):pass
class ProbeOpener:
 def __init__(self,metadata=META,error=False):self.metadata=metadata;self.error=error;self.calls=[]
 def open(self,request,timeout):
  data=json.loads(request.data);self.calls.append((data,dict(request.header_items())))
  if data['action']=='appVersion':
   assert request.get_header('Authorization') is None
   return Reply(self.metadata)
  assert data['action']=='publicFetch' and 'token' not in data
  assert request.get_header('Authorization')=='Bearer '+'d'*64
  assert m.urllib.parse.parse_qs(m.urllib.parse.urlsplit(data['url']).query)['q'][0] in m.QUERIES
  return Reply({'success':False,'code':'RELAY_UPSTREAM_NETWORK'} if self.error else {'success':True,'text':'<rss><channel><item><title>Synthetic</title></item></channel></rss>'})
class RepairTests(unittest.TestCase):
 def test_news_probes_only_two_fixed_feeds_after_authority_check(self):
  opener=ProbeOpener();r=m.news_probe('d'*64,META,opener);self.assertEqual(r['status'],'PASS');self.assertEqual(r['requests'],2);self.assertEqual(len(opener.calls),3);self.assertNotIn('Synthetic',json.dumps(r));self.assertNotIn('d'*64,json.dumps(r))
 def test_news_authority_mismatch_never_sends_session(self):
  opener=ProbeOpener({**META,'sheetHash':'f'*64});r=m.news_probe('d'*64,META,opener);self.assertEqual(r['requests'],0);self.assertEqual(len(opener.calls),1);self.assertNotIn('Authorization',str(opener.calls))
 def test_news_upstream_error_retains_safe_code_without_retries(self):
  o=ProbeOpener(error=True);r=m.news_probe('d'*64,META,o);self.assertEqual(r['status'],'PARTIAL');self.assertEqual(len(o.calls),3);self.assertTrue(all(f['code']=='RELAY_UPSTREAM_NETWORK' for f in r['feeds']))
 def test_baseline_error_requires_post_owner_index_http200(self):
  class Reader:
   def request(self,*a,**kw):return {'success':False,'code':'PRIVATE_BRIEFING_ARCHIVE_UNAVAILABLE','archiveDiagnostic':{'stage':'SHEETS_INDEX','http':200}}
  self.assertEqual(m.baseline_error(Reader())['archiveStage'],'SHEETS_INDEX')
  for value in [{'success':False,'code':'PRIVATE_BRIEFING_FORBIDDEN'},{'success':False,'code':'PRIVATE_BRIEFING_ARCHIVE_UNAVAILABLE','archiveDiagnostic':{'stage':'TOKEN_REQUEST','http':400}}]:
   with patch.object(Reader,'request',return_value=value),self.assertRaises(m.Stop):m.baseline_error(Reader())
 def test_exact_hash_receipt_and_existing_txt_are_required(self):
  text='Synthetic 원문';receipt={'date':'2026-12-04','bytes':len(text.encode()),'sha256':hashlib.sha256(text.encode()).hexdigest()}
  class Reader:
   originals=0
   def request(self,action,**kw):return {'dates':[receipt['date']]} if kw['mode']=='list' else {'private':True,'cacheable':False,'archiveStorage':'google-sheets','report':{'date':receipt['date'],'content':text,'contentSha256':receipt['sha256']}}
   def original(self):self.originals+=1
  with patch.object(m,'RECEIPT',receipt):
   r=Reader();self.assertEqual(m.verify(r)['sheetsOriginalHash'],'PASS');self.assertEqual(r.originals,1)
   with patch.object(Reader,'request',return_value={'private':True,'cacheable':False,'archiveStorage':'private-txt','report':{'date':receipt['date'],'content':text,'contentSha256':receipt['sha256']}}),self.assertRaises(m.Stop):m.verify(Reader())
 def test_strict_settings_do_not_ignore_sheet_flag_changes(self):
  s,doc,api,reader,*_=fixtures.OwnedReview().fixture();doc['strictSettings']=True;self.assertFalse(m.review.settings_match(doc,s['settings']))
 def test_recovery_can_truthfully_restore_known_broken_baseline(self):
  def fail():raise m.u.Stop('LIVE_SHEETS_ORIGINAL_HASH_UNCONFIRMED')
  s,doc,api,reader,*_=fixtures.OwnedReview().fixture(verify=fail);checks=[]
  with patch.object(m.u,'modules',return_value={'worker.mjs':b'synthetic main','drive-archive.mjs':b'synthetic legacy'}):result=m.review.complete_owned(api,'/private',doc,reader,fail,recover_verify=lambda:checks.append('baseline-error-observed'),recovery_label='PREVIOUS_VERSION_RESTORED_BASELINE_ERROR_PRESERVED')
  self.assertEqual(s['active'],OLD);self.assertEqual(checks,['baseline-error-observed']);self.assertEqual(reader.originals,0);self.assertEqual(result['recovery'],'PREVIOUS_VERSION_RESTORED_BASELINE_ERROR_PRESERVED')
 def test_baseline_rejects_foreign_active_or_pending_version(self):
  for active,pending in [(FOREIGN,OLD),(OLD,NEW)]:
   state,doc,api,reader,*_=fixtures.OwnedReview().fixture(active=active);state['history']=[{'id':pending,'number':1}]
   with patch.object(m,'BASELINE_VERSION',OLD),self.assertRaises(m.Stop):m.baseline(api,'/private')
   self.assertTrue(all(method=='GET' for method,path in state['calls']))
 def test_baseline_requires_exact_module_hashes_and_enabled_existing_bindings(self):
  state,doc,api,reader,call,modules=fixtures.OwnedReview().fixture();state['history']=[{'id':OLD,'number':1}]
  raw=api
  def api(method,path,*args):return [] if path.endswith('/secrets') else raw(method,path,*args)
  hashes={k:m.u.sha(v) for k,v in modules.items()};rows={'MYINVEST_NEWS_SHEETS_ENABLED':{'text':'true'},'MYINVEST_NEWS_ARCHIVE_SHEET_ID':{'type':'secret_text'}}
  with patch.object(m,'BASELINE_VERSION',OLD),patch.object(m,'BASELINE_HASHES',hashes),patch.object(m.u,'bindings',return_value=rows):
   self.assertEqual(m.baseline(api,'/private')[0]['version'],OLD)
   with patch.object(m,'BASELINE_HASHES',{}),self.assertRaises(m.Stop):m.baseline(api,'/private')
   rows['MYINVEST_NEWS_SHEETS_ENABLED']['text']='false'
   with self.assertRaises(m.Stop):m.baseline(api,'/private')
  self.assertTrue(all(method=='GET' for method,path in state['calls']))
 def test_stage_inherits_all_bindings_without_secret_values_or_migrations(self):
  s,doc,raw,reader,*_=fixtures.OwnedReview().fixture();captured=[];rows={'GATE':{'type':'durable_object_namespace'},'EXISTING_SECRET':{'type':'secret_text'}}
  def api(method,path,body=None,mime='application/json'):
   if method=='POST':
    message=m.u.BytesParser(policy=m.u.default).parsebytes(('Content-Type: '+mime+'\r\nMIME-Version: 1.0\r\n\r\n').encode()+body)
    for part in message.iter_parts():
     if part.get_param('name',header='content-disposition')=='metadata':captured.append(json.loads(part.get_payload(decode=True)))
    return {'id':NEW}
   return raw(method,path,body,mime)
  historical={name:('synthetic historical '+name).encode() for name in m.BASELINE_HASHES}
  hashes={name:m.u.sha(value) for name,value in historical.items()}
  with tempfile.TemporaryDirectory() as t,patch.object(m,'BASELINE_VERSION',OLD),patch.object(m,'BASELINE_HASHES',hashes),patch.object(m.u,'modules',return_value=historical),patch.object(m,'baseline',return_value=(doc['before'],doc['settings'],rows)),patch.object(m.u.package,'validate_package'),patch.object(m.review,'observe',return_value=({'readyForOwnedResume':True},None,None)):
   path=Path(t)/'journal.json';out=m.stage(api,'/private',path,'a'*40);self.assertEqual(out['candidate'],NEW);self.assertTrue(out['strictSettings']);self.assertNotIn('migrations',captured[0]);self.assertTrue(all(set(b)=={'name','type','version_id'} and b['type']=='inherit' for b in captured[0]['bindings']));self.assertEqual({b['name'] for b in captured[0]['bindings']},set(rows));m.stage(api,'/private',path,'a'*40);self.assertEqual(len(captured),1)
 def test_historical_repair_refuses_current_multi_briefing_package(self):
  state,doc,api,reader,*_=fixtures.OwnedReview().fixture()
  with tempfile.TemporaryDirectory() as t,patch.object(m,'baseline',return_value=(doc['before'],doc['settings'],{})):
   journal=Path(t)/'journal.json'
   with self.assertRaisesRegex(m.Stop,'UNRELATED_PRIVATE_CODE_CHANGE_STOP'):
    m.stage(lambda *a:self.fail('must not upload unrelated current modules'),'/private',journal,'a'*40)
   self.assertFalse(journal.exists())
 def test_ambiguous_upload_journal_never_uploads_again(self):
  with tempfile.TemporaryDirectory() as t:
   path=Path(t)/'journal.json';path.write_text(json.dumps({'phase':'UPLOAD_ATTEMPTED'}))
   with self.assertRaises(m.Stop):m.stage(lambda *a:self.fail('network called'),'/private',path,'a'*40)
 def test_invalid_owner_token_is_logged_out_before_any_upload(self):
  class Reader:
   token=None;logouts=0
   def denied(self):pass
   def request(self,action,**kw):
    if action=='login':return {'token':'d'*64,'isAdmin':False,'mustChangePassword':False}
    if action=='logout':self.logouts+=1;return {'success':True}
  r=Reader()
  with tempfile.TemporaryDirectory() as t,patch.object(m,'private_path',return_value=Path(t)),patch.object(m.subprocess,'check_output',return_value='a'*40),patch.object(m.u,'scoped_api',return_value=(lambda *a:None,'/private')),patch.object(m,'baseline'),patch.object(m.u,'Reader',return_value=r),patch.object(m,'stage',side_effect=AssertionError('must not upload')):
   out=m.run(Path(t),'account','token','user','password');self.assertEqual(out['uploads'],0);self.assertEqual(r.logouts,1);self.assertEqual(out['temporarySessionLogout'],'PASS')
 def test_owned_journal_resume_still_requires_private_owner_gate(self):
  class Reader:
   token=None;logouts=0
   def denied(self):pass
   def request(self,action,**kw):
    if action=='login':return {'token':'d'*64,'isAdmin':True,'mustChangePassword':False}
    if action=='logout':self.logouts+=1;return {'success':True}
    return {'success':False,'code':'PRIVATE_BRIEFING_FORBIDDEN'}
  r=Reader()
  with tempfile.TemporaryDirectory() as t,patch.object(m,'private_path',return_value=Path(t)),patch.object(m.subprocess,'check_output',return_value='a'*40),patch.object(m.u,'scoped_api',return_value=(lambda *a:None,'/private')),patch.object(m.u,'Reader',return_value=r),patch.object(m,'stage',return_value={}),patch.object(m.review,'observe',return_value=({'readyForOwnedResume':True},None,None)),patch.object(m.review,'complete_owned',side_effect=AssertionError('must not activate')):
   (Path(t)/('utc-reader-'+('a'*12)+'.json')).write_text(json.dumps({'phase':'CANDIDATE_UPLOADED'}))
   out=m.run(Path(t),'account','token','user','password');self.assertEqual(out['uploads'],0);self.assertEqual(r.logouts,1);self.assertEqual(out['status'],'PARTIAL')
if __name__=='__main__':unittest.main()
