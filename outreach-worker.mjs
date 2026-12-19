const sender='sam@assemblytickets.com';
const addr=/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/;
const trim=v=>String(v??'').trim();
const norm=v=>trim(v).normalize('NFKC').toLowerCase().replace(/\s+/g,' ');
function web(v){
 if(!v)return '';
 const u=new URL(/^https?:\/\//i.test(v)?v:'https://'+v);
 if(!['http:','https:'].includes(u.protocol)||u.username||u.password||!u.hostname.includes('.')||/\s/.test(v))throw Error('Check the website or source URL.');
 u.hash='';return u.href;
}
function domain(url){try{return new URL(web(url)).hostname.toLowerCase().replace(/^www\./,'')}catch{return ''}}
function readDraft(x){
 if(x.attachments?.length)throw Error('Attachments are unsupported.');
 const d={from:sender};
 for(const k of ['to','cc','bcc','subject','body','angle','source','thread'])d[k]=trim(x[k]);
 if(d.thread&&!/^[a-f0-9]{1,64}$/i.test(d.thread))throw Error('Use the Gmail thread ID.');
 if([d.to,d.cc,d.bcc].some(list=>list&&list.split(',').some(a=>!addr.test(trim(a))))||/[\r\n]/.test(d.subject))throw Error('Check recipients and subject.');
 if(d.source)d.source=web(d.source);
 return d;
}
async function intake(db,input,accept=false,distinct=[]){
 if(!Array.isArray(input)||!input.length||input.length>50)throw Error('Import between 1 and 50 rows.');
 const records=(await db.prepare("SELECT id,data FROM records WHERE id!='settings'").all()).results.map(x=>JSON.parse(x.data));
 const keys=new Map((await db.prepare('SELECT import_key,company FROM outreach WHERE import_key IS NOT NULL').all()).results.map(x=>[x.import_key,x.company]));
 const results=[];
 for(const [i,x] of input.entries()){
  try{
   const r={};for(const k of ['name','website','city','sector','email','contactPage','source','offer','reason','subject','body','angle'])r[k]=trim(x[k]);
   for(const k of ['name','website','city','sector','source','offer','reason'])if(!r[k])throw Error('Missing '+k);
   for(const k of ['website','source','contactPage'])r[k]=web(r[k]);
   if(r.email&&!addr.test(r.email))throw Error('Invalid verified email.');
   const key=JSON.stringify([norm(r.name),norm(r.city),r.website.toLowerCase().replace(/\/$/,'')]);
   const match=records.find(a=>(norm(a.name)===norm(r.name)&&norm(a.city)===norm(r.city))||domain(a.website)===domain(r.website));
   let status=keys.has(key)?'Already existed':match&&!distinct.includes(i)?'Review duplicate':'Ready';
   const company=keys.get(key)||crypto.randomUUID();
   const draft=readDraft({to:r.email,subject:r.subject,body:r.body,angle:r.angle||r.offer,source:r.source});
   if(status==='Ready'){
    const record={id:company,name:r.name,website:r.website,city:r.city,type:r.sector,publicEmail:r.email,status:'Prospect',source:r.source,contactPage:r.contactPage,description:r.reason,offer:r.offer,stage:0,v:Array(14).fill(0),deals:[],contacts:[],tasks:[],logs:[]};
    if(accept){
     try{await db.batch([db.prepare('INSERT INTO records VALUES(?,?,1)').bind(company,JSON.stringify(record)),db.prepare('INSERT INTO outreach(company,import_key,draft) VALUES(?,?,?)').bind(company,key,JSON.stringify(draft))]);status='Added'}
     catch(e){if(!await db.prepare('SELECT company FROM outreach WHERE import_key=?').bind(key).first())throw e;status='Already existed'}
    }
    records.push(record);keys.set(key,company)
   }
   results.push({...r,status,match:match?.name||'',missing:!r.email})
  }catch(e){results.push({name:trim(x?.name),status:'Needs fixing',message:e.message})}
 }
 return results
}
async function currentOutreachSignature(gateway,req){
 const signature=await gateway.signature(req);
 if(typeof signature!=='string'||!signature.trim()||signature.length>100000)throw Error('No usable Gmail signature. Set your signature in Gmail and review again.');
 return signature;
}
async function outreachApi(req,env){
 const db=env.DB,reply=(value,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store'}});
 const url=new URL(req.url),machine=url.pathname==='/outreach/import';
 if(machine&&(!env.OUTREACH_IMPORT_TOKEN||req.headers.get('Authorization')!=='Bearer '+env.OUTREACH_IMPORT_TOKEN))return reply({error:'Unauthorised import.'},403);
 try{
  if(!machine&&req.method==='GET'){
   const list=async sql=>(await db.prepare(sql).all()).results;
   const gateway=env.OUTREACH_GATEWAY;
   const connected=gateway?await gateway.reviewer(req)===sender:false;
   return reply({attempts:await list("SELECT company,version,state FROM outreach_approval"),drafts:(await list('SELECT company,version,draft,skipped FROM outreach')).map(r=>({...r,...JSON.parse(r.draft),draft:undefined})),events:(await list('SELECT * FROM outreach_event ORDER BY at,id')).map(e=>({...e,snapshot:JSON.parse(e.snapshot)})),suppressed:(await list('SELECT address FROM outreach_suppression')).map(r=>r.address),connected,sync:await db.prepare("SELECT last_success,error FROM outreach_sync WHERE id=1").first()})
  }
  if(req.method!=='POST'||(!machine&&req.headers.get('origin')!==url.origin))return reply({error:'Invalid request origin.'},403);
  const raw=await req.text();if(raw.length>250000)return reply({error:'Batch too large.'},413);
  const x=JSON.parse(raw);
  if(machine||['preview','import'].includes(x.action))return reply(await intake(db,x.rows,machine||x.action==='import',machine?[]:x.distinct||[]));
  if(x.action==='signature'){
   const gateway=env.OUTREACH_GATEWAY;
   if(!gateway||await gateway.reviewer(req)!==sender)return reply({error:'Authenticated mailbox required.'},403);
   return reply({signatureHtml:await currentOutreachSignature(gateway,req)});
  }
  if(x.action==='approve'||x.action==='send')return approveOutreach(db,env.OUTREACH_GATEWAY,req,x,reply);
  if(!await db.prepare("SELECT id FROM records WHERE id=? AND id!='settings'").bind(x.company).first())return reply({error:'Company unavailable.'},404);
  if(x.action==='reconcile'){
   const gateway=env.OUTREACH_GATEWAY;
   if(!gateway||await gateway.reviewer(req)!==sender)return reply({error:'Authenticated mailbox required.'},403);
   const pending=await db.prepare("SELECT * FROM outreach_approval WHERE company=? AND state IN ('uncertain','reserved')").bind(x.company).first();
   if(!pending)return reply({error:'No pending attempt.'},409);
   const receipt=await gateway.findReceipt(pending.token);
   if(!receipt)return reply({error:'No confirmed receipt. Sending remains locked.'},409);
   await confirmReceipt(db,x.company,pending.token,JSON.parse(pending.exact_message),receipt);return reply({ok:true})
  }
  if(x.action==='draft'){
   const draft=readDraft(x);
   const q=await db.prepare('INSERT INTO outreach(company,draft) SELECT ?,? WHERE ?=0 OR EXISTS(SELECT 1 FROM outreach WHERE company=?) ON CONFLICT(company) DO UPDATE SET draft=excluded.draft,version=version+1,skipped=0 WHERE version=?').bind(x.company,JSON.stringify(draft),x.version,x.company,x.version).run();
   return reply({ok:!!q.meta.changes,error:q.meta.changes?undefined:'Draft changed. Reopen the latest version.'},q.meta.changes?200:409)
  }
  if(x.action==='skip'){
   const q=await db.prepare('UPDATE outreach SET skipped=1,version=version+1 WHERE company=? AND version=?').bind(x.company,x.version).run();return reply({ok:!!q.meta.changes},q.meta.changes?200:409)
  }
  if(x.action==='sync'){
   const gateway=env.OUTREACH_GATEWAY;
   if(!gateway||await gateway.reviewer(req)!==sender)return reply({error:'Mailbox disconnected.'},403);
   const threads=await db.prepare('SELECT DISTINCT thread,address FROM outreach_event WHERE company=?').bind(x.company).all();
   try{
    for(const {thread,address} of threads.results){
     // The gateway returns only incoming messages for this linked thread and contact.
     const messages=await gateway.incoming(thread,address);
     for(const m of messages){
      if(!/^[a-f0-9]+$/i.test(m.id)||m.thread!==thread||!Number.isFinite(Date.parse(m.at)))continue;
      const kind=['Auto-reply','Bounce','Opt-out','Human reply'].includes(m.kind)?m.kind:'Human reply';
      const insert=db.prepare('INSERT OR IGNORE INTO outreach_event VALUES(?,?,?,?,?,?,?,?)').bind('gmail-'+m.id,x.company,thread,kind,m.at,address,'',JSON.stringify({}));
      const statements=[insert];if(['Bounce','Opt-out'].includes(kind))statements.push(db.prepare('INSERT OR IGNORE INTO outreach_suppression VALUES(?,?)').bind(address,m.at));
      await db.batch(statements)
     }
    }
    await db.prepare("INSERT INTO outreach_sync VALUES(1,?,NULL) ON CONFLICT(id) DO UPDATE SET last_success=excluded.last_success,error=NULL").bind(new Date().toISOString()).run();return reply({ok:true})
   }catch{await db.prepare("INSERT INTO outreach_sync VALUES(1,NULL,'Thread sync failed') ON CONFLICT(id) DO UPDATE SET error=excluded.error").run();return reply({error:'Thread sync failed.'},502)}
  }
  if(x.action==='outcome'){
   const kinds=['First contact','Follow-up','Human reply','Positive reply','Auto-reply','Bounce','Opt-out','Meeting booked','Thread linked','Send failed','Outcome uncertain'];
   const row=await db.prepare('SELECT draft,version FROM outreach WHERE company=?').bind(x.company).first();
   if(!row||row.version!==x.version)return reply({error:'Reopen the latest draft.'},409);
   const d=JSON.parse(row.draft),thread=trim(x.thread),address=norm(x.address);
   if(!kinds.includes(x.kind)||!/^[a-f0-9]{1,64}$/i.test(thread)||!addr.test(address)||!Number.isFinite(Date.parse(x.at))||(x.due&&!/^\d{4}-\d\d-\d\d$/.test(x.due)))throw Error('Check event, thread, recipient and dates.');
   const at=new Date(x.at).toISOString(),id=x.eventId||crypto.randomUUID(),stmts=[];
   const old=await db.prepare('SELECT * FROM outreach_event WHERE id=? AND company=?').bind(id,x.company).first();
   if(x.eventId&&(!old||old.thread!==thread||old.address!==address||old.at!==at||!['Human reply','Positive reply','Auto-reply','Bounce','Opt-out'].includes(old.kind)||!['Human reply','Positive reply','Auto-reply','Bounce','Opt-out'].includes(x.kind)))throw Error('Only the classification of a reply may be corrected.');
   stmts.push(old?db.prepare('UPDATE outreach_event SET kind=? WHERE id=? AND company=?').bind(x.kind,id,x.company):db.prepare('INSERT OR IGNORE INTO outreach_event VALUES(?,?,?,?,?,?,?,?)').bind(id,x.company,thread,x.kind,at,address,x.due||'',row.draft));
   if(['Opt-out','Bounce'].includes(x.kind))stmts.push(db.prepare('INSERT OR IGNORE INTO outreach_suppression VALUES(?,?)').bind(address,at));
   await db.batch(stmts);return reply({ok:true})
  }
  return reply({error:'Unknown action.'},400)
 }catch(e){return reply({error:/SQLITE|D1_|database/i.test(e.message)?'Outreach storage unavailable. Check the migration.':e.message},400)}
}

// A private gateway must authenticate the reviewer's session, own the OAuth
// credentials and reconcile a unique token against the intended mailbox.
// No binding or production gateway is installed by this branch.
async function approveOutreach(db,gateway,req,x,reply){
 if(!gateway)return reply({error:'Draft only. No server Gmail connection.'},403);
 const actor=await gateway.reviewer(req);
 if(actor!==sender||x.action!=='approve')return reply({error:'Reviewer authorisation required.'},403);
 const row=await db.prepare('SELECT * FROM outreach WHERE company=?').bind(x.company).first();
 if(!row||row.skipped||row.version!==x.version||!x.message||x.message.attachments?.length||Object.entries(JSON.parse(row.draft)).some(([k,v])=>x.message[k]!==v)||x.message.from!==sender)return reply({error:'Review the latest saved version.'},409);
 let signatureHtml;
 try{signatureHtml=await currentOutreachSignature(gateway,req)}catch{return reply({error:'Could not read your Gmail signature. Reconnect and review again.'},409)}
 if(x.message.signatureHtml!==signatureHtml)return reply({error:'Gmail signature changed or was not reviewed. Reopen the latest message.'},409);
 const message={...JSON.parse(row.draft),signatureHtml},recipients=[message.to,message.cc,message.bcc].filter(Boolean).join(',').split(',').map(norm);
 if(message.to.includes(',')||!message.to||!message.subject||!message.body)return reply({error:'Complete the message first.'},400);
 const query=(sql,...args)=>db.prepare(sql).bind(...args);
 const token=crypto.randomUUID();
 const lock=await query("INSERT OR IGNORE INTO outreach_approval(company,version,reviewer,approved_at,exact_message,token,state) SELECT company,version,?,?,?,?, 'reserved' FROM outreach WHERE company=? AND version=? AND skipped=0 AND NOT EXISTS(SELECT 1 FROM outreach_approval WHERE company=? AND state IN ('reserved','uncertain'))",actor,new Date().toISOString(),JSON.stringify(message),token,x.company,x.version,x.company).run();
 if(!lock.meta.changes)return reply({error:'Already reviewed or awaiting reconciliation.'},409);
 const update=(state)=>query('UPDATE outreach_approval SET state=? WHERE token=?',state,token).run();
 try{
  const blocked=await query('SELECT address FROM outreach_suppression WHERE address IN ('+recipients.map(()=>'?').join(',')+')',...recipients).first();
  const sent=await query("SELECT thread FROM outreach_event WHERE company=? AND kind IN ('First contact','Follow-up') ORDER BY at DESC LIMIT 1",x.company).first();
  if(sent&&sent.thread!==message.thread){await update('blocked');return reply({error:'Review a follow-up linked to the original thread.'},409)}
  const recent=await query("SELECT id FROM outreach_event WHERE (company=? OR address IN ("+recipients.map(()=>'?').join(',')+")) AND kind IN ('Human reply','Positive reply','Meeting booked','Bounce','Opt-out','Outcome uncertain') LIMIT 1",x.company,...recipients).first();
  if(blocked||recent||!await gateway.clearToSend(message,recipients)){await update('blocked');return reply({error:'Recipient or thread needs review.'},409)}
  const receipt=await gateway.deliver(message,token);
  await confirmReceipt(db,x.company,token,message,receipt);
  return reply({ok:true})
 }catch{await update('uncertain');return reply({error:'Outcome uncertain. Reconcile before retrying.'},409)}
}
async function confirmReceipt(db,company,token,message,receipt){
 if(!receipt?.messageId||!/^[a-f0-9]+$/i.test(receipt.threadId)||!Number.isFinite(Date.parse(receipt.timestamp)))throw Error('Missing provider receipt.');
 await db.batch([
  db.prepare("UPDATE outreach_approval SET state='sent',gmail_id=?,thread=?,sent_at=? WHERE token=?").bind(receipt.messageId,receipt.threadId,receipt.timestamp,token),
  db.prepare('INSERT OR IGNORE INTO outreach_event VALUES(?,?,?,?,?,?,?,?)').bind(token,company,receipt.threadId,message.thread?'Follow-up':'First contact',receipt.timestamp,norm(message.to),'',JSON.stringify(message))
 ])
}
