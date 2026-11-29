import {createHash} from 'node:crypto';

const sha256=value=>createHash('sha256').update(value).digest('hex');
const checks=Object.freeze([
 {id:'data-freshness',priority:1,title:'Show when the dashboard data was last refreshed',files:['preview/engineering.mjs','preview/chat-page.mjs'],test:'dashboard-data-freshness',evidence:source=>!(/generatedAt|updatedAt/.test(source['preview/engineering.mjs'])&&/last-updated|آخر تحديث/u.test(source['preview/chat-page.mjs']))},
 {id:'retry-visibility',priority:2,title:'Show bounded retry attempts and blocked-task reasons',files:['preview/engineering.mjs','preview/chat-page.mjs'],test:'dashboard-retry-visibility',evidence:source=>!(/attempts/.test(source['preview/engineering.mjs'])&&/attempts/.test(source['preview/chat-page.mjs']))},
 {id:'service-health',priority:3,title:'Show live status for connected engineering services',files:['preview/worker.mjs','preview/chat-page.mjs'],test:'dashboard-service-health',evidence:source=>!/service-health/.test(source['preview/worker.mjs']+source['preview/chat-page.mjs'])},
 {id:'quota-transparency',priority:4,title:'Show observed free-provider quota and unknown cost distinctly',files:['preview/engineering.mjs','preview/chat-page.mjs'],test:'dashboard-quota-transparency',evidence:source=>!(/ai_daily_budget/.test(source['preview/engineering.mjs'])&&/quota/.test(source['preview/chat-page.mjs']))},
]);

// This is a read-only evidence inventory. A missing UI contract is not
// executable until a separate, trusted acceptance test is registered.
export function discoverDashboardOpportunities({base,read}={}){
 if(!/^[a-f0-9]{40}$/.test(base||'')||typeof read!=='function')throw Error('invalid_dashboard_inventory');
 const paths=[...new Set(checks.flatMap(check=>check.files))].sort();
 const source=Object.fromEntries(paths.map(path=>[path,read(path)]));
 if(Object.values(source).some(text=>typeof text!=='string'||Buffer.byteLength(text)>300000))throw Error('invalid_dashboard_source');
 return checks.filter(check=>check.evidence(source)).map(check=>({
  id:sha256(JSON.stringify([base,check.id,check.files.map(path=>[path,sha256(source[path])])])),
  requirement:check.id,title:check.title,priority:check.priority,base,
  evidence:check.files.map(path=>({path,sha256:sha256(source[path])})),
  allowedFiles:check.files,acceptanceTest:check.test,verifierAvailable:false,
  excludedReason:'trusted_task_specific_verifier_missing',status:'review-required',executionAuthorized:false,
 }));
}
