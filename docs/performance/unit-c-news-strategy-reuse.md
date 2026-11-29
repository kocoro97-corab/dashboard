# Unit C: Strategy, News and Calendar view reuse

Strategy projections for the selected account rows and conditional observation
panel are compared before replacing DOM. Current source/timestamps, real
changes, scenario inputs and failure handling remain authoritative; the
strategy decision algorithm and risk calculation are unchanged.

News retains identical article lists and source links, matching instrument
annotations and holdings/watchlist controls. Explicit refresh is still
allowed to retrieve both public feeds and reapply the current date filter.
A prior visit's late status/annotation cannot redraw a new News view. No
morning-briefing archive, writer, schedule or production link was changed.

Calendar retains its month grid and controls on equivalent public data.
A month change still renders a new month, and month events are indexed by
date. Closing the overlay or leaving News invalidates stale operations; a
month-specific Google response cannot overwrite a later request. Dates,
source safety, read-only provider, and local ICS privacy are unchanged.

Packaged synthetic A/B against 58cd277, mobile-width:
- Eight identical notifications: Strategy DOM mutations 40 to 0, identical
  visible analysis.
- Explicit refresh with the same RSS: article, instrument annotations and
  symbol-panel heading now retain node identity. A different fixture title
  still replaces the article.
- No-change public calendar completion retains the grid; changing month,
  leaving News, and a delayed completion are tested.
- Existing calendar replay verified at 344, 690 and 1440 CSS pixels, including
  force-refresh and logout cleanup with synthetic authentication.

No actual NH, private Google account, deployment or real-device measurement.
