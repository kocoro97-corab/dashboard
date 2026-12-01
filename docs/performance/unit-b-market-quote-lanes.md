# Unit B: separate regular-index and cross-venue quote progress

The real Global Market collector now groups its existing public requests
into Korean domestic quotes/flow, other market quotes, FX, and global
futures. Each lane keeps its Naver/provider ordering and falls back to the
existing Yahoo path when that lane's primary request settles. A stalled
Korean index no longer withholds a ready independent FX or global futures
quote. The global market view can paint the first verified quote of each
lane before the whole refresh settles. All fallback lanes share the same
four active Yahoo lookups; there is no increased provider quota, new
endpoint, or change to the independent Worker cap.

No holiday status, stale price, trading eligibility, physical futures
contract, or live latency claim is inferred. Local NH futures rules,
calendar, news feed authorization, and finalized histories do not change.
Other market clocks cannot block navigation to the normal news feed. An
obsolete route cannot apply a late market-flow response.

Reproduce the packaged 344px A/B from 27870ec with a delayed Korean
index and synthetic US holiday:
`python tests/browser_unit_b_market_quote_lanes.py --chromium /path/to/chromium`.
The order-of-completion test compares FX/global futures visible before the
Korean request returns and verifies both final values and quote-request
counts. The test excludes an unrelated existing idle sector prefetch.
Payloads and time measurements are loopback fixture results only.
