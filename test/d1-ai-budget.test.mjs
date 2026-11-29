import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {budgetSchema,d1AiBudget} from '../src/d1-ai-budget.mjs';
test('eight bounded reservations per UTC day across instances',async()=>{
 const sql=new DatabaseSync(':memory:');
 try{sql.exec(budgetSchema);
 const db={prepare:q=>({bind:(...args)=>({run:()=>({meta:{changes:Number(sql.prepare(q).run(...args).changes)}})})})};
 const req={providerId:'groq',inputBytes:100,maxCompletionTokens:2048};
 const largeContext={providerId:'openrouter-free',inputBytes:32000,maxCompletionTokens:2048};
 assert.equal((await d1AiBudget(db).reserve(largeContext)).allowed,true);
 assert.equal(sql.prepare('SELECT units FROM ai_daily_budget WHERE provider=?').get('openrouter-free').units,34048);
 const results=await Promise.all(Array.from({length:9},()=>d1AiBudget(db).reserve(req)));
 assert.equal(results.filter(x=>x.allowed).length,8);
 assert.equal(sql.prepare('SELECT requests FROM ai_daily_budget WHERE provider=?').get('groq').requests,8);
 assert.equal((await d1AiBudget({prepare(){throw Error('offline');}}).reserve(req)).allowed,false);
 }finally{sql.close();}
});
