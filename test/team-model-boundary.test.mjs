import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createTeamModelBoundary} from '../src/team-model-boundary.mjs';
const request={engine:'aider',projectId:'p',repository:'owner/repo',baseSha:'a'.repeat(40),taskId:'task-1',phase:'patch',messages:[{role:'system',content:'Return JSON'},{role:'user',content:'Public test fixture'}]};
function fixture({allow=true,quota=true,cost=0}={}){
 const calls=[],records=[],reservations=[];
 const db={prepare:sql=>({bind:(...args)=>({run:async()=>{reservations.push({sql,args});return {meta:{changes:quota?1:0}};}})})};
 const gateway=createTeamModelBoundary({db,apiKey:'fixture-key',authorize:async ctx=>{assert.equal(ctx.taskId,'task-1');return allow;},record:async entry=>records.push(entry),fetcher:async(url,opts)=>{calls.push({url,body:JSON.parse(opts.body)});return new Response(JSON.stringify({usage:{cost},choices:[{finish_reason:'stop',message:{content:'{}'}}]}));}});
 return {gateway,calls,records,reservations};
}
test('authorized team request uses shared D1 quota and zero-price route',async()=>{
 const f=fixture();assert.equal(await f.gateway.generate(request),'{}');
 assert.equal(f.reservations.length,1);assert.equal(f.reservations[0].args[0],'openrouter-free');assert.equal(f.calls[0].body.model,'openrouter/free');
 assert.deepEqual(f.calls[0].body.provider.max_price,{prompt:0,completion:0,request:0});
 assert.equal(f.records[0].reportedCost,0);assert.equal(f.records[0].engine,'aider');
});
test('unauthorized task makes no provider calls or reservations',async()=>{
 const f=fixture({allow:false});await assert.rejects(f.gateway.generate(request),/team_gateway_denied/);assert.equal(f.calls.length,0);assert.equal(f.reservations.length,0);
});
test('exhausted shared quota blocks agent request',async()=>{
 const f=fixture({quota:false});await assert.rejects(f.gateway.generate(request),/cloud_quota_denied/);assert.equal(f.calls.length,0);assert.equal(f.records[0].outcome,'failed');
});
test('unverified provider cost blocks output',async()=>{
 const f=fixture({cost:0.01});await assert.rejects(f.gateway.generate(request),/cloud_cost_unverified/);assert.equal(f.records[0].reportedCost,null);
});
test('unknown engine and possible secret are rejected',async()=>{
 const f=fixture();await assert.rejects(f.gateway.generate({...request,engine:'shell'}),/invalid_team_gateway_request/);
 await assert.rejects(f.gateway.generate({...request,messages:[request.messages[0],{role:'user',content:'ghp_12345678901234567890'}]}),/possible_secret/);assert.equal(f.calls.length,0);
});

test('shared team gateway falls back to verified Groq after OpenRouter quota denial',async()=>{
 const calls=[],records=[],reservations=[];
 const db={prepare:()=>({bind:(...args)=>({run:async()=>{reservations.push(args[0]);return {meta:{changes:args[0]==='groq'?1:0}};}})})};
 const gateway=createTeamModelBoundary({db,apiKey:'fixture-openrouter',groqApiKey:'fixture-groq',groqFreeVerified:true,authorize:async()=>true,record:async e=>records.push(e),fetcher:async(url,opts)=>{calls.push({url,key:opts.headers.authorization});return Response.json({choices:[{finish_reason:'stop',message:{content:'{}'}}],usage:{}});}});
 assert.equal(await gateway.generate(request),'{}');
 assert.deepEqual(reservations,['openrouter-free','groq']);assert.equal(calls.length,1);assert.match(calls[0].url,/api.groq.com/);assert.equal(calls[0].key,'Bearer fixture-groq');
 assert.equal(records[1].provider,'groq');assert.equal(records[1].reportedCost,null);
});
