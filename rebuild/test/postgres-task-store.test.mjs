import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createTaskStore} from '../src/postgres-task-store.mjs';
const input={ownerId:'owner',projectId:'project',objective:'inspect',requestKey:'key'};
const row={id:'task',project_id:'project',owner_id:'owner',objective:'inspect',request_key:'key',status:'proposed',revision:'0'};
function fixture({owned=true,replay=false,conflict=false,eventFailure=false}={}){
 const calls=[];let released=false;
 const db={async query(sql,args){calls.push({sql,args});
 if(sql.startsWith('SELECT id FROM'))return {rowCount:owned?1:0};
 if(sql.startsWith('INSERT INTO badp.tasks'))return {rowCount:replay?0:1,rows:replay?[]:[row]};
 if(sql.startsWith('SELECT id,project_id'))return {rowCount:1,rows:[{...row,objective:conflict?'other':'inspect'}]};
 if(eventFailure&&sql.startsWith('INSERT INTO badp.task_events'))throw Error('event_failure');
 return {rowCount:1};},release(){released=true;}};
 return {calls,get released(){return released;},store:createTaskStore({async connect(){return db;}})};
}
test('owner-scoped task and audit event commit together',async()=>{const f=fixture();assert.equal((await f.store.insertOwnedProposal(input)).id,'task');assert.deepEqual(f.calls[1].args,['project','owner']);assert.ok(f.calls.some(c=>c.sql.startsWith('INSERT INTO badp.task_events')));assert.equal(f.calls.at(-1).sql,'COMMIT');assert.ok(f.released);});
test('replay returns same proposal without duplicate event',async()=>{const f=fixture({replay:true});assert.equal((await f.store.insertOwnedProposal(input)).id,'task');assert.ok(!f.calls.some(c=>c.sql.startsWith('INSERT INTO badp.task_events')));});
test('denial, conflict and event failure roll back',async()=>{for(const opt of [{owned:false},{replay:true,conflict:true},{eventFailure:true}]){const f=fixture(opt);await assert.rejects(f.store.insertOwnedProposal(input));assert.equal(f.calls.at(-1).sql,'ROLLBACK');assert.ok(f.released);assert.ok(!f.calls.some(c=>c.sql==='COMMIT'));}});
