import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {discoverDashboardOpportunities} from '../src/dashboard-opportunity-discovery.mjs';
import {eligibleDashboardTasks} from '../src/dashboard-task-engineering.mjs';

const base='a'.repeat(40);
const current=Object.fromEntries(['preview/engineering.mjs','preview/chat-page.mjs','preview/worker.mjs']
 .map(path=>[path,readFileSync(new URL('../'+path,import.meta.url),'utf8')]));

test('reports unmet dashboard contracts with immutable evidence but no execution authority',()=>{
 const report=discoverDashboardOpportunities({base,read:path=>current[path]});
 assert.ok(report.length>=3);
 assert.deepEqual(report,discoverDashboardOpportunities({base,read:path=>current[path]}));
 assert.ok(report.every(item=>item.base===base&&item.executionAuthorized===false&&item.status==='review-required'));
 assert.ok(report.filter(item=>item.verifierAvailable).every(item=>item.excludedReason===null));
 assert.ok(report.filter(item=>!item.verifierAvailable).every(item=>item.excludedReason==='trusted_task_specific_verifier_missing'));
 assert.deepEqual(eligibleDashboardTasks(report).map(item=>item.requirement),['data-freshness','retry-visibility']);
 assert.ok(report.every(item=>item.allowedFiles.length>0&&item.evidence.length===item.allowedFiles.length));
});

test('removes the freshness opportunity only when both API and bilingual UI evidence exist',()=>{
 const source={...current,
  'preview/engineering.mjs':current['preview/engineering.mjs']+'\nconst response = {generatedAt:new Date().toISOString()};',
  'preview/chat-page.mjs':current['preview/chat-page.mjs']+'\nconst generatedAt = new Date().toISOString(); const label = "Last updated · آخر تحديث"; const shown = new Date(generatedAt);',
 };
 assert.ok(!discoverDashboardOpportunities({base,read:path=>source[path]}).some(item=>item.requirement==='data-freshness'));
});

test('rejects invalid commits, unbounded inputs and missing source files',()=>{
 assert.throws(()=>discoverDashboardOpportunities({base:'bad',read:()=>''}),/invalid_dashboard_inventory/);
 assert.throws(()=>discoverDashboardOpportunities({base,read:path=>path==='preview/chat-page.mjs'?'x'.repeat(300001):''}),/invalid_dashboard_source/);
 assert.throws(()=>discoverDashboardOpportunities({base,read:()=>undefined}),/invalid_dashboard_source/);
});
