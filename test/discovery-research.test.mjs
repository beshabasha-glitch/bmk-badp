import test from 'node:test';
import assert from 'node:assert/strict';
import {discoverRepository} from '../src/repository-discovery.mjs';
import {researchDiscovery} from '../src/discovery-research.mjs';
const report=()=>discoverRepository({base:'a'.repeat(40),paths:['src/a.mjs','src/b.mjs'],read:()=>''});
test('deduplicates approved sources and never grants execution authority',async()=>{
 let calls=0;
 const r=await researchDiscovery(report(),{fetcher:async(url,opts)=>{calls++;assert.equal(url,'https://nodejs.org/api/test.html');assert.equal(opts.redirect,'error');return new Response('untrusted text');}});
 assert.equal(calls,1);assert.equal(r.sources[0].status,'retrieved');assert.equal(r.workOrders.length,2);assert.ok(r.workOrders.every(o=>!o.executionAuthorized));
});
test('failed retrieval is not evidence of verified research',async()=>{
 const r=await researchDiscovery(report(),{fetcher:async()=>{throw Error('offline')}});
 assert.equal(r.sources[0].status,'unavailable');assert.equal(r.workOrders[0].status,'research-review-required');
});
