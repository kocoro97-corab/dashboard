"""Resume the verified EXISTING isolated calendar transaction in one owner run.
Default: complete read-only preflight. --apply: isolated GAS/identity/Worker only.
Reuses the existing calendar candidate; a development-news metadata-only version
preserves its unchanged code and keys. No key rotation, project, scope or NH call.
"""
import argparse
import copy
import getpass
import hashlib
import json
from pathlib import Path
import re
import shutil
import tempfile
import time
import urllib.request

import calendar_connection_activate as connection
import calendar_pending_review as review
import calendar_news_pin as news
import worker_code_only as worker
import nh_v2_upgrade as gas
from nh_v2_fresh import private_path, target, logical, pull
from nh_staging_test import WebApp
from build_nh_staging import ROOT

ACTIVE='4d4f3cd7-02b5-427a-80aa-35217a5ce2cb'
CANDIDATE='5687c074-e99d-4083-8473-29d1edea9915'


def safe_error(error):
    return error.code if isinstance(error,review.Stop) else str(error) if isinstance(error,news.Stop) else connection.safe_code(error)


def ci_state(document,sha):
    rows=document.get('workflow_runs') if isinstance(document,dict) else None
    if not isinstance(rows,list):raise connection.Stop('SOURCE_CI_RESPONSE_INVALID')
    rows=[r for r in rows if r.get('head_sha')==sha and r.get('workflow_id')==414523828 and r.get('event')=='push' and r.get('head_branch')=='fix/bls-google-subscription-20261130']
    if not rows:return 'waiting'
    latest=max(rows,key=lambda r:r.get('id',0))
    if latest.get('status')!='completed':return 'waiting'
    if latest.get('conclusion')!='success':raise connection.Stop('SOURCE_CI_NOT_SUCCESSFUL')
    return 'success'


def wait_source_ci(sha):
    if hashlib.sha256((ROOT/'.github/workflows/pr-tests.yml').read_bytes()).hexdigest()!='3882c523c1e6da1dec5e2bf4cedb3a93a40aa8952fbf1e72d3a88833b0af334b':raise connection.Stop('SYNTHETIC_CI_POLICY_CHANGED')
    url='https://api.github.com/repos/kocoro97-corab/dashboard/actions/workflows/414523828/runs?head_sha='+sha+'&event=push&per_page=20'
    for attempt in range(20):
        request=urllib.request.Request(url,headers={'Accept':'application/vnd.github+json','User-Agent':'MYInvest-Calendar-Source-CI/1.0'})
        try:
            with urllib.request.build_opener(worker.NoRedirect()).open(request,timeout=20) as response:
                raw=response.read(1048577)
                if len(raw)>1048576:raise connection.Stop('SOURCE_CI_RESPONSE_INVALID')
                status=ci_state(json.loads(raw),sha)
        except connection.Stop:raise
        except Exception:raise connection.Stop('SOURCE_CI_READ_UNCONFIRMED') from None
        if status=='success':return
        if attempt==19:raise connection.Stop('SOURCE_CI_WAIT_TIMEOUT')
        connection.progress('WAITING_FOR_PINNED_SYNTHETIC_CI_'+str(attempt+1));time.sleep(60)


def boundary_web(web):
    """No generic caller can send NH/account/order/registration requests."""
    allowed={'appVersion','login','logout','calendarOwnerConfigureIdentityV1'}
    class Restricted:
        def call(self,action,**values):
            if action not in allowed:raise connection.Stop('CALENDAR_RESUME_ACTION_DENIED')
            return web.call(action,**values)
        @property
        def token(self):return web.token
        @token.setter
        def token(self,value):web.token=value
        @property
        def binding(self):return web.binding
        @binding.setter
        def binding(self,value):web.binding=value
    return Restricted()


