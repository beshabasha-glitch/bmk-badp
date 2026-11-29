import {createOpenRouterFreeTransport} from './openrouter-free.mjs';
import {d1AiBudget} from './d1-ai-budget.mjs';
import {engineeringTeam} from './engineering-team.mjs';

// Host-side transport only. Never expose the provider key or DB to an agent.
// The caller must supply trusted project/task authorization, not agent assertions.
export function createTeamModelBoundary({db,apiKey,authorize,record,fetcher=fetch}={}){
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
   const send=createOpenRouterFreeTransport({apiKey,admission,publicSourceApproved:true,fetcher,onUsage:u=>{usage=u;}});
   let output;
   try{output=await send({messages,phase,jsonOutput:true});}
   catch(error){await record({...context,outcome:'failed',reportedCost:usage?.cost===0?0:null});throw error;}
   await record({...context,outcome:'accepted',reportedCost:0});
   return output;
  }finally{busy=false;}
 }});
}
