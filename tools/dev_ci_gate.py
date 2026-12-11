"""Read-only, fail-closed evidence gate for the isolated Pages publisher."""
import base64
import binascii
from hashlib import sha256
import re
from urllib.parse import urlencode

SOURCE_REPO = 'kocoro97-corab/dashboard'
SOURCE_REPO_ID = 1440680569
WORKFLOW_PATH = '.github/workflows/pr-tests.yml'
WORKFLOW_NAME = 'PR regression tests'
# Frozen byte review, not a digest computed from an untrusted candidate.
# The integration workflow adds mandatory TOP20/trade/briefing tests only.
# The predecessor is permitted ONLY as a PR base during migration.
PREVIOUS_WORKFLOW_SHA256 = '3882c523c1e6da1dec5e2bf4cedb3a93a40aa8952fbf1e72d3a88833b0af334b'
WORKFLOW_SHA256 = '9123f669d78f9610bc9c41c6d1bd3aa1533b8befc66e598c18afec3bdbbf4740'
EVENTS = ('push', 'pull_request')
PREFIX = 'repos/' + SOURCE_REPO
STEPS = (
    'Verify exact candidate checkout',
    'Node regressions and GAS syntax',
    'Python storage/deployment/master regressions',
    'Install browser test dependency',
    'Synthetic browser regression (no Google or NH secrets)',
)


class CIRejected(ValueError):
    pass


def require(condition):
    if not condition:
        raise CIRejected('DEV_CI_NOT_GREEN')


def sha40(value):
    return isinstance(value, str) and re.fullmatch(r'[0-9a-f]{40}', value) is not None


def positive(value):
    return type(value) is int and value > 0


def review_workflow_bytes(api, sha, *, predecessor_base=False):
    doc = api(PREFIX + '/contents/' + WORKFLOW_PATH + '?' + urlencode({'ref': sha}))
    require(isinstance(doc, dict) and doc.get('path') == WORKFLOW_PATH
            and doc.get('type') == 'file' and doc.get('encoding') == 'base64'
            and isinstance(doc.get('content'), str) and len(doc['content']) < 16384)
    try:
        payload = base64.b64decode(doc['content'].replace('\n', ''), validate=True)
    except (binascii.Error, ValueError) as error:
        raise CIRejected('DEV_CI_NOT_GREEN') from error
    digest = sha256(payload).hexdigest()
    require(digest == WORKFLOW_SHA256 or
            (predecessor_base and digest == PREVIOUS_WORKFLOW_SHA256))


def entries(doc, key, *, limit=100):
    require(isinstance(doc, dict) and isinstance(doc.get(key), list)
            and type(doc.get('total_count')) is int
            and 0 < doc['total_count'] == len(doc[key]) <= limit
            and all(isinstance(entry, dict) for entry in doc[key]))
    return doc[key]


def repository(value):
    return (isinstance(value, dict) and value.get('full_name') == SOURCE_REPO
            and type(value.get('id')) is int and value['id'] == SOURCE_REPO_ID)


def run_identity(run, event, source_sha, source_branch, workflow_id):
    require(isinstance(run, dict) and run.get('workflow_id') == workflow_id
            and type(run.get('workflow_id')) is int and run.get('name') == WORKFLOW_NAME
            and run.get('event') == event and run.get('head_sha') == source_sha
            and run.get('head_branch') == source_branch
            and repository(run.get('repository')) and repository(run.get('head_repository'))
            and run['repository']['id'] == run['head_repository']['id']
            and positive(run.get('id')) and positive(run.get('run_number'))
            and positive(run.get('run_attempt')))
    path = run.get('path')
    require(isinstance(path, str) and path.split('@', 1)[0] == WORKFLOW_PATH
            and '@' not in path.partition('@')[2] and not path.endswith('@'))
    # Reject missing fields rather than interpreting absent status as non-current.
    require(isinstance(run.get('status'), str) and 'conclusion' in run)
    return tuple(run[k] for k in ('id', 'run_number', 'run_attempt', 'status', 'conclusion'))


def latest(api, event, source_sha, source_branch, workflow_id):
    query = urlencode({'head_sha': source_sha, 'branch': source_branch,
                       'event': event, 'per_page': 100})
    doc = api(f'{PREFIX}/actions/workflows/{workflow_id}/runs?{query}')
    runs = entries(doc, 'workflow_runs')
    signatures = [run_identity(r, event, source_sha, source_branch, workflow_id) for r in runs]
    require(len({s[0] for s in signatures}) == len(signatures)
            and len({s[1] for s in signatures}) == len(signatures))
    pos = max(range(len(signatures)), key=lambda i: signatures[i][1])
    require(signatures[pos][3:] == ('completed', 'success'))
    return signatures[pos], runs[pos]


