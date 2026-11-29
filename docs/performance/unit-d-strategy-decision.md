# Unit D preflight: independently checked strategy decisions

Do not infer a complete/live result from simulated financial fixtures.
Existing verified-input rules remain: RSI threshold boundaries, 20/60-period
trend tests, min volume ratio 1.2, verified holdings priority, complete
sector evidence and 1R/2R observation levels. Intraday still does not infer an
entry rule from daily bars.

Arrival and evidence checks now precede classification:
- Analyzer responses must name the requested identity. Match selected symbol,
  exchange presence, 60 bars and positive recent observation time before
  classification or range scenarios. Keep the existing sector evidence
  limit of four days and a five-minute clock tolerance.
- The directional summary requires finite last/MA5/MA20/MA60 and RSI in range.
  A missing optional volume/theme input cannot promote an observation.
  Dates on thematic returns must be independently observed; fresh receipt
  time cannot substitute for an expired or missing observation timestamp.
- The benchmark must be positive, within the already approved one-day
  window, and not labelled as a previous failed refresh. Missing market
  direction can still support a neutral stock observation and independently
  monitored price ranges, not a qualified market-positive classification.
- Price-level scenarios use only their finite verified price inputs; an
  unavailable RSI can withhold the overall decision without removing the
  independently derived price ranges. Nonfinite targets and intraday
  daily-only scenarios are excluded.

Deterministic independent tests run 720 decision combinations, 27 distinct
price-level combinations, and boundary/failure tests for Korea/US coverage,
observation, matching identity and missing fields. Baseline synthetic
counterexamples included wrong-symbol and future observations accepted as
candidates with two prices, missing RSI treated as positive, and failed
benchmark refresh still enabling a positive candidate. No investment rule
or broker valuation threshold changed. No real data calls, trading, or
deployment.
