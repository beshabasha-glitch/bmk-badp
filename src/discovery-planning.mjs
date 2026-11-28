// Convert observed hypotheses into review-only work orders, never executable commands.
import {createHash} from 'node:crypto';
const digest=s=>createHash('sha256').update(s).digest('hex');
const rules=Object.freeze({
 'test-inventory':{requirement:'Blueprint 11,14',risk:'unclassified',research:'https://nodejs.org/api/test.html',steps:['Inspect direct and indirect tests','Identify a reproducible uncovered behavior','Specify a trusted acceptance test'],acceptance:['Document existing coverage','Demonstrate the gap with a reproducible test']},
 'mutable-action-reference':{requirement:'Blueprint 11,14',risk:'high',research:'https://docs.github.com/en/actions/security-for-github-actions/security-guides/security-hardening-for-github-actions',steps:['Identify the action and current reference','Verify upstream release and immutable commit','Request explicit workflow change approval'],acceptance:['Record upstream provenance','Verify exact action commit','Obtain owner approval']}
});
export function planDiscovery(report){
 if(!report||!/^[a-f0-9]{40}$/.test(report.base)||!Array.isArray(report.findings)||report.findings.length>100)throw Error('invalid_report');
 const seen=new Set();
 return report.findings.map(f=>{
  if(!f||!Object.hasOwn(rules,f.kind)||f.base!==report.base||f.executionAuthorized!==false||f.status!=='review-required'||typeof f.path!=='string'||!(/^(src|scripts)\/[a-z0-9-]+\.mjs$/.test(f.path)||/^\.github\/workflows\/[a-z0-9-]+\.ya?ml$/.test(f.path))||f.id!==digest(f.kind+'\0'+f.path)||seen.has(f.id))throw Error('invalid_finding');
  if((f.kind==='mutable-action-reference')!==f.path.startsWith('.github/'))throw Error('invalid_scope');
  seen.add(f.id);
  const rule=rules[f.kind];
  return {id:digest(f.id+'\0'+report.base),findingId:f.id,base:report.base,path:f.path,kind:f.kind,priority:f.kind==='mutable-action-reference'?1:2,...rule,status:'research-required',executionAuthorized:false};
 }).sort((a,b)=>a.priority-b.priority||a.path.localeCompare(b.path));
}
