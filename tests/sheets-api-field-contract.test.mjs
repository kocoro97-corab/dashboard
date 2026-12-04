import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createSheetsArchiveReader} from '../relay/private-original/sheets-archive-reader.mjs';
import {HEADER} from '../relay/private-original/sheets-archive-contract.mjs';
const {schemas}=JSON.parse(fs.readFileSync(new URL('./fixtures/sheets-get-field-schema.json',import.meta.url),'utf8'));
function validateMask(mask){
 let i=0;const paths=[];
 function selection(type,prefix=[]){
  for(;;){
   const match=/^[A-Za-z_][A-Za-z0-9_]*/.exec(mask.slice(i));assert.ok(match,'field name required');const name=match[0];i+=name.length;
   const property=schemas[type]?.properties[name];assert.ok(property,'unknown official field '+[...prefix,name].join('.'));
   if(mask[i]==='('){i++;selection(property.items?.$ref||property.$ref,[...prefix,name]);assert.equal(mask[i++],')','missing closing field-mask parenthesis')}
   else paths.push([...prefix,name].join('.'));
   if(mask[i]!==',')return; i++;
  }
 }
 selection('Spreadsheet');assert.equal(i,mask.length,'trailing field-mask text');return paths;
}
test('actual Sheets index URL uses balanced official fields and bounded ranges',async()=>{
 const id='SYNTHETIC_Archive_Spreadsheet_00001',folder='SYNTHETIC_Folder_000000000001';let checked=false;
 const reader=createSheetsArchiveReader({folderId:folder,spreadsheetId:id,sheetId:0,getToken:async()=>'synthetic-token',fetcher:async url=>{
  if(url.hostname==='www.googleapis.com')return Response.json({id,mimeType:'application/vnd.google-apps.spreadsheet',trashed:false,parents:[folder]});
  const paths=validateMask(url.searchParams.get('fields'));assert.ok(paths.includes('sheets.data.rowData.values.userEnteredValue'));assert.deepEqual(url.searchParams.getAll('ranges'),['Archive!A1:R1','Archive!A2:F91']);checked=true;
  return Response.json({spreadsheetId:id,sheets:[{properties:{sheetId:0,title:'Archive',gridProperties:{rowCount:91,columnCount:18}},data:[{rowData:[{values:HEADER.map(stringValue=>({userEnteredValue:{stringValue}}))}]},{startRow:1}]}]});
 }});
 const result=await reader({mode:'list'});assert.equal(result.success,true);assert.deepEqual(result.dates,[]);assert.ok(checked);
});
test('the exact malformed supplied mask is rejected before accepting a mock success',()=>{
 const bad="spreadsheetId,sheets(properties(sheetId,title,gridProperties(rowCount,columnCount)),data(startRow,startColumn,rowData(values(userEnteredValue)))";
 assert.throws(()=>validateMask(bad),/closing/);assert.doesNotThrow(()=>validateMask(bad+')'));
});
test('balanced masks with invalid API field paths are rejected',()=>{assert.throws(()=>validateMask('spreadsheetId,sheets(unknownField)'),/unknown official field/)});
