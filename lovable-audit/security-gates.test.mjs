import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {stripTypeScriptTypes} from 'node:module';
const asModule = source => 'data:text/javascript;base64,'+Buffer.from(stripTypeScriptTypes(source)).toString('base64');
const patchSource=await readFile(new URL('./src/lib/engine/patch.ts',import.meta.url),'utf8');
const patchUrl=asModule(patchSource);
const {isSafePath}=await import(patchUrl);
const githubSource=await readFile(new URL('./src/lib/badp-github.server.ts',import.meta.url),'utf8');
const {mergeDecision,mergePullRequest}=await import(asModule(githubSource.replace('"./engine/patch"',JSON.stringify(patchUrl))));
test('candidate refuses zero, pending and skipped checks',()=>{
 assert.equal(mergeDecision([]),'checks_pending');
 assert.equal(mergeDecision([{status:'in_progress',conclusion:null}]),'checks_pending');
 assert.equal(mergeDecision([{status:'completed',conclusion:'skipped'}]),'checks_failed');
 assert.equal(mergeDecision([{status:'completed',conclusion:'success'}]),'merge');
});
test('candidate denies sensitive files by default',()=>{
 for(const p of ['.github/workflows/ci.yml','package.json','.env','src/lib/badp-github.server.ts','docs/MASTER_BLUEPRINT.md','docs/security.md','../README.md'])assert.equal(isSafePath(p),false,p);
 assert.equal(isSafePath('README.md'),true);
});
test('candidate pins merge to tested SHA and requires named check',async()=>{
 const sha='a'.repeat(40);
 const calls=[];
 const fetchFn=async(url,opts)=>{
 calls.push({url,opts});
 if(url.endsWith('/pulls/1'))return Response.json({head:{sha},merged:false});
 if(url.endsWith('/check-runs'))return Response.json({total_count:1,check_runs:[{name:'policy-tests',status:'completed',conclusion:'success'}]});
 if(url.endsWith('/merge'))return Response.json({merged:true});
 throw Error('unexpected call');
 };
 const result=await mergePullRequest({repository:'owner/repo',number:1},'fixture',fetchFn);
 assert.equal(result.ok,true);
 assert.equal(JSON.parse(calls.at(-1).opts.body).sha,sha);
});
test('candidate denies empty check list without merge call',async()=>{
 let calls=0;
 const result=await mergePullRequest({repository:'owner/repo',number:1},'fixture',async(url)=>{
 calls++;
 return Response.json(url.endsWith('/check-runs')?{total_count:0,check_runs:[]}:{head:{sha:'a'.repeat(40)},merged:false});
 });
 assert.deepEqual(result,{ok:false,reason:'checks_pending'});
 assert.equal(calls,2);
});
