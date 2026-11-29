import {createHash} from 'node:crypto';

const sha256=value=>createHash('sha256').update(value).digest('hex');
const checks=Object.freeze([
 {id:'data-freshness',priority:1,title:'Show when the dashboard data was last refreshed',files:['preview/engineering.mjs','preview/chat-page.mjs'],test:'dashboard-data-freshness',verifierAvailable:true,evidence:source=>!(/generatedAt\s*:\s*new Date\(\)\.toISOString\(\)/.test(source['preview/engineering.mjs'])&&/generatedAt/.test(source['preview/chat-page.mjs'])&&/Last updated/.test(source['preview/chat-page.mjs'])&&/آخر تحديث/u.test(source['preview/chat-page.mjs'])&&/new Date\(generatedAt\)/.test(source['preview/chat-page.mjs']))},
 {id:'retry-visibility',priority:2,title:'Show bounded retry attempts and blocked-task reasons',files:['preview/engineering.mjs','preview/chat-page.mjs'],test:'dashboard-retry-visibility',verifierAvailable:true,evidence:source=>!(/SELECT id,kind,recipe,status,run_id,pr,merge_sha,evidence,requested_at,attempts/.test(source['preview/engineering.mjs'])&&/requested_at,attempts,reason,research,provider FROM engineering_model_tasks/.test(source['preview/engineering.mjs'])&&/task\.attempts/.test(source['preview/chat-page.mjs'])&&/Attempts/.test(source['preview/chat-page.mjs'])&&/المحاولات/u.test(source['preview/chat-page.mjs']))},
 {id:'service-health',priority:3,title:'Show live status for connected engineering services',files:['preview/worker.mjs','preview/chat-page.mjs'],test:'dashboard-service-health',evidence:source=>!/service-health/.test(source['preview/worker.mjs']+source['preview/chat-page.mjs'])},
 {id:'quota-transparency',priority:4,title:'Show observed free-provider quota and unknown cost distinctly',files:['preview/engineering.mjs','preview/chat-page.mjs'],test:'dashboard-quota-transparency',evidence:source=>!(/ai_daily_budget/.test(source['preview/engineering.mjs'])&&/quota/.test(source['preview/chat-page.mjs']))},
]);

// This is a read-only evidence inventory. Even trusted verifiers do not grant
// authority; the execution queue applies owner policy and leases separately.
export function discoverDashboardOpportunities({base,read}={}){
 if(!/^[a-f0-9]{40}$/.test(base||'')||typeof read!=='function')throw Error('invalid_dashboard_inventory');
 const paths=[...new Set(checks.flatMap(check=>check.files))].sort();
 const source=Object.fromEntries(paths.map(path=>[path,read(path)]));
 if(Object.values(source).some(text=>typeof text!=='string'||Buffer.byteLength(text)>300000))throw Error('invalid_dashboard_source');
 return checks.filter(check=>check.evidence(source)).map(check=>({
  id:sha256(JSON.stringify([base,check.id,check.files.map(path=>[path,sha256(source[path])])])),
  requirement:check.id,title:check.title,priority:check.priority,base,
  evidence:check.files.map(path=>({path,sha256:sha256(source[path])})),
  allowedFiles:check.files,acceptanceTest:check.test,
  verifierAvailable:check.verifierAvailable===true,
  excludedReason:check.verifierAvailable===true?null:'trusted_task_specific_verifier_missing',status:'review-required',executionAuthorized:false,
 }));
}
