import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {candidate,decodeModule,generate,hasGap,research} from '../scripts/locale-engineering.mjs';
import {engineeringRoute} from '../preview/engineering.mjs';

test('locale review binds the full output and rejects extra keys, code and altered translations',()=>{
  const src='export default {"en":"EN","ar":"العربية"};\n';
  const proposed='{"en":"English","ar":"العربية"}';
  const out=candidate('language-names',src,proposed);
  assert.deepEqual(decodeModule(out),JSON.parse(proposed));
  assert.equal(hasGap('language-names',out),false);
  for(const invalid of ['{"en":"English","ar":"x"}','{"en":"English","ar":"العربية","code":"()"}','{"en":"<b>English</b>","ar":"العربية"}']) {
    assert.throws(()=>candidate('language-names',src,invalid));
  }
  assert.throws(()=>candidate('language-names',out,proposed));
});

test('research requires specific upstream content and stores its digest',async()=>{
  const mock=()=>Promise.resolve(Response.json({main:{en:{localeDisplayNames:{languages:{en:'English'}}}}}));
  assert.match((await research('language-names',mock)).digest,/^[a-f0-9]{64}$/);
  await assert.rejects(research('language-names',()=>Promise.resolve(Response.json({}))));
});

test('record quota denial without making an inference or inventing token use',async()=>{
  const db={prepare:()=>({bind:()=>({run:()=>({meta:{changes:0}})})})};
  const events=[];
  const result=await generate('language-names','export default {"en":"EN","ar":"العربية"};',db,
    {OPENROUTER_API_KEY:'fixture'},(...args)=>events.push(args));
  assert.equal(result.reason,'daily_quota');
  assert.deepEqual(events,[['openrouter-free','daily_quota',undefined]]);
});

test('model prompt specifies exact safe locale values and accepts only validated output',async()=>{
  const db={prepare:()=>({bind:()=>({run:async()=>({meta:{changes:1}})})})};
  const events=[];
  const output='{"enLight":"☀ Light","enDark":"◐ Dark","arLight":"☀ فاتح","arDark":"◐ داكن"}';
  let sent;
  const originalFetch=globalThis.fetch;
  let result;
  globalThis.fetch=async(_url,init)=>{
    sent=JSON.parse(init.body);
    return Response.json({usage:{cost:0,prompt_tokens:10,completion_tokens:20},choices:[{finish_reason:'stop',message:{content:output}}]});
  };
  try {
    result=await generate('theme-actions','export default {"enLight":"☀ Light","enDark":"◐ Dark","arLight":"☀ Light","arDark":"◐ Dark"};',db,
      {OPENROUTER_API_KEY:'fixture'},(...args)=>events.push(args));
  } finally { globalThis.fetch=originalFetch; }
  assert.deepEqual(JSON.parse(sent.messages[1].content).acceptedValues,{enLight:'☀ Light',enDark:'◐ Dark',arLight:'☀ فاتح',arDark:'◐ داكن'});
  assert.equal(sent.response_format.json_schema.name,'badp_locale_theme');
  assert.equal(result.provider,'openrouter-free');
  assert.equal(candidate('theme-actions','export default {"enLight":"☀ Light","enDark":"◐ Dark","arLight":"☀ Light","arDark":"◐ Dark"};',result.proposal).includes('فاتح'),true);
  assert.equal(events[0][1],'accepted');
});

