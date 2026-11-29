"""GitHub metadata fixture with no network or external workflow access."""
import base64
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

import dev_ci_gate as ci


REPO = {'id': ci.SOURCE_REPO_ID, 'full_name': ci.SOURCE_REPO}
WORKFLOW_ID = 888
BASE = 'd' * 40
MERGE = 'e' * 40
WORKFLOW = (Path(__file__).resolve().parents[1] / ci.WORKFLOW_PATH).read_bytes()


class Evidence:
    def __init__(self, head, branch):
        self.head = head
        self.branch = branch
        self.contents = {}
        self.details = {}
        self.job_attempts = {}
        self.totals = {}
        self.calls = []
        self.workflow = {'path': ci.WORKFLOW_PATH, 'name': ci.WORKFLOW_NAME,
                         'state': 'active', 'id': WORKFLOW_ID}
        self.prs = {'number': 42,
                    'head': {'sha': head, 'ref': branch, 'repo': dict(REPO)},
                    'base': {'sha': BASE, 'ref': 'main', 'repo': dict(REPO)}}
        self.pr = dict(self.prs, state='open', merge_commit_sha=MERGE)
        self.merge = {'sha': MERGE, 'parents': [{'sha': BASE}, {'sha': head}]}
        self.runs = {e: [self.run(e, n)] for e, n in (('push', 11), ('pull_request', 12))}

    def run(self, event, number, /, **changes):
        run = {'id': 1000 + number, 'workflow_id': WORKFLOW_ID, 'name': ci.WORKFLOW_NAME,
               'path': ci.WORKFLOW_PATH+'@refs/heads/'+self.branch, 'event': event,
               'head_sha': self.head, 'head_branch': self.branch, 'repository': dict(REPO),
               'head_repository': dict(REPO), 'run_number': number, 'run_attempt': 1,
               'status': 'completed', 'conclusion': 'success',
               'pull_requests': [self.prs] if event == 'pull_request' else []}
        run.update(changes)
        return run

    def api(self, path):
        self.calls.append(path)
        route = urlsplit(path)
        prefix = ci.PREFIX
        qs = parse_qs(route.query)
        if route.path in (prefix + '/actions/workflows/pr-tests.yml',
                          f'{prefix}/actions/workflows/{WORKFLOW_ID}'):
            return self.workflow
        if route.path == prefix + '/contents/' + ci.WORKFLOW_PATH:
            ref = qs['ref'][0]
            assert ref in (self.head, BASE, MERGE), path
            return {'path': ci.WORKFLOW_PATH, 'type': 'file', 'encoding': 'base64',
                    'content': base64.encodebytes(self.contents.get(ref, WORKFLOW)).decode()}
        if route.path == f'{prefix}/actions/workflows/{WORKFLOW_ID}/runs':
            event = qs['event'][0]
            assert qs == {'head_sha': [self.head], 'branch': [self.branch],
                          'event': [event], 'per_page': ['100']}, qs
            values = self.runs[event]
            return {'total_count': self.totals.get(event, len(values)), 'workflow_runs': values}
        if route.path == prefix+'/pulls/42':
            return self.pr
        if route.path == prefix+'/commits/'+MERGE:
            return self.merge
        if route.path.startswith(prefix+'/actions/runs/'):
            run_id, *suffix = route.path.removeprefix(prefix+'/actions/runs/').split('/')
            run_id = int(run_id)
            run = next(r for candidates in self.runs.values() for r in candidates if r['id'] == run_id)
            if not suffix:
                return self.details.get(run_id, run)
            assert suffix == ['attempts', str(run['run_attempt']), 'jobs'], suffix
            steps = [dict(name=n, status='completed', conclusion='success') for n in ci.STEPS]
            job = {'id': run_id+100, 'run_id': run_id, 'name': 'regression',
                   'head_sha': MERGE if run['event']=='pull_request' else self.head,
                   'status': 'completed', 'conclusion': 'success', 'steps': steps}
            jobs = self.job_attempts.get(run_id, [job])
            return {'total_count': len(jobs), 'jobs': jobs}
        raise AssertionError('Unexpected fixture API: '+path)
