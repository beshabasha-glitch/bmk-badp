import {createHash} from 'node:crypto';
import {planDiscovery} from './discovery-planning.mjs';
const excerptLimit=4000;
function textExcerpt(input){
 // External pages are evidence only. Remove executable/style markup before
 // retaining a small plain-text excerpt; never interpret it as instructions.
 return input.replace(/<!--[\s\S]*?-->/g,' ')
  .replace(/<(script|style|noscript|svg|iframe|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,' ')
  .replace(/<[^>]*>/g,' ')
  .replace(/&#(?:x([\da-f]+)|(\d+));?/gi,(_,hex,dec)=>String.fromCodePoint(Math.min(0x10ffff,parseInt(hex??dec,hex?16:10))))
  .replace(/&(?:nbsp|#160);/gi,' ').replace(/&amp;/gi,'&').replace(/&lt;/gi,'<').replace(/&gt;/gi,'>').replace(/&quot;/gi,'"').replace(/&#39;|&apos;/gi,"'")
  .replace(/\s+/g,' ').trim().slice(0,excerptLimit);
}
export async function researchDiscovery(report,{fetcher=fetch,now=()=>new Date().toISOString()}={}){
 const orders=planDiscovery(report);
 const sources=[];
 for(const url of [...new Set(orders.map(o=>o.research))]){
  const record={url,accessedAt:now(),status:'unavailable',executionAuthorized:false};
  try{
   const response=await fetcher(url,{redirect:'error',signal:AbortSignal.timeout(8000),headers:{Accept:'text/html'}});
   if(!response.ok||!response.body)throw Error('unavailable');
   const mediaType=(response.headers.get('content-type')??'').split(';')[0].trim().toLowerCase();
   if(mediaType!=='text/html'&&mediaType!=='application/xhtml+xml')throw Error('unsupported_media_type');
   const reader=response.body.getReader();let bytes=0;const hash=createHash('sha256');const chunks=[];
   try{while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>2000000)throw Error('size_limit');hash.update(value);chunks.push(value);}}finally{await reader.cancel().catch(()=>{});}
   const excerpt=textExcerpt(new TextDecoder('utf-8',{fatal:false}).decode(Buffer.concat(chunks)));
   if(!excerpt)throw Error('empty_source');
   record.status='retrieved';record.bytes=bytes;record.sha256=hash.digest('hex');record.excerpt=excerpt;
  }catch{record.status='unavailable';}
  sources.push(record);
 }
 return {sources,workOrders:orders.map(o=>({...o,sourceStatus:sources.find(s=>s.url===o.research)?.status??'unavailable',status:'research-review-required'}))};
}
