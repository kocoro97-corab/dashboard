# GPT A-03/A-05 cross-validation with B/C

Integration parents are B/C d1967aa and GPT staged c6bd931 reconstructed
in six ordered patches from shared base c60b76e. No operating files outside
the local candidate were changed. The B/C branch remains intact. Tests
and all browser runs use the fixture only.

## Integration findings and fixes

- A request that started earlier must not replace a completed later-started
  receipt on the same route and in the same market bucket. This now applies
  to every public receipt publisher, not only the macro consumer. The
  exact own-market boundary check remains independent of the other market.
  A read-only lookup does not calculate both market publication bindings.
- Technical cache reclaim cannot trust just a mutable outer reception
  stamp. The candidate compares it to the embedded record and scope.
  Unverified or inconsistent metadata cannot evict a current record.
  Repair itself still uses checksum verification and an atomic CAS, with
  canonical OHLCV independent.
- Asset version query keys changed for the patched runtime scripts so the
  web bundle does not accidentally mix pre- and post-integration logic.
- The older macro browser test now advances every receipt past TTL for an
  expired case. It also tests partial macro reuse without treating FX or
  rates as shareable equity contracts. A separate isolated fixture turns
  off only idle sector prefetch to measure macro-to-industry ownership.

## Reproduction

Run the existing full Node and Python suites plus:
- `python tests/browser_gpt_reverse_menu_share.py --chromium /path/to/chromium`
- `python tests/browser_gpt_technical_capacity.py --chromium /path/to/chromium`
- `python tests/browser_unit_a_macro_reuse.py --chromium /path/to/chromium`
- `python tests/browser_phase3_durable_indicators.py --chromium /path/to/chromium`
- `python tests/browser_final_public_ohlcv.py --chromium /path/to/chromium`

The native storage tests check an injected quota error rolling back deletion,
a full 64-record store, exact expired-only replacement, corrupt records,
two-tab races, and the retained canonical archive. A mocked quota exception
is not a physical disk-size measurement. Menu/share tests compare matched
fixture results and exact request counts, not physical device latency.

Remaining design: a B missing-date planner can play a part in exact,
proved same-provider coverage. Do not treat endpoint ranges as slice-
equivalent, or take matching hashes as provider revision evidence.
Year partition/manifest for more than 1,600 canonical bars remains
design-only until explicitly approved. No schema migration, credentials,
tests on actual external providers, deployment or account reads.