def checkpoint(environment):
    root=private_path(environment,False)
    if not review.checkpoint_summary(root,CANDIDATE,ACTIVE)['calendarCheckpointMatchesCandidate']:
        raise connection.Stop('UNIQUE_EXISTING_CALENDAR_CHECKPOINT_REQUIRED')
    found=[]
    for path in root.glob('calendar-connect-*/private-checkpoint.json'):
        doc=json.loads(review.private_file(path).decode('utf-8'))
        if doc.get('candidate')==CANDIDATE and doc.get('active',{}).get('version')==ACTIVE:found.append((path.parent,doc))
    folder,cp=found[0]
    if cp.get('phase')!='CANDIDATE_UPLOADED':raise connection.Stop('EXISTING_TRANSACTION_PHASE_REVIEW_REQUIRED')
    if not all(re.fullmatch('[a-f0-9]{64}',cp.get('keys',{}).get(name,'')) for name in ('bridge','user','encryption')):
        raise connection.Stop('EXISTING_PRIVATE_KEYS_REQUIRED')
    if len(set(cp['keys'][name] for name in ('bridge','user','encryption')))!=3:raise connection.Stop('EXISTING_PRIVATE_KEYS_INVALID')
    return root,folder,cp


def target_proof(folder,cp):
    old=cp['oldPlan'];target(old['scriptId'])
    original=logical(folder/'original');desired=logical(folder/'target')
    bridge=desired.get('StagingBridge','')
    rev=re.search(r"const NH_STAGING_REVISION='([a-f0-9]{40})';",bridge)
    digest=re.search(r"const NH_STAGING_SOURCE_DIGEST='([a-f0-9]{64})';",bridge)
    if not rev or not digest:raise connection.Stop('PRIVATE_TARGET_METADATA_INVALID')
    # Review changed modules against known public source, not just their filenames.
    template=(ROOT/'tests/staging/StagingBridge.gs').read_text().replace('__SCRIPT_ID__',old['scriptId']).replace('__REVISION__',rev[1]).replace('__SOURCE_DIGEST__',digest[1]).replace('\r\n','\n').strip()
    identity=(ROOT/'tests/staging/CalendarIdentityBridge.gs').read_text().replace('\r\n','\n').strip()
    if bridge!=template or desired.get('CalendarIdentityBridge')!=identity:raise connection.Stop('PRIVATE_CALENDAR_MODULE_SOURCE_REVIEW_REQUIRED')
    changed={key for key in original.keys()|desired.keys() if original.get(key)!=desired.get(key)}
    if not changed or changed-{'StagingBridge','CalendarIdentityBridge'} or desired.get('appsscript')!=original.get('appsscript'):
        raise connection.Stop('UNRELATED_GAS_OR_SCOPE_CHANGE_STOP')
    return original,desired,rev[1],digest[1]


