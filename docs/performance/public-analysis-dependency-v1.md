# Phase 2 preparation: scoped public dependencies and partial recovery

This isolated CommonJS contract does not change dashboard, analysis formula, provider calls, or storage. The prior phase still requires separate GPT re-review. It does not claim fixture work satisfies production completion.

| Requirement | Preparation | Runtime gate |
| --- | --- | --- |
| GPT-02: stale dependency tracking by series, benchmark, membership and formula | Reverse map to exact market, group, scope and window. Series/benchmark are window-keyed; group membership invalidates its dependent windows, and a formula revision affects only the formula's consumers. Compare both identity and accepted revision, not timestamp or object identity. | Prove authoritative coverage; materialize changed windows from the exact bars and fields each formula reads, including offsets, warmup, session, adjusted data and aligned benchmark. If the window impact is not known, invalidate every consuming window rather than incorrectly retaining stale results. Rebuild the membership/analysis index from the new verified manifest as one unit before using it. |
| GPT-03: partial and failure recovery | Preserve validated rows; separate current, dated previous-only and unavailable. Retry only missing/unverified source dependencies for the declared membership, calculate only differing rows whose dependencies are present. Late jobs must still match current dependencies at commit. | Persist result/as-of provenance and make desired versus actual availability explicit. Only current rows qualify as fresh; dated previous-only results cannot enter current rankings or strategy. Map calculated/pending separately from provider failure. Fence non-idempotent refresh or tab races with a writer generation and transactional compare-and-commit; the pure function is not a database lock. |
| GPT-04: finalized snapshots/incremental fetch | This work can become the invalidation layer above the existing isolated calendar/record/IndexedDB experiments. Nothing here issues a request. | Active relay currently exposes text, not an authoritative source revision. Do not invent version evidence or suppress provider revalidation. Benchmark median/p95, real counts, and independently verify 5/20/60 paths and US theme reload; 31 saved requests not demonstrated. |

Scopes are opaque, but the integration must encode the canonical venue trade day, session and input regime, and use provider/listing-qualified identities. A revision must identify actual validated contents and must never be reused for different contents of the same ID. A changed benchmark or formula ID is different even if labels coincide. No authoritative membership means no per-row recovery based on outdated membership. Old rows omitted by a new manifest are excluded from current results, not deleted from historical snapshots. An unresolved formula is an internal blocker, not an external request. Exact-match reuse plans no calculation or fetch; a stale/failed plan can still contain queued work.

Reproduce (synthetic fixture only):
```sh
node --test tests/public-analysis-dependency-v1.test.cjs \
    tests/final-public-series-policy-v1.test.cjs tests/final-public-series-record-v1.test.cjs \
    tests/sector-aligned-windows.test.cjs tests/sector-series-runtime.test.cjs
```
