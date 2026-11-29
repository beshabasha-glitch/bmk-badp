import {test} from 'node:test';
import assert from 'node:assert/strict';
import {engineeringTeam,selectEngineeringAgent,createEngineeringTeam} from '../src/engineering-team.mjs';
const job={repository:'owner/repo',baseSha:'a'.repeat(40),branch:'dev/badp-team',goal:'Fix a bounded defect'};
const project={id:'p',repository:job.repository,agentExecutionEnabled:true,allowedEngines:engineeringTeam.map(a=>a.id)};
const evidence=id=>({version:engineeringTeam.find(a=>a.id===id).version,repository:job.repository,baseSha:job.baseSha,projectId:'p',task:'patch',publicPayloadApproved:true,isolatedWorkspaceVerified:true,meteredGatewayVerified:true,zeroSpendVerified:true,pinnedBinaryVerified:true,networkAllowlistVerified:true,mode:'proposal-only',directProviderCredentials:false,repositoryWriteToken:false});
test('six roles registered without granting execution',()=>{assert.equal(engineeringTeam.length,6);assert.equal(selectEngineeringAgent({task:'patch',job,project,evidenceByEngine:{}}),null);});
test('selects qualified primary then qualified fallback before execution',()=>{
 const e={aider:evidence('aider'),opencode:evidence('opencode')};
 assert.equal(selectEngineeringAgent({task:'patch',job,project,evidenceByEngine:e}),'aider');
 assert.equal(selectEngineeringAgent({task:'patch',job,project,evidenceByEngine:{...e,aider:{...e.aider,zeroSpendVerified:false}}}),'opencode');
});
test('denies unapproved engines, direct credentials, stale bases and mismatched task',()=>{
 for(const e of [{cline:evidence('cline')},{aider:{...evidence('aider'),directProviderCredentials:true}},{aider:{...evidence('aider'),baseSha:'b'.repeat(40)}},{aider:{...evidence('aider'),task:'design'}}])
 assert.equal(selectEngineeringAgent({task:'patch',job,project,evidenceByEngine:e}),null);
});
test('dispatches once through existing review runner; never retries failed execution',async()=>{
 let calls=0;
 const team=createEngineeringTeam({projects:{get:async()=>project},verification:{get:async()=>({aider:evidence('aider'),opencode:evidence('opencode')})},runner:{run:async x=>{calls++;assert.equal(x.job.engine,'aider');throw Error('backend_failed');}}});
 await assert.rejects(team.run({projectId:'p',task:'patch',job}),/backend_failed/);assert.equal(calls,1);
});
test('rejects a publication result',async()=>{
 const team=createEngineeringTeam({projects:{get:async()=>project},verification:{get:async()=>({aider:evidence('aider')})},runner:{run:async()=>({stage:'published',published:true})}});
 await assert.rejects(team.run({projectId:'p',task:'patch',job}),/invalid_team_proposal/);
});
test('returns a qualified review-only proposal',async()=>{
 const team=createEngineeringTeam({projects:{get:async()=>project},verification:{get:async()=>({aider:evidence('aider')})},runner:{run:async()=>({stage:'review',published:false})}});
 assert.equal((await team.run({projectId:'p',task:'patch',job})).engine,'aider');
});
