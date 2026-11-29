import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createOpenRouterFreeTransport} from '../src/openrouter-free.mjs';
const messages=[{role:'system',content:'JSON only'},{role:'user',content:'Public test'}];
const base={apiKey:'test-only',publicSourceApproved:true,admission:{reserve:async()=>({allowed:true})}};
const response=(cost,finish='stop',content='{}')=>new Response(JSON.stringify({usage:{cost},choices:[{finish_reason:finish,message:{content}}]}));
test('uses fixed free endpoint and zero price ceiling',async()=>{
 const run=createOpenRouterFreeTransport({...base,fetcher:async(url,opts)=>{
 assert.equal(url,'https://openrouter.ai/api/v1/chat/completions');assert.equal(opts.redirect,'error');
 const body=JSON.parse(opts.body);assert.equal(body.model,'openrouter/free');assert.equal(body.provider.max_price.prompt,0);assert.equal(body.provider.data_collection,'deny');return response(0);
 }});
 assert.equal(await run({messages}),'{}');
});
test('denies missing consent and quota before transport',async()=>{
 assert.throws(()=>createOpenRouterFreeTransport({...base,publicSourceApproved:false}),/cloud_not_authorized/);
 const run=createOpenRouterFreeTransport({...base,admission:{reserve:async()=>({allowed:false})},fetcher:async()=>assert.fail('network called')});
 await assert.rejects(run({messages}),/cloud_quota_denied/);
});
test('rejects cost or missing cost evidence without paid retry',async()=>{
 for(const cost of [0.01,undefined]){
 let calls=0;const run=createOpenRouterFreeTransport({...base,fetcher:async()=>{calls++;return response(cost);}});
 await assert.rejects(run({messages}),/cloud_cost_unverified/);assert.equal(calls,1);
 }
});

test('classifies bounded finish and content failures without retrying',async()=>{
 for(const [finish,content,expected] of [['length','{}','cloud_finish_unverified'],['stop',null,'cloud_content_unverified']]){
  let calls=0;const run=createOpenRouterFreeTransport({...base,fetcher:async()=>{calls++;return response(0,finish,content);}});
  await assert.rejects(run({messages}),new RegExp(expected));assert.equal(calls,1);
 }
});

test('maps HTTP failures to safe bounded reasons without reading response bodies or retrying',async()=>{
 for(const [status,expected] of [[401,'cloud_auth_rejected'],[403,'cloud_policy_rejected'],[429,'cloud_rate_limited'],[422,'cloud_request_rejected'],[503,'cloud_upstream_unavailable'],[418,'cloud_http_unexpected']]){
  let calls=0;let reserved=0;
  const run=createOpenRouterFreeTransport({...base,admission:{reserve:async()=>{reserved++;return {allowed:true};}},fetcher:async()=>{calls++;return new Response('private upstream detail',{status});}});
  await assert.rejects(run({messages}),new RegExp(expected));
  assert.equal(calls,1);assert.equal(reserved,1);
 }
});

test('reports a missing HTTP response body with a safe code',async()=>{
 const run=createOpenRouterFreeTransport({...base,fetcher:async()=>new Response(null,{status:200})});
 await assert.rejects(run({messages}),/cloud_response_body_missing/);
});
