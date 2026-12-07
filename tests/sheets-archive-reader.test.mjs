import {test} from 'node:test';import assert from 'node:assert/strict';import {HEADER,encodeRow} from '../relay/private-original/sheets-archive-contract.mjs';import {createSheetsArchiveReader,createCombinedArchiveReader} from '../relay/private-original/sheets-archive-reader.mjs';
const folder='syntheticArchiveFolder0001',id='syntheticProductionSheet0001',now=Date.parse('2026-12-03T02:00:00Z'),day='2026-12-03';
const content='\uFEFF한글\r\n=literal\n<Chart content={{"chartType":"bar"}}/>\n'.repeat(450);const row=await encodeRow(day,content,now-1000,now);row[1]='VERIFIED';
const cells=a=>({values:a.map(stringValue=>({userEnteredValue:{stringValue}}))});
function fixture({data=row,manifest=data.slice(0,6),parent=folder,formula=false,header=HEADER,gridRows=91,duplicate=false,http=200,change=false}={}){let calls=[];const reader=createSheetsArchiveReader({folderId:folder,spreadsheetId:id,sheetId:4,getToken:async()=> 'synthetic-token',now:()=>now,fetcher:async(url,opts)=>{calls.push(url);assert.equal(opts.method,'GET');assert.equal(opts.redirect,'manual');assert.equal(opts.headers.Authorization,'Bearer synthetic-token');if(url.hostname==='www.googleapis.com')return Response.json({id,mimeType:'application/vnd.google-apps.spreadsheet',parents:[parent],trashed:false});assert.equal(url.hostname,'sheets.googleapis.com');if(http!==200)return new Response('',{status:http});const ranges=url.searchParams.getAll('ranges'),list=ranges.length===2;const rr=cells(data);if(formula)rr.values[6]={userEnteredValue:{formulaValue:'=1+1'}};if(change)rr.values[0]={userEnteredValue:{stringValue:'2026-12-02'}};const blocks=list?[{startRow:0,rowData:[cells(header)]},{startRow:1,rowData:[cells(manifest),...(duplicate?[cells(manifest)]:[])]}]:[{startRow:1,rowData:[rr]}];return Response.json({spreadsheetId:id,sheets:[{properties:{sheetId:4,title:'Archive',gridProperties:{rowCount:gridRows,columnCount:18}},data:blocks}]})}});return {reader,calls}}
test('list loads only bounded manifest, never full content',async()=>{const {reader,calls}=fixture();const x=await reader({mode:'list'});assert.equal(x.success,true);assert.deepEqual(x.dates,[day]);assert.equal(calls.length,2);assert.deepEqual(calls[1].searchParams.getAll('ranges'),['Archive!A1:R1','Archive!A2:F91']);assert.ok(!x.report)});
test('selected long original exact and private',async()=>{const {reader,calls}=fixture();const x=await reader();assert.equal(x.report.content,content);assert.equal(x.report.contentSha256,row[4]);assert.equal(x.private,true);assert.equal(x.cacheable,false);assert.equal(calls.length,3);assert.ok(!JSON.stringify(x).includes(id));});
test('pending reserved but invisible',async()=>{const data=[...row];data[1]='PENDING';const {reader}=fixture({data});const l=await reader({mode:'list'});assert.deepEqual(l.dates,[]);assert.deepEqual(l.reservedDates,[day]);assert.equal((await reader()).code,'PRIVATE_BRIEFING_NOT_FOUND')});
for(const [name,opts] of [['wrong parent',{parent:'other'}],['wrong grid size',{gridRows:92}],['wrong header',{header:['bad']}],['formula cell',{formula:true}],['changed manifest',{change:true}],['API denial',{http:403}],['duplicate date',{duplicate:true}],['corrupted text',{data:row.map((v,i)=>i===6?v+'x':v)}]])test(name+' held',async()=>{assert.equal((await fixture(opts).reader()).success,false)});
const legacy=(dates,report={date:'2026-12-02',content:'legacy',contentSha256:'a'.repeat(64)})=>async({mode})=>mode==='list'?{success:true,dates}:{success:true,report};
test('merge legacy and sheet, no internal metadata leaks',async()=>{const combined=createCombinedArchiveReader({legacy:legacy(['2026-12-02']),sheets:fixture().reader});const l=await combined({mode:'list'});assert.deepEqual(l.dates,[day,'2026-12-02']);assert.equal(l.reservedDates,undefined);assert.equal((await combined()).report.content,content);assert.equal((await combined({mode:'date',date:'2026-12-02'})).report.content,'legacy')});
test('cross-source duplicate even pending held',async()=>{const data=[...row];data[1]='PENDING';const combined=createCombinedArchiveReader({legacy:legacy([day]),sheets:fixture({data}).reader});assert.equal((await combined()).code,'PRIVATE_BRIEFING_DUPLICATE_DATE')});
test('legacy capped list fails closed',async()=>{const combined=createCombinedArchiveReader({legacy:legacy(Array(90).fill('2026-12-02')),sheets:fixture().reader});assert.equal((await combined()).code,'PRIVATE_BRIEFING_ARCHIVE_LIMIT')});
test('unavailable sheet does not silently fall back',async()=>{const combined=createCombinedArchiveReader({legacy:legacy(['2026-12-02']),sheets:fixture({http:403}).reader});assert.equal((await combined()).success,false)});
test('merged selected sheet reuses one manifest, avoids two physical requests',async()=>{
 const {reader,calls}=fixture();let legacyCalls=0;const l=async()=>{legacyCalls++;return {success:true,dates:['2026-12-02']}};
 const combined=createCombinedArchiveReader({legacy:l,sheets:reader});const r=await combined();assert.equal(r.report.content,content);assert.equal(calls.length,3);assert.equal(legacyCalls,1);assert.equal(calls.filter(u=>u.searchParams.getAll('ranges').length===2).length,1);
});
test('request isolation: consecutive calls fetch fresh metadata and manifest',async()=>{
 const {reader,calls}=fixture();const combined=createCombinedArchiveReader({legacy:legacy(['2026-12-02']),sheets:reader});assert.equal((await combined()).success,true);assert.equal((await combined()).success,true);assert.equal(calls.length,6);
});
test('snapshot is single-use for content and manifest arrays immutable',async()=>{
 const {reader,calls}=fixture();const s=await reader.snapshot();assert.throws(()=>s.list.dates.push('2026-12-02'));assert.equal((await s.readSelected(day)).report.content,content);assert.equal((await s.readSelected(day)).success,false);assert.equal(calls.length,3);
});
test('merged snapshot retains manifest fence and refuses changed row',async()=>{
 const {reader,calls}=fixture({change:true});const combined=createCombinedArchiveReader({legacy:legacy(['2026-12-02']),sheets:reader});assert.equal((await combined()).success,false);assert.equal(calls.length,3);
});
test('list does not invoke body fetch; pending collision remains held',async()=>{
 const data=[...row];data[1]='PENDING';const {reader,calls}=fixture({data});const combined=createCombinedArchiveReader({legacy:legacy([day]),sheets:reader});assert.equal((await combined()).code,'PRIVATE_BRIEFING_DUPLICATE_DATE');assert.equal(calls.length,2);
});
test('legacy selection never loads sheet body',async()=>{
 const {reader,calls}=fixture();const combined=createCombinedArchiveReader({legacy:legacy(['2026-12-02']),sheets:reader});assert.equal((await combined({mode:'date',date:'2026-12-02'})).report.content,'legacy');assert.equal(calls.length,2);
});

for(const ts of ['2026-12-03T01:59:59Z','2026-12-03T01:59:59+00:00','2026-12-03T01:59:59.000123+00:00'])test('manifest and selected row accept the same valid UTC writer syntax: '+ts,async()=>{
 const data=[...row];data[2]=ts;const {reader,calls}=fixture({data});const out=await reader({mode:'latest'});assert.equal(out.success,true);assert.equal(out.report.content,content);assert.equal(out.report.contentSha256,data[4]);assert.equal(calls.length,3);assert.equal(data[2],ts);
});

test('latest prefers the VERIFIED sheet date over a newer legacy date without reading the legacy body',async()=>{const l=legacy(['2026-12-04']);const f=fixture();const result=await createCombinedArchiveReader({legacy:l,sheets:f.reader})({mode:'latest'});assert.deepEqual(result.dates,['2026-12-04',day]);assert.equal(result.latestVerifiedDate,day);assert.equal(result.report.date,day);assert.equal(result.archiveStorage,'google-sheets');assert.equal(f.calls.length,3)});
