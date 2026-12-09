'use strict';
// Build-time composition for the existing development collection host.
// No active Worker entry point imports this module; enablement is separate.
const {createIndexD1Project}=require('./market-index-d1-project.cjs');
const {createIndexProjection}=require('../../server/market-index-projection-run-v1.cjs');
const {indexGrantMatches}=require('../../server/market-index-snapshot-handoff-v1.cjs');
function createDevIndexProjection({env,storage,authorize,reserveExistingWrite,now=Date.now}={}){
 if(env?.MYINVEST_SAVED_INDEX_WRITE!=='true')return null;
 if(typeof env?.MARKET_D1?.prepare!=='function'||typeof authorize!=='function'||typeof reserveExistingWrite!=='function')throw Error('INDEX_DEV_HOST');
 return createIndexProjection({storage,authorize,now,createProject:({signal})=>createIndexD1Project({
  db:env.MARKET_D1,signal,now,consumeWriteBudget:reserveExistingWrite,
  authorizeCommit:async({key:_,...scope},opts)=>indexGrantMatches(await authorize(Object.freeze(scope),opts),scope,now())
 })});
}
module.exports=Object.freeze({createDevIndexProjection});
