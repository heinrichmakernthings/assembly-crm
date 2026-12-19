import http from 'node:http';
import {fixtureDB,call,sample,worker} from './sandbox.mjs';
const env={DB:fixtureDB()};await call(env,{action:'import',rows:sample});
const drafts=(await call(env)).data.drafts;
for(const i of [1,2])await call(env,{action:'outcome',company:drafts[i].company,version:1,kind:'First contact',at:'2026-12-01T10:00:00Z',due:i===1?'2099-01-01':'2026-12-03',thread:'abc'+i,address:drafts[i].to});
http.createServer(async(q,r)=>{const chunks=[];for await(const c of q)chunks.push(c);const host='http://127.0.0.1:8197';const response=await worker.fetch(new Request(host+q.url,{method:q.method,headers:q.headers,body:chunks.length?Buffer.concat(chunks):undefined}),env);r.writeHead(response.status,Object.fromEntries(response.headers));r.end(Buffer.from(await response.arrayBuffer()))}).listen(8197,'127.0.0.1');
