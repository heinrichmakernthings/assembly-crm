// No outgoing send endpoint is used here. Gmail drafts remain unsent for review.
const gmailDraftMailbox='sam@assemblytickets.com';
const gmailReadScope='https://www.googleapis.com/auth/gmail.readonly';
const gmailComposeScope='https://www.googleapis.com/auth/gmail.compose';
const emailEscape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function requireGmailSignature(identity){
 if(identity?.sendAsEmail?.toLowerCase()!==gmailDraftMailbox||!identity.isPrimary)throw Error('Connect the primary sam@assemblytickets.com Gmail account.');
 const html=identity.signature;
 if(typeof html!=='string'||!html.trim()||html.length>100000)throw Error('No usable Gmail signature found. Set your signature default for new emails in Gmail, then reload it.');
 return html;
}
async function gmailSignature(read=gm){
 return requireGmailSignature(await read('settings/sendAs/'+encodeURIComponent(gmailDraftMailbox)));
}
function outreachEmailHtml(body,signatureHtml){
 // Preserve Gmail's supplied HTML (including links and hosted branding), never interpolate the typed body as markup.
 return '<div>'+emailEscape(body).replace(/\r\n?|\n/g,'<br>')+'</div><div><br></div><div class="gmail_signature">'+signatureHtml+'</div>';
}
function utf8Base64(s){let bytes=new TextEncoder().encode(s),encoded='';for(let i=0;i<bytes.length;i+=8192)encoded+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(encoded)}
function mimeSubject(s){
 if(/[\r\n]/.test(s))throw Error('Invalid subject.');
 // RFC 2047 encoded words are limited to 75 characters, including their wrapper.
 const chunks=[];let chunk='';
 for(const ch of s){if(new TextEncoder().encode(chunk+ch).length>42){chunks.push(chunk);chunk=''}chunk+=ch}if(chunk)chunks.push(chunk);
 return chunks.map(v=>'=?UTF-8?B?'+utf8Base64(v)+'?=').join('\r\n ');
}
function signedDraftMime(d,signatureHtml,threadHeaders={}){
 const recipients=v=>{if(!v)return '';const a=v.split(',').map(x=>x.trim());if(!a.every(x=>/^[A-Za-z0-9.!#$%&'*+\-\/=?^_`{|}~]+@[A-Za-z0-9.-]+\.[A-Za-z0-9-]+$/.test(x)))throw Error('Check recipient addresses.');return a.join(', ')};
 if(d.from!==gmailDraftMailbox||!d.to||d.to.includes(',')||!d.subject||!d.body||!signatureHtml)throw Error('Complete the saved message and load your Gmail signature.');
 const h=['From: '+gmailDraftMailbox,'To: '+recipients(d.to)];
 for(const [k,key] of [['Cc','cc'],['Bcc','bcc']])if(d[key])h.push(k+': '+recipients(d[key]));
 h.push('Subject: '+mimeSubject(d.subject));
 if(d.thread){const ids=v=>typeof v==='string'&&/^(?:<[^<>\s]+>)(?:\s+<[^<>\s]+>)*$/.test(v)&&!/\r|\n/.test(v);
  if(!ids(threadHeaders.inReplyTo)||!ids(threadHeaders.references))throw Error('Cannot verify the original Gmail thread. Compose the reply in Gmail instead.');
  h.push('In-Reply-To: '+threadHeaders.inReplyTo,'References: '+threadHeaders.references);
 }
 h.push('MIME-Version: 1.0','Content-Type: text/html; charset=UTF-8','Content-Transfer-Encoding: base64');
 const body=utf8Base64(outreachEmailHtml(d.body,signatureHtml)).match(/.{1,76}/g).join('\r\n');
 return utf8Base64(h.join('\r\n')+'\r\n\r\n'+body+'\r\n').replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
}
async function gmailDraftAccess(){
 if(!config.googleClient)throw Error('Configure your Google OAuth client in Connections first.');
 await gis();
 return (await new Promise((resolve,reject)=>google.accounts.oauth2.initTokenClient({
  client_id:config.googleClient,scope:gmailReadScope+' '+gmailComposeScope,
  login_hint:gmailDraftMailbox,callback:r=>r.error?reject(Error(r.error_description||r.error)):resolve(r),error_callback:e=>reject(Error(e.type))
 }).requestAccessToken())).access_token;
}
async function gmailDraftCall(token,path,draft){
 const res=await fetch('https://gmail.googleapis.com/gmail/v1/users/me/'+path,{method:draft?'POST':'GET',headers:{Authorization:'Bearer '+token,...(draft?{'Content-Type':'application/json'}:{})},cache:'no-store',...(draft?{body:JSON.stringify(draft)}:{})});
 if(!res.ok)throw Error('Gmail returned '+res.status+'. Check the mailbox permissions and your Gmail Drafts before retrying.');
 return res.json();
}
async function createSignedGmailDraft(d,signatureHtml,validate,authorize=gmailDraftAccess,call=gmailDraftCall){
 const token=await authorize();
 const read=path=>call(token,path);
 // Never draft under another user's account, or change the reviewed signature silently.
 const current=await gmailSignature(read);
 if(current!==signatureHtml)throw Error('Your Gmail signature changed. Reopen this review before creating a draft.');
 let threadHeaders={};
 if(d.thread){
  if(!/^[a-f0-9]{1,64}$/i.test(d.thread))throw Error('Invalid Gmail reply thread.');
  const t=await read('threads/'+encodeURIComponent(d.thread)+'?format=metadata&metadataHeaders=Message-ID&metadataHeaders=References&metadataHeaders=Subject');
  const last=t.messages?.at(-1);
  const header=(key)=>last?.payload?.headers?.find(h=>h.name.toLowerCase()===key.toLowerCase())?.value||'';
  const mid=header('message-id'),ref=header('references');
  const subject=s=>s.replace(/^(?:re:\s*)+/i,'').trim();
  if(!last||subject(header('subject'))!==subject(d.subject))throw Error('Reply subject no longer matches the linked Gmail thread. Review the draft.');
  threadHeaders={inReplyTo:mid,references:[ref,mid].filter(Boolean).join(' ')};
 }
 await validate();
 const message={raw:signedDraftMime(d,signatureHtml,threadHeaders),...(d.thread?{threadId:d.thread}:{})};
 return call(token,'drafts',{message});
}
