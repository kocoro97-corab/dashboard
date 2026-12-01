# Unit B: independent market close behavior in the mixed view

Use the existing official-calendar comparison for the U.S. half of a
mixed-market industry/theme view when a separately validated, dated receiving
record matches the expected U.S. core close. The Korean half continues its
own existing source path, even if it is active, late, or unavailable while
the U.S. is on holiday. Unverified Korean market status is not inferred.
A prior U.S. snapshot is non-interactive and visibly labelled as dated,
correction unverified, and excluded from investment strategy. It is never
entered into the live ranking/strategy cache by this branch.

Visible background return compares date and clock against the current policy
and verifies the same display-retention budget used by IndexedDB. The next
U.S. core return re-enters the original request path. Manual refresh is
explicit and unaffected. No change to gateway traffic limits, request targets,
canonical bars, account data or trading criteria.

Synthetic test:
`python tests/browser_unit_b_mixed_close.py --chromium /path/to/chromium`
compares the packaged candidate to c60b76e with a November 25 observed U.S.
close, November 26 U.S. holiday and Korean daytime fixture, Korean benchmark
failure, repeated visible tab-return events, then next U.S. session.
Existing packaged live-lane independence also runs with
`python tests/browser_phase2_mixed_jobs.py --chromium /path/to/chromium`.

The loopback harness now counts actual public fixture-body bytes at the mock
provider and serialized response body bytes at the relay independently. It
also counts provider invocations separately from relay requests. These are
UTF-8 body lengths with no transport compression, not production wire bytes,
broker limits, request response time or device latency.
