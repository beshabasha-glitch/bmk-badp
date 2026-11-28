import {createHash} from 'node:crypto';
import {planDiscovery} from './discovery-planning.mjs';
export async function researchDiscovery(report,{fetcher=fetch,now=()=>new Date().toISOString()}={}){
 const orders=planDiscovery(report);
 const sources=[];
 for(const url of [...new Set(orders.map(o=>o.research))]){
  const record={url,accessedAt:now(),status:'unavailable',executionAuthorized:false};
  try{
   const response=await fetcher(url,{redirect:'error',signal:AbortSignal.timeout(8000),headers:{Accept:'text/html'}});
   if(!response.ok||!response.body)throw Error('unavailable');
   const reader=response.body.getReader();let bytes=0;const hash=createHash('sha256');
   try{while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>2000000)throw Error('size_limit');hash.update(value);}}finally{await reader.cancel().catch(()=>{});}
   record.status='retrieved';record.bytes=bytes;record.sha256=hash.digest('hex');
  }catch{record.status='unavailable';}
  sources.push(record);
 }
 return {sources,workOrders:orders.map(o=>({...o,sourceStatus:sources.find(s=>s.url===o.research)?.status??'unavailable',status:'research-review-required'}))};
}
