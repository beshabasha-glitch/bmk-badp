import {authorizeOpenCode} from './opencode-admission.mjs';
import {validateRepositoryJob} from './repository-policy.mjs';

// Inventory is descriptive, never a grant of authority.
export const engineeringTeam=Object.freeze([
 {id:'opencode',role:'general-development',version:'1.19.6',tasks:['patch','design','inspect']},
 {id:'aider',role:'focused-code-fix',version:'0.86.2',tasks:['patch','bugfix']},
 {id:'openhands',role:'complex-engineering',version:'1.16.0',tasks:['design','patch']},
 {id:'goose',role:'automation',version:'1.61.1',tasks:['automation','inspect']},
 {id:'cline',role:'application-development',version:'3.0.76',tasks:['patch','design']},
 {id:'sweagent',role:'defect-resolution',version:'1.1.0',tasks:['bugfix','patch']}
].map(a=>Object.freeze({...a,tasks:Object.freeze(a.tasks)})));

const preferences=Object.freeze({
 patch:['aider','opencode','cline','openhands','sweagent'],
 bugfix:['aider','sweagent','opencode'],
 design:['openhands','opencode','cline'],
 inspect:['opencode','goose'],
 automation:['goose']
});

// Only the current repository policy can authorize an engine. Evidence must
// originate in a trusted host-side verifier, not a task or model response.
export function selectEngineeringAgent({task,job,project,evidenceByEngine}={}){
 if(!Object.hasOwn(preferences,task)||!project||project.agentExecutionEnabled!==true||
    project.repository!==job?.repository||!Array.isArray(project.allowedEngines))return null;
 for(const id of preferences[task]){
  if(!project.allowedEngines.includes(id))continue;
  try{validateRepositoryJob({...job,engine:id});}catch{continue;}
  const e=evidenceByEngine?.[id];
  if(!e||e.version!==engineeringTeam.find(a=>a.id===id).version||
     e.repository!==job.repository||e.baseSha!==job.baseSha||
     e.projectId!==project.id||e.task!==task||authorizeOpenCode(e).allowed!==true)continue;
  return id;
 }
 return null;
}

// Inject host-controlled projects, evidence and the existing isolated runner.
// No execution fallback after a task starts; a failure returns to governance.
export function createEngineeringTeam({projects,verification,runner}={}){
 if(typeof projects?.get!=='function'||typeof verification?.get!=='function'||typeof runner?.run!=='function')throw Error('invalid_team_dependencies');
 let busy=false;
 return Object.freeze({
  async run({projectId,task,job}={}){
   if(typeof projectId!=='string'||!/^[a-zA-Z0-9_-]{1,128}$/.test(projectId))throw Error('invalid_project');
   if(busy)throw Error('team_busy');
   busy=true;
   try{
    const project=await projects.get(projectId);
    if(project?.id!==projectId)throw Error('team_execution_denied');
    const evidenceByEngine=await verification.get({projectId,task,repository:job?.repository,baseSha:job?.baseSha});
    const engine=selectEngineeringAgent({task,job,project,evidenceByEngine});
    if(!engine)throw Error('no_qualified_engine');
    const proposal=await runner.run({projectId,job:{...job,engine}});
    if(proposal?.published!==false||proposal?.stage!=='review')throw Error('invalid_team_proposal');
    return Object.freeze({...proposal,engine});
   }finally{busy=false;}
  }
 });
}
