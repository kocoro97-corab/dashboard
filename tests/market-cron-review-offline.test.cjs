'use strict';
// Existing gated Cron composition, synthetic only; no active deployment import.
const {spawnSync}=require('node:child_process');
const path=require('node:path');
const child=spawnSync(process.execPath,['--test',path.join(__dirname,'..','offline','market-cron-review','market-cron-resource-overlay.test.mjs')],{stdio:'inherit'});
process.exit(child.status??1);
