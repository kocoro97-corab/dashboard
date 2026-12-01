# Unit A: same-contract public input for macro analysis

This local checkpoint extends reuse from industry analysis to the actual Global
Market → Macro Analysis view. It uses the exact completed Yahoo daily one-year
response (same symbol, source, range, interval, relay and active login), not
a projection from another range, account data, a new request path, or an asserted
official close. The existing observation bucket and a strict age below 30
seconds gate reuse. The macro parser still validates its own input. A usable
receipt preserves provider observation time and original reception time.
Unusable receipts fall back to the original read. Manual refresh bypasses
receipts: concurrent manual clicks queue one new refresh behind an automatic
pass, and closing the pane invalidates queued work. The existing short-lived
receipt manager also binds reads and writes to the relay endpoint.

On a 344 px packaged Chromium build with a synthetic authenticated relay and
provider, opening the view after Korean industry swing analysis made 7 → 6
one-year chart requests in total (KOSPI 1 → 0). Both the relay and synthetic
provider counts changed by one. The displayed price and market decisions
matched the 0676e4c baseline, including unchanged provider observation time
and source. The reused receipt retained its earlier displayed minute. Expiry
at 30 seconds, invalid provider observation time, explicit refresh, repeated
manual clicks during automatic loading, and close during queued refresh were
covered. Endpoint changes, route navigation, expiry, and logout were covered
in the receipt unit tests. Existing US theme valid reload reuse still passes.
No real provider or Fold6 timing was measured and no app was published.

Reproduction:
- `node --test tests/public-ohlcv-receipts-v1.test.cjs`
- `python tests/browser_unit_a_macro_reuse.py --chromium /path/to/chromium --baseline 0676e4c`
- `python tests/browser_phase2_screen_reuse.py --chromium /path/to/chromium`
