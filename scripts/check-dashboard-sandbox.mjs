import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {dashboardTaskContract,materializeDashboardCandidate,verifyDashboardCandidate} from '../src/dashboard-task-engineering.mjs';

const task=JSON.parse(readFileSync(process.env.RUNNER_TEMP+'/engineering-candidate.json','utf8'));
const contract=dashboardTaskContract(task.kind);
if(!contract||task.pr)process.exit(0);
const base=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
assert.equal(task.base,base);
const sources=Object.fromEntries(contract.files.map(path=>[path,execFileSync('git',['show',base+':'+path],{encoding:'utf8'})]));
const expected=materializeDashboardCandidate(task.kind,sources,task.proposal);
assert.ok(verifyDashboardCandidate(task.kind,expected));
for(const path of contract.files){
 assert.equal(readFileSync(path,'utf8'),expected[path]);
 execFileSync(process.execPath,['--check',path],{stdio:'inherit',timeout:5000});
}
const image=readFileSync(new URL('./locale-image.txt',import.meta.url),'utf8').trim();
assert.match(image,/^node@sha256:[a-f0-9]{64}$/);
execFileSync('docker',['pull',image],{stdio:'inherit',timeout:90000});
const ui=readFileSync('preview/chat-page.mjs','utf8');
const harness=`import assert from 'node:assert/strict';
const chunks=[];for await(const chunk of process.stdin)chunks.push(chunk);
const module=await import('data:text/javascript;base64,'+Buffer.concat(chunks).toString('base64'));
assert.equal(typeof module.chatPage,'function');
assert.match(module.chatPage('ar','dark'),/dir="rtl"/);
assert.match(module.chatPage('en','light'),/dir="ltr"/);
assert.match(module.chatScript,/Last updated|Attempts/);
assert.match(module.chatScript,/آخر تحديث|المحاولات/u);
assert.equal(process.getuid(),65534);
console.log('Dashboard behavior verified in offline, unprivileged container');`;
execFileSync('docker',['run','--rm','-i','--network','none','--read-only','--cap-drop','ALL',
 '--security-opt','no-new-privileges','--user','65534:65534','--pids-limit','64','--memory','128m','--cpus','1',
 image,'node','--input-type=module','-e',harness],{input:ui,stdio:['pipe','inherit','inherit'],timeout:30000});
