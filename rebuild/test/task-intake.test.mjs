import {test} from 'node:test';
import assert from 'node:assert/strict';
import {intakeTask} from '../src/task-intake.mjs';
const userId='00000000-0000-4000-8000-000000000001',projectId='00000000-0000-4000-8000-000000000002',requestKey='00000000-0000-4000-8000-000000000003';
const request={identity:{verified:true,userId},projectId,requestKey,objective:' inspect repository '};
test('intake denies unverified identity before touching store',async()=>{await assert.rejects(intakeTask({...request,identity:{userId}}, {insertOwnedProposal(){assert.fail('store called');}}),/authentication_required/);});
test('creates proposal only, never authorizes execution',async()=>{const result=await intakeTask(request,{async insertOwnedProposal(v){assert.equal(v.ownerId,userId);return {...v,id:'task',status:'proposed',revision:0};}});assert.deepEqual(result,{id:'task',projectId,status:'proposed',revision:0});});
test('fails closed for cross-project and replay conflict',async()=>{for(const change of [{ownerId:'other'},{projectId:'other'},{objective:'different'},{status:'queued'}])await assert.rejects(intakeTask(request,{async insertOwnedProposal(v){return {...v,id:'task',status:'proposed',revision:0,...change};}}),/intake_conflict_or_denied/);});
