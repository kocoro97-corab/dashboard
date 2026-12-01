# Unit D preflight: retention and route turnover

Starting point: e37586f. No new provider, AB shared persistence, account
permission or deployment.

- Ordinary market and resume jobs that are still waiting behind the serial
  market collector recheck the originating route job before starting.
  Even if the authentication token is unchanged, retired work does not
  call its own collector after navigation. Already-started physical reads
  may still settle under the original transport lease and guards.
- Completed app-context results expire, and zero-TTL work releases its
  retained result after completion. Keep a recent-use cap of 48 non-pinned
  completed entries, in addition to at most four fixed-key receipts.
  Active jobs are not evicted by the completed-result memo policy.
- The local Naver industry member memo similarly caps completed constituent
  responses at 64 per context (separate from the single group listing);
  pending deduplicated requests remain authoritative and do not lose
  their subscribers. No server-side retention policy changed.

Evidence: deterministic tests submit 150 synthetic app-context keys and
50 zero-TTL jobs, and exercise 90 industry constituent groups with an
overlapping in-flight subscriber. The packaged browser uses 72 route
transitions (12 each across six routes) with 12 calendar open/close/exit
sequences, account polling lifecycle, and logout. At each cycle end, the
selected global listeners return to their initial counts. Final application
jobs/subscribers, queued and active transport reads, and account timer are
empty at logout. These are logical counters at fixture scope, not heap
profiling, a physical Fold6 test, or proof under all connection failures.

Run the focused Node suites and
`python tests/browser_unit_d_route_soak.py --chromium /path/to/chromium`.