test('one model validation repair is bounded and never exposes rejected output in its prompt',async()=>{
  const db={prepare:()=>({bind:()=>({run:async()=>({meta:{changes:1}})})})};
  const events=[],sent=[];
  const outputs=[
    '{"enLight":"☀ Light","enDark":"◐ Dark","arLight":"wrong","arDark":"◐ داكن"}',
    '{"enLight":"☀ Light","enDark":"◐ Dark","arLight":"☀ فاتح","arDark":"◐ داكن"}'
  ];
  const originalFetch=globalThis.fetch;
  globalThis.fetch=async(_url,init)=>{
    sent.push(JSON.parse(init.body));
    return Response.json({usage:{cost:0,prompt_tokens:10,completion_tokens:20},choices:[{finish_reason:'stop',message:{content:outputs.shift()}}]});
  };
  try {
    const result=await generate('theme-actions','export default {"enLight":"☀ Light","enDark":"◐ Dark","arLight":"☀ Light","arDark":"◐ Dark"};',db,
      {OPENROUTER_API_KEY:'fixture'},(...args)=>events.push(args));
    assert.equal(result.provider,'openrouter-free');
  } finally { globalThis.fetch=originalFetch; }
  assert.equal(sent.length,2);
  assert.match(JSON.parse(sent[1].messages[1].content).retry,/failed local validation/);
  assert.doesNotMatch(sent[1].messages[1].content,/wrong/);
  assert.deepEqual(events.map(x=>x[1]),['invalid_proposal','accepted']);
});

test('durable intake is idempotent, scoped, and supports pause/resume',async()=>{
  const db=new DatabaseSync(':memory:');
  try {
    for(const f of ['0010_engineering_queue','0011_engineering_controls','0012_engineering_recipes','0013_engineering_model_tasks','0014_engineering_usage','0015_engineering_discovery_reports']) {
      db.exec(readFileSync(new URL('../db/'+f+'.sql',import.meta.url),'utf8'));
    }
    const legacy={base:'b'.repeat(40),findings:[],workOrders:[]};
    db.prepare('INSERT INTO engineering_discovery_reports(day,base_sha,run_id,report) VALUES (?,?,?,?)').run(20699,legacy.base,'41',JSON.stringify(legacy));
    db.exec(readFileSync(new URL('../db/0016_engineering_discovery_history.sql',import.meta.url),'utf8'));
    assert.equal(db.prepare('SELECT run_id FROM engineering_discovery_runs WHERE day=20699 AND base_sha=?').get(legacy.base).run_id,'41');
    const adapter={prepare:sql=>({
      first:()=>db.prepare(sql).get(), all:()=>({results:db.prepare(sql).all()}),
      bind:(...p)=>({run:()=>({meta:db.prepare(sql).run(...p)}),first:()=>db.prepare(sql).get(...p),all:()=>({results:db.prepare(sql).all(...p)})})
    })};
    const id=crypto.randomUUID();
    const post=payload=>engineeringRoute(new Request('https://badp.test/api/engineering',{
      method:'POST',headers:{Origin:'https://badp.test','Content-Type':'application/json'},body:JSON.stringify({id,...payload})
    }),{ENGINE_DB:adapter,GITHUB_ALLOWED_ID:'owner'},{});
    const command={action:'inspect',command:'افحص واجهات BADP'};
    assert.equal((await post(command)).status,202);
    assert.equal((await post(command)).status,202);
    assert.equal((await post({...command,command:'different'})).status,409);
    for(const action of ['pause','resume']) assert.equal((await post({action})).status,202);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM engineering_intake').get().n,1);
    const report={base:'a'.repeat(40),findings:[],workOrders:[{id:'w1',path:'src/a.mjs',kind:'test-inventory',risk:'unclassified',status:'research-required',executionAuthorized:false,research:'https://nodejs.org/api/test.html'}]};
    db.prepare('INSERT INTO engineering_discovery_runs(day,base_sha,run_id,report) VALUES (?,?,?,?)').run(20700,report.base,'42',JSON.stringify(report));
    db.prepare('INSERT INTO engineering_discovery_runs(day,base_sha,run_id,report) VALUES (?,?,?,?)').run(20700,'c'.repeat(40),'43',JSON.stringify({...report,base:'c'.repeat(40)}));
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM engineering_discovery_runs WHERE day=20700').get().n,2);
    const get=await engineeringRoute(new Request('https://badp.test/api/engineering'),{ENGINE_DB:adapter,GITHUB_ALLOWED_ID:'owner'},{});
    assert.equal(get.status,200);
    assert.deepEqual((await get.json()).discovery.report,report);
  } finally {db.close();}
});
