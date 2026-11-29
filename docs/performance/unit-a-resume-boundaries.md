# Unit A: safe reuse on same-document resume

The app already checks scope on its swing results and stored cohorts. A
previously fetched in-memory series could bypass that check because its
reception record had no market bucket. On return across a market boundary,
or if the local clock moved backwards, the overview could rerun against old
or future-dated cached inputs without a real read. Also, a benchmark failure
before the first analysis result could leave no result object to trigger
a retry on resume.

Attach the original reception market bucket to every validated in-memory
series and compare it alongside the existing TTL, never replacing the
original receipt time on reuse. Market minute lookup is memoized without
changing the existing source policy. In the same bucket, a fresh peer needs
no read when only one symbol expires. New bucket or backwards clock is not
proof of a price change, but these observations are not eligible as fresh.
A same-document return can retry a first failed swing analysis, using the
existing foreground and in-flight deduplication controls. There is no
periodic poll, authentication or external contract change.

Packaged 344px synthetic pre/post test: fresh same-bucket resume remains
zero calls; crossing the open, rejecting future-dated receipts, and recovering
a first missing benchmark now make a necessary real request to the fixture
relay rather than silently using invalid observations. The same-book oracle
matches all successful rows. Unit coverage checks individual expiry:
one old receipt is requested, the still-valid peer is not. Live session
schedule, provider, device, and deployment are out of scope.

Run:
- `node --test tests/sector-series-runtime.test.cjs`
- `python tests/browser_unit_a_resume_guards.py --chromium /path/to/chromium`
- `python tests/browser_phase2_resume_routes.py --chromium /path/to/chromium`
