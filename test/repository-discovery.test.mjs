import test from 'node:test';
import assert from 'node:assert/strict';
import {discoverRepository} from '../src/repository-discovery.mjs';
const base='a'.repeat(40);
test('inventory ranks actionable hypotheses without granting authority',()=>{
 const paths=['src/alpha.mjs','src/beta.mjs','test/beta.test.mjs','.github/workflows/ci.yml'];
 const read=()=> 'steps:\n  - uses: actions/setup-node@v4\n';
 const r=discoverRepository({base,paths,read});
 assert.deepEqual(r.findings.map(x=>x.kind),['mutable-action-reference','test-inventory']);
 assert.ok(r.findings.every(x=>!x.executionAuthorized&&x.status==='review-required'));
 assert.deepEqual(r,discoverRepository({base,paths:[...paths].reverse(),read}));
});
test('pinned actions and matching test names do not trigger these heuristics',()=>{
 const r=discoverRepository({base,paths:['src/a.mjs','test/a.test.mjs','.github/workflows/ci.yml'],read:()=> '  - uses: actions/checkout@'+'b'.repeat(40)});
 assert.equal(r.findings.length,0);
});
test('does not report a missing direct test when another test imports the module',()=>{
 const paths=['src/approvals.mjs','test/routing-approval.test.mjs'];
 const r=discoverRepository({base,paths,read:p=>p==='test/routing-approval.test.mjs'?"import {approve} from '../src/approvals.mjs';":''});
 assert.deepEqual(r.findings,[]);
});
test('still reports an unreferenced module without a conventional test',()=>{
 const r=discoverRepository({base,paths:['src/uncovered.mjs','test/other.test.mjs'],read:()=>"import test from 'node:test';"});
 assert.equal(r.findings.length,1);assert.equal(r.findings[0].path,'src/uncovered.mjs');
});
test('rejects invalid base and oversized inventory',()=>{
 assert.throws(()=>discoverRepository({base:'bad',paths:[],read:()=>''}));
 assert.throws(()=>discoverRepository({base,paths:Array(10001).fill('x'),read:()=>''}));
});
test('caps aggregate test inventory bytes',()=>{
 const paths=Array.from({length:63},(_,i)=>`test/${i}.test.mjs`);
 assert.throws(()=>discoverRepository({base,paths,read:()=> 'x'.repeat(128000)}),/invalid_test_inventory/);
});
