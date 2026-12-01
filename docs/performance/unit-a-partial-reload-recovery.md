# Unit A: retry failed ordinary inputs after document reload

The running analysis already retries only missing series on a route revisit.
The old document-reload path, however, could not use the successfully
verified series from a **first** partial run: only all-ready cohorts had
persistent receipts. The partial run now saves verified **public inputs**
from accepted displayed rows in a separate fixed recovery slot for each
market/group. It never saves the failed payloads, the partial summary,
technical-computation pairs, or a strategy proof in that slot. It does not
replace any complete cohort. Ready, fresh complete cohorts are preferential
and do not need an additional lookup.

A recovery receipt is usable only in the existing ordinary retention and
matching market bucket, within each raw input's original TTL. Subsequent
analysis still checks the current cohort and market identities. An explicit
refresh follows the original network path. Missing or expired receipts
still requery and no unsupported incremental provider access is enabled.
A full verified run may then save a normal result and evidence under existing
checks. No stored or re-used partial result is presented as ready.

Reproduction with synthetic responses in the packaged app:
`python tests/browser_unit_a_partial_reload.py --chromium /path/to/chromium`.
The comparison uses baseline 09826cc and verifies the resulting requested
period against an independent fixture oracle. This is not live API or device
performance evidence.
