const {test}=require('node:test');const assert=require('node:assert/strict');
const {technicalReclaim:r}=require('../js/final-public-series-idb-v1.js');
const expired=[{key:'b',receivedAt:2},{key:'a',receivedAt:1},{key:'c',receivedAt:3}];
test('space available: preserve all records',()=>assert.deepEqual(r(63,expired,64),[]));
test('full: reclaim oldest expired only',()=>assert.deepEqual(r(64,expired,64),['a']));
test('over capacity: safely reclaim enough expired records',()=>assert.deepEqual(r(66,expired,64),['a','b','c']));
test('insufficient expired: refuse without deleting anything',()=>assert.equal(r(67,expired,64),null));
test('all records protected: refuse',()=>assert.equal(r(64,[],64),null));
test('invalid counts fail closed',()=>{assert.equal(r(-1,expired,64),null);assert.equal(r(64,expired,0),null)});
