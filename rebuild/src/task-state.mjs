const next = Object.freeze({
 proposed:['authorized','cancelled'],authorized:['queued','cancelled'],queued:['inspecting','cancelled','blocked'],
 inspecting:['planning','failed','blocked'],planning:['generating','failed','blocked'],
 generating:['verifying','failed','blocked'],verifying:['review_ready','failed','blocked'],
 review_ready:['publishing','cancelled','blocked'],publishing:['pr_open','failed','blocked'],
 pr_open:['merge_ready','blocked','cancelled'],merge_ready:['merged','blocked'],
 merged:['deploying','blocked'],deploying:['verified','failed','rolled_back'],
 verified:['completed','rolled_back'],failed:[],blocked:[],cancelled:[],rolled_back:[],completed:[]
});
export function transitionTask(task,{to,expectedRevision,evidenceId,authorized=false}={}){
 if(!task||!Object.hasOwn(next,task.status)||!Number.isSafeInteger(task.revision)||task.revision<0||task.revision>=Number.MAX_SAFE_INTEGER||task.revision!==expectedRevision)throw Error('stale_or_invalid_task');
 if(!next[task.status].includes(to))throw Error('invalid_transition');
 if(typeof evidenceId!=='string'||!evidenceId.trim())throw Error('evidence_required');
 if(['authorized','publishing','merge_ready','merged','deploying'].includes(to)&&authorized!==true)throw Error('authorization_required');
 return Object.freeze({...task,status:to,revision:task.revision+1,evidenceId});
}