def verify_pr_source(api, detail, source_sha, source_branch, expected_pr=None):
    # The PR workflow can run at a temporary merge ref. Do not treat the
    # list API's head_sha as proof of that workflow's source bytes.
    prs = detail.get('pull_requests')
    require(isinstance(prs, list) and len(prs) == 1 and isinstance(prs[0], dict))
    pr = prs[0]
    require(positive(pr.get('number')) and (expected_pr is None or pr['number'] == expected_pr))
    head, base = pr.get('head'), pr.get('base')
    require(isinstance(head, dict) and isinstance(base, dict)
            and head.get('sha') == source_sha and head.get('ref') == source_branch
            and sha40(base.get('sha')) and isinstance(base.get('ref'), str) and base['ref'])
    for side in (head, base):
        linked_repo = side.get('repo')
        require(isinstance(linked_repo, dict)
                and linked_repo.get('id') == detail['repository'].get('id')
                and positive(linked_repo.get('id')))
    live = api(f"{PREFIX}/pulls/{pr['number']}")
    require(isinstance(live, dict) and live.get('state') == 'open'
            and live.get('number') == pr['number'] and sha40(live.get('merge_commit_sha')))
    for name, linked in (('head', head), ('base', base)):
        side = live.get(name)
        require(isinstance(side, dict) and side.get('ref') == linked['ref']
                and side.get('sha') == linked['sha'] and repository(side.get('repo'))
                and side['repo']['id'] == detail['repository']['id'])
    # Confirm the unmerged PR's current merge commit has exactly the known
    # parents; do not mistake mutable base names or workflow titles for proof.
    merge_sha = live['merge_commit_sha']
    merge = api(f'{PREFIX}/commits/{merge_sha}')
    parents = merge.get('parents') if isinstance(merge, dict) else None
    require(isinstance(parents, list) and len(parents) == 2
            and all(isinstance(p, dict) for p in parents)
            and merge.get('sha') == merge_sha
            and [p.get('sha') for p in parents] == [base['sha'], source_sha])
    review_workflow_bytes(api, base['sha'], predecessor_base=True)
    review_workflow_bytes(api, merge_sha)
    return pr['number'], base['sha'], merge_sha


def verify_jobs(api, endpoint, signature, allowed_shas):
    run_id, _, attempt, _, _ = signature
    jobs = entries(api(f'{endpoint}/attempts/{attempt}/jobs?per_page=100'), 'jobs', limit=1)
    job = jobs[0]
    require(positive(job.get('id')) and job.get('run_id') == run_id
            and ('run_attempt' not in job or type(job.get('run_attempt')) is int
                 and job['run_attempt'] == attempt)
            and job.get('head_sha') in allowed_shas
            and job.get('name') == 'regression' and job.get('status') == 'completed'
            and job.get('conclusion') == 'success')
    steps = job.get('steps')
    require(isinstance(steps, list) and all(isinstance(step, dict) for step in steps))
    for name in STEPS:
        matches = [step for step in steps if step.get('name') == name]
        require(len(matches) == 1 and matches[0].get('status') == 'completed'
                and matches[0].get('conclusion') == 'success')


def canonical_workflow_id(api, approved_id):
    # Both authorization inputs must agree: the separately approved numeric
    # ID and GitHub's canonical resolution of this fixed repository path.
    require(positive(approved_id))
    workflow = api(f'{PREFIX}/actions/workflows/{WORKFLOW_PATH.rsplit("/", 1)[1]}')
    require(isinstance(workflow, dict) and positive(workflow.get('id')) and workflow['id'] == approved_id
            and workflow.get('path') == WORKFLOW_PATH and workflow.get('name') == WORKFLOW_NAME
            and workflow.get('state') == 'active')
    return workflow['id']


def require_green(api, source_sha, source_branch, approved_id, expected_pr=None):
    require(sha40(source_sha))
    workflow_id = canonical_workflow_id(api, approved_id)
    workflow = api(f'{PREFIX}/actions/workflows/{workflow_id}')
    require(isinstance(workflow, dict) and workflow.get('id') == workflow_id
            and workflow.get('path') == WORKFLOW_PATH and workflow.get('name') == WORKFLOW_NAME
            and workflow.get('state') == 'active')
    review_workflow_bytes(api, source_sha)
    proofs = {}
    pr_proof = None
    for event in EVENTS:
        signature, _ = latest(api, event, source_sha, source_branch, workflow_id)
        endpoint = f'{PREFIX}/actions/runs/{signature[0]}'
        detail = api(endpoint)
        require(run_identity(detail, event, source_sha, source_branch, workflow_id) == signature)
        allowed_shas = {source_sha}
        if event == 'pull_request':
            pr_proof = verify_pr_source(api, detail, source_sha, source_branch, expected_pr)
            allowed_shas.add(pr_proof[2])
        verify_jobs(api, endpoint, signature, allowed_shas)
        proofs[event] = signature
    # Detect a rerun/new run started while fetching the details and job data.
    confirm_latest(api, source_sha, source_branch, workflow_id, proofs)
    return workflow_id, proofs, pr_proof


def confirm_latest(api, source_sha, source_branch, workflow_id, proofs):
    for event in EVENTS:
        require(latest(api, event, source_sha, source_branch, workflow_id)[0] == proofs[event])
