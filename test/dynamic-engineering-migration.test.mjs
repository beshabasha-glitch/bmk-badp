import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';

test('dynamic task-kind migration preserves tasks, usage attempts, active uniqueness and foreign keys',()=>{
 const db=new DatabaseSync(':memory:');
 try{
  db.exec('PRAGMA foreign_keys=ON');
  for(const file of ['0010_engineering_queue.sql','0011_engineering_controls.sql','0012_engineering_recipes.sql','0013_engineering_model_tasks.sql','0014_engineering_usage.sql','0015_engineering_discovery_reports.sql','0016_engineering_discovery_history.sql','0017_reusable_model_task_kinds.sql']){
   db.exec(readFileSync(new URL('../db/'+file,import.meta.url),'utf8'));
  }
  db.prepare("INSERT INTO engineering_model_tasks(id,owner,kind,research,base_sha) VALUES ('old','owner','theme-actions','{}',?)").run('a'.repeat(40));
  db.prepare("INSERT INTO engineering_usage(task_id,run_id,provider,outcome,prompt_tokens,completion_tokens,reported_cost) VALUES ('old','1','openrouter-free','accepted',12,3,0)").run();
  db.exec(readFileSync(new URL('../db/0018_dynamic_model_task_kinds.sql',import.meta.url),'utf8'));
  db.exec(readFileSync(new URL('../db/0019_engineering_usage_attempts.sql',import.meta.url),'utf8'));
  db.prepare("INSERT INTO engineering_model_tasks(id,owner,kind,research,base_sha) VALUES ('freshness','owner','dashboard-data-freshness','{}',?)").run('b'.repeat(40));
  assert.equal(db.prepare("SELECT kind FROM engineering_model_tasks WHERE id='old'").get().kind,'theme-actions');
  assert.equal(db.prepare("SELECT outcome FROM engineering_usage WHERE task_id='old'").get().outcome,'accepted');
  db.prepare("INSERT INTO engineering_usage(task_id,run_id,provider,outcome) VALUES ('freshness','run-a','openrouter-free','provider_or_validation_failure')").run();
  db.prepare("INSERT INTO engineering_usage(task_id,run_id,provider,outcome) VALUES ('freshness','run-a','openrouter-free','accepted')").run();
  assert.equal(db.prepare("SELECT count(*) AS n FROM engineering_usage WHERE task_id='freshness' AND run_id='run-a'").get().n,2);
  assert.throws(()=>db.prepare("INSERT INTO engineering_model_tasks(id,owner,kind,research,base_sha) VALUES ('duplicate','owner','dashboard-data-freshness','{}',?)").run('b'.repeat(40)));
  assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0);
  assert.ok(db.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name='engineering_model_tasks_dynamic_kind'").get());
  assert.ok(db.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name='engineering_usage_attempts_recorded'").get());
 }finally{db.close();}
});
