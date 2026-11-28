const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
let bytes = new TextEncoder().encode('%PDF-1.7\n' + 'x'.repeat(64));
const scope = { URL, URLSearchParams, TextDecoder, Zotero:{ Promise:{ delay:async()=>{} } }, IOUtils:{
 stat:async()=>({size:bytes.length}),read:async()=>bytes
}};
vm.createContext(scope); vm.runInContext(fs.readFileSync('addon/content/tasks.js','utf8'),scope);
const Tasks = scope.AblesciTasks;
assert.equal(Tasks.requestPath('/assist/detail?id=abc123'),'/assist/detail?id=abc123');
for (const path of ['https://other.example/assist/detail?id=abc','/assist/close?id=abc','/assist/detail?id=abc&unexpected=1']) assert.throws(()=>Tasks.requestPath(path));
const config={allowedNodeHosts:['filehub2.ablesci.com','filehub11vip.ablesci.com']};
const token={host:'https://filehub2.ablesci.com/download',token:'test-only',channel:'normal',transport:'normal'};
assert.equal(Tasks.downloadURL(token,config).searchParams.get('token'),'test-only');
assert.equal(Tasks.downloadURL({...token,channel:'highspeed',transport:'vip',host:'https://filehub11vip.ablesci.com/file'},config).hostname,'filehub11vip.ablesci.com');
assert.equal(Tasks.downloadURL({...token,channel:'highspeed',transport:'cdn',host:'/file/download'},config).pathname,'/file/download');
for (const bad of [
 {...token,host:'https://filehub2.ablesci.com.attacker.example/file'}, {...token,host:'http://filehub2.ablesci.com/file'},
 {...token,channel:'highspeed',transport:'normal'}, {...token,channel:'highspeed',transport:'cdn',host:'https://attacker.example/file'}
]) assert.throws(()=>Tasks.downloadURL(bad,config));
assert.equal(Tasks.channelDecision(499),null);
assert.equal(Tasks.channelDecision(500),'highspeed');
assert.equal(Tasks.channelDecision(501),'highspeed');
assert.equal(Tasks.channelDecision(null),null);
assert.equal(Tasks.channelDecision(499,'normal'),'normal');
assert.equal(Tasks.channelDecision(499,'highspeed'),'highspeed');
function manager() {
 const m=Object.create(Tasks.prototype);
 Object.assign(m,{busy:new Set(),api:{text:x=>String(x||'')},parent:async()=>({}),
 document:async()=>({}),pointsFrom:()=>1000,defaults:()=>({'Assist[close_at]':'2026-12-03 20:00:00'}),
 save:async()=>{},emit:async()=>{},tick:async()=>{}});
 return m;
}
function draft(){return {id:'t',doi:'10.1234/example',phase:'review',minPoint:10,metadata:{title:'Paper',url:'https://publisher.example/paper',type:'1',journal:'Journal',authors:'Author',publish_at:'2026'}};}
(async()=>{
 await Tasks.prototype.validatePDF('unused',bytes.length);
 await assert.rejects(()=>Tasks.prototype.validatePDF('unused',bytes.length+1),/PDF_SIZE_MISMATCH/);
 bytes=new TextEncoder().encode('<html>Login required</html>'+' '.repeat(64));
 await assert.rejects(()=>Tasks.prototype.validatePDF('unused'),/INVALID_PDF/);
 // Website warning must be displayed and explicitly acknowledged before publication.
 const m=manager(), t=draft(); let publications=0;
 m.post=async path=>path.includes('check-before')?{code:2,point:20,content_html:'Confirm warning'}:(publications++,{code:0,data:{url:'/assist/detail?id=abc123'}});
 await m.submit(t,10);
 assert.equal(t.phase,'review-warning');assert.equal(publications,0);assert.equal(t.point,20);
 await m.submit(t,20,t.warningKey);assert.equal(publications,1);assert.equal(t.phase,'waiting-upload');
 // A publication timeout must never cause a second automatic publication.
 const uncertain=manager(), u=draft();let count=0;
 uncertain.post=async path=>{if(path.includes('check-before'))return {code:0};count++;throw new Error('timeout');};
 await uncertain.submit(u,10);assert.equal(u.phase,'publication-uncertain');
 await uncertain.submit(u,10);assert.equal(count,1);
 // Handle asynchronous metadata jobs that omit the UUID on subsequent status polls.
 const lookup=manager();const calls=[];
 lookup.post=async path=>{calls.push(path);return calls.length===1?{code:0,status:'queued',job_uuid:'test-job'}:
 calls.length===2?{status:'running'}:{code:0,status:'succeeded',data:{doi:'10.1234/example',title:'Paper',min_point:10}};};
 const result=await lookup.lookupMetadata('10.1234/example');assert.equal(result.metadata.title,'Paper');assert.equal(calls.length,3);
 assert.equal(Tasks.prototype.interval(),10000);
 console.log('Passed: metadata jobs, native publication acknowledgements, uncertain publication protection, 499/500/501 credit policy, channel URL and PDF validation.');
})().catch(e=>{console.error(e);process.exitCode=1;});
