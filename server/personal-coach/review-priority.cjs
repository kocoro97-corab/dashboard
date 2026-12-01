'use strict';
// Host-only review ordering, not predicted return or an executable allocation.
// `group` is the eligible, independently attested group selected by buildPlans.
const order=Object.freeze({'risk-review':0,'holding-review':1,'positive-history':2,'preferred-unverified':3,'insufficient-history':4,'watch-only':5,'nonpositive-history':6});
function priority(plan,group){
 if(['reduce-review','exit-review'].includes(plan.action))return 'risk-review';
 if(plan.action==='hold-review')return 'holding-review';
 if(plan.action==='watch')return 'watch-only';
 if(group){return BigInt(group.netPnlMinor)>0n?'positive-history':'nonpositive-history';}
 return plan.preferenceMatch===true?'preferred-unverified':'insufficient-history';
}
const cohort=p=>JSON.stringify([p.scope,p.currency,p.horizon,p.marketRegime]);
function rankReviewPlans(entries){
 // Preserve positions of different cohorts. Sort only within a comparable cohort.
 // Compare exact ratios, not rounded bps, and use preference only as a tie-break.
 const groups=new Map();
 const rows=entries.map(({plan,group},index)=>({plan:{...plan,reviewPriority:priority(plan,group)},group,index}));
 for(const row of rows){const k=cohort(row.plan);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(row);}
 for(const g of groups.values())g.sort((a,b)=>{
  const d=order[a.plan.reviewPriority]-order[b.plan.reviewPriority];if(d)return d;
  if(a.plan.reviewPriority==='positive-history'){
   const cross=BigInt(a.group.netPnlMinor)*BigInt(b.group.matchedCostMinor)-BigInt(b.group.netPnlMinor)*BigInt(a.group.matchedCostMinor);
   if(cross!==0n)return cross>0n?-1:1;
   const p=Number(b.plan.preferenceMatch===true)-Number(a.plan.preferenceMatch===true);if(p)return p;
  }
  return a.index-b.index;
 });
 const cursors=new Map();return rows.map(row=>{const k=cohort(row.plan),i=cursors.get(k)||0;cursors.set(k,i+1);return groups.get(k)[i].plan;});
}
module.exports=Object.freeze({rankReviewPlans});
