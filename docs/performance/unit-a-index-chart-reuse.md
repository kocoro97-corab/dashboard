# Unit A: same-contract index candles across chart views

The legacy chart in Stock Detail and the Global Market chart request exactly
the same Yahoo weekly (1wk/2y) and year-view source (monthly/max) for their
five shared indices. They now reuse the last complete verified response for
strictly less than 30 seconds, in the same development login, relay, and
market observation bucket. Each view still runs its previous rendering and
aggregation, including the year view's aggregation and time labels. Identity,
currency, numeric OHLC consistency, monotonic timestamps, receive-time bounds,
and response size gate storage. The original market chart receipt time is
preserved. This does not equate the two charts' different daily or monthly
ranges; the exact query contract matters. No extra fetch or auth scope was
added. Separate bounded index slots do not evict ordinary industry receipts.

The 344 px packaged mock-browser comparison against b538973 exercises both
directions with KOSPI. Stock Detail weekly → Global Market weekly and Global
Market year view → Stock Detail year view each reduced the next view's
same-contract request from one to zero. The candidate's stock chart rows and
market canvas hashes matched baseline. Explicit stock page refresh and a
30-second expiry each still made the required network read. The market chart's
different 3-month input was still fetched. Neither production nor the real
provider was exercised.

Run `python tests/browser_unit_a_index_chart_reuse.py --chromium /path/to/chromium`
for packaged baseline/candidate evidence or `node --test
tests/chart-cache.test.cjs tests/public-ohlcv-receipts-v1.test.cjs` for focused
policy and chart cache tests.
