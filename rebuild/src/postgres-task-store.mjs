// A trusted server-side PostgreSQL client/pool must be supplied; never expose it to browsers.
export function createTaskStore(pool){
 if(typeof pool?.connect!=='function')throw Error('pool_required');
 return {async insertOwnedProposal({ownerId,projectId,objective,requestKey}){
 const db=await pool.connect();
 try{
 await db.query('BEGIN');
 const owned=await db.query('SELECT id FROM badp.projects WHERE id=$1 AND owner_id=$2 FOR KEY SHARE',[projectId,ownerId]);
 if(owned.rowCount!==1)throw Error('project_denied');
 const inserted=await db.query("INSERT INTO badp.tasks(project_id,owner_id,objective,request_key) VALUES ($1,$2,$3,$4) ON CONFLICT(project_id,request_key) DO NOTHING RETURNING id,project_id,owner_id,objective,request_key,status,revision",[projectId,ownerId,objective,requestKey]);
 const result=inserted.rowCount===1?inserted:await db.query('SELECT id,project_id,owner_id,objective,request_key,status,revision FROM badp.tasks WHERE project_id=$1 AND owner_id=$2 AND request_key=$3',[projectId,ownerId,requestKey]);
 const r=result.rows[0];
 if(!r||r.objective!==objective||r.status!=='proposed'||Number(r.revision)!==0)throw Error('request_conflict');
 if(inserted.rowCount===1)await db.query("INSERT INTO badp.task_events(task_id,project_id,owner_id,revision,event_type,evidence_ref) VALUES ($1,$2,$3,0,'proposed',$4)",[r.id,projectId,ownerId,'intake:'+requestKey]);
 await db.query('COMMIT');
 return {id:r.id,projectId:r.project_id,ownerId:r.owner_id,objective:r.objective,requestKey:r.request_key,status:r.status,revision:Number(r.revision)};
 }catch(e){try{await db.query('ROLLBACK');}catch{}throw e;}finally{db.release();}
 }};
}
