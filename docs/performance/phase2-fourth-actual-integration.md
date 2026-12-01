# Phase 2 fourth candidate: ordinary data through the actual sector path

Previous independent decision accepted `5ac99eb` / `bd3b6b0` (50 focused tests) without closing runtime integration. No deploy, account/credential/order, API/relay policy change, or new infrastructure in this increment.

## Proof tiers (P2-09 / P2-07)

1. **App-validated ordinary**: reuse a valid, identity-checked, previously retrieved daily chart input from the existing origin, for the existing 10-minute chart-history window now in the central table. Each original receipt time is retained. An additional local market/date/clock partition breaks at ordinary open/close and common early-close boundaries; it is not exchange proof. Current quote display separately uses its own validated observation time and 30s TTL. Analytics window policy stays 1/10/20/30 minutes. Manual request bypasses data reuse. Network-verified identical inputs can restore exact prior numerical pairs under the same calculation version without pair sorting or computing window formula. Other aggregations/rendering still run; never claim all JavaScript or ranking is zero.
2. **Closing observation**: separate labels and type; the pre-existing closing store still requires independently established calendar/source conditions. No general cached data drives strict rotation, strategy publication or a finalized assertion. Still blocked for trusted final runtime activation by the existing plain-text chart provider/relay contract.
3. **Approved correction**: the canonical OHLCV digest and trusted revision receipt, two-version CAS, previous-only rollback, and whole-adjustment-basis safeguards remain untouched. Ordinary price-basis markers, if present, divide observed comparisons but are not trusted receipts.

Existing IndexedDB has four ordinary groups at up to 512 KiB each, not ordinal-managed, with per-symbol observed receipt timestamps and monotonic writes that reject overlapping older inputs. Four 1/5/20/60 packs share the group-admitted inputs. Corrupt, oversized, burned TTL, wrong scope/currency and wrong calculation versions miss safely. This is bounded browser-local public data, not a same-origin compromise boundary. Preview and final namespaces stay separate.

## Integration and fallback

- Actual `page-sectors.js` restores ordinary input histories and exact comparison packs before issuing missing-chart requests. It still verifies group membership and instrument identity against the normal flow; a new member misses the former group pack. Network failures and partial records are never written as complete general bundles.
- US theme valid reload, normal period switching, one expired history, full expiry, manual refresh (same and one changed observation), and one-symbol selective recovery on all four region/group swing paths were exercised in the actual bundled dashboard with synthetic providers. Scope and precise counts in the accompanying raw logs.
- Verified market hours/holiday handling for all feeds and full day/cross-market scenarios remain to be proved. Korea day-only Naver route has not been onboarded to persisted general chart bundles. Current KR/US combined behavior still uses sequential scoped analytics: parallelizing the mutable single-job state would risk cancellation/label confusion; first split jobs by market and share physical budget, then parallelize only the independent jobs under measured backpressure.
- When receipt or source support is missing, use existing provider routes (Yahoo 1y chart) as needed. There is no added time-range contract or unverified manifest. Real provider no-op/partial-delta options and exception codes require a separately verified source adapter. Do not count conditional HTTP requests as zero.

## P2-05/P2-10 scope

Existing 128 confirmed records, 64 writes/minute and 400 per canonical record limits are unchanged. Separate stress fixtures reproduce 103 histories with paced storage and correct prior versions. To pass the 401 boundary without deleting verified history, use signed or independently verified per-segment digests: fixed chronological historical partitions (each ≤400), independent active tail, a CAS manifest identifying their revision set, and no publication if any required partition is missing. Final capacity must be measured against old/live revisions alongside analysis/common-feature records. No production segmentation, automatic delete policy or 401st durable write is claimed, and the proposed layout/retention migration was not applied.

## Reproduce

```sh
node --test tests/*.test.cjs tests/*.test.js
python tests/browser_phase2_screen_reuse.py --chromium /path/to/chromium
python tests/browser_performance_phase1.py --widths 344 --runs 1 --markets KR US --scopes industry theme --chromium /path/to/chromium --output /tmp/sector-screen-matrix.json
python tests/browser_phase2_storage_capacity.py --chromium /path/to/chromium
node --test tests/relay-public-cost-accounting.test.cjs
```
