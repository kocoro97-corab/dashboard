# Unit B: offline verification before a provider fallback can be used

No route, permission or live data source is enabled by this checkpoint.
The existing primary finalized archive remains authoritative only according
to its original verified revision/price-basis receipts. An alternative may
be considered as a separately attributed comparison for unavailable,
missing, or partial data, never an authentication workaround, correction,
or reason to splice bars into the primary history.

The offline planner requires independently bound listing, venue, currency,
core/daily session, calendar, price basis and common adjustment version.
It checks exact missing dates, ascending valid OHLCV, and at least two prior
shared dates with exact OHLCV equality. A discrepancy, missing date, wrong
session, source reversal, or unavailable proof preserves the existing value
and produces no replacement. Equality is a guard, not a substitute for
independent authority. Older gap comparison is possible even if the primary
already has later valid dates.

This does not establish that NH/KRX/Yahoo actually expose any particular
calendar, normalization or price-basis proof required here. A successful
fallback probe could still support only a separate source observation until
verified independently. Integrating live Gateway credentials, source claims
or a publishing route requires a separately scoped verification.

Run `node --test tests/confirmed-history-plan-v1.test.cjs`.
