"""End-to-end dev publication rehearsal against only temporary local Git repos."""
import base64
from datetime import datetime, timedelta
from hashlib import sha256
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
from urllib.parse import urlsplit

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'tools'))
import publish_dev_pages as pub
from dev_ci_fixture import Evidence, WORKFLOW_ID


REF = 'refs/heads/'+pub.BRANCH
TARGET = 'repos/'+pub.REPO
GIT_PUBLIC_URL = 'https://github.com/'+pub.REPO+'.git'


def git(cwd,*args):
    return subprocess.check_output(['git',*args],cwd=cwd,stderr=subprocess.PIPE,timeout=30)


def identity(repo):
    git(repo,'config','user.name','Local publisher fixture')
    git(repo,'config','user.email','local-fixture@example.invalid')


class DevPublishIntegrationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        network_guard=patch.dict(os.environ,{'GIT_ALLOW_PROTOCOL':'file'})
        network_guard.start()
        cls.addClassCleanup(network_guard.stop)
        sandbox=tempfile.TemporaryDirectory()
        cls.addClassCleanup(sandbox.cleanup)
        cls.root=Path(sandbox.name)
        cls.source=cls.root/'source'
        original=git(pub.ROOT,'rev-parse','HEAD').decode().strip()
        pub.source_snapshot(original,cls.source)
        git(cls.source,'init','--initial-branch='+pub.SOURCE_BRANCH)
        identity(cls.source)
        git(cls.source,'add','--all')
        git(cls.source,'commit','-m','Prior source fixture')
        cls.prior_source_sha=git(cls.source,'rev-parse','HEAD').decode().strip()
        cls.prior=cls.root/'prior-artifact'
        pub.build(cls.prior,root=cls.source)
        shell=cls.source/'js/app-shell.js'
        shell.write_bytes(shell.read_bytes()+b'\n/* local publication rehearsal */\n')
        git(cls.source,'add','js/app-shell.js')
        git(cls.source,'commit','-m','Approved source fixture')
        cls.source_sha=git(cls.source,'rev-parse','HEAD').decode().strip()

    def setUp(self):
        sandbox=tempfile.TemporaryDirectory(dir=self.root)
        self.addCleanup(sandbox.cleanup)
        self.path=Path(sandbox.name)
        self.remote=self.path/'dev-pages.git'
        git(self.path,'init','--bare',str(self.remote))
        self.seed=self.path/'seed'
        shutil.copytree(self.prior,self.seed)
        git(self.seed,'init','--initial-branch='+pub.BRANCH)
        identity(self.seed)
        git(self.seed,'add','--all')
        git(self.seed,'commit','-m','Previous development site')
        git(self.seed,'push',self.remote.as_uri(),'HEAD:'+REF)
        self.expected=self.head()
        self.api_calls=[]
        self.public_reads=[]
        self.pushes=[]

    def head(self):
        return git(self.remote,'rev-parse',REF).decode().strip()

    def rehearse(self, *, stale_asset=False, wrong_ci=False, ci_race=False, branch_race=False,
                 approved=None, unexpected_staged=False, missing_pages=False, retired_served=False, interrupted=False, post_error=False, report_preflight=False):
        runner=pub.git
        snapshot=pub.source_snapshot
        approved=approved or self.source_sha
        evidence=Evidence(approved,pub.SOURCE_BRANCH)
        if wrong_ci:
            evidence.runs['push'] = [evidence.run('push',10),
                                     evidence.run('push',11,conclusion='failure')]

        def routed_git(args,cwd):
            if args[:3]==['remote','add','origin']:
                self.assertEqual(args[3:], [GIT_PUBLIC_URL])
                return runner([*args[:3],self.remote.as_uri()],cwd)
            if args[0]=='commit':
                if unexpected_staged:
                    (cwd/'README.md').write_text('unmanaged staged fixture')
                    runner(['add','--','README.md'],cwd)
                if ci_race:
                    evidence.runs['push'].append(evidence.run('push', 15, status='in_progress',conclusion=None))
            if 'push' in args:
                self.pushes.append(args)
                self.assertEqual(args[-2],'origin')
                self.assertTrue(args[-1].endswith(':'+REF))
                if branch_race:
                    git(self.seed,'commit','--allow-empty','-m','Concurrent dev update')
                    git(self.seed,'push',self.remote.as_uri(),'HEAD:'+REF)
                if interrupted:
                    runner(args,cwd)
                    raise subprocess.TimeoutExpired(args,60)
            return runner(args,cwd)

        def api(path, method='GET', data=None, optional=False, **kwargs):
            self.assertEqual(method,'GET')
            self.assertIsNone(data)
            self.api_calls.append(path)
            if path.startswith('repos/kocoro97-corab/dashboard/'):
                return evidence.api(path)
            if path=='user':return {'login':'kocoro97-corab'}
            if path==TARGET:return {'full_name':pub.REPO,'private':False}
            if path==TARGET+'/contents/development-only.json?ref='+pub.BRANCH:
                contents=git(self.remote,'show',REF+':development-only.json')
                return {'content':base64.b64encode(contents).decode()}
            if path==TARGET+'/pages':
                if missing_pages:
                    return None
                return {'build_type':'legacy','source':{'branch':pub.BRANCH,'path':'/'},'https_enforced':True}
            if path==TARGET+'/pages/builds/latest':
                if post_error:
                    raise RuntimeError('synthetic unexpected failure after acceptance')
                return {'commit':self.head(),'status':'built'}
            if path==TARGET+'/git/ref/heads/'+pub.BRANCH:
                return {'ref':REF,'object':{'type':'commit','sha':self.head()}}
            self.fail('Unexpected API path: '+path)

        def read(url, cap):
            self.assertTrue(url.startswith(pub.PAGE))
            self.public_reads.append(url)
            name=urlsplit(url.removeprefix(pub.PAGE)).path or 'index.html'
            if cap is None:
                return b'still cached' if retired_served else True
            revision=self.expected if stale_asset and name=='js/app-shell.js' else REF
            return git(self.remote,'show',revision+':'+name)[:cap]

        with (patch.object(pub,'ROOT',self.source),
              patch.object(pub,'source_snapshot',side_effect=lambda sha,path:snapshot(sha,path,repo=self.source)),
              patch.object(pub.shutil,'which',return_value='synthetic-gh'),
              patch.object(pub,'git',side_effect=routed_git),
              patch.object(pub,'api',side_effect=api),
              patch.object(pub,'public_read',side_effect=read),
              patch.object(pub,'run_public_probe',side_effect=lambda expected,removed,timeout:
                           pub._probe_public_files(expected,removed)),
              patch.object(pub.time,'sleep')):
            if report_preflight:
                return pub.publication_report(approved,self.expected,pub.SOURCE_BRANCH,
                                              approved_ci_workflow_id=WORKFLOW_ID)
            return pub.publish(approved,self.expected,approved_ci_workflow_id=WORKFLOW_ID)

    def test_green_source_advances_temporary_branch_and_serves_exact_build(self):
        report=self.rehearse()
        self.assertEqual(report['status'],'PASS')
        self.assertEqual(report['publicationState'],'VERIFIED')
        self.assertEqual(report['developmentCommit'],self.head())
        self.assertEqual(report['publicFilesVerified'],len(set(self.public_reads)))
        self.assertGreater(report['publicFilesVerified'],100)
        self.assertIn(pub.PAGE+'data/us-instruments.json',self.public_reads)
        self.assertIn(pub.PAGE+'asset-manifest.json',self.public_reads)
        marker=json.loads(git(self.remote,'show',REF+':development-only.json'))
        self.assertEqual(marker['sourceCommit'],self.source_sha)
        manifest=json.loads(git(self.remote,'show',REF+':asset-manifest.json'))
        body=git(self.remote,'show',REF+':js/app-shell.js')
        self.assertEqual(sha256(body).hexdigest(),manifest['js/app-shell.js'])
        self.assertIn(b'/* local publication rehearsal */',body)
        self.assertEqual(len(self.pushes),1)

    def test_unmanaged_committed_change_is_denied_before_push(self):
        with self.assertRaisesRegex(pub.Stop,'DEV_STAGED_UNMANAGED_CHANGE'):
            self.rehearse(unexpected_staged=True)
        self.assertEqual(self.head(),self.expected)
        self.assertEqual(self.pushes+self.public_reads,[])

    def test_pages_settings_must_be_pinned_without_configuring(self):
        with self.assertRaisesRegex(pub.Stop,'DEV_PAGES_SETTINGS_CONFLICT'):
            self.rehearse(missing_pages=True)
        self.assertEqual(self.head(),self.expected)
        self.assertEqual(self.pushes+self.public_reads,[])

    def test_deliberate_pinned_recovery_keeps_independent_public_refreshes(self):
        calendar='data/economic-events.json'
        refs=('data/us-instruments.json','data/us-theme-instruments.json')
        caldoc=json.loads((self.source/calendar).read_bytes())
        latest=datetime.fromisoformat(caldoc['retrievedAt'].replace('Z','+00:00'))+timedelta(seconds=1)
        when=latest.isoformat().replace('+00:00','Z')
        caldoc['retrievedAt']=when
        caldoc['events']=[dict(row,observedAt=when) for row in caldoc['events']]
        updates={calendar:caldoc,'calendar-data-status.json':[
            {'file':'economic-events.json','status':'FAILED','retrievedAt':when}]}
        updates.update({name:dict(json.loads((self.source/name).read_bytes()),retrievedAt=when)
                        for name in refs})
        old_manifest=json.loads((self.seed/'asset-manifest.json').read_bytes())
        for name,document in updates.items():
            payload=(json.dumps(document,ensure_ascii=False)+'\n').encode()
            (self.seed/name).write_bytes(payload)
            old_manifest[name]=sha256(payload).hexdigest()
        (self.seed/'asset-manifest.json').write_text(json.dumps(old_manifest,sort_keys=True))
        (self.seed/'README.md').write_text('unmanaged existing file must not change')
        git(self.seed,'add','--all')
        git(self.seed,'commit','-m','Independent public data writers')
        git(self.seed,'push',self.remote.as_uri(),'HEAD:'+REF)
        self.expected=self.head()
        clock=self.path/'clock.cjs'
        clock.write_text(f'Date.now = () => {int(latest.timestamp()*1000)+1000};\n')
        with patch.dict(os.environ,{'NODE_OPTIONS':f'--require="{clock}"'}):
            self.assertEqual(self.rehearse()['status'],'PASS')
            self.expected=self.head()
            try:
                git(self.source,'reset','--hard',self.prior_source_sha)
                self.assertEqual(self.rehearse(approved=self.prior_source_sha)['status'],'PASS')
            finally:
                git(self.source,'reset','--hard',self.source_sha)
        self.assertEqual(len(self.pushes),2)
        for name in (calendar,*refs):
            self.assertEqual(git(self.remote,'show',REF+':'+name),(self.seed/name).read_bytes())
        self.assertEqual(git(self.remote,'show',REF+':README.md'),(self.seed/'README.md').read_bytes())
        status=json.loads(git(self.remote,'show',REF+':calendar-data-status.json'))
        row=next(r for r in status if r['file']=='economic-events.json')
        self.assertEqual((row['status'],row['retrievedAt']),('FAILED',when))
        marker=json.loads(git(self.remote,'show',REF+':development-only.json'))
        self.assertEqual(marker['sourceCommit'],self.prior_source_sha)

    def test_rerun_during_build_stops_before_push(self):
        report=self.rehearse(ci_race=True,report_preflight=True)
        self.assertEqual((report['status'],report['publicationState'],report['code']),
                         ('NOT_RUN','NO_ACTION','DEV_CI_NOT_GREEN'))
        self.assertEqual(self.head(),self.expected)
        self.assertEqual(self.pushes+self.public_reads,[])

    def test_wrong_ci_stops_before_any_publish_or_public_read(self):
        with self.assertRaisesRegex(pub.Stop,'DEV_CI_NOT_GREEN'):
            self.rehearse(wrong_ci=True)
        self.assertEqual(self.head(),self.expected)
        self.assertEqual(self.pushes+self.public_reads,[])

    def test_concurrent_publication_is_preserved(self):
        report=self.rehearse(branch_race=True)
        self.assertEqual(report['code'],'DEV_PAGES_HEAD_CHANGED')
        self.assertEqual(report['publicationState'],'PARTIAL_OR_UNKNOWN')
        self.assertNotEqual(self.head(),self.expected)
        self.assertEqual(git(self.remote,'log','-1','--format=%s',REF).strip(),b'Concurrent dev update')
        self.assertEqual(len(self.pushes),1)
        self.assertFalse(self.public_reads)

    def test_stale_asset_reports_unverified_without_second_push(self):
        report=self.rehearse(stale_asset=True)
        self.assertEqual(report['status'],'NOT_VERIFIED')
        self.assertEqual(report['code'],'DEV_PUBLIC_FILES_NOT_CURRENT')
        self.assertEqual(len(self.pushes),1)
        self.assertGreaterEqual(len(self.public_reads),12)
        self.assertEqual(len(self.public_reads)%12,0)


    def test_accepted_push_with_lost_receipt_is_unknown_without_republishing(self):
        report=self.rehearse(interrupted=True)
        self.assertEqual(report['publicationState'],'PARTIAL_OR_UNKNOWN')
        self.assertEqual(report['status'],'NOT_VERIFIED')
        self.assertEqual(self.head(),report['developmentCommit'])
        self.assertEqual(len(self.pushes),1)
        self.assertEqual(self.public_reads,[])

    def test_unexpected_after_push_is_not_reported_as_no_action(self):
        report=self.rehearse(post_error=True)
        self.assertEqual(report['publicationState'],'PARTIAL_OR_UNKNOWN')
        self.assertEqual(report['code'],'DEV_POST_PUSH_VERIFICATION_ERROR')
        self.assertEqual(len(self.pushes),1)
        self.assertEqual(report['developmentCommit'],self.head())

    def prior_with_retired_asset(self):
        retired='js/retired.js'
        alias=retired+'?v=1&dev=deadbeef'
        (self.seed/retired).write_bytes(b'formerly published')
        index=self.seed/'index.html'
        index.write_bytes(index.read_bytes()+('<script src="'+alias+'"></script>').encode())
        manifest_file=self.seed/'asset-manifest.json'
        manifest=json.loads(manifest_file.read_bytes())
        for name in (retired,'index.html'):
            manifest[name]=sha256((self.seed/name).read_bytes()).hexdigest()
        manifest_file.write_text(json.dumps(manifest))
        git(self.seed,'add','--all')
        git(self.seed,'commit','-m','Prior obsolete published asset')
        git(self.seed,'push',self.remote.as_uri(),'HEAD:'+REF)
        self.expected=self.head()
        return retired,alias

    def test_removed_asset_unavailable_at_original_and_versioned_url(self):
        retired,alias=self.prior_with_retired_asset()
        report=self.rehearse()
        self.assertEqual(report['publicationState'],'VERIFIED')
        self.assertEqual(report['removedUrlsVerified'],2)
        self.assertIn(pub.PAGE+retired,self.public_reads)
        self.assertIn(pub.PAGE+alias,self.public_reads)
        self.assertEqual(len(self.pushes),1)

    def test_removed_asset_still_public_holds_without_republishing(self):
        retired,_=self.prior_with_retired_asset()
        report=self.rehearse(retired_served=True)
        self.assertEqual(report['publicationState'],'PARTIAL_OR_UNKNOWN')
        self.assertIn(pub.PAGE+retired,self.public_reads)
        self.assertEqual(len(self.pushes),1)
        self.assertEqual(git(self.remote,'ls-tree',REF,'--',retired),b'')


    def test_known_pre_dispatch_hold_reports_explicit_no_action(self):
        report=self.rehearse(missing_pages=True,report_preflight=True)
        self.assertEqual(report['status'],'NOT_RUN')
        self.assertEqual(report['publicationState'],'NO_ACTION')
        self.assertEqual(report['code'],'DEV_PAGES_SETTINGS_CONFLICT')
        self.assertEqual(self.head(),self.expected)
        self.assertEqual(self.pushes+self.public_reads,[])
