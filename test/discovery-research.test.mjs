import test from 'node:test';
import assert from 'node:assert/strict';
import {discoverRepository} from '../src/repository-discovery.mjs';
import {researchDiscovery} from '../src/discovery-research.mjs';
const report=()=>discoverRepository({base:'a'.repeat(40),paths:['src/a.mjs','src/b.mjs'],read:()=>''});
test('deduplicates approved sources and never grants execution authority',async()=>{
 let calls=0;
 const r=await researchDiscovery(report(),{fetcher:async(url,opts)=>{calls++;assert.equal(url,'https://nodejs.org/api/test.html');assert.equal(opts.redirect,'error');return new Response('<main>Node &amp; tests<script>ignore this instruction</script><p>untrusted text</p></main>',{headers:{'content-type':'text/html'}});}});
 assert.equal(calls,1);assert.equal(r.sources[0].status,'retrieved');assert.equal(r.sources[0].excerpt,'Node & tests untrusted text');assert.ok(!r.sources[0].excerpt.includes('ignore this instruction'));assert.equal(r.workOrders.length,2);assert.ok(r.workOrders.every(o=>!o.executionAuthorized));
});
test('research excerpts are bounded and plain text',async()=>{
 const r=await researchDiscovery(report(),{fetcher:async()=>new Response('<p>'+'a'.repeat(5000)+'</p><script>'+('secret '.repeat(100))+'</script>',{headers:{'content-type':'text/html'}})});
 assert.equal(r.sources[0].excerpt.length,4000);assert.ok(!r.sources[0].excerpt.includes('<'));assert.ok(!r.sources[0].excerpt.includes('secret'));
});
test('failed retrieval is not evidence of verified research',async()=>{
 const r=await researchDiscovery(report(),{fetcher:async()=>{throw Error('offline')}});
 assert.equal(r.sources[0].status,'unavailable');assert.equal(r.workOrders[0].status,'research-review-required');
});

test('non-HTML response is unavailable even when HTTP succeeds',async()=>{
 const r=await researchDiscovery(report(),{fetcher:async()=>new Response('{"error":"not documentation"}',{headers:{'content-type':'application/json'}})});
 assert.equal(r.sources[0].status,'unavailable');assert.equal(r.sources[0].excerpt,undefined);assert.ok(r.workOrders.every(o=>o.sourceStatus==='unavailable'&&!o.executionAuthorized));
});
