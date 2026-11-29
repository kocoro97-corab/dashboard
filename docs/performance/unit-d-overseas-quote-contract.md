# Unit D: overseas quote contract and valuation segregation

[NH PLUG overseas OpenAPI](https://www.nhplug.com/openapi-docs/gbstock/openapi.json)
documents live quote POST /gbstock/quote/v1/current accepting one iem_cd and
returning trdprc and quote currency when available. Public documentation does
not establish the current dashboard's access entitlement.

Existing local GAS code includes authenticated nhStockQuotes diagnostic action
with official master matching. A historical owner diagnostic recorded in
docs/V2_LIVE_OWNER.md is not a D current-runtime test. The account Worker and
local account-scope policy admit the current domestic account quote action
nhExternalQuotes, not the owner action. Do not use direct GAS or a generic
public quote instead of the approved authenticated route.

Simulated execution of the existing GAS response supplies price, currency and
reference provenance, but does not expose the canonical listing ID or the
price observation timestamp. A master download or request-receipt time is not
a market observation. A ticker by itself does not prove venue.

## Offline projection

The prototype sends nothing to a provider and is not loaded by the dashboard
or the relay. It needs a verified current non-partial position and an approved
quote of the exact same listing and currency. No ticker/currency guesses.
Quote observation and receipt are separate and must be chronological. For the
prototype the domestic-style thirty-second bound is applied to observation,
not to download time; this does not set an overseas production policy.

The estimate consists of quantity times quote, and quantity times the price
difference from average cost, in the native currency. Fees, taxes, FX and
cash are excluded. Broker-confirmed KRW valuation, P/L and return remain intact
in a separate object even on failure. No KRW estimate, summary merge, account
write, or order.

## Activation gate

Requires separately reviewed and authorized limited read access in the
isolated development environment, verified listing and actual observation
provenance including timezone/session handling. Otherwise withhold the
estimate. No existing GAS, relay, authentication, provider rights, deployment
settings, or live account data were touched.
