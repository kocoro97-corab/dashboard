"""Resume the verified EXISTING isolated calendar transaction in one owner run.
Default: complete read-only preflight. --apply: isolated GAS/identity/Worker only.
No new Worker version, key rotation, project, OAuth scope, NH, account or order call.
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
import worker_code_only as worker
import nh_v2_upgrade as gas
from nh_v2_fresh import private_path, target, logical, pull
from nh_staging_test import WebApp
from build_nh_staging import ROOT

ACTIVE='4d4f3cd7-02b5-427a-80aa-35217a5ce2cb'
CANDIDATE='5687c074-e99d-4083-8473-29d1edea9915'


def safe_error(error):
    return error.code if isinstance(error,review.Stop) else connection.safe_code(error)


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
    if proof.get('pendingVersion')!=CANDIDATE or not proof.get('candidateImmediatelyFollowsActive') or not proof.get('liveGasMatchesOriginalPlan') or not proof.get('liveServerHourPolicy') or proof.get('liveCalendarIdentityConfigured'):
        raise connection.Stop('LIVE_CHECKPOINT_BASELINE_REVIEW_REQUIRED')
    if proof.get('otherChangedBindingCount')!=0 or set(proof.get('knownChangedBindingNames',[]))-{'CALENDAR_IDENTITY_BRIDGE_KEY','GOOGLE_CALENDAR_ENABLED','GOOGLE_CALENDAR_ENCRYPTION_KEY'}:raise connection.Stop('UNRELATED_CANDIDATE_BINDING_CHANGE')
    current_settings=api('GET',base+'/settings')
    old_bindings=connection.union_bindings(current_settings,api('GET',base+'/secrets'))
    candidate=api('GET',base+'/versions/'+CANDIDATE)
    names=review.bindings(candidate)
    if names.get('GOOGLE_CALENDAR_ENABLED',{}).get('text')!='true':raise connection.Stop('CANDIDATE_ENABLE_SETTING_UNCONFIRMED')
    web=boundary_web(WebApp(old['url']));before=web.call('appVersion');gas.check_metadata(before,old);web.binding=old['sheetHash']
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
    plan={'status':'PASS','phase':'EXISTING_CALENDAR_FULL_PREFLIGHT_COMPLETE','candidateCodeVerified':True,'changedGasModules':['CalendarIdentityBridge','StagingBridge'],'keysReused':True,'newKeys':0,'newWorkerVersions':0,'newProjects':0,'authScopesChanged':False,'sourceRevision':target_revision,'deploymentAttempted':False,'googleConsent':'NOT_RUN'}
    if not apply:return plan
    result=None;logged_in=False;gas_attempted=False;gas_version=None;gas_deployment_attempted=False;worker_attempted=False;properties_changed=False;local_changed=False
    run_id=str(time.time_ns());recovery_file=folder/('resume-'+run_id+'.json')
    backup=folder/('resume-owner-backup-'+run_id)
    local_stage=folder/('resume-owner-stage-'+run_id)
    next_plan={**old,'revision':target_revision,'sourceDigest':target_digest}
    journal={'sourceToolRevision':connection.revision(),'originalActive':ACTIVE,'candidate':CANDIDATE,'gasVersion':None,'phase':'PRECHECK_COMPLETE','sourceRevision':target_revision}
    def save(stage):
        journal['phase']=stage;connection.private_json(recovery_file,journal);connection.progress(stage)
    def stage():guard();gas_unchanged();save('VERIFIED_EXISTING_CANDIDATE_NO_UPLOAD')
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
    status=None
    def verify():
        nonlocal status,local_changed
        after=connection.public();gas.check_metadata(after,old,target_digest,target_revision)
        if after.get('sessionIdleMs')!=3600000 or after.get('developmentGoogleCalendarReadOnly') is not True:raise connection.Stop('CALENDAR_CAPABILITY_READBACK_FAILED')
        for key in worker.CAPABILITIES:
            if key not in ('sourceDigest','developmentGoogleCalendarOverlayVersion','developmentGoogleCalendarReadOnly') and after.get(key)!=before.get(key):raise connection.Stop('LEGACY_CAPABILITY_CHANGED')
        after_settings=api('GET',base+'/settings');after_bindings=connection.union_bindings(after_settings,api('GET',base+'/secrets'))
        if not connection.settings_preserved(current_settings,after_settings,old_bindings,after_bindings):raise connection.Stop('UNRELATED_WORKER_SETTINGS_CHANGED')
        request=urllib.request.Request(connection.check.ENDPOINT,data=b'{"action":"googleCalendarStatus"}',headers={'User-Agent':connection.check.USER_AGENT,'Origin':connection.check.ORIGIN,'Content-Type':'application/json','X-MyInvest-Dev-Client':'dashboard-v2-dev','Authorization':'Bearer '+web.token})
        with urllib.request.build_opener(worker.NoRedirect()).open(request,timeout=35) as response:status=json.loads(response.read(65536))
        if status.get('success') is not True or status.get('readOnly') is not True:raise connection.Stop('AUTHORITATIVE_CALENDAR_STATUS_FAILED')
        guard(activated=True);save('ISOLATED_RUNTIME_END_TO_END_VERIFIED')
        if logical(root/'bundle')!=original or json.loads((root/'fresh-plan.json').read_text())!=old:raise connection.Stop('CONCURRENT_LOCAL_PLAN_STOP')
        if backup.exists() or local_stage.exists():raise connection.Stop('LOCAL_COMMIT_BACKUP_EXISTS')
        shutil.copytree(folder/'target',local_stage)
        (root/'bundle').rename(backup);local_changed=True
        local_stage.rename(root/'bundle')
        connection.private_json(root/'fresh-plan.json',{**next_plan,'activeVersion':gas_version})
        save('REMOTE_AND_LOCAL_COMMIT_COMPLETE')
    def restore_worker():
        current=worker.active(api,base)['version']
        if current not in (ACTIVE,CANDIDATE) or worker.recent_versions(api,base)[0]['id']!=CANDIDATE:raise connection.Stop('CONCURRENT_WORKER_NO_ROLLBACK')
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
        gas.check_metadata(connection.public(),old)
        if local_changed:
            current_plan=json.loads((root/'fresh-plan.json').read_text())
            if current_plan not in (old,{**next_plan,'activeVersion':gas_version}):raise connection.Stop('CONCURRENT_LOCAL_PLAN_NO_ROLLBACK')
            if (root/'bundle').exists():
                if logical(root/'bundle')!=desired:raise connection.Stop('CONCURRENT_LOCAL_BUNDLE_NO_ROLLBACK')
                (root/'bundle').rename(folder/('resume-failed-local-'+run_id))
            backup.rename(root/'bundle');connection.private_json(root/'fresh-plan.json',old)
    try:
        login=web.call('login',**{'user':username,'pass':password})
        if re.fullmatch('[a-fA-F0-9]{64}',login.get('token','')):web.token=login['token'];logged_in=True
        if login.get('isAdmin') is not True or login.get('mustChangePassword') is True or not logged_in:raise connection.Stop('EXISTING_OWNER_LOGIN_REQUIRED')
        save('OWNER_AUTHENTICATED')
        result=connection.coordinated(stage,activate_gas,configure,activate_worker,verify,restore_worker,restore_gas)
        if result.get('status')=='PASS':
            result.update(phase='ISOLATED_GOOGLE_RUNTIME_VERIFIED',googleConnected=status.get('connected') is True,nextGate='GOOGLE_READ_ONLY_USER_CONSENT' if status.get('connected') is not True else 'VERIFY_BLS_SUBSCRIPTION_INCREMENTAL_RUNTIME')
    except Exception as error:
        result={'status':'FAIL','phase':journal['phase'],'code':safe_error(error),'recovery':'REVIEW_REQUIRED' if gas_attempted else 'NOT_NEEDED'}
    finally:
        logout='NOT_RUN'
        if logged_in:
            try:web.call('logout');logout='PASS'
            except Exception:logout='UNCONFIRMED'
        if result is None:result={'status':'FAIL','code':'RESUME_UNCONFIRMED'}
        result.update(temporarySessionLogout=logout)
        if logout=='UNCONFIRMED':result.update(status='PARTIAL',phase='TEMPORARY_SESSION_LOGOUT_UNCONFIRMED')
        journal['result']=result
        try:connection.private_json(recovery_file,journal)
        except Exception:result.update(status='PARTIAL',phase='RECOVERY_JOURNAL_WRITE_UNCONFIRMED')
    return {**result,'candidateWorkerVersion':CANDIDATE,'previousWorkerVersion':ACTIVE,'createdGasVersion':gas_version,'candidateSourceRevision':target_revision,'authScopesChanged':False,'deploymentAttempted':gas_attempted or worker_attempted,'keysReused':True,'newKeys':0,'newWorkerVersions':0,'configurationPropertyWrites':3 if properties_changed is True else 0 if properties_changed is False else 'NOT_ATTEMPTED_OR_UNCONFIRMED','identityKeysRetainedPrivately':True,'productionChanged':False,'nhCalls':0,'accountCalls':0,'orderCalls':0,'accountStoreWrites':False,'credentialsIncluded':False,'liveBlsIncrementalSync':'NOT_RUN','liveGoogleConsent':'NOT_RUN'}


def main():
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--environment',type=Path,required=True);parser.add_argument('--apply',action='store_true');args=parser.parse_args()
    try:
        if not __import__('sys').stdin.isatty():raise connection.Stop('HIDDEN_OWNER_TERMINAL_REQUIRED')
        account=getpass.getpass('Existing Cloudflare Account ID (hidden): ');token=getpass.getpass('Existing Cloudflare API token (hidden): ')
        username=getpass.getpass('Existing MY INVEST owner ID (hidden): ') if args.apply else None
        password=getpass.getpass('Existing MY INVEST owner password (hidden): ') if args.apply else None
        result=run(args.environment,account,token,username,password,apply=args.apply)
    except Exception as error:result={'status':'NOT_RUN','code':safe_error(error),'requestStage':connection.LAST_STAGE,'deploymentAttempted':False,'credentialsIncluded':False,'productionChanged':False,'nhCalls':0,'accountCalls':0,'orderCalls':0}
    print(json.dumps(result));return 0 if result.get('status')=='PASS' else 1

if __name__=='__main__':raise SystemExit(main())
