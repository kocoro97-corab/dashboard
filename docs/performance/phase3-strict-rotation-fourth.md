# Next candidate: strict U.S. industry rotation
Baseline 8b71c1eb2589fd5483ea3ad58be91b5b748e64bb. Separate local candidate. No deployment.

- Existing strict rotation validation and its validated day arrays can be reused only for immutable public time series with unchanged provider session proof and the same verified exchange holiday calendar signature. The adapter does not reuse a result across backward clock movement, avoiding recognition of now-future timestamps. Mutable or shallow frozen input is independently validated on every use. Closed-session tests continue to distinguish ordinary observations from proven bars.
- The engine shares validated immutable rows and default-period comparisons by the exact constituent and benchmark objects. It still checks the requested New York date on every assessment, including the existing 10/11-day freshness boundary. A corrected ETF refreshes that input only; a changed SPY regenerates related comparisons; a proof-only change is not swept into the old evidence version. No source access, adjustment, rank logic, strategy signals, retention policy or private/account data changed.
- The standard 1/5/20/60-day comparison reads the overlapping suffix once, at most 61 rather than 90 lookups per series with full coverage. All 3,740 independent deterministic fixtures match the original outputs, including missing rows and short benchmark windows. Custom durations retain the previous comparison.

## Reproduce
- `node --test tests/*.test.cjs tests/*.test.js`
- `python -m unittest discover -s tests -p 'test_*.py'`
- `git worktree add --detach /tmp/myinvest-rotation-base 8b71c1e`
- `STRICT_ROTATION_BASELINE=/tmp/myinvest-rotation-base node --test tests/sector-strict-rotation-reuse.test.cjs`
- `python tests/browser_phase3_strict_rotation_reuse.py --baseline-root /tmp/myinvest-rotation-base --chromium <installed binary>`

## Measured scope
On 12 immutable synthetic 252-bar series (SPY + 11 ETFs), first/repeated old date parses 6,051/6,051; candidate 6,051/3; one changed ETF 507, equal to an uncached recomputation. The packaged 344px mock browser's 20→5→60→20 run had 5,991 date parses per old assessment vs 5,991 first and 3 each for two warm assessments; the last 20-day view reused the existing outcome without calling the bridge in either version. The strict panel contents match in both versions and no chart network requests occurred on warm selection changes. The difference between 6,051 and 5,991 comparisons is due to the bundled holiday/early close filtering in the browser fixture. This measures date parse operations, not external latency, milliseconds or actual PC/Fold6 performance.
