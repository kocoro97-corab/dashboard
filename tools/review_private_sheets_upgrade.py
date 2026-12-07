"""Review/resume only the existing owner-recorded private Sheets candidate.
Default mode has no uploads. Explicit request-fix mode inherits all bindings and uploads only the reviewed field-mask correction. No new keys, GAS, Google configuration or archive writes.
"""
import argparse,copy,getpass,json,re,subprocess,time
from pathlib import Path
import upgrade_private_sheets_reader as upgrade
import worker_code_only as worker
from nh_v2_fresh import private_path
ROOT=Path(__file__).resolve().parents[1]
ORIGINAL_SOURCE='d6546d5b0c16ea38880c62937feca2c90c5df15a'

class Stop(upgrade.Stop):pass

def progress(stage):print('[news-review] '+stage,flush=True)

def load_checkpoint(environment):
    root=private_path(environment,False);path=root/('sheets-reader-'+ORIGINAL_SOURCE[:12]+'.json')
    if path.is_symlink() or not path.is_file() or path.stat().st_size>2097152:raise Stop('OWNED_SHEETS_CHECKPOINT_REQUIRED')
    doc=json.loads(path.read_text());before=doc.get('before');candidate=doc.get('candidate');result=doc.get('result',{})
    if doc.get('phase')!='CANDIDATE_UPLOADED' or not isinstance(before,dict) or not worker.UUID.fullmatch(before.get('version','')) or not worker.UUID.fullmatch(candidate or '') or candidate==before['version'] or not isinstance(doc.get('settings'),dict):raise Stop('OWNED_SHEETS_CHECKPOINT_INVALID')
    if result.get('sourceSha')!=ORIGINAL_SOURCE or result.get('sheetsApiEnabled') is not True:raise Stop('RECORDED_SHEETS_API_AND_SOURCE_REQUIRED')
    return root,path,doc

def restricted_api(account,token,*,inspect_only,allow_request_fix=False):
    call,base=upgrade.scoped_api(account,token)
    def api(method,path,body=None,mime='application/json'):
        if method!='GET' and not (not inspect_only and method=='POST' and (path==base+'/deployments' or allow_request_fix and path==base+'/versions?bindings_inherit=strict')):raise Stop('REVIEW_UPLOAD_OR_SETTINGS_WRITE_DENIED')
        return call(method,path,body,mime)
    return api,base

def settings_match(doc,settings):
    return worker.settings_equivalent(doc['settings'],settings) if doc.get('strictSettings') is True else upgrade.unchanged(doc['settings'],settings)

def observe(api,base,doc):
    active=worker.active(api,base);history=worker.recent_versions(api,base);settings=api('GET',base+'/settings')
    known=upgrade.parse_modules(api('GET',base+'/content/v2'))==upgrade.modules()
    old,candidate=doc['before']['version'],doc['candidate']
    core=settings_match(doc,settings)
    # /content/v2 is the latest upload, not necessarily the running version.
    chain=[candidate,*([doc['intermediateCandidate']] if doc.get('intermediateCandidate') else []),old]
    lineage=len(history)>=len(chain) and [r['id'] for r in history[:len(chain)]]==chain
    stable=worker.active(api,base)==active
    report={'phase':'OWNED_SHEETS_REVIEW','activeVersion':active['version'],'previousVersion':old,'candidateVersion':candidate,'activeRelation':'CANDIDATE' if active['version']==candidate else 'PREVIOUS' if active['version']==old else 'OTHER','latestIsCandidate':history[0]['id']==candidate,'ownedCandidateImmediatelyFollowsPrevious':lineage,'latestModuleBytesMatch':known,'activeStableDuringRead':stable,'onlyReviewedBindingOverrides':core,'settingsDifference':worker.settings_difference(doc['settings'],settings),'loggingOff':upgrade.package.logging_clear(settings)}
    report['readyForOwnedResume']=bool(stable and lineage and known and core and active['version'] in (old,candidate))
    return report,active,settings

