import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const assets=new Map([['/',['index.html','text/html; charset=utf-8']],['/index.html',['index.html','text/html; charset=utf-8']],['/app.js',['app.js','text/javascript; charset=utf-8']],['/style.css',['style.css','text/css; charset=utf-8']]]);
export function createPreviewServer(){
 return createServer(async(req,res)=>{
  const path=new URL(req.url,'http://localhost').pathname;
  const headers={'cache-control':'no-store','x-content-type-options':'nosniff','content-security-policy':"default-src 'none'; script-src 'self'; style-src 'self'; form-action 'none'; base-uri 'none'"};
  if(!['GET','HEAD'].includes(req.method)){res.writeHead(405,{...headers,allow:'GET, HEAD'});return res.end();}
  const asset=assets.get(path);if(!asset){res.writeHead(404,headers);return res.end();}
  try{const data=await readFile(new URL('../public/'+asset[0],import.meta.url));res.writeHead(200,{...headers,'content-type':asset[1]});res.end(req.method==='HEAD'?undefined:data);}catch{res.writeHead(500,headers);res.end();}
 });
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
 const port=Number(process.env.PORT||5173);
 if(!Number.isInteger(port)||port<1||port>65535)throw Error('Invalid PORT');
 createPreviewServer().listen(port,'0.0.0.0',()=>console.log('BADP offline preview on port '+port));
}
