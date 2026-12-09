'use strict';
// Review-only service composition. Existing CI discovers this file without
// changing an approved workflow, runtime entry, credential or binding.
const {spawnSync}=require('node:child_process');
const path=require('node:path');
const suites=['market-runtime-link/index-cron-host.test.mjs','briefing-runtime-link/extra-runtime-link.test.cjs'];
const child=spawnSync(process.execPath,['--test',...suites.map(x=>path.join(__dirname,'..','offline',x))],{stdio:'inherit'});
process.exit(child.status??1);
