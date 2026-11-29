import {createOpenRouterFreeTransport} from './openrouter-free.mjs';
import {createGroqTransport} from './groq-transport.mjs';
import {d1AiBudget} from './d1-ai-budget.mjs';
import {engineeringTeam} from './engineering-team.mjs';

// Host-side transport only. Never expose the provider key or DB to an agent.
// The caller must supply trusted project/task authorization, not agent assertions.
export function createTeamModelBoundary({db,apiKey,groqApiKey,groqFreeVerified=false,authorize,record,fetcher=fetch}={}){
 if(typeof authorize!=='function'||typeof record!=='function')throw Error('invalid_team_gateway_dependencies');
 const admission=d1AiBudget(db);
 let busy=false;
 return Object.freeze({async generate({engine,projectId,repository,baseSha,taskId,messages,phase}={}){
  if(busy)throw Error('team_gateway_busy');
  if(!engineeringTeam.some(a=>a.id===engine)||!['plan','patch','repair'].includes(phase)||typeof projectId!=='string'||!/^[a-zA-Z0-9_-]{1,128}$/.test(projectId)||typeof taskId!=='string'||!/^[a-zA-Z0-9_-]{1,128}$/.test(taskId)||!/^[a-f0-9]{40}$/.test(baseSha??'')||typeof repository!=='string'||!/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(repository))throw Error('invalid_team_gateway_request');
  busy=true;
  let usage;
  const context=Object.freeze({engine,projectId,repository,baseSha,taskId,phase});
  try{
   if(await authorize(context)!==true)throw Error('team_gateway_denied');
   const routes=[];
   const onUsage=u=>{usage=u;};
   if(typeof apiKey==='string'&&apiKey.trim())routes.push(['openrouter-free',()=>createOpenRouterFreeTransport({apiKey,admission,publicSourceApproved:true,fetcher,onUsage})]);
   if(groqFreeVerified===true&&typeof groqApiKey==='string'&&groqApiKey.trim())routes.push(['groq',()=>createGroqTransport({apiKey:groqApiKey,model:'openai/gpt-oss-20b',admission,freePlanVerified:true,publicSourceApproved:true,fetcher,onUsage})]);
   if(!routes.length)throw Error('team_provider_unconfigured');
   let last;
   for(const [provider,build] of routes){
    if(await authorize(context)!==true)throw Error('team_gateway_denied');
    usage=undefined;
    let output;
    try{output=await build()({messages,phase,jsonOutput:true});}
    catch(error){
     await record({...context,provider,outcome:'failed',reportedCost:usage?.cost===0?0:null});
     last=error;
     // Only transient availability or quota failures allow a second provider.
     // Security, cost and malformed-request failures stop the entire request.
     if(!/^(cloud_quota_denied|cloud_rate_limited|cloud_upstream_unavailable|cloud_unavailable|groq_quota_denied|groq_rate_limit|groq_unavailable)$/.test(error.message))throw error;
     continue;
    }
    await record({...context,provider,outcome:'accepted',reportedCost:provider==='openrouter-free'?0:null});
    return output;
   }
   throw last;
  }finally{busy=false;}
 }});
}
