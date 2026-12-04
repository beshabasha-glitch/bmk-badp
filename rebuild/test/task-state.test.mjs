import {test} from 'node:test';
import assert from 'node:assert/strict';
import {transitionTask} from '../src/task-state.mjs';
test('requires authorization and evidence, rejects stale revisions',()=>{
 const task={id:'t1',status:'proposed',revision:0};
 assert.throws(()=>transitionTask(task,{to:'authorized',expectedRevision:0,evidenceId:'e'}),/authorization_required/);
 assert.throws(()=>transitionTask(task,{to:'authorized',expectedRevision:0,authorized:true}),/evidence_required/);
 const authorized=transitionTask(task,{to:'authorized',expectedRevision:0,evidenceId:'e',authorized:true});
 assert.equal(authorized.revision,1);
 assert.equal(task.status,'proposed');
 assert.throws(()=>transitionTask(authorized,{to:'queued',expectedRevision:0,evidenceId:'e2'}),/stale/);
 assert.equal(transitionTask(authorized,{to:'queued',expectedRevision:1,evidenceId:'e2'}).status,'queued');
});
test('cannot bypass verification or restart completed task',()=>{
 for(const [status,to] of [['queued','merged'],['completed','queued'],['verifying','deploying']])
 assert.throws(()=>transitionTask({status,revision:0},{to,expectedRevision:0,evidenceId:'e',authorized:true}),/invalid_transition/);
});
