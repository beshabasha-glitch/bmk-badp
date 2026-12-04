// Pure contract: caller must supply a verified server-side identity and a transactional store.
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export async function intakeTask({identity,projectId,objective,requestKey},store){
 if(identity?.verified!==true||!uuid.test(identity.userId??''))throw Error('authentication_required');
 if(!uuid.test(projectId??'')||!uuid.test(requestKey??'')||typeof objective!=='string'||!objective.trim()||objective.trim().length>4000)throw Error('invalid_intake');
 if(typeof store?.insertOwnedProposal!=='function')throw Error('store_unavailable');
 // Store must enforce owner scope and idempotency atomically; do not trust browser ownership.
 const task=await store.insertOwnedProposal({ownerId:identity.userId,projectId,objective:objective.trim(),requestKey});
 if(!task||task.ownerId!==identity.userId||task.projectId!==projectId||task.requestKey!==requestKey||task.objective!==objective.trim()||task.status!=='proposed'||task.revision!==0)throw Error('intake_conflict_or_denied');
 return {id:task.id,projectId:task.projectId,status:task.status,revision:task.revision};
}
