"""Complete synthetic transaction, uncertain responses, rollback and owner boundaries."""
import copy
import hashlib
import json
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
from contextlib import ExitStack
from unittest.mock import patch
ROOT=Path(__file__).resolve().parents[1];sys.path.insert(0,str(ROOT/'tools'))
import calendar_connection_resume as m

class FullResumeTests(unittest.TestCase):
    def exercise(self,failure=None,apply=True):
        with tempfile.TemporaryDirectory() as temporary:
            root=Path(temporary);folder=root/'calendar-connect-test';folder.mkdir()
            old={'scriptId':'SYNTHETIC_STAGING_SCRIPT_123456789','sheetHash':'c'*64,'revision':'a'*40,'sourceDigest':'b'*64,'activeVersion':3,'url':'https://script.google.com/macros/s/SYNTHETIC_DEPLOYMENT_123456789/exec'}
            (root/'fresh-plan.json').write_text(json.dumps(old))
            for name in ['original','target']:
                target=folder/name;target.mkdir();(target/'appsscript.json').write_text('{"oauthScopes":["synthetic-read"]}');(target/'.clasp.json').write_text(json.dumps({'scriptId':old['scriptId'],'rootDir':'.'}));(target/'NhGatewayV2.gs').write_text('/* unchanged synthetic */')
            (folder/'original'/'StagingBridge.gs').write_text('/* original synthetic bridge */')
            target_bridge=(ROOT/'tests/staging/StagingBridge.gs').read_text().replace('__SCRIPT_ID__',old['scriptId']).replace('__REVISION__','e'*40).replace('__SOURCE_DIGEST__','d'*64)
            (folder/'target'/'StagingBridge.gs').write_text(target_bridge);shutil.copy(ROOT/'tests/staging/CalendarIdentityBridge.gs',folder/'target'/'CalendarIdentityBridge.gs');shutil.copytree(folder/'original',root/'bundle')
            cp={'candidate':m.CANDIDATE,'active':{'id':'00000000-0000-4000-8000-000000000001','version':m.ACTIVE},'oldPlan':old,'phase':'CANDIDATE_UPLOADED','keys':{'bridge':'1'*64,'user':'2'*64,'encryption':'3'*64}}
            (folder/'private-checkpoint.json').write_text(json.dumps(cp));(folder/'calendar-worker.mjs').write_text('/* synthetic existing candidate */')
            original=m.logical(folder/'original');desired=m.logical(folder/'target')
            state={'worker':m.ACTIVE,'head':original,'gas':3,'versions':{3:original},'configured':failure=='already-configured-owned','failedOnce':False};calls=[];actions=[]
            settings={'compatibility_date':'2026-11-01','compatibility_flags':['nodejs_compat'],'bindings':[{'name':'MYINVEST_ROLE','type':'plain_text','text':m.worker.ROLE},{'name':'GOOGLE_CALENDAR_ENABLED','type':'plain_text','text':'true'},{'name':'GATE','type':'durable_object_namespace','namespace_id':'synthetic','class_name':'RelayGate'}]}
            def meta():
                active=state['gas']!=3
                return {'success':True,'freshTestEnvironment':True,'testEnvironment':'nh-staging','scriptHash':hashlib.sha256(old['scriptId'].encode()).hexdigest(),'sheetHash':old['sheetHash'],'sourceDigest':'d'*64 if active else old['sourceDigest'],'revision':'e'*40 if active else old['revision'],'storeEngine':'account-store-v2','storeVersion':2,'sessionIdleMs':3600000,**({'calendarIdentityVersion':1,'calendarIdentityConfigured':state['configured']} if active else {})}
            def maybe(name):
                if failure==name and not state['failedOnce']:
                    state['failedOnce']=True;raise RuntimeError('PRIVATE_FAILURE_CANARY')
            def api(method,path,body=None,content_type=None):
                calls.append((method,path,copy.deepcopy(body)))
                if method=='POST':
                    self.assertTrue(path.endswith('/deployments'));selected=body['versions'][0]['version_id'];self.assertIn(selected,[m.ACTIVE,m.CANDIDATE]);state['worker']=selected
                    if selected==m.CANDIDATE:maybe('worker-activate')
                    return {}
                if path.endswith('/settings'):return copy.deepcopy(settings)
                if path.endswith('/secrets'):return []
                if path.endswith('/deployments'):return {'deployments':[{'id':cp['active']['id'],'versions':[{'version_id':state['worker'],'percentage':100}]}]}
                if path.endswith('/versions'):return {'items':[{'id':m.CANDIDATE,'number':2},{'id':m.ACTIVE,'number':1}]}
                if path.endswith('/versions/'+m.CANDIDATE):return {'id':m.CANDIDATE,'resources':{'bindings':copy.deepcopy(settings['bindings'])}}
                raise AssertionError('Unexpected API route')
            def clasp(args,source,script):
                self.assertEqual(script,old['scriptId']);calls.append(('CLASP',args[0],None))
                if args[0]=='push':state['head']=m.logical(source);maybe('gas-push') if source==folder/'target' else None;return '{}'
                if args[0]=='create-version':state['versions'][4]=copy.deepcopy(state['head']);maybe('gas-version');return '{"versionNumber":4}'
                if args[0]=='update-deployment':state['gas']=int(args[3]);maybe('gas-deploy') if state['gas']==4 else None;return '{}'
                raise AssertionError('Unexpected clasp operation')
            class Web:
                token=None;binding=None
                def call(self,action,**values):
                    actions.append(action)
                    if action=='appVersion':return meta()
                    if action=='login':return {'isAdmin':failure!='not-owner','mustChangePassword':False,'token':'f'*64}
                    if action=='logout':maybe('logout');return {'success':True}
                    if action=='calendarOwnerConfigureIdentityV1':
                        self_values=values;changed=not state['configured'];state['configured']=True;maybe('identity-configure')
                        if failure=='concurrent-worker':state['worker']='00000000-0000-4000-8000-000000000099'
                        return {'propertiesChanged':changed,'bridgeKeyHash':hashlib.sha256(self_values['bridgeKey'].encode()).hexdigest(),'userKeyHash':hashlib.sha256(self_values['userKey'].encode()).hexdigest()}
                    raise AssertionError('Unexpected web action')
            class Response:
                def __enter__(self):return self
                def __exit__(self,*args):pass
                def read(self,n):return json.dumps({'success':True,'readOnly':True,'connected':False}).encode()
            class Opener:
                def open(self,request,timeout):
                    self_body=json.loads(request.data);actions.append(self_body['action']);maybe('calendar-status');return Response()
            def public():
                if state['worker']==m.CANDIDATE:maybe('public-readback')
                result={**meta(),'developmentPublicMarket':True,'developmentPublicFutures':True,'developmentAccountReads':True}
                if failure=='legacy-flag-change' and state['worker']==m.CANDIDATE:result['developmentPublicMarket']=False
                if state['worker']==m.CANDIDATE:result.update(developmentGoogleCalendarOverlayVersion=1,developmentGoogleCalendarReadOnly=True)
                return result
            web_instance=Web()
            class NewsDependency:
                candidate=None;upload_attempted=False
                def __init__(self,*a,**kw):self.expected={**meta(),'revision':'e'*40,'sourceDigest':'d'*64,'calendarIdentityVersion':1,'calendarIdentityConfigured':True}
                def stage(self):self.upload_attempted=True;self.candidate='00000000-0000-4000-8000-000000000088';maybe('news-stage')
                def activate(self):state['newsActive']=failure!='omit-news-pin';maybe('news-activate')
                def guard(self,activated=False):pass
                def restore(self):state['newsActive']=False;calls.append(('NEWS_RESTORE',None,None))
            def news_request(action,values=None,token=None):
                if action!='logout' and (state['gas']!=3)!=state.get('newsActive',False):raise m.news.Stop('NEWS_DEPENDENCY_PIN_MISMATCH')
                return web_instance.call(action,**(values or {}))
            def news_receipt(token):
                if (state['gas']!=3)!=state.get('newsActive',False):raise m.news.Stop('NEWS_DEPENDENCY_PIN_MISMATCH')
                if state['worker']==m.CANDIDATE:maybe('news-original-hash')
                return {'date':'synthetic','bytes':20,'sha256':'0'*64}
            write_json=m.connection.private_json
            def journal(path,value):
                if Path(path)==root/'fresh-plan.json' and value.get('revision')=='e'*40:maybe('local-plan-commit')
                return write_json(path,value)
            with ExitStack() as stack:
                for obj,name,value in [(m,'private_path',lambda p,*a:Path(p)),(m.connection,'scoped_api',lambda *a:api),(m.review,'review',lambda *a,**kw:{'pendingVersion':m.CANDIDATE,'candidateImmediatelyFollowsActive':True,'liveGasMatchesOriginalPlan':True,'liveServerHourPolicy':True,'liveCalendarIdentityConfigured':failure=='already-configured-owned','otherChangedBindingCount':0,'knownChangedBindingNames':['CALENDAR_IDENTITY_BRIDGE_KEY','GOOGLE_CALENDAR_ENABLED','GOOGLE_CALENDAR_ENCRYPTION_KEY']}),(m,'WebApp',lambda *a:web_instance),(m.news,'Dependency',NewsDependency),(m.news,'request',news_request),(m.news,'original_receipt',news_receipt),(m.news,'blocked_receipt',lambda *a:{'blocked':True}),(m,'pull',lambda client,dest,script,version=None:copy.deepcopy(state['versions'][version] if version else state['head'])),(m.gas,'upgrade_clasp',clasp),(m.gas,'deployment',lambda *a:{'versionNumber':state['gas']}),(m.connection,'public',public),(m.connection,'revision',lambda:'0'*40),(m.connection,'private_json',journal),(m.urllib.request,'build_opener',lambda *a:Opener()),(m.time,'sleep',lambda *a:None),(m.connection,'progress',lambda *a:None)]:stack.enter_context(patch.object(obj,name,value))
                result=m.run(root,'a'*32,'synthetic-token','synthetic-owner','synthetic-password',apply=apply)
            self.assertNotIn('PRIVATE_FAILURE_CANARY',json.dumps(result));self.assertNotIn('synthetic-password',json.dumps(result))
            return result,state,calls,actions,m.logical(root/'bundle'),json.loads((root/'fresh-plan.json').read_text()),original,desired
    def test_complete_apply_keeps_keys_and_existing_candidate_then_reports_consent_gate(self):
        r,state,calls,actions,bundle,plan,_,desired=self.exercise()
        self.assertEqual(r['status'],'PASS');self.assertEqual(state['worker'],m.CANDIDATE);self.assertEqual(state['gas'],4);self.assertEqual(bundle,desired);self.assertEqual(plan['activeVersion'],4)
        self.assertEqual(r['newKeys'],0);self.assertEqual(r['newPrimaryWorkerVersions'],0);self.assertEqual(r['newNewsMetadataVersions'],1);self.assertEqual(r['nextGate'],'GOOGLE_READ_ONLY_USER_CONSENT');self.assertEqual(r['temporarySessionLogout'],'PASS');self.assertEqual(r['liveBlsIncrementalSync'],'NOT_RUN')
        self.assertTrue(set(actions)<={'appVersion','login','logout','calendarOwnerConfigureIdentityV1','googleCalendarStatus'})
    def test_readonly_full_preflight_does_not_login_or_apply(self):
        r,state,calls,actions,*_=self.exercise(apply=False);self.assertEqual(r['status'],'PASS');self.assertFalse(r['deploymentAttempted']);self.assertEqual(state['gas'],3);self.assertEqual(state['worker'],m.ACTIVE);self.assertEqual(set(actions),{'appVersion'});self.assertTrue(all(c[0]=='GET' for c in calls))
    def test_each_uncertain_failure_restores_only_owned_remote_and_local_state(self):
        for phase in ['gas-push','gas-version','gas-deploy','identity-configure','worker-activate','calendar-status','local-plan-commit','legacy-flag-change','news-stage','news-activate','news-original-hash']:
            with self.subTest(phase=phase):
                r,state,calls,actions,bundle,plan,original,_=self.exercise(phase)
                self.assertEqual(r['status'],'FAIL');self.assertEqual(r['recovery'],'PASS_PREVIOUS_CONNECTION_RESTORED');self.assertEqual(state['worker'],m.ACTIVE);self.assertEqual(state['gas'],3);self.assertFalse(state.get('newsActive',False));self.assertEqual(bundle,original);self.assertEqual(plan['activeVersion'],3);self.assertEqual(r['temporarySessionLogout'],'PASS')
    def test_concurrent_actor_is_never_force_rolled_back(self):
        r,state,calls,*_=self.exercise('concurrent-worker');self.assertEqual(r['recovery'],'OWNER_REVIEW_REQUIRED_NO_BLIND_ROLLBACK');self.assertEqual(state['worker'],'00000000-0000-4000-8000-000000000099');self.assertEqual(state['gas'],4)
    def test_logout_failure_is_partial_not_false_complete(self):
        r,*_=self.exercise('logout');self.assertEqual(r['status'],'PARTIAL');self.assertEqual(r['temporarySessionLogout'],'GAS_PASS_READER_BINDING_UNCONFIRMED')
    def test_inquiry_registration_and_order_actions_are_unavailable(self):
        class Raw:
            def call(self,*a,**kw):raise AssertionError('No request should be sent')
        web=m.boundary_web(Raw())
        for action in ['nhQuotes','nhAccounts','order','register','publicFetch']:
            with self.assertRaisesRegex(m.connection.Stop,'ACTION_DENIED'):web.call(action)

    def test_invalid_owner_session_is_logged_out_without_deployment(self):
        r,state,calls,actions,*_=self.exercise('not-owner');self.assertEqual(r['status'],'FAIL');self.assertFalse(r['deploymentAttempted']);self.assertEqual(r['temporarySessionLogout'],'PASS');self.assertIn('logout',actions)

    def test_transient_metadata_propagation_recovers_in_the_same_run(self):
        r,state,*_=self.exercise('public-readback');self.assertEqual(r['status'],'PASS');self.assertEqual(state['worker'],m.CANDIDATE)

    def test_existing_owned_identity_keys_are_checked_idempotently(self):
        r,*_=self.exercise('already-configured-owned');self.assertEqual(r['status'],'PASS');self.assertEqual(r['configurationPropertyWrites'],0)

    def test_missing_news_rebind_cannot_be_reported_as_success(self):
        r,state,*_=self.exercise('omit-news-pin');self.assertEqual(r['status'],'FAIL');self.assertEqual(r['code'],'NEWS_DEPENDENCY_PIN_MISMATCH');self.assertEqual(r['recovery'],'PASS_PREVIOUS_CONNECTION_RESTORED');self.assertEqual(state['gas'],3)

class SourceCiGateTests(unittest.TestCase):
    def row(self,**changes):
        row={'id':2,'head_sha':'a'*40,'workflow_id':414523828,'event':'push','head_branch':'fix/bls-google-subscription-20261130','status':'completed','conclusion':'success'};row.update(changes);return row
    def test_only_same_sha_synthetic_push_success_passes(self):
        self.assertEqual(m.ci_state({'workflow_runs':[self.row()]},'a'*40),'success')
        for row in [self.row(head_sha='b'*40),self.row(event='workflow_dispatch'),self.row(workflow_id=1),self.row(head_branch='main')]:self.assertEqual(m.ci_state({'workflow_runs':[row]},'a'*40),'waiting')
    def test_failed_or_newer_cancelled_run_never_activates(self):
        with self.assertRaisesRegex(m.connection.Stop,'NOT_SUCCESSFUL'):m.ci_state({'workflow_runs':[self.row(),self.row(id=3,conclusion='failure')]},'a'*40)
        self.assertEqual(m.ci_state({'workflow_runs':[self.row(status='in_progress',conclusion=None)]},'a'*40),'waiting')

if __name__=='__main__':unittest.main()
