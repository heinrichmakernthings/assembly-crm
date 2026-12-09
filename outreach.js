const outreachMailbox='sam@assemblytickets.com';
let outreachData, outreachError='', outreachLoading=false;
async function outreachRequest(payload){
 const res=await fetch('/outreach',payload?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)}:{cache:'no-store'});
 const result=await res.json();if(!res.ok)throw Error(result.error||'Request failed. Refresh and retry.');return result
}
async function refreshOutreach(){
 if(outreachLoading)return;
 outreachLoading=true;outreachError='';
 try{outreachData=await outreachRequest()}catch(e){outreachError=e.message}finally{outreachLoading=false;render()}
}
function outreachLogs(id){
 if(!outreachData&&!outreachError&&!outreachLoading)queueMicrotask(refreshOutreach);
 return (outreachData?.events||[]).filter(e=>e.company===id).map(e=>({kind:'Outreach · '+(e.id.startsWith('gmail-')?'synced':outreachData.attempts?.some(a=>a.company===id&&a.state==='sent')?'recorded':'manual'),at:e.at,threadId:e.thread,url:mailLink(e.thread),text:e.kind+' · '+e.address+(isTouch(e)?'\n'+e.snapshot.subject+'\n'+e.snapshot.body:'')}))
}
const isTouch=e=>['First contact','Follow-up'].includes(e.kind);
const stopped=e=>['Human reply','Positive reply','Bounce','Opt-out','Meeting booked'].includes(e.kind);
const mailLink=t=>'https://mail.google.com/mail/u/?authuser='+encodeURIComponent(outreachMailbox)+'#all/'+encodeURIComponent(t);
const threadLink=t=>'<a target="_blank" rel="noopener" href="'+esc(mailLink(t))+'">Open thread</a>';
function outreachState(d,events,suppressed,day){
 const history=events.filter(e=>e.company===d.company),last=history.at(-1),touch=history.filter(isTouch).at(-1);
 const recipients=[d.to,d.cc,d.bcc].join(',').split(',').map(a=>a.trim().toLowerCase()).filter(Boolean);
 const suppressedRecipient=recipients.some(a=>suppressed.includes(a));
 const stop=events.filter(e=>stopped(e)&&(e.company===d.company||recipients.includes(e.address))).at(-1);
 const pending=outreachData?.attempts?.some(a=>a.company===d.company&&['reserved','uncertain'].includes(a.state));
 if(pending)return {group:'Needs approval',status:'Outcome uncertain',last,attention:true};
 const attention=!d.to||outreachData?.attempts?.some(a=>a.company===d.company&&a.version===d.version&&a.state==='blocked')||['Send failed','Outcome uncertain'].includes(last?.kind);
 if(suppressedRecipient||stop)return {group:'',status:suppressedRecipient?'Do not contact':stop?.kind,last,attention};
 if(touch){const due=touch.due&&touch.due<=day;return {group:due&&!d.skipped?'Needs follow-up':'Waiting for reply',status:last.kind,last,due:touch.due,attention}}
 return {group:d.skipped?'':'Needs approval',status:last?.kind||(d.skipped?'Skipped':'Draft'),last,attention}
}
function outreachQueue(){
 if(!outreachData&&!outreachError&&!outreachLoading)queueMicrotask(refreshOutreach);
 const title='<div class=panelhead><h2>Outreach queue</h2>'+btn('Import prospects','batchDialog()')+'</div>';
 if(outreachError)return block('Outreach queue','<p role=alert>'+esc(outreachError)+'</p>'+btn('Retry','refreshOutreach()'));
 if(!outreachData)return '<section class=panel>'+title+'<p role=status>Loading outreach…</p></section>';
 const list=outreachData.drafts.map(d=>({d,r:get(d.company),...outreachState(d,outreachData.events,outreachData.suppressed,today())})).filter(v=>v.r);
 const row=({d,r,status,last,due,group})=>'<div class=outrow><div>'+button(esc(r.name),'detail',r.id)+'<small>'+esc([r.type,r.city].filter(Boolean).join(' · '))+'</small></div><div>'+esc(d.angle||'Pitch needed')+'<small>'+esc(status)+' · '+(last?esc(last.at.slice(0,10)):'No recorded touch')+(due?' · Due '+esc(due):'')+(!d.to?' · Missing recipient':'')+'</small></div><div>'+(group==='Waiting for reply'&&last?threadLink(last.thread):button(group==='Needs follow-up'?'Review follow-up':'Review draft','openOutreach',r.id,group==='Needs follow-up'&&!d.thread?'followup':false))+'</div></div>';
 const attention=list.filter(v=>v.attention),replies=list.filter(v=>!v.group&&v.last&&stopped(v.last)).sort((a,b)=>b.last.at.localeCompare(a.last.at));
 return '<section class="panel outpanel">'+title+'<small>'+(outreachData.connected?'Reviewer mailbox connected':'Draft only · Gmail send disconnected')+' · Last successful sync: '+esc(outreachData.sync?.last_success||'never')+' '+esc(outreachData.sync?.error||'')+'</small><details><summary>Needs attention ('+attention.length+')</summary>'+attention.map(row).join('')+'</details>'+['Needs approval','Waiting for reply','Needs follow-up'].map(g=>{const items=list.filter(v=>v.group===g);return '<h3>'+g+' ('+items.length+')</h3>'+(items.map(row).join('')||'<small>No companies here.</small>')}).join('')+ '<details><summary>Replies and outcomes ('+replies.length+')</summary>'+replies.map(v=>'<div class=outrow>'+button(esc(v.r.name),'detail',v.r.id)+'<span>'+esc(v.last.kind)+' · '+esc(v.last.at.slice(0,10))+'</span>'+button('Review outcome','openOutreach',v.r.id)+'</div>').join('')+'</details>'+outreachReport()+'</section>'
}
let reportStart='',reportEnd='';
function outreachReport(){
 const events=outreachData.events,first=new Map();
 for(const e of events)if(e.kind==='First contact'&&!first.has(e.company))first.set(e.company,e);
 const metrics=new Map();
 for(const [id,f] of first){
  const day=f.at.slice(0,10);if(reportStart&&day<reportStart||reportEnd&&day>reportEnd)continue;
  const all=events.filter(e=>e.company===id&&e.at>=f.at),human=all.some(e=>['Human reply','Positive reply'].includes(e.kind));
  const key=(get(id)?.type||'Unspecified sector')+' · '+(f.snapshot.angle||'Unspecified pitch');
  const m=metrics.get(key)||[0,0,0,0,0];m[0]++;m[1]+=Number(human);m[2]+=Number(all.some(e=>e.kind==='Positive reply'));m[3]+=Number(all.some(e=>e.kind==='Meeting booked'));m[4]+=all.filter(e=>e.kind==='Follow-up').length;metrics.set(key,m)
 }
 const rate=(n,d)=>n+' of '+d+' ('+Math.round(n/d*100)+'%)';
 return '<details id=outreport><summary>Outreach results</summary><div class=tools>'+input('cohortStart','First contact from',reportStart,'date')+input('cohortEnd','Through',reportEnd,'date')+btn('Apply range','setCohort()')+'</div><p>Companies grouped by first contact date. Outcomes include subsequent manually recorded events.</p>'+([...metrics].map(([key,m])=>'<div class=item><b>'+esc(key)+'</b><p>'+m[0]+' first contacts · Human replies '+rate(m[1],m[0])+' · Positive replies '+rate(m[2],m[0])+' · Meetings '+rate(m[3],m[0])+' · '+m[4]+' follow-ups</p></div>').join('')||'<p>No recorded first contacts in this cohort.</p>')+'</details>'
}
function setCohort(){const a=$('[name=cohortStart]'),b=$('[name=cohortEnd]');b.setCustomValidity(a.value&&b.value&&a.value>b.value?'End date must follow start date.':'');if(!b.reportValidity())return;reportStart=a.value;reportEnd=b.value;render();$('#outreport').open=true}
function outDialog(title,contents){
 popup(title,contents);modal.setAttribute('aria-label',title);
 modal.addEventListener('close',()=>modal.removeAttribute('aria-label'),{once:true})
}
function textField(name,label,value=''){return '<label>'+label+'<textarea name="'+name+'" rows="'+(name==='body'?7:3)+'">'+esc(value)+'</textarea></label>'}
async function openOutreach(id,editing=false){
 if(!outreachData){await refreshOutreach();if(!outreachData){outDialog('Draft outreach','<p role=alert>'+esc(outreachError)+'</p>');return}}
 const r=get(id);let d=outreachData.drafts.find(x=>x.company===id)||{company:id,version:0,from:outreachMailbox,to:r.publicEmail||'',source:r.source||'',angle:r.offer||'',body:'',subject:''};
 const history=outreachData.events.filter(e=>e.company===id),state=outreachState(d,outreachData.events,outreachData.suppressed,today());
 if(editing==='followup'){
  const original=history.filter(isTouch).at(-1);if(original){d={...d,thread:original.thread,subject:/^re:/i.test(original.snapshot.subject||'')?original.snapshot.subject:'Re: '+(original.snapshot.subject||''),body:''}}
 }
 if(editing||!d.version){
  outDialog('Edit outreach · '+r.name,'<form id=outform><p>From '+esc(outreachMailbox)+'</p><div class=grid>'+['to','cc','bcc','subject','angle','source','thread'].map((k,i)=>input(k,['To','Cc','Bcc','Subject','Pitch angle','Research source URL','Gmail reply thread ID (optional)'][i],d[k]||'')).join('')+'</div>'+textField('body','Full email body',d.body)+'<button class=primary>Save draft for review</button></form>');
  outSubmit(async data=>{await outreachRequest({...data,company:id,version:d.version,action:'draft'});await refreshOutreach();openOutreach(id)});return
 }
 const fields=[['From',d.from],['To',d.to||'Missing recipient'],['Cc',d.cc||'None'],['Bcc',d.bcc||'None'],['Subject',d.subject||'Missing subject'],['Pitch angle',d.angle],['Source',d.source],['Reply thread',d.thread||'New conversation']];
 outDialog('Review outreach · '+r.name,'<p>Version '+d.version+' · '+esc(state.status)+'</p>'+fields.map(([k,v])=>'<p><b>'+k+'</b> '+esc(v||'—')+'</p>').join('')+'<pre class=outbody>'+esc(d.body||'No body entered.')+'</pre><div class=tools>'+button('Edit','openOutreach',id,true)+button('Skip','skipOutreach',id,d.version)+''+(outreachData.connected&&state.group&&state.status!=='Outcome uncertain'&&d.to&&d.subject&&d.body?'<button id=approveExact>Approve &amp; send</button>':'<button disabled>Approve &amp; send</button>')+'</div>'+(outreachData.connected?'':'<p>Draft only. Copy the reviewed text or record a Gmail outcome manually.</p>')+''+(outreachData.connected?button('Sync linked threads','mailboxAction',id,'sync')+button('Reconcile attempted send','mailboxAction',id,'reconcile'):'')+button('Record thread / outcome','outcomeDialog',id)+(history.some(e=>['Meeting booked','Positive reply'].includes(e.kind))?button('Create deal','outreachDeal',id):'')+history.map(e=>'<div class=item>'+esc(e.kind)+' · '+esc(e.at.slice(0,10))+' '+threadLink(e.thread)+(['Human reply','Positive reply','Auto-reply','Bounce','Opt-out'].includes(e.kind)?button('Correct classification','outcomeDialog',id,e.id):'')+'</div>').join(''))
 const approve=$('#approveExact');
 if(approve){
  const message=Object.fromEntries(['from','to','cc','bcc','subject','body','angle','source','thread'].map(k=>[k,d[k]]));
  approve.onclick=async()=>{approve.disabled=true;try{await outreachRequest({action:'approve',company:id,version:d.version,message});await refreshOutreach();openOutreach(id)}catch(e){err.textContent=e.message}}
 }

}
function outreachDeal(id){modal.close();dealForm(id)}
async function skipOutreach(company,version){try{await outreachRequest({action:'skip',company,version});modal.close();await refreshOutreach()}catch(e){err.textContent=e.message}}
function outSubmit(fn){$('#outform').onsubmit=async e=>{e.preventDefault();const f=e.currentTarget,b=f.querySelector('button.primary');b.disabled=true;try{await fn(Object.fromEntries(new FormData(f)))}catch(error){err.textContent=error.message}finally{b.disabled=false}}}
function outcomeDialog(id,eventId){
 const d=outreachData.drafts.find(x=>x.company===id),history=outreachData.events.filter(e=>e.company===id),old=history.find(e=>e.id===eventId);
 const replies=['Human reply','Positive reply','Auto-reply','Bounce','Opt-out'];
 outDialog(old?'Correct classification':'Manually record Gmail outcome','<form id=outform>'+select('kind','Outcome',old?replies:['First contact','Follow-up',...replies,'Meeting booked','Thread linked','Send failed','Outcome uncertain'],old?.kind||'First contact')+(old?'':input('thread','Gmail thread ID',d.thread||history.at(-1)?.thread||'','text','required')+input('address','Contact email',d.to,'email','required')+input('date','Event date',today(),'date','required')+input('due','Review follow-up on (optional)','','date'))+'<button class=primary>Save manual record</button></form>');
 outSubmit(async data=>{await outreachRequest({...data,action:'outcome',company:id,version:d.version,eventId,thread:old?.thread||data.thread,address:old?.address||data.address,at:old?.at||data.date+'T12:00:00Z'});await refreshOutreach();openOutreach(id)})
}
function parseIntake(text){
 text=text.trim();if(text.startsWith('['))return JSON.parse(text);
 const lines=[];let row=[],field='',quoted=false;
 for(let i=0;i<text.length;i++){const c=text[i];if(c==='"'){if(quoted&&text[i+1]==='"'){field+='"';i++}else quoted=!quoted}else if(!quoted&&c===','){row.push(field);field=''}else if(!quoted&&c==='\n'){row.push(field.trim());lines.push(row);row=[];field=''}else field+=c}
 if(quoted)throw Error('CSV has an unclosed quotation mark.');
 row.push(field.trim());lines.push(row);const headers=lines.shift().map(k=>k.trim());
 return lines.map(cells=>{if(cells.length!==headers.length)throw Error('CSV row does not match the header.');return Object.fromEntries(headers.map((k,i)=>[k,cells[i]]))})
}
function batchDialog(){
 outDialog('Import researched prospects','<form id=outform><p>Paste a JSON array or CSV with headers. Use a business email only when verified against the source.</p><small>name,website,city,sector,email,contactPage,source,offer,reason,angle,subject,body</small>'+textField('batch','Prospects')+'<button class=primary>Preview batch</button></form><div id=batchresults aria-live=polite></div>');
 outSubmit(async data=>{
  const inputRows=parseIntake(data.batch),preview=await outreachRequest({action:'preview',rows:inputRows}),box=$('#batchresults');
  box.innerHTML=preview.map((r,i)=>'<section class=item><b>'+esc(r.name||'Unnamed row')+' · '+esc(r.status)+'</b><p>'+[r.website,r.city,r.sector,r.email||'No verified email',r.contactPage,r.source,r.offer,r.reason,r.message].filter(Boolean).map(esc).join(' · ')+'</p>'+(r.status==='Review duplicate'?'<label><input type=checkbox data-distinct="'+i+'"> Confirm distinct from '+esc(r.match)+'</label>':'')+'</section>').join('')+'<button id=commitBatch>Save accepted prospects</button>';
  const save=$('#commitBatch');$('#outform textarea').oninput=()=>box.replaceChildren();
  save.onclick=async()=>{save.disabled=true;try{const distinct=[...box.querySelectorAll('input:checked')].map(e=>Number(e.dataset.distinct));const results=await outreachRequest({action:'import',rows:inputRows,distinct});box.innerHTML=results.map(r=>'<p>'+esc(r.name)+' · '+esc(r.status)+' '+esc(r.message||'')+'</p>').join('');await load();await refreshOutreach()}catch(e){err.textContent=e.message;save.disabled=false}}
 })
}

async function mailboxAction(company,action){try{await outreachRequest({company,action});await refreshOutreach();openOutreach(company)}catch(e){err.textContent=e.message}}
