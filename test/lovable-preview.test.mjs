import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createPreviewServer} from '../scripts/lovable-preview.mjs';
test('offline preview serves only allowlisted static assets',async()=>{
 const server=createPreviewServer();await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{const base='http://127.0.0.1:'+server.address().port;
 const page=await fetch(base);assert.equal(page.status,200);assert.match(await page.text(),/BADP/);assert.match(page.headers.get('content-security-policy'),/default-src 'none'/);
 for(const p of ['/app.js','/style.css'])assert.equal((await fetch(base+p)).status,200);
 for(const p of ['/api/chat','/.env','/package.json','/src/worker.mjs'])assert.equal((await fetch(base+p)).status,404);
 assert.equal((await fetch(base,{method:'POST'})).status,405);
 }finally{await new Promise(resolve=>server.close(resolve));}
});
