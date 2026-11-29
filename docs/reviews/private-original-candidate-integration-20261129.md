# Private original reader: local candidate integration, 2026-11-29

## Scope and provenance

This is a local integration into `verify/candidate-63ceb34`, based on local
commit `510e47b8a47b9d718fd2f92f4634db3a7536e74c`. The reconstructed original
candidate tree remains recorded as `a930c10d338d2c27403006ceaece43ad25f90c15`.
The original candidate commit object was not available for independent history
verification. This integration creates a different tree; it does not claim to
be the unchanged original candidate.

Twenty-eight missing reader implementation, documentation, tool and test files
were restored from the locally cached source commit
`9d1aab8cc0cdbf768dd883ac296928ab41ce5740`. Their initial blobs matched that source
exactly. Browser tests were subsequently extended for denied roles and layout.
The current transport, progressive News lifecycle, session fixes and caches were
retained; old versions of those shared files were not copied over them.

## Integration and fixes

- Load the existing safe document viewer and private reader before News.
- Mount the private reader in News; retain manual history and the separate
  public briefing in a collapsed, explicitly labelled section.
- Route only a credential-free capability probe, verified owner login/logout,
  and private reads through the existing pinned private endpoint. Market,
  account and Calendar requests retain their primary routing. No credential
  fallback is introduced. Server-side owner attestation remains mandatory.
- Match primary/private development metadata before enabling the capability.
- Destroy private contents and capability listeners on page unmount/logout.
- Restore the existing logout-control exception from the cached source. The
  first browser run exposed the moved header logout being disabled by the
  development query-control guard. No server authentication policy changed.
- Make private build configuration explicit and disabled by default; reject
  unapproved endpoint/branch combinations before creating an artifact.
- Extend the offline browser runner with the recovered private-reader tests.
  Publication guards, workflow approval hash and remote workflows are unchanged.

## Validation evidence and interpretation

External evidence directory:
`/workspace/myinvest-final-validation-20261128/briefing-integration/`.

- Node: all 192 scripts passed: 1,314 `node:test` assertions and 39 standalone
  scripts. Run with `run_node.py` in the evidence directory; it includes `.mjs`
  security tests as well as the usual `.cjs`/`.js` tests.
- Python: `python -m unittest discover -s tests -p 'test_*.py'`. The first 510
  tests and four additional build guards passed separately. The combined run
  initially encountered four local HTTP socket permission errors in the restricted
  sandbox. With loopback server execution permitted, all 514 tests passed in
  76.475 seconds. Both runs are retained in the evidence logs.
- Offline Chromium: the all-suite batch passed 37/38 scripts. Its Calendar test
  expected an already-visible public briefing; the retained section is now
  collapsed. The test was updated to open that section and then verify its
  content. The targeted rerun passed at 1440px and 690px. The initial failure
  log is retained rather than overwritten.
- Private browser scenarios: 10 passed, including general-member and other-admin
  denial, delayed capability with visible logout/relogin, normal bootstrap,
  navigation cleanup, raw UTF-8 hash equality, and no script execution/storage.
- Synthetic owner verifier: 1440px, 690px and 344px passed; six additional
  viewport-width equivalents of 125%/150% passed without document overflow or
  hash changes. These are responsive layout equivalents, not physical browser
  zoom or real-device tests. Screenshots contain only labelled synthetic text.
- The formatted viewer has headings, cards, a table and a diagram. Hash equality
  applies to the unchanged raw-source text; it does not mean formatted DOM
  serialization is byte-identical to the source markup.
- JavaScript syntax, Python compilation and prior market/session/CI/publication
  source preservation checks passed.

## Restrictions and remaining verification

No remote push, Pages publication, PR, CI dispatch, external API, real login,
Google/Drive read, key creation, Worker/GAS operation, schedule change, account
call or order was performed. Tool tests mock those operations; progress strings
in their logs do not represent live deployment or live credentials.

Actual original display, live owner/non-owner access, next 07:00 automatic
storage, remote CI and physical Fold6 are **NOT_RUN**. The previous 900.94-second
stability evidence belongs to the prior local base; the newly active private
viewer has not had a 900-second soak. Local artifacts are not a deployed site.
The copied historical handoff describes earlier work, not new live verification.

Do not repeat key creation or change archive permissions to diagnose a reader
failure. Continue with the existing verified resources only after the user's
current prohibition on real calls/publication is separately lifted.
