import {DatabaseSync} from 'node:sqlite';
import fs from 'node:fs';
export function fixtureDB(){
 const sql=new DatabaseSync(':memory:');sql.exec(fs.readFileSync('migrations/0001_outreach.sql','utf8'));
 const prepare=(query,args=[])=>({
  bind:(...values)=>prepare(query,values),
  first:()=>sql.prepare(query).get(...args)||null,
  all:()=>({results:sql.prepare(query).all(...args)}),
  run:()=>({meta:sql.prepare(query).run(...args)})
 });
 return {prepare,batch:async items=>{sql.exec('BEGIN');try{const values=items.map(i=>i.run());sql.exec('COMMIT');return values}catch(e){sql.exec('ROLLBACK');throw e}}}
}
export const sample=Array.from({length:5},(_,i)=>({name:['Copper Room','North Arch','Juniper Hall','Studio Eight','Harbour Collective'][i],city:'Bristol',sector:'Venue',website:'https://venue'+i+'.example',source:'https://venue'+i+'.example/contact',email:'hello@venue'+i+'.example',reason:'Hosts a recurring independent music night.',offer:'Ticketing',angle:'Repeat audience',subject:'Your next independent night',body:'Would a ticketing walkthrough be useful for your next show?'}));
export const worker=(await import('data:text/javascript;base64,'+Buffer.from(fs.readFileSync('dist/server/index.js')).toString('base64'))).default;
export async function call(env,data,path='/outreach'){
 const req=new Request('http://localhost'+path,data?{method:'POST',headers:{origin:'http://localhost','content-type':'application/json'},body:JSON.stringify(data)}:{});
 const res=await worker.fetch(req,env);return {status:res.status,data:await res.json()}
}
