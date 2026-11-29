# D dependency isolation and E local readiness

## D: public news

The two RSS reads were already parallel, but the screen waited for both
before presenting either result. Each source now paints on arrival, under a
same-login/request guard. The individual RSS failure/old-data indicator is
retained. The selected publication-date filter updates when that source paints;
view exit removes the listener. This is not the separate GPT morning briefing
writer, reader configuration, archive, or schedule.

The packaged A/B test uses a 25 ms fixture and a delayed malformed sibling.
Before, the first article was not visible until sibling completion; afterward
it was visible while that request remained pending. The request count remains
two, the failed source remains labelled, and no provider is contacted in the
test. Approved account/quote/collection contracts are unchanged.

## E: preparation only

- Before any PR or publish, an operator must confirm that CI cannot run
  authenticated NH or storage writes on that candidate. Existing
  pr-tests.yml contains a conditional same-repository PR staging job and
  passes --allow-staging-write, while this D branch is not explicitly
  excluded. Current remote variables/settings were not verified. Do not
  push/open a PR relying on that condition while NH is frozen.
- Retain the exact currently approved predecessor build and candidate:
  capture the commit, trusted manifest SHA-256 and content. No assuming
  a matching time, branch name or tag proves the actual artifact.
- Run tools/dev_artifact_recovery_rehearsal.py with two distinct local
  artifacts, full commit IDs, and trusted manifest hashes. It verifies the
  file set, file digests, no symlink, development marker and closed direct
  GAS fallback. The practice swap runs only in a temporary directory.
  No artifact can be deployed by this tool.
- Publish, permissions, release, recovery changes, real environment
  smoke tests and E sign-off require separate approval. Stop on a hash,
  marker, permission, runtime, or regression mismatch. If a future
  authorized release fails, reverify the approved predecessor and its
  hashes before choosing it for recovery. Never restore actual account
  data as part of a frontend rollback.