def wait_runtime(reader,enabled,*,pause=time.sleep):
    for attempt in range(6):
        meta=reader.request('appVersion')
        if meta.get('success') is True and meta.get('freshTestEnvironment') is True and meta.get('testEnvironment')=='nh-staging' and (meta.get('developmentPrivateSheetsBriefings') is True)==enabled:return meta
        if attempt<5:pause(2)
    raise Stop('PRIVATE_SHEETS_CAPABILITY_UNCONFIRMED')

def guard_owned(api,base,doc,expected_active):
    current=worker.active(api,base)
    if (current!=expected_active if isinstance(expected_active,dict) else current['version']!=expected_active) or worker.recent_versions(api,base)[0]['id']!=doc['candidate'] or not settings_match(doc,api('GET',base+'/settings')):raise Stop('CONCURRENT_PRIVATE_CHANGE_STOP')

def complete_owned(api,base,doc,reader,verify,*,recover_verify=None,recovery_label='PASS_PREVIOUS_RUNTIME_AND_TXT_RESTORED'):
    """No new version: use only this verified private checkpoint's candidate."""
    previous,candidate=doc['before']['version'],doc['candidate']
    first,active,settings=observe(api,base,doc)
    if not first['readyForOwnedResume']:return {'status':'PARTIAL','workerDeployment':'REVIEW_REQUIRED','review':first,'deploymentAttempted':False}
    activate=lambda version:api('POST',base+'/deployments',{'strategy':'percentage','versions':[{'version_id':version,'percentage':100}]})
    attempted=False;owned=active
    try:
        guard_owned(api,base,doc,active)
        if active['version']==previous:
            progress('ACTIVATE_EXISTING_OWNED_CANDIDATE');attempted=True;activate(candidate)
        owned=worker.active(api,base);guard_owned(api,base,doc,owned)
        if owned['version']!=candidate:raise Stop('CONCURRENT_PRIVATE_CHANGE_STOP')
        wait_runtime(reader,True)
        checked=verify()
        guard_owned(api,base,doc,owned)
        return {'status':'PASS','workerDeployment':'PASS','phase':'EXISTING_SHEETS_CANDIDATE_VERIFIED','version':candidate,'previousVersion':previous,'deploymentAttempted':attempted,'newVersions':0,'recovery':'NOT_NEEDED',**checked}
    except Exception as error:
        recovery='REVIEW_REQUIRED';recovery_error=None
        try:
            current=worker.active(api,base)
            if current!=owned or current['version'] not in (previous,candidate):raise Stop('CONCURRENT_PRIVATE_NO_ROLLBACK')
            guard_owned(api,base,doc,current)
            if current['version']==candidate:progress('RESTORE_PREVIOUS_OWNED_VERSION');attempted=True;activate(previous)
            restored=worker.active(api,base);guard_owned(api,base,doc,restored)
            if restored['version']!=previous:raise Stop('PRIVATE_RECOVERY_UNCONFIRMED')
            # Settings can still describe the latest uploaded candidate. The
            # immutable active version plus runtime and original receipt prove
            # rollback. Legacy records permit two reviewed overrides; code-only
            # repairs set strictSettings and require the full configuration to match.
            old_enabled=next((b.get('text')=='true' for b in doc['settings']['bindings'] if b.get('name')=='MYINVEST_NEWS_SHEETS_ENABLED'),False)
            wait_runtime(reader,old_enabled);(recover_verify or reader.original)();guard_owned(api,base,doc,restored)
            recovery=recovery_label
        except Exception as second:recovery_error=upgrade.safe_failure(second)
        return {'status':'FAIL' if recovery_error is None else 'PARTIAL','workerDeployment':'ROLLED_BACK' if recovery_error is None else 'REVIEW_REQUIRED','failure':upgrade.safe_failure(error),'recovery':recovery,'recoveryFailure':recovery_error,'deploymentAttempted':attempted,'newVersions':0}

