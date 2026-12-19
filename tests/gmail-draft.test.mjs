import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const {signedDraftMime,createSignedGmailDraft,requireGmailSignature}=Function(fs.readFileSync('gmail-draft.js','utf8')+'\nreturn {signedDraftMime,createSignedGmailDraft,requireGmailSignature}')();
const from='sam@assemblytickets.com',signature='<div><b>Sam</b><img src="https://example.test/logo.gif"><a href="https://example.test">Assembly</a></div>';
const identity={sendAsEmail:from,isPrimary:true,signature};
const message={from,to:'hello@venue.example',cc:'team@venue.example',bcc:'',subject:'A café idea — Bristol',body:'Hi <Sam> & friends,\nSecond line.',thread:''};
const decode=raw=>{const [headers,body]=Buffer.from(raw,'base64url').toString().split('\r\n\r\n');return {headers,html:Buffer.from(body,'base64').toString()}};
test('Gmail signature is required from primary sender and HTML and links are preserved',()=>{
 assert.equal(requireGmailSignature(identity),signature);
 assert.throws(()=>requireGmailSignature({...identity,isPrimary:false}),/primary/);
 assert.throws(()=>requireGmailSignature({...identity,signature:''}),/signature/);
 const {headers,html}=decode(signedDraftMime(message,signature));
 assert.match(headers,/To: hello@venue.example/);assert.match(headers,/Cc: team@venue.example/);
 assert.match(headers,/Content-Type: text\/html; charset=UTF-8/);
 assert.ok(html.includes('Hi &lt;Sam&gt; &amp; friends,<br>Second line.'));
 assert.ok(html.endsWith(signature+'</div>'));assert.equal(html.split(signature).length,2);
 assert.throws(()=>signedDraftMime({...message,to:'hello@venue.example\r\nBcc: other@venue.example'},signature),/recipient/);
});
test('only explicit draft creation writes, validates the current signature and saved review, and never sends',async()=>{
 let html=signature,valid=true,calls=[];
 const auth=async()=> 'fixture-token';
 const call=async(token,path,draft)=>{assert.equal(token,'fixture-token');calls.push({path,draft});if(path.startsWith('settings/sendAs/'))return {...identity,signature:html};if(path==='drafts')return {id:'fixture-draft'};throw Error('Unexpected Gmail request '+path)};
 const validate=async()=>{if(!valid)throw Error('Draft changed')};
 html='<div>Changed</div>';
 await assert.rejects(createSignedGmailDraft(message,signature,validate,auth,call),/signature changed/);
 assert.equal(calls.filter(c=>c.draft).length,0);
 html=signature;valid=false;
 await assert.rejects(createSignedGmailDraft(message,signature,validate,auth,call),/Draft changed/);
 assert.equal(calls.filter(c=>c.draft).length,0);
 valid=true;
 assert.equal((await createSignedGmailDraft(message,signature,validate,auth,call)).id,'fixture-draft');
 const writes=calls.filter(c=>c.draft);assert.equal(writes.length,1);assert.equal(writes[0].path,'drafts');assert.ok(decode(writes[0].draft.message.raw).html.includes(signature));
});
test('reply draft has verified thread and RFC headers',async()=>{
 const d={...message,thread:'abc123',subject:'Re: '+message.subject};
 let write;
 const call=async(_,path,draft)=>{
  if(path.startsWith('settings/sendAs/'))return identity;
  if(path.startsWith('threads/abc123?'))return {messages:[{payload:{headers:[{name:'Message-ID',value:'<last@venue.example>'},{name:'References',value:'<first@venue.example>'},{name:'Subject',value:message.subject}]}}]};
  if(path==='drafts'){write=draft;return {id:'fixture-reply'}}throw Error('Unexpected Gmail request');
 };
 await createSignedGmailDraft(d,signature,async()=>{},async()=>'t',call);
 assert.equal(write.message.threadId,d.thread);
 assert.match(decode(write.message.raw).headers,/In-Reply-To: <last@venue.example>/);
 assert.match(decode(write.message.raw).headers,/References: <first@venue.example> <last@venue.example>/);
 await assert.rejects(createSignedGmailDraft({...d,subject:'Different subject'},signature,async()=>{},async()=>'t',call),/subject/);
});
