# Unit A: prepared period previews for an observed US close

On a complete single-US-market industry or theme computation, the app can
prepare the other 1/5/20/60-session display summaries from the windows it
already computed. It does this only when every input shares the same
provider-observed close day and close clock, and every member has enough
aligned data for that alternate period. The summarizer does not fetch or
recalculate any symbol's rolling return, publish strategy evidence, assign
new quotes, or downgrade the completeness checks. Each record is a dated
display-only observation, not exchange finality or evidence of no corrections.

On reopen/switch after TTL, the existing closed-display gate independently
checks the verified exchange calendar, most recent session, clock, and
retention limit before suppressing automatic reads. A missing requisite period,
unverified or outdated close, explicit refresh, normal session, and markets
outside this approval keep their original path. The public snapshot store
already allocates a bounded set of separate market/group/period slots; the
existing monotonic-write checks remain in effect.

Reproduce with the packaged-browser comparison against c15d11a:
`python tests/browser_unit_a_close_windows.py --chromium /path/to/chromium`.
The synthetic pattern is: single US market analyzed at the observed
November 25, 2026 close at 20 sessions, reload on the next simulated holiday,
then switch into a 60-session horizon that has not been opened. The test
checks the displayed values against an independent fixture oracle and verifies
eligibility isolation from investment strategy. A missing input inside the
60-session window must still trigger a network read. This is a synthetic
benchmark, not a live provider or device timing claim.