def attest_owner(reader,relation):
    if relation=='PREVIOUS':reader.original();return
    # A configured reader's provider failure occurs only AFTER the Worker owner
    # gate. Authorization failures must never cause a deployment or rollback.
    data=reader.request('privateMorningBriefing',mode='list',require=False)
    if data.get('success') is True and data.get('private') is True:return
    if data.get('success') is False and data.get('code') in {'PRIVATE_BRIEFING_ARCHIVE_UNAVAILABLE','PRIVATE_BRIEFING_READ_FAILED','PRIVATE_BRIEFING_DUPLICATE_DATE','PRIVATE_BRIEFING_ARCHIVE_LIMIT','PRIVATE_BRIEFING_TOO_LARGE','PRIVATE_BRIEFING_NOT_FOUND'}:return
    raise Stop('EXISTING_OWNER_LOGIN_REQUIRED')

def broken_request_modules():
    expected=upgrade.modules();key='sheets-archive-reader.mjs';fixed=b"rowData(values(userEnteredValue))))';";broken=b"rowData(values(userEnteredValue)))';"
    if expected[key].count(fixed)!=1:raise Stop('REVIEWED_FIELD_MASK_FIX_REQUIRED')
    return {**expected,key:expected[key].replace(fixed,broken,1)}

def request_fix_proof(api,base,doc):
    active=worker.active(api,base);history=worker.recent_versions(api,base);settings=api('GET',base+'/settings')
    if active['version']!=doc['before']['version'] or len(history)<2 or [r['id'] for r in history[:2]]!=[doc['candidate'],doc['before']['version']]:raise Stop('REQUEST_FIX_VERSION_LINEAGE_REVIEW_REQUIRED')
    if not upgrade.unchanged(doc['settings'],settings) or upgrade.parse_modules(api('GET',base+'/content/v2'))!=broken_request_modules():raise Stop('REQUEST_FIX_CODE_OR_SETTINGS_REVIEW_REQUIRED')
    if worker.active(api,base)!=active:raise Stop('CONCURRENT_PRIVATE_CHANGE_STOP')
    return active,settings

def stage_request_fix(api,base,doc,path,source):
    if path.exists():
        if path.is_symlink() or path.stat().st_size>2097152:raise Stop('REQUEST_FIX_CHECKPOINT_INVALID')
        fixed=json.loads(path.read_text())
        if fixed.get('phase')!='CANDIDATE_UPLOADED' or fixed.get('fixSource')!=source or fixed.get('before')!=doc['before'] or fixed.get('settings')!=doc['settings'] or fixed.get('intermediateCandidate')!=doc['candidate'] or not worker.UUID.fullmatch(fixed.get('candidate','')):raise Stop('REQUEST_FIX_CHECKPOINT_REVIEW_REQUIRED')
        return fixed,0
    active,settings=request_fix_proof(api,base,doc)
    rows=upgrade.bindings(settings,api('GET',base+'/secrets'));desired=upgrade.modules();upgrade.package.validate_package(desired)
    metadata={'main_module':'worker.mjs','compatibility_date':settings['compatibility_date'],'compatibility_flags':settings.get('compatibility_flags',[]),'bindings':[{'name':name,'type':'inherit','version_id':'latest'} for name in sorted(rows)]}
    for name in ('observability','logpush','usage_model','limits','placement','tail_consumers','cache_options'):
        if name in settings:metadata[name]=copy.deepcopy(settings[name])
    # Inherit ONLY from the exact owner-recorded malformed candidate. No new
    # secret/flag/ID values or migrations are supplied in this upload.
    current,_=request_fix_proof(api,base,doc)
    if current!=active:raise Stop('CONCURRENT_PRIVATE_CHANGE_STOP')
    fixed={**copy.deepcopy(doc),'phase':'UPLOAD_ATTEMPTED','fixSource':source,'intermediateCandidate':doc['candidate']};fixed.pop('candidate',None)
    upgrade.save_private(path,fixed);progress('UPLOAD_FIELD_MASK_CODE_FIX_INHERITING_EXISTING_BINDINGS')
    body,mime=upgrade.package.upload_body(metadata,desired);candidate=api('POST',base+'/versions?bindings_inherit=strict',body,mime).get('id')
    if not isinstance(candidate,str) or not worker.UUID.fullmatch(candidate):raise Stop('REQUEST_FIX_UPLOAD_UNCONFIRMED')
    fixed.update(phase='CANDIDATE_UPLOADED',candidate=candidate);upgrade.save_private(path,fixed)
    review,_,_=observe(api,base,fixed)
    if not review['readyForOwnedResume']:raise Stop('REQUEST_FIX_READBACK_UNCONFIRMED')
    return fixed,1

