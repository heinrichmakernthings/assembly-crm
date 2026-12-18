import test from 'node:test';
import assert from 'node:assert/strict';
import {fixtureDB,call,sample} from './sandbox.mjs';
const signatureHtml='<div><b>Fixture signature</b><img src="https://example.test/logo.png"></div>';
const withSignature=d=>({...d,signatureHtml});
test('five-row import, preview, duplicates, existing CRM and scoped authentication',async()=>{
 const env={DB:fixtureDB()},apply=(rows,distinct)=>call(env,{action:'import',rows,distinct});
 assert.equal((await call(env,{rows:sample},'/outreach/import')).status,403);
 assert.equal((await call(env,{action:'preview',rows:sample})).data.length,5);
 assert.equal((await apply(sample)).data.filter(r=>r.status==='Added').length,5);
 assert.equal((await apply(sample)).data.filter(r=>r.status==='Already existed').length,5);
 const [first]=sample,shared={...first,name:'Separate promoter'};
 assert.equal((await apply([shared])).data[0].status,'Review duplicate');
 assert.equal((await apply([shared],[0])).data[0].status,'Added');
 assert.equal((await apply([{...first,source:''}])).data[0].status,'Needs fixing');
 const crm=(await call(env,null,'/api')).data;assert.equal(crm.rows.length,6);
 assert.ok(crm.rows.every(r=>!r.deals.length&&r.status==='Prospect'&&!r.logs.length))
});
test('exact review, concurrent sends, uncertainty reconciliation and thread sync',async()=>{
 const env={DB:fixtureDB()};await call(env,{action:'import',rows:sample});
 const [d,e]=(await call(env)).data.drafts;
 const approve=(entry,msg=entry)=>call(env,{action:'approve',company:entry.company,version:entry.version,message:withSignature(msg)});
 assert.equal((await approve(d)).status,403);
 let deliveries=0,lost=false;
 const receipt={messageId:'abc',threadId:'aaa',timestamp:'2026-12-09T12:00:00Z'};
 env.OUTREACH_GATEWAY={reviewer:async()=>'wrong',signature:async()=>signatureHtml,clearToSend:async()=>true,deliver:async()=>{deliveries++;if(lost)throw Error();return receipt},findReceipt:async()=>receipt,incoming:async(thread)=>[{id:'fac',thread,kind:'Opt-out',at:'2026-12-10T10:00:00Z'}]};
 assert.equal((await approve(d)).status,403);env.OUTREACH_GATEWAY.reviewer=async()=>'sam@assemblytickets.com';
 for(const k of ['from','to','cc','bcc','subject','body','thread']){
  assert.notEqual((await approve(d,{...d,[k]:k==='thread'?'abc':'edit@example.test'})).status,200)
 }
 const responses=await Promise.all([approve(d),approve(d)]);assert.deepEqual(responses.map(x=>x.status).sort(),[200,409]);assert.equal(deliveries,1);
 await call(env,{action:'sync',company:d.company});const state=(await call(env)).data;
 assert.ok(state.events.some(x=>x.kind==='Opt-out'));assert.ok(state.suppressed.includes(d.to));
 lost=true;assert.equal((await approve(e)).status,409);assert.equal((await approve(e)).status,409);
 assert.equal((await call(env,{action:'draft',...e,body:'Changed'})).status,400);
 assert.equal((await call(env,{action:'reconcile',company:e.company})).status,200);assert.equal(deliveries,2);
 assert.equal((await call(env)).data.events.filter(x=>x.kind==='First contact').length,2)
});
test('edits require fresh review and incoming replies block follow-up even after re-edit',async()=>{
 const env={DB:fixtureDB()};await call(env,{action:'import',rows:[sample[0]]});
 const d=(await call(env)).data.drafts[0];let delivered=0;
 const req=(action,x={})=>call(env,{action,company:d.company,version:d.version,...x});
 env.OUTREACH_GATEWAY={reviewer:async()=>'sam@assemblytickets.com',signature:async()=>signatureHtml,clearToSend:async()=>true,deliver:async()=>{delivered++;return {messageId:'123',threadId:'abc',timestamp:'2026-12-01T12:00:00Z'}}};
 await req('draft',{...d,subject:'Revised terms'});assert.equal((await req('approve',{message:withSignature(d)})).status,409);
 const revised=(await call(env)).data.drafts[0];assert.equal((await req('approve',{version:revised.version,message:withSignature(revised)})).status,200);
 await req('outcome',{version:revised.version,kind:'Human reply',thread:'abc',address:d.to,at:'2026-12-02T12:00:00Z'});
 await req('draft',{...revised,thread:'abc',subject:'Follow-up'});const follow=(await call(env)).data.drafts[0];
 assert.equal((await req('approve',{version:follow.version,message:withSignature(follow)})).status,409);assert.equal(delivered,1);
});
test('atomic import preserves a pre-existing priced deal and forecast inputs',async()=>{
 const env={DB:fixtureDB()},old={id:'existing',name:sample[0].name,city:'Bristol',website:sample[0].website,deals:[{id:'deal',stage:2,monthlyRevenue:'200',onceRevenue:'50'}],logs:[],v:Array(14).fill(0)};
 env.DB.prepare('INSERT INTO records VALUES(?,?,7)').bind(old.id,JSON.stringify(old)).run();
 const result=await call(env,{action:'import',rows:sample});assert.equal(result.data[0].status,'Review duplicate');
 assert.deepEqual(env.DB.prepare('SELECT * FROM records WHERE id=?').bind(old.id).first().data,JSON.stringify(old))
});
test('provider success followed by CRM log failure recovers the receipt exactly once',async()=>{
 const env={DB:fixtureDB()};await call(env,{action:'import',rows:[sample[0]]});
 const d=(await call(env)).data.drafts[0],receipt={messageId:'dc',threadId:'dead',timestamp:'2026-12-09T09:00:00Z'};
 let sends=0;env.OUTREACH_GATEWAY={reviewer:async()=>d.from,signature:async()=>signatureHtml,clearToSend:async()=>true,deliver:async()=>{sends++;return receipt},findReceipt:async()=>receipt};
 const batch=env.DB.batch;env.DB.batch=async()=>{throw Error('Fixture log failure')};
 const request={company:d.company,version:d.version,message:withSignature(d),action:'approve'};
 assert.equal((await call(env,request)).status,409);assert.equal((await call(env)).data.events.length,0);
 env.DB.batch=batch;assert.equal((await call(env,request)).status,409);
 assert.equal((await call(env,{company:d.company,action:'reconcile'})).status,200);
 const state=(await call(env)).data;assert.equal(state.events.length,1);assert.equal(state.attempts[0].state,'sent');assert.equal(sends,1)
});
test('a shared recipient reply cancels another company’s due follow-up without stopping unrelated contacts',async()=>{
 const fs=await import('node:fs');
 const source=fs.readFileSync('outreach.js','utf8');
 const extract=(a,b)=>source.slice(source.indexOf(a),source.indexOf(b));
 const classify=Function('outreachData',extract('const isTouch','const mailLink')+extract('function outreachState','function outreachQueue')+'return outreachState')({attempts:[]});
 const draft={company:'two',to:'hello@shared.example'},events=[{company:'two',kind:'First contact',due:'2026-12-01'}, {company:'one',address:'hello@shared.example',kind:'Human reply'}];
 assert.equal(classify(draft,events,[],'2026-12-09').status,'Human reply');
 assert.equal(classify(draft,events,[],'2026-12-09').group,'');
 assert.equal(classify({...draft,to:'other@example.com'},events,[],'2026-12-09').group,'Needs follow-up')
});

