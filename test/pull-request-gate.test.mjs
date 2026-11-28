import test from 'node:test';
import assert from 'node:assert/strict';
import {waitForPullRequestCheck} from '../src/pull-request-gate.mjs';

const sha='a'.repeat(40);

test('merge gate waits for the matching pull request CI check to pass',async()=>{
  let calls=0,waits=0;
  const result=await waitForPullRequestCheck({commitSha:sha,maxAttempts:3,pause:async()=>{waits++;},checkRunsForCommit:async()=>{
    calls++;
    return {check_runs:calls===1?[]:[{name:'BADP CI',head_sha:sha,status:'completed',conclusion:'success'}]};
  }});
  assert.deepEqual(result,{name:'BADP CI',sha,conclusion:'success'});
  assert.equal(calls,2);
  assert.equal(waits,1);
});

test('merge gate rejects failed checks and checks for another commit',async()=>{
  await assert.rejects(waitForPullRequestCheck({commitSha:sha,checkRunsForCommit:async()=>({check_runs:[
    {name:'BADP CI',head_sha:sha,status:'completed',conclusion:'failure'}
  ]})}),{message:'required_check_failed'});
  await assert.rejects(waitForPullRequestCheck({commitSha:sha,maxAttempts:1,checkRunsForCommit:async()=>({check_runs:[
    {name:'BADP CI',head_sha:'b'.repeat(40),status:'completed',conclusion:'success'}
  ]})}),{message:'required_check_timeout'});
});

test('merge gate does not accept an older success while the latest run is active',async()=>{
  await assert.rejects(waitForPullRequestCheck({commitSha:sha,maxAttempts:1,checkRunsForCommit:async()=>({check_runs:[
    {name:'BADP CI',head_sha:sha,status:'completed',conclusion:'success',started_at:'2026-01-01T00:00:00Z'},
    {name:'BADP CI',head_sha:sha,status:'in_progress',conclusion:null,started_at:'2026-01-02T00:00:00Z'}
  ]})}),{message:'required_check_timeout'});
});