def run(environment,account,token,user=None,password=None,*,inspect_only=False,replace_request_candidate=False):
    root,path,doc=load_checkpoint(environment);audit_doc=copy.deepcopy(doc);source=subprocess.check_output(['git','rev-parse','HEAD'],cwd=ROOT,text=True).strip();fix_path=root/('sheets-request-fix-'+source[:12]+'.json');uploaded=0
    raw_api,base=restricted_api(account,token,inspect_only=inspect_only,allow_request_fix=replace_request_candidate);upload_attempts=0
    def api(method,request_path,body=None,mime='application/json'):
        nonlocal upload_attempts
        if method=='POST' and request_path==base+'/versions?bindings_inherit=strict':upload_attempts+=1
        return raw_api(method,request_path,body,mime)
    progress('READ_ACTIVE_VERSION_AND_OWNED_CANDIDATE')
    report,active,settings=observe(api,base,doc)
    repair_ready=False
    if replace_request_candidate and not inspect_only:
        if fix_path.exists():doc,uploaded=stage_request_fix(api,base,doc,fix_path,source);report,active,settings=observe(api,base,doc)
        else:request_fix_proof(api,base,doc);repair_ready=True
    if inspect_only or not report['readyForOwnedResume'] and not repair_ready:return {'status':'PASS' if report['readyForOwnedResume'] else 'PARTIAL','scope':'READ_ONLY_METADATA_REVIEW','review':report,'deploymentAttempted':False}
    reader=upgrade.Reader();reader.denied();result=None
    try:
        progress('VERIFY_EXISTING_OWNER_AND_AUTHORITY')
        login=reader.request('login',user=user,**{'pass':password});value=login.get('token')
        if isinstance(value,str) and re.fullmatch('[a-fA-F0-9]{64}',value):reader.token=value
        if not reader.token or login.get('isAdmin') is not True or login.get('mustChangePassword') is True:raise Stop('EXISTING_OWNER_LOGIN_REQUIRED')
        baseline=reader.request('appVersion')
        progress('VERIFY_OWNER_ARCHIVE_AUTHORITY');attest_owner(reader,report['activeRelation'])
        def verify():
            progress('VERIFY_SHEETS_LIST_SELECTED_HASH_AND_TXT')
            current=reader.request('appVersion')
            for key in ('revision','sourceDigest','scriptHash','sheetHash','developmentPrivateBriefingAuthority','developmentPublicMarket','developmentAccountReads','developmentExternalStore'):
                if current.get(key)!=baseline.get(key):raise Stop('PRIVATE_LEGACY_CAPABILITY_CHANGED')
            start=time.monotonic();listing=reader.request('privateMorningBriefing',mode='list');selected=reader.request('privateMorningBriefing',mode='latest');r=selected.get('report') or {};text=r.get('content')
            if listing.get('private') is not True or listing.get('cacheable') is not False or listing.get('schemaVersion')!=1 or not isinstance(listing.get('dates'),list):raise Stop('PRIVATE_LIST_CONTRACT_UNCONFIRMED')
            if not isinstance(text,str) or upgrade.sha(text.encode())!=r.get('contentSha256') or r.get('date') not in listing['dates']:raise Stop('PRIVATE_SELECTED_HASH_UNCONFIRMED')
            reader.original()
            return {'sheetsApiRead':'PASS','serviceAccountRead':'PASS','txtOriginalHash':'PASS','selectedReport':{'date':r['date'],'bytes':len(text.encode()),'sha256':r['contentSha256'],'storage':selected.get('archiveStorage')},'storedSheetsOriginalHash':'PASS' if selected.get('archiveStorage')=='google-sheets' else 'NOT_RUN_NO_SELECTED_VERIFIED_SHEETS_REPORT','readSeconds':round(time.monotonic()-start,3),'scheduledAutomaticSave':'NOT_RUN','generalMemberLiveTest':'NOT_RUN'}
        if replace_request_candidate and not fix_path.exists():doc,uploaded=stage_request_fix(api,base,doc,fix_path,source)
        result=complete_owned(api,base,doc,reader,verify)
    except Exception as error:
        result={'status':'PARTIAL','workerDeployment':'REVIEW_REQUIRED','failure':upgrade.safe_failure(error)}
    finally:
        if reader.token:
            progress('LOGOUT_TEMPORARY_OWNER_SESSION')
            try:reader.request('logout');reader.denied();logout='PASS'
            except Exception:logout='UNCONFIRMED'
        else:logout='NOT_RUN'
    if result is None:raise Stop('OWNED_REVIEW_UNCONFIRMED')
    result['temporarySessionLogout']=logout
    if logout=='UNCONFIRMED':result['status']='PARTIAL'
    # Retain the original failed result unchanged.
    saved=json.loads(path.read_text())
    if saved!=audit_doc:raise Stop('CONCURRENT_PRIVATE_CHECKPOINT_STOP')
    result.update(uploads=upload_attempts,newVersions=upload_attempts)
    if upload_attempts and fix_path.exists() and json.loads(fix_path.read_text()).get('phase')=='UPLOAD_ATTEMPTED':result['newVersions']=None
    saved.setdefault('ownedReviewHistory',[]).append(result);upgrade.save_private(path,saved)
    return result

