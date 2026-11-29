"""Local bare Git checks for the development publication compare-and-swap."""
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'tools'))
import publish_dev_pages as pub


REF = 'refs/heads/' + pub.BRANCH


class DevelopmentPublishLeaseTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        area = Path(temp.name)
        self.remote = area/'remote.git'
        self.checkout = area/'checkout'
        self.checkout.mkdir()
        self.git(self.remote.parent,'init','--bare',str(self.remote))
        self.git(self.checkout,'init','--initial-branch='+pub.BRANCH)
        self.git(self.checkout,'config','user.name','Synthetic Dev')
        self.git(self.checkout,'config','user.email','synthetic@example.invalid')
        self.git(self.checkout,'remote','add','origin',str(self.remote))
        self.first = self.commit('Prior')
        self.expected = self.commit('Expected')
        self.git(self.checkout,'push','origin',self.expected+':'+REF)
        self.candidate = self.commit('Candidate')

    def git(self, cwd, *args):
        return subprocess.check_output(['git',*args],cwd=cwd,text=True,
                                       stderr=subprocess.PIPE,timeout=10).strip()

    def commit(self, title):
        self.git(self.checkout,'commit','--allow-empty','-m',title)
        return self.git(self.checkout,'rev-parse','HEAD')

    def head(self):
        return self.git(self.remote,'show-ref','--hash',REF)

    def test_one_new_commit_advances_exact_head_without_other_refs(self):
        self.git(self.checkout,'config','push.followTags','true')
        self.git(self.checkout,'tag','-a','synthetic-local','-m','Do not publish',self.candidate)
        pub.advance_dev_head(self.checkout,self.expected,self.candidate)
        self.assertEqual(self.head(),self.candidate)
        self.assertEqual(self.git(self.remote,'for-each-ref','--format=%(refname)'),REF)

    def test_no_change_still_requires_exact_approved_dev_head(self):
        pub.advance_dev_head(self.checkout,self.expected,self.expected)
        self.git(self.remote,'update-ref',REF,self.first)
        with self.assertRaisesRegex(pub.Stop,'DEV_PAGES_HEAD_CHANGED'):
            pub.advance_dev_head(self.checkout,self.expected,self.expected)
        self.assertEqual(self.head(),self.first)

    def test_only_direct_child_can_advance_never_rollback_or_skip(self):
        descendant = self.commit('Second candidate')
        for candidate in (self.first,descendant):
            with self.subTest(candidate=candidate):
                with self.assertRaisesRegex(pub.Stop,'DEV_PAGES_NOT_DIRECT_ADVANCE'):
                    pub.advance_dev_head(self.checkout,self.expected,candidate)
        self.assertEqual(self.head(),self.expected)

    def test_branch_changes_between_read_and_push_are_not_overwritten(self):
        runner = pub.git
        for mutation in ('reset','delete','advanced','same_candidate'):
            with self.subTest(mutation=mutation):
                self.git(self.checkout,'push','--force','origin',self.expected+':'+REF)
                other = self.commit('Concurrent editor') if mutation=='advanced' else None
                calls = []
                def raced(args,cwd):
                    if 'push' in args:
                        calls.append(args)
                        if mutation=='reset':
                            self.git(self.remote,'update-ref',REF,self.first)
                        elif mutation=='delete':
                            self.git(self.remote,'update-ref','-d',REF)
                        else:
                            new = other if mutation=='advanced' else self.candidate
                            self.git(self.checkout,'push','origin',new+':'+REF)
                    return runner(args,cwd)
                with patch.object(pub,'git',side_effect=raced):
                    with self.assertRaisesRegex(pub.Stop,'DEV_PAGES_HEAD_CHANGED'):
                        pub.advance_dev_head(self.checkout,self.expected,self.candidate)
                self.assertEqual(len(calls),1)
                refs=self.git(self.remote,'for-each-ref','--format=%(objectname)')
                self.assertEqual(refs,{'reset':self.first,'delete':'','advanced':other,
                                       'same_candidate':self.candidate}[mutation])
