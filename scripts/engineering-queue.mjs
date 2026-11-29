import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync, writeFileSync} from 'node:fs';
import {randomUUID,createHash} from 'node:crypto';
import {discoverDashboardRecipe, path as dashboardPath, source, transform} from './engineering-transform.mjs';
import {candidate, generate, hasGap, research, targets} from './locale-engineering.mjs';
import {dashboardTaskContract,eligibleDashboardTasks,generateDashboardCandidate,materializeDashboardCandidate} from '../src/dashboard-task-engineering.mjs';
import {authorizeDashboardTask,validateDashboardAuthorization} from '../src/engineering-authorization.mjs';
import {waitForPullRequestCheck} from '../src/pull-request-gate.mjs';
import {groqFreePlanVerified} from '../src/provider-readiness.mjs';
let path = dashboardPath;
let paths = [dashboardPath];
let table = 'engineering_queue';

const repository = 'bmkamel/bmk-badp';
assert.equal(process.env.GITHUB_REPOSITORY, repository);
assert.equal(process.env.GITHUB_REF, 'refs/heads/main');
const mode = process.argv[2];
const run = process.env.GITHUB_RUN_ID;
assert.match(run, /^\d+$/);
const file = process.env.RUNNER_TEMP+'/engineering-candidate.json';
const cf = process.env.CF_TOKEN;
const gh = process.env.GH_TOKEN;
const base = execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
const readBase = () => execFileSync('git',['show',base+':'+path],{encoding:'utf8'});
const workflowUrl = 'https://github.com/'+repository+'/actions/runs/'+run;
const delay = ms => new Promise(resolve=>setTimeout(resolve,ms));