def main():
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--environment',type=Path,required=True);parser.add_argument('--inspect-only',action='store_true');parser.add_argument('--replace-request-candidate',action='store_true');args=parser.parse_args()
    try:
        if args.inspect_only and args.replace_request_candidate:raise Stop('REVIEW_MODE_CONFLICT')
        if not __import__('sys').stdin.isatty():raise Stop('HIDDEN_OWNER_TERMINAL_REQUIRED')
        if subprocess.check_output(['git','status','--porcelain'],cwd=ROOT,text=True).strip():raise Stop('CLEAN_REVIEWED_SOURCE_REQUIRED')
        if not args.inspect_only:upgrade.wait_ci(subprocess.check_output(['git','rev-parse','HEAD'],cwd=ROOT,text=True).strip())
        account=getpass.getpass('Existing Cloudflare Account ID (hidden): ');token=getpass.getpass('Existing Cloudflare API token (hidden): ')
        user=None if args.inspect_only else getpass.getpass('Existing MY INVEST owner ID (hidden): ')
        password=None if args.inspect_only else getpass.getpass('Existing MY INVEST owner password (hidden): ')
        result=run(args.environment,account,token,user,password,inspect_only=args.inspect_only,replace_request_candidate=args.replace_request_candidate)
    except Exception as error:result={'status':'PARTIAL','code':str(error) if isinstance(error,Stop) else 'OWNED_REVIEW_UNCONFIRMED','failure':upgrade.safe_failure(error)}
    result.update(newVersions=result.get('newVersions',0),uploads=result.get('uploads',0),bindingWrites=0,secretWrites=0,newKeys=0,gasWrites=0,primaryWorkerWrites=0,originalWrites=0,aclWrites=0,reservationChanges=0,nhCalls=0,accountCalls=0,orderCalls=0,credentialsIncluded=False)
    print(json.dumps(result));return 0 if result.get('status')=='PASS' else 1
if __name__=='__main__':raise SystemExit(main())
