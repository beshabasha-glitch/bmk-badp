// Read-only inventory: findings are proposals, never execution authority.
import {createHash} from 'node:crypto';
const hash=s=>createHash('sha256').update(s).digest('hex');
export function discoverRepository({base,paths,read}){
 if(!/^[a-f0-9]{40}$/.test(base)||!Array.isArray(paths)||paths.length>10000||typeof read!=='function')throw Error('invalid_inventory');
 const inventory=[...new Set(paths)].sort();
 const known=new Set(inventory);
 const testFiles=inventory.filter(path=>/^test\/.+\.test\.mjs$/.test(path));
 const testReferences=new Map();
 let testInventoryBytes=0;
 for(const testPath of testFiles){
  const content=read(testPath);
  if(typeof content!=='string')throw Error('invalid_test_inventory');
  testInventoryBytes+=Buffer.byteLength(content);
  if(testInventoryBytes>8000000)throw Error('invalid_test_inventory');
  testReferences.set(testPath,content);
 }
 const findings=[];
 const add=(kind,path,priority,evidence)=>findings.push({id:hash(kind+'\0'+path),kind,path,priority,evidence,base,status:'review-required',executionAuthorized:false});
 for(const path of inventory){
  if(!/^(src|scripts)\/[a-z0-9-]+\.mjs$/.test(path))continue;
  const name=path.split('/').pop().replace(/\.mjs$/,'');
  if(known.has('test/'+name+'.test.mjs'))continue;
  const importPath='../'+path;
  const related=[...testReferences].filter(([,content])=>content.includes(importPath)).map(([testPath])=>testPath);
  if(!related.length)add('test-inventory',path,2,'No dedicated test or direct test import found; inspect transitive coverage before proposing a change.');
 }
 for(const path of inventory.filter(p=>/^\.github\/workflows\/[a-z0-9-]+\.ya?ml$/.test(p))){
  const content=read(path);
  if(typeof content!=='string'||Buffer.byteLength(content)>128000)throw Error('invalid_workflow');
  const refs=[...content.matchAll(/^\s*(?:-\s*)?uses:\s*([\w.-]+\/[\w./-]+)@([^\s#]+)\s*(?:#.*)?$/gm)];
  if(refs.some(m=>!/^[a-f0-9]{40}$/.test(m[2])))add('mutable-action-reference',path,1,'At least one external action uses a mutable or non-SHA reference; verify upstream provenance before pinning.');
 }
 return {base,inventoryCount:inventory.length,findings:findings.sort((a,b)=>a.priority-b.priority||a.path.localeCompare(b.path)).slice(0,100)};
}
