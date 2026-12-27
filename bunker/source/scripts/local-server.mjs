import http from 'node:http';
import worker from '../dist/server/index.js';
import {database} from './sqlite-adapter.mjs';
const DB=database(process.env.BUNKER_DB||':memory:');
const port=Number(process.env.PORT||3000);
http.createServer(async(req,res)=>{
 try{
   const body=[];for await(const chunk of req)body.push(chunk);
   const request=new Request('http://'+(req.headers.host||'localhost')+req.url,{method:req.method,headers:req.headers,body:body.length?Buffer.concat(body):undefined});
   const response=await worker.fetch(request,{DB});
   res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
 }catch(e){res.writeHead(500).end('Server error');console.error(e.message);}
}).listen(port,'0.0.0.0',()=>console.log('Bunker local preview on port '+port));
