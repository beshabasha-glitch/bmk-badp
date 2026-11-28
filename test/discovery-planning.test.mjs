import test from 'node:test';
import assert from 'node:assert/strict';
import {discoverRepository} from '../src/repository-discovery.mjs';
import {planDiscovery} from '../src/discovery-planning.mjs';
const base='a'.repeat(40);
const report=()=>discoverRepository({base,paths:['src/a.mjs','.github/workflows/ci.yml'],read:()=>'- uses: actions/checkout@v4'});
test('produces stable prioritized research work orders without execution authority',()=>{
 const r=report(),p=planDiscovery(r);
 assert.equal(p.length,2);assert.equal(p[0].risk,'high');
 assert.equal(p[0].research,'https://docs.github.com/en/actions/reference/security/secure-use');
 assert.ok(p.every(x=>x.executionAuthorized===false&&x.status==='research-required'));
 assert.deepEqual(p,planDiscovery(r));
});
test('rejects forged authority, stale base, duplicate and unknown findings',()=>{
 for(const mutate of [r=>r.findings[0].executionAuthorized=true,r=>r.findings[0].base='b'.repeat(40),r=>r.findings.push(r.findings[0]),r=>r.findings[0].kind='unknown']){
 const r=report();mutate(r);assert.throws(()=>planDiscovery(r));
 }
});
