import test from 'node:test';
import assert from 'node:assert/strict';
import {chatScript} from '../preview/chat-page.mjs';

test('discovery UI reports whether official evidence was actually retrieved',()=>{
 assert.match(chatScript,/Official source retrieved/);
 assert.match(chatScript,/Official source unavailable/);
 assert.match(chatScript,/Source not verified/);
 assert.match(chatScript,/Findings are review-only and cannot authorize execution/);
 assert.match(chatScript,/تم جلب المصدر الرسمي/);
 assert.match(chatScript,/المصدر الرسمي غير متاح/);
});
