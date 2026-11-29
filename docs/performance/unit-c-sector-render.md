# Unit C: Industry and Theme view reuse

Controls and ranking body independently compare the source revisions and
display state they consume. Data freshness, errors, selection and individual
market results still repaint. Identical dashboard notifications no longer
recreate tables and buttons or rerun ranking publication and presentation.
Updates that do change an overview body may still replace it.

The selected group detail remains open across passive notifications. Returning
to the ranking, changing selection or explicitly refreshing invalidates
obsolete detail results. Shared domestic industry data reads keep their
existing request ownership; version checks prevent a late publication.

Packaged Chromium with mocked sources (344 CSS pixels), paired with b377aab:
eight unchanged notifications caused 88 DOM mutations before and 0 after.
The US theme button kept focus, its disclosure stayed open, and its member
table survived unrelated rendering. Ranking return and period change were
also tested. The paired probe sent no market data requests during the eight
notifications. The separate Korea/US 1/5/20/60-day numerical oracle suite
checks regular, cached, manual, partial and denied paths.

Synthetic rendering and query counts only; no provider policy, real network
request, device measurement, order API, or deployment was added.
