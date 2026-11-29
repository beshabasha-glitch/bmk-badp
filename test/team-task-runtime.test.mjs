import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createTeamTaskRuntime} from '../src/team-task-runtime.mjs';
const base='a'.repeat(40),path='src/example.mjs',old='export const add = n => n + 1;',replacement='export const add = n => n + 2;';
const job={repository:'owner/repo',baseSha:base,branch:'dev/badp-example',goal:'Fix bounded addition'};
const project={id:'p',repository:job.repository,agentExecutionEnabled:true,allowedEngines:['aider']};
const task={id:'t',project,job,task:'patch',status:'running',publicSourceApproved:true,verifierAvailable:true,allowedPaths:[path],snapshot:new Map([[path,old]]),evidenceByEngine:{aider:{version:'0.86.2',repository:job.repository,baseSha:base,projectId:'p',task:'patch',publicPayloadApproved:true,isolatedWorkspaceVerified:true,meteredGatewayVerified:true,zeroSpendVerified:true,pinnedBinaryVerified:true,networkAllowlistVerified:true,mode:'proposal-only',directProviderCredentials:false,repositoryWriteToken:false}}};
function fixture({load,passed=true,output={patches:[{path,content:replacement}]}}={}){
 let calls=0,reads=0,checks=0;const records=[];
 const runtime=createTeamTaskRuntime({apiKey:'fixture-key',db:{prepare:()=>({bind:()=>({run:async()=>({meta:{changes:1}})})})},loadAuthorizedTask:async()=>{reads++;return load?load(reads):task;},record:async r=>records.push(r),fetcher:async(url,options)=>{calls++;const body=JSON.parse(options.body);assert.equal(body.model,'openrouter/free');assert.deepEqual(body.response_format.json_schema.schema.required,['patches']);return new Response(JSON.stringify({usage:{cost:0},choices:[{finish_reason:'stop',message:{content:JSON.stringify(output)}}]}));},verify:async({proposal,proposalDigest})=>{checks++;return {proposalDigest,baseCommit:proposal.baseCommit,isolated:true,networkDisabled:true,secretsAbsent:true,checks:['syntax','tests','scope'].map(name=>({name,passed}))};}});
 return {run:()=>runtime.run({projectId:'p',taskId:'t'}),stats:()=>({calls,reads,checks}),records};
}
test('one authorized model proposal reaches independent review',async()=>{const f=fixture();const r=await f.run();assert.equal(r.executionKind,'host-model-proposal');assert.equal(r.engine,'aider');assert.equal(r.stage,'review');assert.equal(r.published,false);assert.equal(r.proposal.files[0].content,replacement);assert.deepEqual(f.stats(),{calls:1,reads:3,checks:1});});
test('revoked or changed task cannot reach model',async()=>{for(const changed of [{status:'paused'},{publicSourceApproved:false},{job:{...job,goal:'changed'}},{snapshot:new Map([[path,'changed']])},{task:'design'},{job:{...job,branch:'dev/badp-other'}}]){const f=fixture({load:n=>n===1?task:{...task,...changed}});await assert.rejects(f.run(),/team_gateway_denied/);assert.equal(f.stats().calls,0);}});
test('failed independent checks block proposal',async()=>{const f=fixture({passed:false});const r=await f.run();assert.equal(r.stage,'blocked');assert.equal(r.published,false);});
test('unexpected model output never reaches verifier',async()=>{const f=fixture({output:{content:replacement,path:'other.mjs'}});await assert.rejects(f.run(),/invalid_task_proposal/);assert.equal(f.stats().checks,0);});

test('rejects an otherwise valid patch for a different file',async()=>{const f=fixture({output:{patches:[{path:'src/other.mjs',content:replacement}]}});await assert.rejects(f.run(),/invalid_task_proposal/);assert.equal(f.stats().checks,0);});

test('authorization revoked between initial check and provider dispatch stops network',async()=>{const f=fixture({load:n=>n<3?task:{...task,status:'paused'}});await assert.rejects(f.run(),/team_gateway_denied/);assert.deepEqual(f.stats(),{calls:0,reads:3,checks:0});});
