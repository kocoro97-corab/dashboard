# Synthetic relay-cost accounting and local storage capacity

Evidence only on top of `bd3b6b0`; no app/Worker/GAS policy, provider call or storage implementation changed. The published relay revision and real latency remain unverified.

## What 31 chart actions represent

Run `node --test tests/relay-public-cost-accounting.test.cjs`. The exact in-tree Worker handler, gateway and transactional gate run against a strictly intercepted fetcher (31 chart actions only, plus one separately counted CORS preflight). Login, prior page navigation, network retry and gate internals beyond acquire/release are not included. The fixture uses the 30 deduplicated US theme symbols and SPY, real source code with synthetic credentials and responses.

| Boundary | Without redirect | One GAS redirect per metadata/session action |
| --- | ---: | ---: |
| Browser publicFetch actions | 31 | 31 |
| GAS appVersion metadata POST | 1 | 1 |
| GAS sessionInfo POST | 31 | 31 |
| GAS signed-response redirect GET | 0 | 32 |
| Yahoo chart GET | 31 | 31 |
| Aggregate mocked external-facing hops (GAS + Yahoo) | 63 | 95 |
| Worker Gate acquire / release | 31 / 31 | 31 / 31 |
| Actual network | 0 | 0 |

One handler proof object remains within the existing 30-second TTL. Node local timing/response bytes are fixture calibration, not deploy/device/exchange timings. A revoked fixture session is tested independently after the counted interval; it does not reach the chart provider. Do not weaken per-request authorization, signed redirect validation, or hard target pins for apparent speed. If a provider supports and the relay can validly forward a conditional validator, a 304 can reduce bytes; it still counts as a request. Current fixed range allowlist and plain 200-JSON text response do not establish either revision evidence or incremental endpoint support.

## What 128 slots and 64 writes/minute can and cannot cover

Run `python tests/browser_phase2_storage_capacity.py --chromium /path/to/chromium`. Chromium 158 exercised actual IndexedDB under a simulated clock. The current public US universe gives 30 theme symbols + 11 sector ETF + SPY = 42; the Korean worst-case fixture uses 60 distinct sampled stock histories across industry/theme + KOSPI = 61. Each has 400 synthetic bars.

Exactly 64 of 103 writes were committed in the first configured minute and 39 were rate-limited. Reattempting only the 39 in the following simulated minute completed the set. Reload reopened all 103 complete histories. The experiment revised two instruments, one on each market, and the prior exact version for both remained readable as prior-only. It does not prove a real production retry scheduler, device quota, simultaneous all-issuer corrections, or coexistence with old result bundles at the 128-slot eviction boundary. Distinguish an envelope count from its two-version byte count; the existing separate 64 KiB envelope-size unit test covers the bounded packed form. Keep current cap and roles until a validated retention model and any necessary approval exist.
