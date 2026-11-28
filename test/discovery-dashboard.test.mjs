import test from 'node:test';
import assert from 'node:assert/strict';
import {chatPage} from '../preview/chat-page.mjs';

test('discovery UI reports whether official evidence was actually retrieved',()=>{
 const page=chatPage('en','dark');
 assert.match(page,/Official source retrieved/);
 assert.match(page,/Official source unavailable/);
 assert.match(page,/Source not verified/);
 assert.match(page,/Findings are review-only and cannot authorize execution/);
});
