# Unit B: explicit quote refresh does not refresh closing history

The U.S. theme constituent detail now has a per-symbol quote-only button.
Opening the view does not fetch a quote or rerun analysis. A user request
uses the existing Yahoo/relay 1d/1d target for that symbol; it does not pull
1d/1y history. The answer is a view-local regular-session observation with
source and KST observation time, not a real-time guarantee nor authoritative
final OHLCV. The instrument, USD, provider exchange, equity type, positive
price, no-future/no-rollback time and current short TTL must all match.
Show a prior known quote explicitly as prior if the new quote fails.
Duplicate clicks while pending are coalesced, and route/detail changes
invalidate the read. No update to sector series, finalized data, ranking, or
strategy evidence is possible through this branch.

The current provider still lacks a verified production revision/partial
history contract, so the ordinary automatic history and archive write gates
are unchanged. No deployment, provider/relay entitlement, endpoint/allowlist
change or account-data call is included.

Packaged mock-browser reproduction:
`python tests/browser_unit_b_quote_lane.py --chromium /path/to/chromium`.
The fixture checks one quote-only read, zero 1-year history requests,
unchanged returns/analysis/strategy, stale/future/regressed or wrong-source
responses, old observation preservation, and navigation cancellation.
