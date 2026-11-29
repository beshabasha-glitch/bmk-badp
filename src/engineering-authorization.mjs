import {createHash} from 'node:crypto';
import {dashboardTaskContract} from './dashboard-task-engineering.mjs';

const digest=text=>createHash('sha256').update(text,'utf8').digest('hex');
const approvedScope=/Continuous evidence-based research and controlled self-improvement are R1 scope under owner direction(?: 2026-\d\d-\d\d)?\./;

// Findings remain non-authorizing. This trusted policy check grants a bounded
// execution permit only for registered low-risk dashboard contracts and only
// while the owner-approved R1 self-improvement scope remains in the charter.
export function authorizeDashboardTask({kind,opportunity,charter}={}){
 const contract=dashboardTaskContract(kind);
 if(!contract||typeof charter!=='string'||!approvedScope.test(charter)||!opportunity||
  opportunity.executionAuthorized!==false||opportunity.status!=='review-required'||
  opportunity.verifierAvailable!==true||opportunity.excludedReason!==null||
  opportunity.requirement!==contract.requirement||!Array.isArray(opportunity.allowedFiles)||
  contract.files.length!==opportunity.allowedFiles.length||contract.files.some(path=>!opportunity.allowedFiles.includes(path))||
  !/^[a-f0-9]{40}$/.test(opportunity.base??'')||!Array.isArray(opportunity.evidence)||
  contract.files.some(path=>!opportunity.evidence.some(item=>item.path===path&&/^[a-f0-9]{64}$/.test(item.sha256??''))))return null;
 const sourceEvidence=contract.files.map(path=>[path,opportunity.evidence.find(item=>item.path===path).sha256]);
 if(createHash('sha256').update(JSON.stringify([opportunity.base,contract.requirement,sourceEvidence])).digest('hex')!==opportunity.id)return null;
 return Object.freeze({ruleId:'owner-approved-r1-self-improvement',policyPath:'docs/operating-charter.md',policySha256:digest(charter),
  base:opportunity.base,taskKind:kind,allowedFiles:Object.freeze([...contract.files]),approvalBasis:'owner-approved continuous R1 self-improvement scope'});
}

export function validateDashboardAuthorization({kind,opportunity,authorization,charter,base}={}){
 const expected=authorizeDashboardTask({kind,opportunity,charter});
 return Boolean(expected&&authorization&&base===expected.base&&authorization.ruleId===expected.ruleId&&
  authorization.policyPath===expected.policyPath&&authorization.policySha256===expected.policySha256&&
  authorization.base===expected.base&&authorization.taskKind===expected.taskKind&&
  Array.isArray(authorization.allowedFiles)&&authorization.allowedFiles.length===expected.allowedFiles.length&&
  expected.allowedFiles.every(path=>authorization.allowedFiles.includes(path))&&authorization.approvalBasis===expected.approvalBasis);
}
