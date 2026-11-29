# Unit D preflight: active-account scheduling and planner checks

C is conditionally closed based on the supplied independent review. This
branch starts from the exact C candidate and does not create parallel
server-side collection, public-store persistence, batch analysis, or new
market-data entitlements. The final AB package is not included here.

### Timestamp and lifecycle checks
- A single opt-in quote timer runs in the allowed account screen only. Hidden
  tabs, browser page-hide, route exit and logout retire that timer; returning
  visible resumes by the configured cadence without a catch-up burst.
- An automatic batch may already be on the wire. Its result neither writes to
  the screen nor becomes a new cache entry if nobody still needs it. Unsent
  codes without a subscriber are skipped. The existing session scope and
  exchange/currency checks still apply. Simultaneous foreground consumers
  can still get codes they requested. An in-flight manual action is not
  converted into a background action by the timer.
- The paired behavior does not imply closing every physical browser/network
  request immediately. The synthetic browser tests actual app paths with
  emulated visibility/clock; physical Fold6 idle and BFCache remain unverified.

### Independent arithmetic check
- 405 deterministic integer cases use exhaustive feasible share enumeration,
  independently of the production formula; loss, cost, gain and reward/risk
  identities are also checked.
- A concrete decimal boundary had previously yielded zero shares when an exact
  0.20 position risk equaled an exact limit of 0.20. Exact-decimal share bounds
  remove this floating-point edge while keeping the current entry/stop/target
  ordering, percent bounds and minimum constraint. Unsafe counts/non-finite
  display results withhold the plan. Fractional return model not introduced.

### Valuation display proposal (not implemented)
- Keep broker-reported valuation, profit, nominal currency and receipt stamp as
  the authoritative row; a later quote cannot rewrite these cells.
- A separate optional estimate should carry quote provider, venue/identity,
  currency, observation/receipt stamps, position snapshot stamp and explicit
  exclusions. Without consistent currency and verified FX at the required
  time, do not compute a fused KRW estimate or combine estimates and book P/L.
- For overseas independent quotes, first prove the authorized data contract,
  exchange/security identifier mapping and currency. Old/partial receipts and
  duplicate tickers must not become accepted latest values.
- Further D work: long-lived OCR/event and memory review, wider end-to-end
  account recovery, progressive rendering contract review, independent
  strategy decision validation apart from this sizing check, and later AB
  integration. Actual accounts, deployments and quote-provider access were
  not used for this checkpoint.

### Future AB screen hookup (audit only)
- Industry/theme already has an ordinary-result restore and a separate
  dated preview. Do not use the dated preview as verified strategy input.
  An accepted future shared snapshot should go through the existing
  session/day/source/dependency checks and visible ranking publication.
- Home/market redraw paths already preserve unchanged cards. A shared public
  snapshot should update individual confirmed observations and retain provider
  and age labels, not overwrite holdings or trigger blanket invalidation.
- Strategy and holdings keep distinct evidence and account sources. The
  future AB handoff should be tested with partial/stale/scope-uncertain public
  snapshots before any eligible strategy indicator publishes. No new AB
  provider, write or collection schedule is wired by this branch.
