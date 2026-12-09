'use strict';
// Run the exact committed browser/Worker code plus test-only writer ports.
const {spawnSync}=require('node:child_process');
const {readdirSync}=require('node:fs');
const path=require('node:path');
const folder=path.join(__dirname,'briefing-integrated');
const targets=readdirSync(folder).filter(x=>/\.test\.[cm]js$/.test(x)).map(x=>path.join(folder,x));
if(targets.length!==6)throw Error('BRIEFING_SUITE_INCOMPLETE');
const child=spawnSync(process.execPath,['--test',...targets],{stdio:'inherit'});
process.exit(child.status??1);
