# E-03 CI evidence and E-02 publication receipt, local candidate

Baseline: `96e2b4548b8955986855db90e58eea593ef85fd0`. This is a local
candidate only. Do not push, create a PR, dispatch a workflow, publish,
configure hosting, or invoke NH based on this document.

## Eligibility and evidence

The fixed source repository (pinned GitHub repository ID) Actions path `.github/workflows/pr-tests.yml`
must resolve to the independently approved numeric workflow ID supplied with
`--expect-ci-workflow-id`; the by-ID response must also agree. Omission or
mismatch stops before dispatch.
A workflow name, green badge, or matching path alone is not approval. The local
candidate pins the exact reviewed workflow SHA-256, including the explicit
checkout of the PR head commit (Push uses the event commit), a required step
asserting the checked-out commit, read-only permissions, and one synthetic job. A different workflow, including
one that adds a conditional NH step even if it was skipped, is ineligible.
Updating the pin requires a new independent review. This change does not
authorize workflows in other repositories or change remote settings.

- Query Push and PR separately using exact candidate SHA and branch. Do not
  filter for success or trust result order. Missing, malformed, ambiguous or
  truncated history is a stop. Use the highest distinct workflow run number,
  not the most recently updated older run. Latest refers to run sequence for
  the approved SHA and branch, not a new wall-clock expiration policy. Verify
  that run's latest attempt
  against fresh run details and that attempt's job list and required steps.
- Validate linked same-repository PR identity, current head and base SHAs, and
  the current immutable test merge SHA with both parents. Verify pinned
  workflow bytes on candidate head, the event-linked base, and the test
  merge. Missing GitHub provenance, stale base, closed PR, fork, or missing
  merge SHA fails closed; a PR run list's `head_sha` alone is not approval.
  The supported API does not always expose an attested execution merge SHA;
  run association and current merge metadata are checked, not treated as a
  cryptographic attestation. The pinned workflow requires the checkout test.
- Re-read candidate histories after job inspection, then re-check all read-only
  evidence immediately before dispatch. Changed proof does not authorize the
  staged publication. The CI check and development-branch Git lease are
  independent. No atomic cross-repository API guarantee is assumed.

GitHub API references: [workflow identity](https://docs.github.com/en/rest/actions/workflows#get-a-workflow),
[run and latest-attempt fields](https://docs.github.com/en/rest/actions/workflow-runs#get-a-workflow-run),
[attempt-scoped jobs](https://docs.github.com/en/rest/actions/workflow-jobs#list-jobs-for-a-workflow-run-attempt),
[PR merge/head distinction](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#pull_request).
The local fixture validates proposed behavior; it is not evidence that a
remote repository exposes all expected metadata. Real repository workflow
identity, execution proof and other remote automation must be independently
reconfirmed read-only prior to a separately authorized publication.

## Public receipt states

- `NOT_RUN / NO_ACTION`: stop before write dispatch, including stale CI or an
  already staged version with no new push. This does not certify public URLs.
- `NOT_VERIFIED / PARTIAL_OR_UNKNOWN`: an update was sent or accepted but
  could not be verified end-to-end. Do not treat this as proof no update
  happened. Inspect branch ref, Pages build and public bytes read-only.
- `PASS / VERIFIED`: one development branch update; current build and ref
  match, expected bytes match, and paths and previous entry aliases retired
  by this update return an unredirected 404 or 410.

The public worker is killable to enforce its elapsed-time budget on slow
headers/body, not only an inactivity timeout. API readbacks share the overall
150-second verification window. Verification rechecks only the managed public
routes and known previous entry aliases, not all historic CDN/browser entries.
The tool never auto-republishes or rolls back. Any recovery needs a separately
authorized immutable source, approved CI ID, and current branch lease. A historical
frontend with old ineligible CI will require a separately reviewed recovery
candidate and its own valid CI evidence. Existing calendar and
approved reference pair preservation remains in force.

The historical remotely visible same-name/path workflow variants and their
conditional external job remain a separate remote readiness issue. Old CI
results do not authorize this local candidate. No actual NH or external
run, remote write, publication, or current CDN verification was performed.