def run(environment,account,token,username=None,password=None,*,apply=False):
    connection.progress('REVIEW_EXISTING_PRIVATE_TRANSACTION')
    root,folder,cp=checkpoint(environment);old=cp['oldPlan'];original,desired,target_revision,target_digest=target_proof(folder,cp)
    api=connection.scoped_api(account,token);base='/accounts/'+account+'/workers/scripts/'+worker.NAME
    def read(suffix):return api('GET',base+suffix)
    connection.progress('VERIFY_EXISTING_PENDING_CODE_AND_ISOLATED_METADATA')
    proof=review.review(read,root,verify_readiness=True)
    if proof.get('pendingVersion')!=CANDIDATE or not proof.get('candidateImmediatelyFollowsActive') or not proof.get('liveGasMatchesOriginalPlan') or not proof.get('liveServerHourPolicy'):
        raise connection.Stop('LIVE_CHECKPOINT_BASELINE_REVIEW_REQUIRED')
    if proof.get('otherChangedBindingCount')!=0 or set(proof.get('knownChangedBindingNames',[]))-{'CALENDAR_IDENTITY_BRIDGE_KEY','GOOGLE_CALENDAR_ENABLED','GOOGLE_CALENDAR_ENCRYPTION_KEY'}:raise connection.Stop('UNRELATED_CANDIDATE_BINDING_CHANGE')
    current_settings=api('GET',base+'/settings')
    old_bindings=connection.union_bindings(current_settings,api('GET',base+'/secrets'))
    candidate=api('GET',base+'/versions/'+CANDIDATE)
    names=review.bindings(candidate)
    if names.get('GOOGLE_CALENDAR_ENABLED',{}).get('text')!='true':raise connection.Stop('CANDIDATE_ENABLE_SETTING_UNCONFIRMED')
    web=boundary_web(WebApp(old['url']));before=web.call('appVersion');gas.check_metadata(before,old);web.binding=old['sheetHash']
    relay_before=connection.public();gas.check_metadata(relay_before,old)
    def gas_unchanged():
        with tempfile.TemporaryDirectory() as temporary:
            temporary=Path(temporary)
            if pull(gas.upgrade_clasp,temporary/'head',old['scriptId'])!=original or pull(gas.upgrade_clasp,temporary/'active',old['scriptId'],old['activeVersion'])!=original or gas.deployment(gas.upgrade_clasp,root/'bundle',old)['versionNumber']!=old['activeVersion']:
                raise connection.Stop('CONCURRENT_GAS_CHANGE_STOP')
    def guard(*,activated=False):
        state=worker.active(api,base)
        if state['version']!=(CANDIDATE if activated else ACTIVE) or (not activated and state!=cp['active']):raise connection.Stop('CONCURRENT_WORKER_CHANGE_STOP')
        if worker.recent_versions(api,base)[0]['id']!=CANDIDATE:raise connection.Stop('CONCURRENT_WORKER_VERSION_STOP')
        if not activated and not worker.settings_equivalent(current_settings,api('GET',base+'/settings')):raise connection.Stop('CONCURRENT_WORKER_SETTINGS_STOP')
    connection.progress('VERIFY_EXISTING_GAS_HEAD_AND_IMMUTABLE_VERSION')
    guard();gas_unchanged()
    connection.progress('VERIFY_EXISTING_NEWS_READER_DEPENDENCY')
    news_pin=news.Dependency(account,token,before,target_revision,target_digest,record_path=folder/'resume-news-pin.json')
    plan={'status':'PASS','phase':'EXISTING_CALENDAR_FULL_PREFLIGHT_COMPLETE','candidateCodeVerified':True,'changedGasModules':['CalendarIdentityBridge','StagingBridge'],'keysReused':True,'newKeys':0,'newWorkerVersions':0,'newProjects':0,'authScopesChanged':False,'sourceRevision':target_revision,'deploymentAttempted':False,'googleConsent':'NOT_RUN'}
    if not apply:return plan
    result=None;logged_in=False;gas_attempted=False;gas_version=None;gas_deployment_attempted=False;worker_attempted=False;properties_changed=False;local_changed=False
    run_id=str(time.time_ns());recovery_file=folder/('resume-'+run_id+'.json')
    backup=folder/('resume-owner-backup-'+run_id)
    local_stage=folder/('resume-owner-stage-'+run_id)
    next_plan={**old,'revision':target_revision,'sourceDigest':target_digest}
    journal={'sourceToolRevision':connection.revision(),'originalActive':ACTIVE,'candidate':CANDIDATE,'gasVersion':None,'phase':'PRECHECK_COMPLETE','sourceRevision':target_revision}
    def save(stage):
        journal.update(phase=stage,newsMetadataCandidateVersion=news_pin.candidate,newsMetadataUploadAttempted=news_pin.upload_attempted);connection.private_json(recovery_file,journal);connection.progress(stage)
    def stage():
        guard();gas_unchanged();save('STAGE_NEWS_METADATA_PIN_WITH_UNCHANGED_CODE')
        news_pin.stage();news.original_receipt(web.token)
        save('VERIFIED_EXISTING_CALENDAR_CANDIDATE_AND_NEWS_PIN')
    def activate_gas():
        nonlocal gas_attempted,gas_version,gas_deployment_attempted
        guard();gas_unchanged();gas_attempted=True;save('ISOLATED_GAS_PUSH_ATTEMPTED')
        gas.upgrade_clasp(['push','--force'],folder/'target',old['scriptId'])
        with tempfile.TemporaryDirectory() as temporary:
            if pull(gas.upgrade_clasp,Path(temporary)/'head',old['scriptId'])!=desired:raise connection.Stop('GAS_SOURCE_READBACK_FAILED')
            gas_version=json.loads(gas.upgrade_clasp(['create-version','Resume existing isolated calendar connection'],folder/'target',old['scriptId'])).get('versionNumber')
            if type(gas_version) is not int or gas_version<=old['activeVersion']:raise connection.Stop('GAS_IMMUTABLE_VERSION_FAILED')
            journal['gasVersion']=gas_version;save('ISOLATED_GAS_VERSION_CREATED')
            if pull(gas.upgrade_clasp,Path(temporary)/'immutable',old['scriptId'],gas_version)!=desired:raise connection.Stop('GAS_IMMUTABLE_READBACK_FAILED')
            guard();gas_deployment_attempted=True
            gas.upgrade_clasp(['update-deployment',old['url'].split('/')[-2],'--versionNumber',str(gas_version),'--description','Resume verified existing isolated calendar connection'],folder/'target',old['scriptId']);save('ISOLATED_GAS_DEPLOYED')
    def configure():
        nonlocal properties_changed
        for attempt in range(6):
            meta=web.call('appVersion')
            if meta.get('revision')==target_revision and meta.get('sourceDigest')==target_digest and meta.get('calendarIdentityVersion')==1:break
            if attempt==5:raise connection.Stop('GAS_PROPAGATION_UNCONFIRMED')
            time.sleep(2)
        guard();save('EXISTING_IDENTITY_KEYS_CONFIGURATION_ATTEMPTED')
        properties_changed=None
        properties_changed=None
        configured=web.call('calendarOwnerConfigureIdentityV1',confirm='INITIALIZE_PRIVATE_CALENDAR_IDENTITY_ONLY',bridgeKey=cp['keys']['bridge'],userKey=cp['keys']['user'])
        if configured.get('bridgeKeyHash')!=hashlib.sha256(cp['keys']['bridge'].encode()).hexdigest() or configured.get('userKeyHash')!=hashlib.sha256(cp['keys']['user'].encode()).hexdigest():raise connection.Stop('IDENTITY_KEYS_NOT_CONFIRMED')
        properties_changed=configured.get('propertiesChanged') is True;save('EXISTING_IDENTITY_KEYS_VERIFIED')
    def activate_worker():
        nonlocal worker_attempted
        guard();save('EXISTING_WORKER_ACTIVATION_ATTEMPTED');worker_attempted=True
        api('POST',base+'/deployments',{'strategy':'percentage','versions':[{'version_id':CANDIDATE,'percentage':100}]});guard(activated=True);save('EXISTING_WORKER_ACTIVE')
        news_pin.activate();save('NEWS_READER_METADATA_PIN_ACTIVE')
    status=None
    def verify():
        nonlocal status,local_changed
        after=None
        for attempt in range(6):
            guard(activated=True);news_pin.guard(activated=True)
            try:
                after=connection.public();gas.check_metadata(after,old,target_digest,target_revision)
                break
            except Exception:
                if attempt==5:raise
                time.sleep(2)
        if after.get('sessionIdleMs')!=3600000 or after.get('developmentGoogleCalendarReadOnly') is not True:raise connection.Stop('CALENDAR_CAPABILITY_READBACK_FAILED')
        for key in worker.CAPABILITIES:
            if key not in ('sourceDigest','developmentGoogleCalendarOverlayVersion','developmentGoogleCalendarReadOnly') and after.get(key)!=relay_before.get(key):raise connection.Stop('LEGACY_CAPABILITY_CHANGED')
        after_settings=api('GET',base+'/settings');after_bindings=connection.union_bindings(after_settings,api('GET',base+'/secrets'))
        if not connection.settings_preserved(current_settings,after_settings,old_bindings,after_bindings):raise connection.Stop('UNRELATED_WORKER_SETTINGS_CHANGED')
        request=urllib.request.Request(connection.check.ENDPOINT,data=b'{"action":"googleCalendarStatus"}',headers={'User-Agent':connection.check.USER_AGENT,'Origin':connection.check.ORIGIN,'Content-Type':'application/json','X-MyInvest-Dev-Client':'dashboard-v2-dev','Authorization':'Bearer '+web.token})
        with urllib.request.build_opener(worker.NoRedirect()).open(request,timeout=35) as response:status=json.loads(response.read(65536))
        if status.get('success') is not True or status.get('readOnly') is not True:raise connection.Stop('AUTHORITATIVE_CALENDAR_STATUS_FAILED')
        guard(activated=True);news_pin.guard(activated=True)
        for attempt in range(6):
            news_pin.guard(activated=True)
            try:
                news_metadata=news.request('appVersion')
                if any(news_metadata.get(key)!=value for key,value in news_pin.expected.items()):raise news.Stop('NEWS_DEPENDENCY_PROPAGATION_UNCONFIRMED')
                break
            except Exception:
                if attempt==5:raise
                time.sleep(2)
        news.original_receipt(web.token);news.blocked_receipt();save('ISOLATED_RUNTIME_AND_ORIGINAL_HASH_VERIFIED')
        if logical(root/'bundle')!=original or json.loads((root/'fresh-plan.json').read_text())!=old:raise connection.Stop('CONCURRENT_LOCAL_PLAN_STOP')
        if backup.exists() or local_stage.exists():raise connection.Stop('LOCAL_COMMIT_BACKUP_EXISTS')
        shutil.copytree(folder/'target',local_stage)
        (root/'bundle').rename(backup);local_changed=True
        local_stage.rename(root/'bundle')
        connection.private_json(root/'fresh-plan.json',{**next_plan,'activeVersion':gas_version})
        save('REMOTE_AND_LOCAL_COMMIT_COMPLETE')
    def restore_worker():
        # Refuse a third-party primary version before rolling back any dependency.
        current=worker.active(api,base)['version']
        if current not in (ACTIVE,CANDIDATE) or worker.recent_versions(api,base)[0]['id']!=CANDIDATE:raise connection.Stop('CONCURRENT_WORKER_NO_ROLLBACK')
        news_pin.restore()
        if current==CANDIDATE and worker_attempted:api('POST',base+'/deployments',{'strategy':'percentage','versions':[{'version_id':ACTIVE,'percentage':100}]})
        if worker.active(api,base)['version']!=ACTIVE:raise connection.Stop('WORKER_RECOVERY_UNCONFIRMED')
    def restore_gas():
        if not gas_attempted:return
        with tempfile.TemporaryDirectory() as temporary:
            source=pull(gas.upgrade_clasp,Path(temporary)/'head',old['scriptId']);version=gas.deployment(gas.upgrade_clasp,folder/'original',old)['versionNumber']
            if source not in (original,desired) or version not in (old['activeVersion'],gas_version):raise connection.Stop('CONCURRENT_GAS_NO_ROLLBACK')
            if version!=old['activeVersion']:
                if not gas_deployment_attempted or version!=gas_version:raise connection.Stop('CONCURRENT_GAS_NO_ROLLBACK')
                gas.upgrade_clasp(['update-deployment',old['url'].split('/')[-2],'--versionNumber',str(old['activeVersion']),'--description','Restore previous isolated calendar connection'],folder/'original',old['scriptId'])
            if source!=original:gas.upgrade_clasp(['push','--force'],folder/'original',old['scriptId'])
            if pull(gas.upgrade_clasp,Path(temporary)/'restored',old['scriptId'])!=original:raise connection.Stop('GAS_RECOVERY_UNCONFIRMED')
        for attempt in range(6):
            try:
                gas.check_metadata(connection.public(),old);news_pin.guard();news.original_receipt(web.token);break
            except Exception:
                if attempt==5:raise
                time.sleep(2)
        if local_changed:
            current_plan=json.loads((root/'fresh-plan.json').read_text())
            if current_plan not in (old,{**next_plan,'activeVersion':gas_version}):raise connection.Stop('CONCURRENT_LOCAL_PLAN_NO_ROLLBACK')
            if (root/'bundle').exists():
                if logical(root/'bundle')!=desired:raise connection.Stop('CONCURRENT_LOCAL_BUNDLE_NO_ROLLBACK')
                (root/'bundle').rename(folder/('resume-failed-local-'+run_id))
            backup.rename(root/'bundle');connection.private_json(root/'fresh-plan.json',old)
    try:
        login=news.request('login',{'user':username,'pass':password})
        if re.fullmatch('[a-fA-F0-9]{64}',login.get('token','')):web.token=login['token'];logged_in=True
        if login.get('isAdmin') is not True or login.get('mustChangePassword') is True or not logged_in:raise connection.Stop('EXISTING_OWNER_LOGIN_REQUIRED')
        news_pin.guard();news.original_receipt(web.token);save('OWNER_AND_ORIGINAL_BASELINE_VERIFIED')
        result=connection.coordinated(stage,activate_gas,configure,activate_worker,verify,restore_worker,restore_gas,classify_error=safe_error)
        if result.get('status')=='PASS':
            result.update(phase='ISOLATED_GOOGLE_RUNTIME_VERIFIED',googleConnected=status.get('connected') is True,nextGate='GOOGLE_READ_ONLY_USER_CONSENT' if status.get('connected') is not True else 'VERIFY_BLS_SUBSCRIPTION_INCREMENTAL_RUNTIME')
    except Exception as error:
        result={'status':'FAIL','phase':journal['phase'],'code':safe_error(error),'recovery':'REVIEW_REQUIRED' if gas_attempted else 'NOT_NEEDED'}
    finally:
        logout='NOT_RUN'
        if logged_in:
            try:
                news.request('logout',token=web.token);logout='PASS'
            except Exception:
                try:web.call('logout');logout='GAS_PASS_READER_BINDING_UNCONFIRMED'
                except Exception:logout='UNCONFIRMED'
        if result is None:result={'status':'FAIL','code':'RESUME_UNCONFIRMED'}
        result.update(temporarySessionLogout=logout)
        if logout not in ('PASS','NOT_RUN'):result.update(status='PARTIAL',phase='TEMPORARY_SESSION_LOGOUT_UNCONFIRMED')
        if logout=='PASS' and (result.get('status')=='PASS' or result.get('recovery')=='PASS_PREVIOUS_CONNECTION_RESTORED'):
            try:
                news_pin.guard(activated=result.get('status')=='PASS')
                news.blocked_receipt(web.token);result['loggedOutOriginalBlocked']=True
            except Exception:
                result.update(status='PARTIAL',phase='POST_LOGOUT_ACCESS_VERIFICATION_UNCONFIRMED')
        journal.update(result=result,newsMetadataCandidateVersion=news_pin.candidate,newsMetadataUploadAttempted=news_pin.upload_attempted)
        try:connection.private_json(recovery_file,journal)
        except Exception:result.update(status='PARTIAL',phase='RECOVERY_JOURNAL_WRITE_UNCONFIRMED')
    return {**result,'candidateWorkerVersion':CANDIDATE,'previousWorkerVersion':ACTIVE,'createdGasVersion':gas_version,'candidateSourceRevision':target_revision,'authScopesChanged':False,'deploymentAttempted':gas_attempted or worker_attempted,'keysReused':True,'newKeys':0,'newPrimaryWorkerVersions':0,'newNewsMetadataVersions':1 if news_pin.upload_attempted and news_pin.candidate else 'UNCONFIRMED' if news_pin.upload_attempted else 0,'newsMetadataCandidateVersion':news_pin.candidate,'newsMetadataUploadAttempted':news_pin.upload_attempted,'newsWorkerCodeChanged':False,'newsReaderKeysReused':True,'newsOriginalFileWrites':0,'newsScheduleChanged':False,'configurationPropertyWrites':3 if properties_changed is True else 0 if properties_changed is False else 'NOT_ATTEMPTED_OR_UNCONFIRMED','identityKeysRetainedPrivately':True,'productionChanged':False,'nhCalls':0,'accountCalls':0,'orderCalls':0,'accountStoreWrites':False,'credentialsIncluded':False,'liveBlsIncrementalSync':'NOT_RUN','liveGoogleConsent':'NOT_RUN'}


def main():
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--environment',type=Path,required=True);parser.add_argument('--apply',action='store_true');args=parser.parse_args()
    try:
        if not __import__('sys').stdin.isatty():raise connection.Stop('HIDDEN_OWNER_TERMINAL_REQUIRED')
        if args.apply:wait_source_ci(connection.revision())
        account=getpass.getpass('Existing Cloudflare Account ID (hidden): ');token=getpass.getpass('Existing Cloudflare API token (hidden): ')
        username=getpass.getpass('Existing MY INVEST owner ID (hidden): ') if args.apply else None
        password=getpass.getpass('Existing MY INVEST owner password (hidden): ') if args.apply else None
        result=run(args.environment,account,token,username,password,apply=args.apply)
    except Exception as error:result={'status':'NOT_RUN','code':safe_error(error),'requestStage':connection.LAST_STAGE,'deploymentAttempted':False,'credentialsIncluded':False,'productionChanged':False,'nhCalls':0,'accountCalls':0,'orderCalls':0}
    print(json.dumps(result));return 0 if result.get('status')=='PASS' else 1

if __name__=='__main__':raise SystemExit(main())
