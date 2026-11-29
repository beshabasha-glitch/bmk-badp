import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createEngineeringTeam,engineeringTeam} from '../src/engineering-team.mjs';
import {createAgentExecution} from '../src/agent-execution.mjs';
const job={repository:'owner/repo',baseSha:'a'.repeat(40),branch:'dev/badp-integration',goal:'Add a bounded test'};
const project={id:'p',repository:job.repository,agentExecutionEnabled:true,allowedEngines:['aider','opencode']};
const projects={get:async()=>project};
const evidence={version:engineeringTeam.find(a=>a.id==='aider').version,repository:job.repository,baseSha:job.baseSha,projectId:'p',task:'patch',publicPayloadApproved:true,isolatedWorkspaceVerified:true,meteredGatewayVerified:true,zeroSpendVerified:true,pinnedBinaryVerified:true,networkAllowlistVerified:true,mode:'proposal-only',directProviderCredentials:false,repositoryWriteToken:false};
test('team dispatch integrates with real execution policy and independent review interface using fixture backend',async()=>{
 let calls=0,reviews=0;
 const runner=createAgentExecution({projects,backend:{execute:async spec=>{
  calls++;assert.equal(spec.engine,'aider');assert.equal(spec.policy.network,'deny');assert.equal(spec.policy.credentials,'none');assert.equal(spec.policy.publish,false);
  return {headSha:'b'.repeat(40),artifactId:'fixture'};
 }},review:async x=>{reviews++;return {baseSha:x.baseSha,headSha:x.headSha};}});
 const team=createEngineeringTeam({projects,runner,verification:{get:async()=>({aider:evidence})}});
 const result=await team.run({projectId:'p',task:'patch',job});
 assert.equal(result.engine,'aider');assert.equal(result.stage,'review');assert.equal(result.published,false);assert.equal(calls,1);assert.equal(reviews,1);
});
test('missing host evidence blocks dispatch before backend',async()=>{
 const runner=createAgentExecution({projects,backend:{execute:async()=>assert.fail('unexpected execution')},review:async()=>assert.fail('unexpected review')});
 const team=createEngineeringTeam({projects,runner,verification:{get:async()=>({})}});
 await assert.rejects(team.run({projectId:'p',task:'patch',job}),/no_qualified_engine/);
});
