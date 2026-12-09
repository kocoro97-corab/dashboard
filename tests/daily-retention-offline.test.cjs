'use strict';
// Surface the opt-out, network-free integration in the existing Node CI glob.
// Do not import these review modules from the Worker entry point.
const {spawnSync}=require('node:child_process');
const path=require('node:path');
const dir=path.join(__dirname,'..','offline','daily-retention');
const suites=['daily-series-store.test.cjs','unified-daily-host.test.cjs'].map(x=>path.join(dir,x));
const child=spawnSync(process.execPath,['--test',...suites],{stdio:'inherit'});
process.exit(child.status??1);
