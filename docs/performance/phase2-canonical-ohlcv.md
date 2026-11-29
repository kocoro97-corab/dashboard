# Phase 2 checkpoint: canonical OHLCV, delta ingestion and two-revision recovery

This checkpoint starts after `5ac99eb`. No deployment, actual provider calls, trading, private account data or storage infrastructure change.

- A normalized public identity (market, venue-qualified instrument, currency and source), five typed price/volume fields, exchange-local dates, adjustment basis and a monotonic revision are bound to a SHA-256 digest. Only expressly selected public fields can enter the durable record; raw payloads, account data and current quote metadata cannot. The content hash includes basis, adjustment version, identity and every OHLCV row, but receipt revision is distinct so a metadata-only change can advance without recalculation.
- **Source approval is separate.** App/IndexedDB checksums are local corruption detection, not a signature, proof of freshness, or a security boundary against a malicious same-origin script. The adapter requires a trusted receipt binding exact subject, canonical digest, revision, approved trading days and price basis, with explicit approvals for corrections/rebasing. Browser receipts are test fixtures. Live relay transports only chart text; no available trusted live receipt, manifest or revision is inferred.
- Delta write: compare exact parent revision/digest; merge only added/changed dated rows, validate the hash and the resulting trading-day coverage; reject scope/basis drift, wrong parents, removed observations and unconfirmed historic changes. Split/dividend/adjustment regime changes must use a full confirmed replacement. Feed the admitted field/date changes to the existing dependent-window planner. A fresh day extends all affected moving windows.
- Durability: an origin-local, 64 KiB bounded compact envelope holds the latest approved and one previous revision for the same exact subject. Browser compare-and-set prevents a late writer using the older parent even if hashing happens asynchronously; the mutation follows the existing ordinal cap and write budget with no new store. Read requires the exact externally approved version; the previous record is returned only as explicit `prior-only`, not promoted to current. Corrupt storage safely misses and blocks automatic overwrite when it can no longer establish a baseline; manual recovery/deletion/restore beyond the tested previous version remain open. The existing approximate capacity concern (128 slots, 64 writes/minute, potential ~103 series plus other cache entries) is not solved by this checkpoint.
- Actual packaged dashboard still uses ordinary chart revalidation. Its in-memory chart admission now rejects a stale or missing quote clock with changed overlapping close or volume, even if the payload appends a new trading day. A clean append with unchanged overlaps is accepted as ordinary chart input, retaining the explicitly older quote observation. The canonical final store is not used to suppress real data fetches, correct ordinary app history as if exchange verified, or drive trading. Remaining: real authenticated evidence adapter, full canonical path integration, source-aware targeted downloads, retention choice and scale run, independent and real-device measurements.

## Reproducible evidence

```sh
node --test tests/*.test.cjs tests/*.test.js
node --test tests/final-public-ohlcv-record-v1.test.cjs tests/final-daily-revision-v2.test.cjs tests/sector-series-order-r1.test.cjs tests/public-analysis-dependency-v1.test.cjs
python tests/browser_final_public_ohlcv.py --chromium /path/to/chromium
python tests/browser_final_public_series_idb.py --chromium /path/to/chromium
python tests/browser_phase2_screen_reuse.py --chromium /path/to/chromium
```
