const delay = ms => new Promise(resolve=>setTimeout(resolve,ms));

export async function waitForPullRequestCheck({checkRunsForCommit,commitSha,checkName='BADP CI',maxAttempts=24,pause=delay}={}) {
  if(typeof checkRunsForCommit!=='function'||typeof pause!=='function'||!/^[a-f0-9]{40}$/.test(commitSha??'')||
    typeof checkName!=='string'||checkName.length<1||checkName.length>100||
    !Number.isSafeInteger(maxAttempts)||maxAttempts<1||maxAttempts>60) throw Error('invalid_check_gate');
  for(let attempt=0;attempt<maxAttempts;attempt++) {
    const result=await checkRunsForCommit(commitSha);
    const checks=(Array.isArray(result?.check_runs)?result.check_runs:[])
      .filter(check=>check?.name===checkName&&check?.head_sha===commitSha)
      .sort((a,b)=>String(a.started_at??a.created_at??'').localeCompare(String(b.started_at??b.created_at??'')));
    const check=checks.at(-1);
    if(check?.status==='completed') {
      if(check.conclusion!=='success') throw Error('required_check_failed');
      return {name:checkName,sha:commitSha,conclusion:'success'};
    }
    if(attempt+1<maxAttempts) await pause(5000);
  }
  throw Error('required_check_timeout');
}