async function request(url, token, method, body) {
  const response = await fetch(url,{method,redirect:'error',signal:AbortSignal.timeout(12000),
    headers:{Authorization:'Bearer '+token,Accept:'application/json','Content-Type':'application/json'},
    body:body===undefined?undefined:JSON.stringify(body)});
  if (!response.ok) throw Error('api_'+method+'_'+response.status);
  return response.status === 204 ? null : response.json();
}
const github = (endpoint, method='GET', body) => request('https://api.github.com/repos/'+repository+endpoint,gh,method,body);
async function statement(sql,...params) {
  const data = await request('https://api.cloudflare.com/client/v4/accounts/bae249433042911808956a8d6f145ba2/d1/database/c52bcd53-f510-4340-9a96-30eef4127345/query',cf,'POST',{sql,params});
  assert.ok(data.success && data.result[0]?.success);
  return data.result[0];
}
async function query(sql,...params) {
  return (await statement(sql,...params)).results;
}
function safeTask(task) {
  assert.match(task.id,/^[a-f0-9-]{36}$/);
  if (Object.hasOwn(targets,task.kind)) {
    table = 'engineering_model_tasks';
    path = targets[task.kind].path;
    paths = [path];
    return;
  }
  const contract=dashboardTaskContract(task.kind);
  if(contract){
    table='engineering_model_tasks';paths=[...contract.files];path=paths[0];
    let taskEvidence;
    try{taskEvidence=JSON.parse(task.research);}catch{taskEvidence=null;}
    const charter=execFileSync('git',['show',base+':docs/operating-charter.md'],{encoding:'utf8'});
    assert.ok(taskEvidence&&validateDashboardAuthorization({kind:task.kind,opportunity:taskEvidence.opportunity,authorization:taskEvidence.authorization,charter,base}), 'missing or stale owner-policy authorization');
    return;
  }
  assert.ok(['dashboard-theme','composer-keyboard'].includes(task.kind));
  assert.ok(task.recipe == null || (task.kind==='dashboard-theme'&&task.recipe==='dashboard-theme-selector'));
  paths=[path];
}
function expected(task) {
  if(Object.hasOwn(targets,task.kind))return {[path]:candidate(task.kind,readBase(),task.proposal)};
  if(dashboardTaskContract(task.kind)){
    const sources=Object.fromEntries(paths.map(file=>[file,execFileSync('git',['show',base+':'+file],{encoding:'utf8'})]));
    return materializeDashboardCandidate(task.kind,sources,task.proposal);
  }
  return {[path]:transform(readBase(),task.recipe??task.kind)};
}
function verify(task) {
  safeTask(task);
  const result=expected(task);
  for(const file of paths)assert.equal(readFileSync(file,'utf8'),result[file]);
  const changed=execFileSync('git',['diff','--name-only'],{encoding:'utf8'}).trim().split('\n').filter(Boolean).sort();
  assert.deepEqual(changed,[...paths].sort());
  execFileSync('git',['diff','--check']);
}
async function inspectIdleRepository() {
  const day=Math.floor(Date.now()/86400000);
  if (!(await query('SELECT day FROM engineering_discovery_runs WHERE day=? AND base_sha=?',day,base)).length) {
    const reportPath=process.env.RUNNER_TEMP+'/repository-discovery.json';
    execFileSync(process.execPath,['scripts/repository-discovery.mjs',reportPath],{timeout:30000,stdio:'inherit'});
    const report=JSON.parse(readFileSync(reportPath,'utf8'));
    assert.equal(report.base,base);
    assert.ok(report.findings.length<=100 && report.findings.every(f=>f.executionAuthorized===false && f.status==='review-required'));
    assert.ok(Array.isArray(report.dashboardOpportunities)&&report.dashboardOpportunities.length<=20&&report.dashboardOpportunities.every(item=>item.executionAuthorized===false&&item.status==='review-required'&&(item.verifierAvailable===true?item.excludedReason===null:item.excludedReason==='trusted_task_specific_verifier_missing')));
    const serialized=JSON.stringify(report);
    assert.ok(Buffer.byteLength(serialized)<=100000);
    await statement('INSERT OR IGNORE INTO engineering_discovery_runs(day,base_sha,run_id,report) SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM engineering_control WHERE id=1 AND paused=0)',day,base,run,serialized);
  }
  if ((await query('SELECT day FROM engineering_inspections WHERE day=?',day)).length) return;
  const digest = file => createHash('sha256').update(readFileSync(file)).digest('hex');
  const official='https://docs.github.com/en/actions/concepts/security/github_token';
  const response=await fetch(official,{redirect:'error',signal:AbortSignal.timeout(8000)}).catch(()=>null);
  const status=response?.ok ? 'available' : 'unavailable';
  await response?.body?.cancel().catch(()=>{});
  const health=await fetch('https://badp-r1-preview.bmkamel.workers.dev/api/health',
    {cache:'no-store',signal:AbortSignal.timeout(8000)}).catch(()=>null);
  const live=health?.ok ? await health.json().catch(()=>null) : null;
  await query('INSERT OR IGNORE INTO engineering_inspections(day,base_sha,blueprint_sha,charter_sha,observed_sha,source_url,source_status,run_id) VALUES (?,?,?,?,?,?,?,?)',
    day,base,digest('docs/MASTER_BLUEPRINT.md'),digest('docs/operating-charter.md'),
    /^[a-f0-9]{40}$/.test(live?.sourceSha??'')?live.sourceSha:null,official,status,run);
  console.log('Recorded repository, policy and deployment inspection');

}
async function isPaused() {
  const [state]=await query('SELECT paused FROM engineering_control WHERE id=1');
  return !state || state.paused!==0;
}
async function discoverAndClaim() {
  const [previous] = await query("SELECT owner FROM engineering_queue WHERE status='verified' LIMIT 1");
  if (!previous) return;
  const [intake]=await query("SELECT id FROM engineering_intake WHERE owner=? AND status='queued' ORDER BY requested_at,id LIMIT 1",previous.owner);
  const findings=[];
  await query("UPDATE engineering_model_tasks SET status='blocked',lease_until=0,reason='stale_source_base' WHERE kind LIKE 'dashboard-%' AND (status='queued' OR (status='running' AND lease_until<unixepoch())) AND base_sha IS NOT NULL AND base_sha<>?",base);
  for (const [kind,target] of Object.entries(targets)) {
    const original = execFileSync('git',['show',base+':'+target.path],{encoding:'utf8'});
    if (!hasGap(kind,original)) continue;
    findings.push(kind);
    // A task is unique per discovery base: later code changes may expose a
    // genuinely new occurrence of the same bounded gap, but scheduled runs
    // must not reset exhausted attempts on an unchanged repository revision.
    if ((await query("SELECT id FROM engineering_model_tasks WHERE owner=? AND kind=? AND (status IN ('queued','running','paused') OR base_sha=?) LIMIT 1",previous.owner,kind,base)).length) continue;
    const evidence = await research(kind);
    await query('INSERT OR IGNORE INTO engineering_model_tasks(id,owner,kind,research,base_sha) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM engineering_control WHERE id=1 AND paused=0)',randomUUID(),previous.owner,kind,JSON.stringify(evidence),base);
  }
  const [storedDiscovery]=await query('SELECT report FROM engineering_discovery_runs WHERE base_sha=? ORDER BY created_at DESC LIMIT 1',base);
  let discoveryReport;
  if(storedDiscovery){try{discoveryReport=JSON.parse(storedDiscovery.report);}catch{discoveryReport=null;}}
  if(!discoveryReport){
    const reportPath=process.env.RUNNER_TEMP+'/repository-discovery.json';
    execFileSync(process.execPath,['scripts/repository-discovery.mjs',reportPath],{timeout:30000,stdio:'inherit'});
    discoveryReport=JSON.parse(readFileSync(reportPath,'utf8'));
    assert.equal(discoveryReport.base,base);
    assert.ok(discoveryReport.findings.length<=100&&discoveryReport.findings.every(item=>item.executionAuthorized===false&&item.status==='review-required'));
    const serialized=JSON.stringify(discoveryReport);
    assert.ok(Buffer.byteLength(serialized)<=100000);
    await statement('INSERT OR IGNORE INTO engineering_discovery_runs(day,base_sha,run_id,report) SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM engineering_control WHERE id=1 AND paused=0)',Math.floor(Date.now()/86400000),base,run,serialized);
  }
  assert.equal(discoveryReport.base,base,'discovery evidence is stale');
  const [dynamicSchema]=await query("SELECT name FROM sqlite_master WHERE type='index' AND name='engineering_model_tasks_dynamic_kind'");
  for(const opportunity of dynamicSchema?eligibleDashboardTasks(discoveryReport.dashboardOpportunities):[]){
    if((await query("SELECT id FROM engineering_model_tasks WHERE owner=? AND kind=? AND (status IN ('queued','running','paused') OR base_sha=?) LIMIT 1",previous.owner,opportunity.kind,base)).length)continue;
    const charter=execFileSync('git',['show',base+':docs/operating-charter.md'],{encoding:'utf8'});
    const authorization=authorizeDashboardTask({kind:opportunity.kind,opportunity,charter});
    if(!authorization)continue;
    const taskEvidence={opportunity,authorization,selectionReason:'Selected as the highest-priority current dashboard gap with an immutable source digest and a registered trusted acceptance verifier under the owner-approved R1 self-improvement charter.'};
    await query('INSERT OR IGNORE INTO engineering_model_tasks(id,owner,kind,research,base_sha) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM engineering_control WHERE id=1 AND paused=0)',randomUUID(),previous.owner,opportunity.kind,JSON.stringify(taskEvidence),base);
    break;
  }
  if(intake) await query("UPDATE engineering_intake SET status='inspected',run_id=?,summary=? WHERE id=? AND status='queued' AND EXISTS(SELECT 1 FROM engineering_control WHERE id=1 AND paused=0)",run,JSON.stringify(findings),intake.id);
  await query("UPDATE engineering_model_tasks SET status='blocked',lease_until=0,reason='attempts_exhausted' WHERE status='running' AND attempts>=3 AND lease_until<unixepoch()");
  const [task] = await query("UPDATE engineering_model_tasks SET status='running',attempts=attempts+1,run_id=?,lease_until=unixepoch()+600 WHERE id=(SELECT id FROM engineering_model_tasks WHERE attempts<3 AND available_at<=unixepoch() AND (status='queued' OR (status='running' AND lease_until<unixepoch())) ORDER BY requested_at,kind DESC LIMIT 1) AND EXISTS(SELECT 1 FROM engineering_control WHERE id=1 AND paused=0) RETURNING *",run);
  if (!task) return;
  safeTask(task);
  if (task.pr || (task.proposal && task.base_sha===base)) return task;
  const db = {prepare: sql => ({bind: (...params) => ({run: () => statement(sql,...params)})})};
  const tokens = n => Number.isSafeInteger(n) && n>=0 ? n : null;
  const record = (provider,outcome,usage) => query(
    'INSERT INTO engineering_usage(task_id,run_id,provider,outcome,prompt_tokens,completion_tokens,reported_cost) VALUES (?,?,?,?,?,?,?)',
    task.id,run,provider,outcome,tokens(usage?.prompt_tokens),tokens(usage?.completion_tokens),usage?.cost===0?0:null);
  let generated;
  if(dashboardTaskContract(task.kind)){
    const sources=Object.fromEntries(paths.map(file=>[file,execFileSync('git',['show',base+':'+file],{encoding:'utf8'})]));
    let taskEvidence;
    try{taskEvidence=JSON.parse(task.research);}catch{taskEvidence=null;}
    const charter=execFileSync('git',['show',base+':docs/operating-charter.md'],{encoding:'utf8'});
    assert.ok(taskEvidence&&validateDashboardAuthorization({kind:task.kind,opportunity:taskEvidence.opportunity,authorization:taskEvidence.authorization,charter,base}), 'missing or stale owner-policy authorization');
    generated=await generateDashboardCandidate({kind:task.kind,sources,opportunity:taskEvidence.opportunity,db,apiKey:process.env.OPENROUTER_API_KEY,groqApiKey:process.env.GROQ_API_KEY,groqFreeVerified:groqFreePlanVerified(process.env.BADP_GROQ_FREE_VERIFIED),record});
  }else generated = await generate(task.kind,readBase(),db,process.env,record,task.reason);
  if (generated.reason) {
    const quota = generated.reason==='daily_quota';
    const reason=generated.diagnostic??generated.reason;
    await query("UPDATE engineering_model_tasks SET status=CASE WHEN attempts>=3 AND ?=0 THEN 'blocked' ELSE 'queued' END, attempts=attempts-?, reason=?,lease_until=0,available_at=(CAST(unixepoch()/86400 AS INTEGER)+1)*86400 WHERE id=? AND run_id=? AND status='running'",quota?1:0,quota?1:0,reason,task.id,run);
    console.log('Deferred '+task.kind+' '+(quota?'daily_quota':'provider_or_validation_failure')+(generated.diagnostic?' lastFailure='+generated.diagnostic:''));
    return;
  }
  const updated = await query("UPDATE engineering_model_tasks SET base_sha=?,proposal=?,provider=?,reason=NULL WHERE id=? AND run_id=? AND status='running' AND lease_until>unixepoch() RETURNING *",base,generated.proposal,generated.provider,task.id,run);
  assert.equal(updated.length,1);
  return updated[0];
}
if (mode === 'prepare') {
  if ((await github('/commits/main')).sha!==base) {
    console.log('Superseded workflow revision');
    process.exit(0);
  }
  if (await isPaused()) {
    console.log('Engineering claims paused by owner');
    process.exit(0);
  }
  const recipe=discoverDashboardRecipe(readBase());
  if (recipe) {
    const inserted=await query("INSERT OR IGNORE INTO engineering_queue(id,owner,kind,recipe) SELECT ?,owner,'dashboard-theme',? FROM engineering_queue WHERE kind='dashboard-theme' AND recipe IS NULL AND status='verified' AND EXISTS(SELECT 1 FROM engineering_control WHERE id=1 AND paused=0) LIMIT 1 RETURNING id",randomUUID(),recipe);
    if(inserted.length) console.log('Discovered missing explicit dashboard theme control and queued '+recipe);
  }
  // A cancelled runner cannot execute its recovery step. Reconcile exhausted leases.
  await query("UPDATE engineering_queue SET status='blocked',lease_until=0 WHERE status='running' AND attempts>=3 AND lease_until<unixepoch()");
  let task;
    [task] = await query("UPDATE engineering_queue SET status='running', attempts=attempts+1, run_id=?, lease_until=unixepoch()+600 WHERE id=(SELECT id FROM engineering_queue WHERE attempts<3 AND (status='queued' OR (status='running' AND lease_until<unixepoch())) ORDER BY requested_at,id LIMIT 1) AND EXISTS(SELECT 1 FROM engineering_control WHERE id=1 AND paused=0) RETURNING id,kind,recipe,pr,merge_sha",run);
  if (!task && !await isPaused()) task=await discoverAndClaim();
  if (!task) {
    if (!await isPaused()) await inspectIdleRepository();
    console.log('No eligible engineering task');
    process.exit(0);
  }
  safeTask(task);
  const {id,kind,pr,merge_sha,proposal,research:recordedResearch}=task;
  writeFileSync(file,JSON.stringify({id,kind,recipe:task.recipe,pr,merge_sha,proposal,research:recordedResearch,base,paths}));
  if (!task.pr) {
    if (task.kind === 'dashboard-theme') {
      const evidence = await fetch(source,{redirect:'error',signal:AbortSignal.timeout(10000)});
      assert.ok(evidence.ok && (await evidence.text()).includes('prefers-color-scheme'),'official source unavailable');
    }
    for(const [filePath,content] of Object.entries(expected(task)))writeFileSync(filePath,content);
    verify(task);
  }
  console.log('Claimed '+(task.recipe??task.kind)+' in '+workflowUrl);
} else if (mode === 'materialize' || mode === 'publish') {
  const task=JSON.parse(readFileSync(file,'utf8'));
  safeTask(task);
  assert.equal(task.base,base);
  if (!task.pr) {
    for(const [filePath,content] of Object.entries(expected(task)))writeFileSync(filePath,content);
    verify(task);
  }
  if (mode === 'materialize') process.exit(0);
  const [owned]=await query("SELECT * FROM "+table+" WHERE id=? AND run_id=? AND status='running' AND lease_until>unixepoch()",task.id,run);
  assert.ok(owned,'lost task lease');
  for(const field of ['kind','pr','merge_sha','recipe','proposal','research']) assert.equal(owned[field]??null,task[field]??null,'task changed after verification');
  let pr=task.pr, merged=task.merge_sha;
  if (!merged) assert.equal(await isPaused(),false,'engineering claims paused');
  if (!pr) {
    verify(task);
    const ref=await github('/git/ref/heads/main');
    assert.equal(ref.object.sha,base,'stale base');
    const branch='badp/engineering-'+task.id;
    const current=await github('/git/commits/'+base);
    const tree=await github('/git/trees','POST',{base_tree:current.tree.sha,tree:paths.map(filePath=>({path:filePath,mode:'100644',type:'blob',content:readFileSync(filePath,'utf8')}))});
    const actor={name:'BADP Engineering',email:'41898282+github-actions[bot]@users.noreply.github.com',date:current.committer.date};
    const commit=await github('/git/commits','POST',{tree:tree.sha,parents:[base],author:actor,committer:actor,message:'BADP: '+(task.recipe??task.kind)+' '+task.id});
    const existing=await github('/pulls?state=all&head=bmkamel:'+branch);
    assert.ok(existing.length<=1);
    if (existing[0]) {
      assert.equal(existing[0].head.sha,commit.sha);
      pr=existing[0].number;
    } else {
      await github('/git/refs','POST',{ref:'refs/heads/'+branch,sha:commit.sha}).catch(async error=>{
        if(error.message!=='api_POST_422')throw error;
        const ref=await github('/git/ref/heads/'+branch);
        assert.equal(ref.object.sha,commit.sha);
      });
      const researchRecord=task.research?JSON.parse(task.research):null;
      const opportunity=researchRecord?.opportunity;
      const evidenceText=dashboardTaskContract(task.kind)?'\n\nDiscovery: '+opportunity.title+' ('+opportunity.requirement+'). Source base: '+opportunity.base+'. Each source path is SHA-256 pinned in the D1 task evidence. Owner policy: '+researchRecord.authorization.policyPath+' @ '+researchRecord.authorization.policySha256+'. Selection: '+researchRecord.selectionReason:researchRecord?.observation?'\n\n'+researchRecord.observation+' '+targets[task.kind].url:task.kind==='dashboard-theme'?'\n\nResearch: '+source:'';
      const opened=await github('/pulls','POST',{head:branch,base:'main',title:'BADP: '+(task.recipe??task.kind),
        body:'Scoped change to '+paths.join(', ')+'. Verified by '+workflowUrl+evidenceText});
      pr=opened.number;
    }
    await query("UPDATE "+table+" SET pr=? WHERE id=? AND run_id=?",pr,task.id,run);
  }
  if (!merged) {
    const record=await github('/pulls/'+pr);
    assert.equal(record.head.ref,'badp/engineering-'+task.id);
    assert.equal(record.base.ref,'main');
    assert.deepEqual((await github('/pulls/'+pr+'/files')).map(f=>f.filename).sort(),[...paths].sort());
    if (record.merged) merged=record.merge_commit_sha;
    else {
      assert.equal((await github('/git/ref/heads/main')).object.sha,base,'stale merge base');
      const head=await github('/git/commits/'+record.head.sha);
      assert.deepEqual(head.parents.map(parent=>parent.sha),[base]);
      const expectedFiles=expected(task);
      for(const filePath of paths){
       const blob=await github('/contents/'+filePath+'?ref='+record.head.sha);
       assert.equal(Buffer.from(blob.content,'base64').toString('utf8'),expectedFiles[filePath]);
      }
      assert.equal(await isPaused(),false,'engineering merges paused');
      await waitForPullRequestCheck({
        commitSha:record.head.sha,
        checkRunsForCommit:sha=>github('/commits/'+sha+'/check-runs?filter=latest&per_page=100'),
        pause:delay,
      });
      // CI may take time: recheck authority immediately before merging.
      assert.equal(await isPaused(),false,'engineering merges paused during CI');
      assert.equal((await github('/git/ref/heads/main')).object.sha,base,'base changed during CI');
      const stillOwned=await query("SELECT id FROM "+table+" WHERE id=? AND run_id=? AND status='running' AND lease_until>unixepoch()",task.id,run);
      assert.equal(stillOwned.length,1,'task lease expired during CI');
      const result=await github('/pulls/'+pr+'/merge','PUT',{sha:record.head.sha,merge_method:'squash'});
      assert.equal(result.merged,true);
      merged=result.sha;
    }
    await query("UPDATE "+table+" SET merge_sha=? WHERE id=? AND run_id=?",merged,task.id,run);
  }
  assert.match(merged,/^[a-f0-9]{40}$/);
  assert.equal((await github('/git/ref/heads/main')).object.sha,merged,'deployment revision superseded');
  await github('/actions/workflows/preview-deploy.yml/dispatches','POST',{ref:'main'});
  let live;
  for(let attempt=0;attempt<24;attempt++) {
    const response=await fetch('https://badp-r1-preview.bmkamel.workers.dev/api/health?engineering='+run,{cache:'no-store',signal:AbortSignal.timeout(8000)}).catch(()=>null);
    if(response?.ok && (await response.json()).sourceSha===merged) {live=true;break;}
    await delay(5000);
  }
  assert.ok(live,'deployment revision not verified');
  if (Object.hasOwn(targets,task.kind)) {
    const labels=JSON.parse(task.proposal);
    const cases=task.kind==='theme-actions' ? [['ar','dark',labels.arLight],['ar','light',labels.arDark]] : [['ar','dark',labels.en],['en','dark',labels.ar]];
    for (const [lang,theme,label] of cases) {
      const page=await fetch('https://badp-r1-preview.bmkamel.workers.dev/?lang='+lang+'&theme='+theme,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000)});
      assert.ok(page.ok && (await page.text()).includes('>'+label+'</a>'),'published label not verified');
    }
  }
  // Queue the successor before finalizing: a cancelled run can safely retry this insert.
  if(task.kind==='dashboard-theme' && !task.recipe) {
    await query("INSERT INTO engineering_queue(id,owner,kind) SELECT ?,owner,'composer-keyboard' FROM engineering_queue WHERE id=? AND run_id=? AND status='running' AND lease_until>unixepoch() AND NOT EXISTS(SELECT 1 FROM engineering_queue WHERE kind='composer-keyboard')",randomUUID(),task.id,run);
  }
  const evidence=JSON.stringify({taskId:task.id,kind:task.kind,runId:run,runUrl:workflowUrl,sourceBase:base,allowedFiles:paths,
    generatedBy:task.provider??'BADP-reviewed-transform',isolatedTests:{dashboardContainer:dashboardTaskContract(task.kind)?'passed':'not-applicable',localeContainer:Object.hasOwn(targets,task.kind)?'passed':'not-applicable',repositorySuite:'passed'},
    independentReview:{status:'passed',method:'trusted task-specific verifier plus matching pull-request CI'},pullRequest:pr,mergeSha:merged,
    deployment:{status:'verified',sourceSha:merged,healthEndpoint:'https://badp-r1-preview.bmkamel.workers.dev/api/health'}});
  const saved=await query("UPDATE "+table+" SET status='verified',lease_until=0,evidence=? WHERE id=? AND run_id=? AND status='running' AND lease_until>unixepoch() RETURNING id",evidence,task.id,run);
  assert.equal(saved.length,1,'verification lost task lease');
  // The scheduled workflow will claim the successor even if dispatch fails.
  if((task.kind==='dashboard-theme' && !task.recipe) || Object.hasOwn(targets,task.kind) || dashboardTaskContract(task.kind)) {
    await github('/actions/workflows/engineering-queue.yml/dispatches','POST',{ref:'main'}).catch(()=>console.log('Successor awaits scheduled claim'));
  }
  console.log('Verified deployment '+merged+' from PR '+pr);
} else if (mode === 'recover') {
  await query("UPDATE engineering_model_tasks SET status=CASE WHEN attempts>=3 THEN 'blocked' ELSE 'queued' END,lease_until=0,evidence=?,reason='workflow_failure' WHERE run_id=? AND status='running'",workflowUrl,run);
  await query("UPDATE engineering_queue SET status=CASE WHEN attempts>=3 THEN 'blocked' ELSE 'queued' END,lease_until=0,evidence=? WHERE run_id=? AND status='running'",workflowUrl,run);
} else throw Error('invalid workflow stage');
