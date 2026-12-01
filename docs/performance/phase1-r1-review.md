# Phase 1 final remediation candidate, awaiting independent decision

The previous independent decision on `9784244` was **changes required**. GPT-05 and GPT-08 were closed, and the GPT-07 original 12-round crossed design/raw-data audit passed; independent browser execution remains **unverified**. This patch does not reset these statuses or claim live speed.

## GPT-01-R1: ordered public series

- Original reproduction: A (200) starts with one context, B (300) completes in a different context, A completes last; stored result incorrectly becomes 200. The script runs directly against the previous exact runtime using `node tests/reproduce_sector_series_order_r1.cjs path/to/9784244/js/page-sectors.js`.
- Ordinary same-symbol calls join the one in-flight request. Each screen or background subscriber owns its own cancellation. Only the last subscriber leaving, explicit replacement of an ordinary job by a refresh, or hard session/cache reset retires the physical read. Existing transport route changes can still abort their own reads; no change to relay routing, queue, allowlist or account logic.
- A public job owns the transport signal and a monotonic request version in the current document generation. Cancelled or superseded jobs cannot write after any asynchronous read, even if the source ignores cancellation or the replacement fails. Full clear/logout invalidates the generation. An explicit batch acquires each overlapping theme symbol only once, even when later themes use it after its request is complete. A failed newest request does not erase a previously admitted good snapshot and is not represented as refresh success.
- Admission refuses older closed-bar timestamps, loss of overlapping valid timestamps, lower trading-session proof, or changed admitted instrument metadata. A newer-request validated response can update values for the same dates or fill gaps; it cannot regress a known quote observation. A stale/absent quote clock cannot authorize rewriting an overlapping close on the same closed date. An older cached quote is retained with its original timestamp when accepting otherwise non-regressive history; it is not passed off as current. No claim of authenticated provider correction revisions; no new “final data” guarantees are inferred from receipt timestamp. Version-dependent invalidation of stored analysis in other windows remains GPT-02.
- The existing immutable objects and exact alignedWindows implementation are unchanged. Browser-backed and unit cancellation relate to this public sector module, not stock/strategy price transport in general.

## GPT-06-R1: measure the job, not the earlier rows

Anonymous, in-memory analysis ID is local to the page document; outer scenarioId/runId distinguish repetitions. Capture prior valid display, refresh request (for the sector toolbar this also covers its pre-analysis source work), analysis start, first new valid DOM update, analysis complete, final DOM update and outcome. Final DOM means synchronous app render, not actual browser paint. A failure with valid rows retained has no first new valid value. Cancellation is not completion. Strategy records actual observed period separately from the unchanged decision model. No manual timing field is populated from polling a retained value when a tagged job is available.

## GPT-06-R2: required final independent strategy regression (registered, not passed)

Independently compute and verify entry, both targets, stop, reward/risk, and when each condition is used, withheld or invalidated. Compare with UI and rule evidence by market, currency and observation period; verify objective precision/rounding, bad-data/zero-risk cases, same-observation transitions and no exposure of stale candidate prices. Document actual decision indicator lookback separately from 5/20/60 observation labels. Require independent reviewer execution, not merely price display or a pass from the implementation harness. No model formula has been changed in this patch.

## Commands

```sh
node --test tests/sector-series-order-r1.test.cjs tests/sector-aligned-windows.test.cjs \
  tests/sector-series-runtime.test.cjs tests/query_preview_performance-metrics.test.cjs
python tests/browser_phase1_r1_refresh.py --chromium /path/to/chromium
python tests/browser_performance_phase1.py --chromium /path/to/chromium --widths 344 --runs 1 \
  --case KR:industry:20 --case US:theme:20 --case US:theme:60 --case US:industry:60 \
  --case US:strategy:60 --case KR:industry:1 --case KR:theme:1 --output /tmp/r1-browser.json
```

Use pre-existing local dependencies (Node and Python Playwright with verified Chromium). All browser tests here route dashboard and providers to local fixtures. Not deployed. No real API metrics, live account or orders, or Fold6/PC real-world evidence. The US-theme reload 31-request baseline is for GPT-04, not a fix in Phase 1.
