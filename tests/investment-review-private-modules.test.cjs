'use strict';
// Run the isolated private review tests through the existing approved CI entrypoint.
// No workflow or deployment gate changes; Node 22 supports synchronous require(ESM).
require('../server/investment-review-v1/tests/chain.test.mjs');
require('../server/investment-review-v1/tests/stored-market-plan-inputs.test.mjs');
require('../server/investment-review-v1/tests/stored-private-review-inputs.test.mjs');
