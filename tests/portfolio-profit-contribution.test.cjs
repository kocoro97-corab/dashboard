'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {build}=require('../js/account-overview.js'),{analyze}=require('../js/work-portfolio.js');
const window={};vm.runInNewContext(fs.readFileSync('js/page-accounts.js','utf8'),{window,DashboardPages:{register(){}}});
const project=window.MYInvestPortfolioProfitContributionV1.project;
const row=(identity,profitKrw,extra={})=>({identity,verified:true,code:identity,market:'domestic',currency:'KRW',profitKrw,valueKrw:1000,...extra});
test('offsetting gain and loss do not divide by zero or imply net return contribution',()=>{
 const snap={complete:true,combined:[row('A',100),row('B',-100),row('C',0)]};const before=JSON.stringify(snap);
 const p=project(snap);assert.equal(p.absolute,200);assert.equal(p.gains,100);assert.equal(p.losses,-100);
 assert.deepEqual(JSON.parse(JSON.stringify(p.rows.map(r=>r.share))),[0.5,0.5,0]);assert.equal(p.partial,false);assert.equal(JSON.stringify(snap),before);
});
test('missing, draft, unverified and partial rows cannot enter the denominator; zero stays zero',()=>{
 const p=project({complete:false,combined:[row('A',100),row('B',-900,{draft:true}),row('C',null),row('D',200,{verified:false}),row('E',300,{partial:true}),row('F',50,{valueKrw:null})]});
 assert.equal(p.included,1);assert.equal(p.excluded,5);assert.equal(p.absolute,100);assert.equal(p.rows[0].share,1);assert.equal(p.partial,true);
 const z=project({complete:true,combined:[row('A',0)]});assert.equal(z.rows[0].profitKrw,0);assert.equal(z.rows[0].share,null);
 assert.equal(project({}).rows.length,0);
});
test('actual account projection preserves separate identity and currency, uses broker KRW profit',()=>{
 const account={domestic:{holdings:[]},overseas:{holdings:[{code:'TEST',name:'Synthetic',instrumentId:'US:XNAS:TEST',currency:'USD',quantity:1,evalAmount:6000,profit:1000},{code:'TEST',name:'Synthetic',instrumentId:'US:XNAS:TEST',currency:'EUR',quantity:1,evalAmount:5000,profit:-500}]}};
 const snap=build({accounts:[account],nhLoaded:true,externalLoaded:true,analyze});
 const p=project(snap);assert.equal(p.included,2);assert.equal(p.absolute,1500);assert.equal(p.rows[0].profitKrw,1000);
 assert.match(p.rows[0].label,/USD/);assert.match(p.rows[1].label,/EUR/);
});
