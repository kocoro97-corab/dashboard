'use strict';
// Trusted server defaults. Quote, index and FX/futures cadence are wired into optional collectors.
// Other policies expose the approved schedule for future integration; they do
// not change existing screen analysis TTLs or close-job schedules.
const MIN=60000;
const background=Object.freeze({priorityQuote:30*MIN,selectedQuote:60*MIN,marketIndex:30*MIN,fxFutures:30*MIN,newsDisclosure:30*MIN,sectorTheme:60*MIN,candidateDiscovery:60*MIN,swingCandidate:60*MIN,listingMaster:1440*MIN});
function quoteTtl(priority,foreground=false){if(!Number.isInteger(priority)||priority<0||priority>6||typeof foreground!=='boolean')throw Error('CADENCE_INPUT');return foreground?30000:priority<=1?background.priorityQuote:background.selectedQuote;}
export {background,quoteTtl};
export default Object.freeze({background,quoteTtl});