test('configured signature is part of exact review and saved delivery snapshot',async()=>{
 const env={DB:fixtureDB()};await call(env,{action:'import',rows:[sample[0]]});
 const d=(await call(env)).data.drafts[0];let delivered,html=signatureHtml;
 const request=message=>call(env,{action:'approve',company:d.company,version:d.version,message});
 assert.equal((await call(env,{action:'signature'})).status,403);
 env.OUTREACH_GATEWAY={reviewer:async()=>d.from,signature:async()=>html,clearToSend:async()=>true,deliver:async m=>{delivered=m;return {messageId:'123',threadId:'abc',timestamp:'2026-12-01T12:00:00Z'}}};
 assert.equal((await call(env,{action:'signature'})).data.signatureHtml,html);
 assert.equal((await request(d)).status,409);
 assert.equal((await request({...d,signatureHtml:'<b>invented</b>'})).status,409);
 html='<div>Updated in Gmail</div>';
 assert.equal((await request(withSignature(d))).status,409);
 assert.equal(delivered,undefined);
 html='';
 assert.equal((await request({...d,signatureHtml:''})).status,409);
 html=signatureHtml;
 assert.equal((await request(withSignature(d))).status,200);
 assert.equal(delivered.signatureHtml,signatureHtml);
 const snapshot=JSON.parse(env.DB.prepare('SELECT exact_message FROM outreach_approval').first().exact_message);
 assert.equal(snapshot.signatureHtml,signatureHtml);assert.equal(snapshot.body,d.body);
 assert.equal((await call(env)).data.events[0].snapshot.signatureHtml,signatureHtml);
});
