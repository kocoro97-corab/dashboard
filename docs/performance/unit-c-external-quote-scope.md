# Unit C: scoped 30-second external-account quote reuse

The existing domestic NH quote-only action uses one normalized code per
batch, even across ISA and IRP rows. It now reuses a verified recent quote
for strictly less than 30 seconds, isolated to the current login and relay.
Different domestic account balance rows can provide the same price only
when fresh and non-conflicting; known old provider observation, USD,
partially failed balance and overseas rows cannot seed this KRW reuse.
Where the existing Gateway lacks a trustworthy quote observation time,
only the local receipt time is used as a reuse limit, not a live claim.

This independently refreshes or reuses prices; it does not read or replace
account balances or change the daily and manually forced balance path.
It does not add 30-second polling. A price outside the window is omitted
from valuation, and on failed refresh the last same-scope price is labelled
prior-only, never used in a total. Logout clears the scoped quote cache.
No write, account data persistence, broader authorization, deployed provider,
or cross-market quote reuse is added.

Package the isolated browser with the project builder and run
`python tests/browser_unit_c_external_quote_scope.py --chromium /path/to/chromium`.
For two synthetic accounts holding the same listed code and three manual
quote checks at 0, 29, and 30 seconds, the old branch made 3 quote calls and
the candidate made 2. Both valuations and P/L/return labels match. Both
perform zero balance actions during price refresh. Unit tests cover
currency, stale and contradictory input, session and relay change, and
prior-only handling. Source/API and physical device performance are not
established by this scenario.
