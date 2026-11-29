import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {authorizeDashboardTask,validateDashboardAuthorization} from '../src/engineering-authorization.mjs';
import {dashboardTaskContract} from '../src/dashboard-task-engineering.mjs';

const charter=readFileSync(new URL('../docs/operating-charter.md',import.meta.url),'utf8');
const taskKind='dashboard-data-freshness';
const contract=dashboardTaskContract(taskKind);
const base='b'.repeat(40);
const evidence=contract.files.map(path=>({path,sha256:'c'.repeat(64)}));
const opportunity={id:createHash('sha256').update(JSON.stringify([base,contract.requirement,evidence.map(item=>[item.path,item.sha256])])).digest('hex'),base,requirement:contract.requirement,title:'freshness',
 status:'review-required',executionAuthorized:false,verifierAvailable:true,excludedReason:null,
 allowedFiles:[...contract.files],evidence};

test('owner policy grants only bounded registered work while the finding stays non-authorizing',()=>{
 const authorization=authorizeDashboardTask({kind:taskKind,opportunity,charter});
 assert.equal(authorization.ruleId,'owner-approved-r1-self-improvement');
 assert.equal(authorization.policyPath,'docs/operating-charter.md');
 assert.equal(authorization.base,opportunity.base);
 assert.equal(opportunity.executionAuthorized,false);
 assert.equal(validateDashboardAuthorization({kind:taskKind,opportunity,authorization,charter,base:opportunity.base}),true);
});

test('authorization rejects model authority, changed charter, altered scope and stale base',()=>{
 const authorization=authorizeDashboardTask({kind:taskKind,opportunity,charter});
 assert.equal(authorizeDashboardTask({kind:taskKind,opportunity:{...opportunity,executionAuthorized:true},charter}),null);
 assert.equal(authorizeDashboardTask({kind:taskKind,opportunity,charter:'no owner approval'}),null);
 assert.equal(authorizeDashboardTask({kind:taskKind,opportunity:{...opportunity,allowedFiles:['src/repository-policy.mjs']},charter}),null);
 assert.equal(validateDashboardAuthorization({kind:taskKind,opportunity,authorization,charter,base:'d'.repeat(40)}),false);
 assert.equal(validateDashboardAuthorization({kind:taskKind,opportunity,authorization,charter:charter+'\nchanged',base:opportunity.base}),false);
});
