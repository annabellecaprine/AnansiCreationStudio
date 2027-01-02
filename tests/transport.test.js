const assert=require("assert");const t=require("../transport/courier.js");
const store={};const {record,secret}=t.createGuest(store,{username:"puppy",scopes:["song.generate"]});
assert.ok(secret.startsWith("anansi_"));assert.ok(!JSON.stringify(record).includes(secret));
assert.ok(!JSON.stringify(store).includes(secret),"secret never stored readable");
assert.equal(t.authenticate(store,secret,"song.generate").ok,true);
assert.equal(t.authenticate(store,secret,"image.generate").error,"scope-denied");
const r2=t.regenerate(store,"puppy");
assert.equal(t.authenticate(store,secret,"song.generate").ok,false,"old secret dies");
assert.equal(t.authenticate(store,r2.secret,"song.generate").ok,true);
assert.equal(r2.record.scopes[0],"song.generate","permissions survive rotation");
t.revoke(store,"puppy");assert.equal(t.authenticate(store,r2.secret,"song.generate").error,"revoked");
console.log("transport guest-key tests ok");

/* Federation guest slice 1: auth swap, fixed-lane allowlist, accounting. */
(async()=>{
  const http=require("http");
  const seen=[];const jobs=new Map();
  const downstream=http.createServer((req,res)=>{
    const cs=[];req.on("data",c=>cs.push(c));req.on("end",()=>{
      seen.push({method:req.method,url:req.url,auth:req.headers.authorization,
        guest:req.headers["x-anansi-guest"],body:Buffer.concat(cs).toString()});
      const json=(c,o)=>{res.writeHead(c,{"content-type":"application/json"});res.end(JSON.stringify(o));};
      if(req.headers.authorization!=="Bearer owner-pairing")return json(401,{error:"unauthorized"});
      if(req.url==="/v1/health")return json(200,{ok:true,internals:"secret-detail"});
      if(req.method==="POST"&&req.url==="/v1/jobs"){
        const job=JSON.parse(Buffer.concat(cs).toString());
        jobs.set(job.jobId,{state:"running"});
        return json(202,{jobId:job.jobId,state:"running"});
      }
      const m=req.url.match(/^\/v1\/jobs\/([^/]+)(\/cancel)?$/);
      if(m&&jobs.has(m[1])){
        if(m[2])jobs.get(m[1]).state="cancelled";
        else if(req.url.includes("finish"))jobs.get(m[1]).state="succeeded";
        return json(200,{jobId:m[1],state:jobs.get(m[1]).state});
      }
      return json(404,{error:"nope"});
    });
  });
  await new Promise(r=>downstream.listen(0,"127.0.0.1",r));
  const dport=downstream.address().port;
  const gstore={};
  const frank=t.createGuest(gstore,{username:"frank",scopes:["image.generate"],allowance:{jobs:2}});
  const other=t.createGuest(gstore,{username:"other",scopes:["image.generate"],allowance:{jobs:2}});
  const server=t.createServer(gstore,"transport-owner",null,{
    routes:{"/image/":{port:dport,scope:"image.generate",lane:"image",tag:"🖼"}},
    ownerTokens:{image:"owner-pairing"}});
  await new Promise(r=>server.listen(0,"127.0.0.1",r));
  const base="http://127.0.0.1:"+server.address().port;
  const call=async(method,path,secret,body)=>{
    const r=await fetch(base+path,{method,headers:{authorization:"Bearer "+secret,
      "content-type":"application/json"},body:body?JSON.stringify(body):undefined});
    return {status:r.status,body:await r.json().catch(()=>({}))};
  };
  const fixedJob=id=>({contractVersion:"0.1",jobId:id,capability:"image.generate",
    selection:{registryEntryId:t.FIXED_IMAGE_EXECUTABLE.registryEntryId},
    privacy:{classification:"local-only"},
    package:{intent:{prompt:"a wombat"},render:{takeCount:1,width:1024,height:1024,megapixels:1},
      engineOptions:{comfyui:{workflowId:"gallery-krea-v1",workflowVersion:"1"}}}});
  // Auth swap: guest secret terminates, downstream sees owner token + identity.
  let r=await call("POST","/image/v1/jobs",frank.secret,fixedJob("job-1"));
  assert.equal(r.status,202,"guest fixed-lane job accepted, no downstream 401");
  const submitSeen=seen.find(s=>s.method==="POST"&&s.url==="/v1/jobs");
  assert.equal(submitSeen.auth,"Bearer owner-pairing","owner token swapped server-side");
  assert.ok(!JSON.stringify(seen).includes(frank.secret),"guest secret never travels downstream");
  assert.equal(submitSeen.guest,"frank","non-secret guest identity attached");
  assert.equal(gstore.guests[0].usage.jobs,1,"one allowance per accepted job");
  // Polls free, concurrency 1.
  r=await call("GET","/image/v1/jobs/job-1",frank.secret);
  assert.equal(r.status,200);assert.equal(gstore.guests[0].usage.jobs,1,"poll consumes no allowance");
  r=await call("POST","/image/v1/jobs",frank.secret,fixedJob("job-2"));
  assert.equal(r.status,429,"concurrency one while job-1 active");
  assert.equal(gstore.guests[0].usage.jobs,1,"refused submission consumes nothing");
  // Other guest's job indistinguishable from nonexistent.
  const mine=await call("GET","/image/v1/jobs/job-1",other.secret);
  const ghost=await call("GET","/image/v1/jobs/does-not-exist",other.secret);
  assert.equal(mine.status,404);assert.deepEqual(mine.body,ghost.body,"ownership hidden");
  // Arbitrary graph / profile / profile-tests rejected before downstream.
  const evil=fixedJob("job-evil");evil.package.engineOptions.comfyui.profile={graph:{1:{class_type:"X"}}};
  r=await call("POST","/image/v1/jobs",frank.secret,evil);
  assert.equal(r.status,403,"client-supplied graph refused");
  const wrongLane=fixedJob("job-x");wrongLane.selection.registryEntryId="some-profile-id";
  r=await call("POST","/image/v1/jobs",frank.secret,wrongLane);
  assert.equal(r.status,403,"non-fixed executable refused");
  r=await call("POST","/image/v1/profile-tests",frank.secret,{graph:{}});
  assert.equal(r.status,403,"profile tests owner-only");
  assert.ok(!seen.some(s=>s.url.includes("profile-tests")),"blocked route never proxied");
  // Health minimal, no internals, but Gallery-readable shape.
  r=await call("GET","/image/v1/health",frank.secret);
  assert.equal(r.status,200);assert.ok(!JSON.stringify(r.body).includes("secret-detail"));
  assert.equal(r.body.registryEntry.displayName,t.FIXED_IMAGE_EXECUTABLE.name);
  assert.equal(r.body.workflow.id,"gallery-krea-v1");
  // Browser preflight: Gallery sends X-Anansi-Contract + Authorization from
  // a public HTTPS origin to LAN Transport (PNA). Regression canary for
  // Bradley's Failed-to-fetch rehearsal; PowerShell masked it (no CORS).
  const pre=await fetch(base+"/image/v1/jobs",{method:"OPTIONS",headers:{
    origin:"https://annabellecaprine.github.io",
    "access-control-request-method":"POST",
    "access-control-request-headers":"authorization, content-type, x-anansi-contract",
    "access-control-request-private-network":"true"}});
  assert.equal(pre.status,204,"preflight succeeds without auth");
  assert.equal(await pre.text(),"","204 carries no body");
  assert.match(pre.headers.get("access-control-allow-headers")||"",/X-Anansi-Contract/i);
  assert.equal(pre.headers.get("access-control-allow-private-network"),"true");
  assert.equal(pre.headers.get("access-control-allow-origin"),"*");
  const healthRes=await fetch(base+"/image/v1/health",{headers:{
    authorization:"Bearer "+frank.secret,"x-anansi-contract":"0.1"}});
  assert.equal(healthRes.headers.get("access-control-allow-private-network"),"true",
    "actual responses carry PNA opt-in too");
  // Cancel own job: no refund (Bradley decision), then next job accepted.
  r=await call("POST","/image/v1/jobs/job-1/cancel",frank.secret,{});
  assert.equal(r.status,200);assert.equal(gstore.guests[0].usage.jobs,1,"no cancel refund");
  r=await call("POST","/image/v1/jobs",frank.secret,fixedJob("job-2"));
  assert.equal(r.status,202);assert.equal(gstore.guests[0].usage.jobs,2);
  // Idempotent resubmit does not double-count.
  r=await call("POST","/image/v1/jobs",frank.secret,fixedJob("job-2"));
  assert.equal(gstore.guests[0].usage.jobs,2,"idempotent resubmit free");
  // Receipts: prompt body operator-visible, outcome/duration/allowance.
  const receipt=gstore.receipts.find(x=>x.jobId==="job-1");
  assert.equal(receipt.prompt,"a wombat");assert.equal(receipt.guest,"frank");
  assert.equal(receipt.outcome,"cancelled");assert.equal(receipt.allowanceConsumed,1);
  assert.equal(receipt.allowanceRemaining,1);assert.ok(receipt.durationMs>=0);
  // Allowance exhausted: submit refused, poll of accepted job still works.
  jobs.get("job-2").state="succeeded";
  r=await call("GET","/image/v1/jobs/job-2",frank.secret);
  assert.equal(r.body.state,"succeeded");
  r=await call("POST","/image/v1/jobs",frank.secret,fixedJob("job-3"));
  assert.equal(r.status,403);assert.equal(r.body.error,"allowance-exhausted");
  r=await call("GET","/image/v1/jobs/job-2",frank.secret);
  assert.equal(r.status,200,"exhaustion never strands finished takes");
  server.close();downstream.close();
  console.log("transport guest-generation slice 1 tests ok");
})().catch(e=>{console.error(e);process.exit(1);});

/* Guest auto-sync: master-only admin API, conflict rules, immediate revoke. */
(async()=>{
  const fs=require("fs");
  const store={guests:[],guestJobs:{},receipts:[{jobId:"job-old",guest:"frank",
    prompt:"jetpack wombat",outcome:"succeeded",submittedAt:new Date().toISOString()}]};
  const frank=t.createGuest(store,{username:"frank",scopes:["image.generate"],allowance:{jobs:3}});
  store.guests[0].usage.jobs=1; // Transport truth: one job already run
  const server=t.createServer(store,"master-token",null,{ownerTokens:{image:"lane-token"}});
  await new Promise(r=>server.listen(0,"127.0.0.1",r));
  const base="http://127.0.0.1:"+server.address().port;
  const call=async(method,secret,body)=>{
    const r=await fetch(base+"/v1/admin/guest-sync",{method,
      headers:{authorization:"Bearer "+secret,"content-type":"application/json"},
      body:body?JSON.stringify(body):undefined});
    return{status:r.status,body:await r.json().catch(()=>({}))};};
  const def=(over)=>Object.assign({username:"frank",scopes:["image.generate"],
    expiresAt:new Date(Date.now()+864e5).toISOString(),allowance:{jobs:5},
    secretHash:t.hashSecret(frank.secret),fingerprint:frank.record.fingerprint,
    revoked:false,usage:{jobs:0}},over||{});
  let r=await call("POST",frank.secret,{guests:[def()]});
  assert.equal(r.status,403,"guest key denied admin sync");
  assert.equal(r.body.error,"admin-owner-only");
  r=await call("POST","lane-token",{guests:[def()]});
  assert.equal(r.status,401,"lane pairing token is not master token");
  r=await call("POST","wrong",{guests:[def()]});
  assert.equal(r.status,401);
  r=await call("POST","master-token",{guests:[def({secret:frank.secret})]});
  assert.equal(r.status,400,"plaintext secret refused, hash only");
  // Dashboard definitions win (allowance 3->5); Transport usage wins (stays 1).
  r=await call("POST","master-token",{guests:[def()]});
  assert.equal(r.status,200);
  assert.equal(store.guests[0].allowance.jobs,5,"definition allowance applied");
  assert.equal(store.guests[0].usage.jobs,1,"sync push cannot rewind usage");
  assert.equal(r.body.guests[0].usage.jobs,1,"pull returns Transport usage");
  assert.equal(r.body.receipts.length,1,"receipts pulled, preserved");
  assert.ok(!JSON.stringify(r.body).includes("secretHash"),"pull omits hashes");
  assert.ok(!JSON.stringify(r.body).includes(frank.secret),"secret never in sync payload");
  // Create via sync, then revoke via sync: immediate effect, no restart.
  const secret2="anansi_testsecret2";
  r=await call("POST","master-token",{guests:[def(),
    {username:"newguest",scopes:["image.generate"],
     expiresAt:new Date(Date.now()+864e5).toISOString(),allowance:{jobs:2},
     secretHash:t.hashSecret(secret2),fingerprint:t.fingerprint(secret2),revoked:false}]});
  assert.equal(r.status,200);assert.equal(t.authenticate(store,secret2,"image.generate").ok,true,
    "synced create authenticates immediately");
  r=await call("POST","master-token",{guests:[def({revoked:true}),
    {username:"newguest",scopes:["image.generate"],
     expiresAt:new Date(Date.now()+864e5).toISOString(),allowance:{jobs:2},
     secretHash:t.hashSecret(secret2),fingerprint:t.fingerprint(secret2),revoked:false}]});
  assert.equal(t.authenticate(store,frank.secret,"image.generate").error,"revoked",
    "synced revoke effective immediately");
  const health=await fetch(base+"/image/v1/health",
    {headers:{authorization:"Bearer "+frank.secret}});
  assert.equal(health.status,401,"revoked guest refused at Transport, no restart");
  // Absent from definitions = revoked, usage/receipts survive.
  r=await call("POST","master-token",{guests:[def({revoked:true})]});
  assert.equal(store.guests.find(g=>g.username==="newguest").revoked,true);
  assert.equal(store.receipts.length,1,"receipts survive definition sync");
  r=await call("GET","master-token");
  assert.equal(r.status,200);assert.equal(r.body.guests.length,2);
  server.close();
  const settings=fs.readFileSync("settings/settings.js","utf8");
  assert.ok(settings.includes("gkSyncNow")&&settings.includes("/v1/admin/guest-sync"),
    "Dashboard sync button + endpoint wired");
  assert.ok(settings.includes("Guest Receipts")&&settings.includes("anansi-guest-receipts"),
    "receipts UI list present");
  assert.ok((settings.match(/syncGuests\(false\)/g)||[]).length>=3,
    "auto-sync on create/regenerate/revoke");
  console.log("transport guest auto-sync tests ok");
})().catch(e=>{console.error(e);process.exit(1);});

/* Slice B IP binding: pause/revoke, re-enable, quiet rebind, tunnel vs LAN. */
(async()=>{
  const http=require("http");
  const down=http.createServer((req,res)=>{const cs=[];
    req.on("data",c=>cs.push(c));req.on("end",()=>{
      res.writeHead(req.method==="POST"?202:200,{"content-type":"application/json"});
      res.end(JSON.stringify({jobId:"j",state:"running",ok:true}));});});
  await new Promise(r=>down.listen(0,"127.0.0.1",r));
  const routes={"/image/":{port:down.address().port,scope:"image.generate",lane:"image",tag:"🖼"}};
  const store={};
  const bob=t.createGuest(store,{username:"bob",scopes:["image.generate"],
    allowance:{jobs:10},ipPolicy:{mode:"pause",quietMinutes:60}});
  const strict=t.createGuest(store,{username:"strict",scopes:["image.generate"],
    allowance:{jobs:10},ipPolicy:{mode:"revoke",quietMinutes:60}});
  // Existing pre-Slice-B key: no ipPolicy on the record at all.
  const legacy=t.createGuest(store,{username:"legacy",scopes:["image.generate"],allowance:{jobs:10}});
  delete store.guests.find(g=>g.username==="legacy").ipPolicy;
  const srv=t.createServer(store,"master",null,{routes,trustForwardedIp:true});
  await new Promise(r=>srv.listen(0,"127.0.0.1",r));
  const port=srv.address().port;
  const job=(secret,id,ip)=>fetch("http://127.0.0.1:"+port+"/image/v1/jobs",
    {method:"POST",headers:{Authorization:"Bearer "+secret,
      "Content-Type":"application/json","cf-connecting-ip":ip},
     body:JSON.stringify({jobId:id,capability:"image.generate",
       selection:{registryEntryId:t.FIXED_IMAGE_EXECUTABLE.registryEntryId},
       package:{intent:{prompt:"a wombat"},render:{takeCount:1}}})});
  const finish=id=>{if(store.guestJobs[id])store.guestJobs[id].state="succeeded";};
  const rec=u=>store.guests.find(g=>g.username===u);
  // Bind on first job; receipt carries source IP.
  let r=await job(bob.secret,"b1","192.168.1.50");
  assert.equal(r.status,202);finish("b1");
  assert.equal(rec("bob").ipBinding.ip,"192.168.1.50","first request binds");
  assert.equal(store.receipts.find(x=>x.jobId==="b1").sourceIp,"192.168.1.50");
  // Same IP fine.
  r=await job(bob.secret,"b2","192.168.1.50");assert.equal(r.status,202);finish("b2");
  // Different IP inside quiet window: paused, plain refusal, no leak, no allowance.
  const usedBefore=rec("bob").usage.jobs;
  r=await job(bob.secret,"b3","73.114.9.9");
  assert.equal(r.status,403);
  const pausedBody=await r.json();
  assert.equal(pausedBody.error,"guest-paused");
  assert.ok(!JSON.stringify(pausedBody).includes("73.114"),"refusal leaks no addresses");
  assert.equal(rec("bob").usage.jobs,usedBefore,"trigger consumes no allowance");
  assert.ok(rec("bob").paused,"key paused");
  const audit=store.receipts.find(x=>x.audit==="ip-pause"&&x.guest==="bob");
  assert.ok(audit&&audit.boundIp==="192.168.1.50"&&audit.seenIp==="73.114.9.9",
    "audit line with both IPs");
  // Even the bound IP is refused while paused.
  r=await job(bob.secret,"b4","192.168.1.50");assert.equal(r.status,403);
  // Operator re-enable via sync reset timestamp clears pause + binding.
  const syncRes=t.syncGuestDefinitions(store,[{username:"bob",scopes:["image.generate"],
    expiresAt:new Date(Date.now()+864e5).toISOString(),allowance:{jobs:10},
    ipPolicy:{mode:"pause",quietMinutes:60},ipResetAt:Date.now(),
    secretHash:t.hashSecret(bob.secret),fingerprint:bob.record.fingerprint,revoked:false},
    {username:"strict",scopes:["image.generate"],
     expiresAt:new Date(Date.now()+864e5).toISOString(),allowance:{jobs:10},
     ipPolicy:{mode:"revoke",quietMinutes:60},
     secretHash:t.hashSecret(strict.secret),fingerprint:strict.record.fingerprint,revoked:false},
    {username:"legacy",scopes:["image.generate"],
     expiresAt:new Date(Date.now()+864e5).toISOString(),allowance:{jobs:10},
     secretHash:t.hashSecret(legacy.secret),fingerprint:legacy.record.fingerprint,revoked:false}]);
  assert.equal(syncRes.ok,true);
  assert.equal(rec("bob").paused,null,"re-enable clears pause");
  assert.equal(rec("bob").ipBinding,null,"re-enable resets binding");
  assert.ok(!rec("legacy").ipPolicy,"existing key without policy stays Off");
  r=await job(bob.secret,"b5","73.114.9.9");
  assert.equal(r.status,202,"re-enabled guest generates from new IP");finish("b5");
  assert.equal(rec("bob").ipBinding.ip,"73.114.9.9","rebinds after re-enable");
  // Quiet-window rebind: stale last-seen, new IP accepted + receipt note.
  rec("bob").ipBinding.lastSeenAt=new Date(Date.now()-61*60000).toISOString();
  r=await job(bob.secret,"b6","198.51.100.7");
  assert.equal(r.status,202,"quiet-window change rebinds silently");finish("b6");
  assert.equal(store.receipts.find(x=>x.jobId==="b6").ipReboundFrom,"73.114.9.9");
  assert.equal(rec("bob").paused,null);
  // Revoke policy: bind then rapid change auto-revokes with audit.
  r=await job(strict.secret,"s1","10.0.0.5");assert.equal(r.status,202);finish("s1");
  r=await job(strict.secret,"s2","10.0.0.99");
  assert.equal(r.status,403);
  assert.equal((await r.json()).error,"guest-revoked");
  assert.equal(rec("strict").revoked,true);
  assert.ok(rec("strict").autoRevoked,"auto-revoke recorded");
  assert.ok(store.receipts.some(x=>x.audit==="ip-auto-revoke"&&x.guest==="strict"));
  assert.equal(t.authenticate(store,strict.secret,"image.generate").error,"revoked");
  // Legacy existing key: IP changes never pause.
  r=await job(legacy.secret,"l1","10.1.1.1");assert.equal(r.status,202);finish("l1");
  r=await job(legacy.secret,"l2","10.2.2.2");assert.equal(r.status,202,"existing key Off");
  assert.equal(rec("legacy").paused,null);
  srv.close();
  // Direct LAN: forwarded headers ignored, socket IP binds.
  const store2={};
  const lan=t.createGuest(store2,{username:"lan",scopes:["image.generate"],
    allowance:{jobs:10},ipPolicy:{mode:"pause",quietMinutes:60}});
  const srv2=t.createServer(store2,"master",null,{routes}); // no trustForwardedIp
  await new Promise(r=>srv2.listen(0,"127.0.0.1",r));
  const port2=srv2.address().port;
  const lanJob=(id,ip)=>fetch("http://127.0.0.1:"+port2+"/image/v1/jobs",
    {method:"POST",headers:{Authorization:"Bearer "+lan.secret,
      "Content-Type":"application/json","cf-connecting-ip":ip,
      "x-forwarded-for":ip},
     body:JSON.stringify({jobId:id,capability:"image.generate",
       selection:{registryEntryId:t.FIXED_IMAGE_EXECUTABLE.registryEntryId},
       package:{intent:{prompt:"a wombat"},render:{takeCount:1}}})});
  r=await lanJob("lan1","1.2.3.4");assert.equal(r.status,202);
  store2.guestJobs["lan1"].state="succeeded";
  assert.equal(store2.guests[0].ipBinding.ip,"127.0.0.1","LAN binds socket IP, header ignored");
  r=await lanJob("lan2","5.6.7.8");
  assert.equal(r.status,202,"forged forwarded header cannot pause a LAN guest");
  assert.equal(store2.guests[0].paused,null);
  srv2.close();down.close();
  console.log("transport IP binding slice B tests ok");
})().catch(e=>{console.error(e);process.exit(1);});

/* Slice C resource bounds: rate/size/prompt/queue/quiet-hours. */
(async()=>{
  const http=require("http");
  const down=http.createServer((req,res)=>{const cs=[];
    req.on("data",c=>cs.push(c));req.on("end",()=>{
      res.writeHead(req.method==="POST"?202:200,{"content-type":"application/json"});
      res.end(JSON.stringify({jobId:"j",state:"running",ok:true}));});});
  await new Promise(r=>down.listen(0,"127.0.0.1",r));
  const routes={"/image/":{port:down.address().port,scope:"image.generate",lane:"image",tag:"🖼"}};
  let clock=new Date(2027,0,2,12,0,0).getTime(); // noon local, outside quiet
  const store={};
  const bounded=t.createGuest(store,{username:"bounded",scopes:["image.generate"],
    allowance:{jobs:50},ipPolicy:{mode:"off",quietMinutes:60},
    bounds:{ratePerHour:2,sizePreset:"standard",promptChars:20,queueDepth:2,
      quietHours:{enabled:true,start:"23:00",end:"07:00"}}});
  const legacy=t.createGuest(store,{username:"legacy2",scopes:["image.generate"],
    allowance:{jobs:50},ipPolicy:{mode:"off",quietMinutes:60}});
  const srv=t.createServer(store,"master",null,{routes,now:()=>clock});
  await new Promise(r=>srv.listen(0,"127.0.0.1",r));
  const port=srv.address().port;
  const job=(secret,id,over)=>fetch("http://127.0.0.1:"+port+"/image/v1/jobs",
    {method:"POST",headers:{Authorization:"Bearer "+secret,
      "Content-Type":"application/json"},
     body:JSON.stringify(Object.assign({jobId:id,capability:"image.generate",
       selection:{registryEntryId:t.FIXED_IMAGE_EXECUTABLE.registryEntryId},
       package:{intent:{prompt:"a wombat"},
         render:{takeCount:1,width:896,height:1152}}},over||{}))});
  const rec=u=>store.guests.find(g=>g.username===u);
  const finish=id=>{if(store.guestJobs[id])store.guestJobs[id].state="succeeded";};
  // Oversize refused pre-queue, ceiling named, allowance untouched, audit.
  let r=await job(bounded.secret,"c-big",{package:{intent:{prompt:"a wombat"},
    render:{takeCount:1,width:1536,height:1536}}});
  assert.equal(r.status,429);
  let body=await r.json();
  assert.equal(body.error,"guest-image-too-large");
  assert.ok(body.message.includes("standard"),"ceiling named");
  assert.equal(rec("bounded").usage.jobs,0,"oversize consumes no allowance");
  assert.ok(store.receipts.some(x=>x.audit==="bound-refusal"&&x.bound==="image-size"));
  // Prompt cap.
  r=await job(bounded.secret,"c-prompt",{package:{intent:{prompt:"x".repeat(21)},
    render:{takeCount:1,width:896,height:1152}}});
  assert.equal(r.status,429);
  assert.equal((await r.json()).error,"guest-prompt-too-long");
  assert.equal(rec("bounded").usage.jobs,0);
  // Two accepted (queue depth 2 allows both waiting), third queue-full.
  r=await job(bounded.secret,"c1");assert.equal(r.status,202);
  r=await job(bounded.secret,"c2");assert.equal(r.status,202,"queue depth allows waiting");
  r=await job(bounded.secret,"c3");
  assert.equal(r.status,429);
  assert.equal((await r.json()).error,"guest-queue-full");
  assert.equal(rec("bounded").usage.jobs,2,"queue refusal consumes nothing");
  finish("c1");finish("c2");
  // Rate cap 2/hour now hit; retry-after named.
  r=await job(bounded.secret,"c4");
  assert.equal(r.status,429);
  body=await r.json();
  assert.equal(body.error,"guest-rate-limited");
  assert.ok(body.retryAfterMinutes>=1&&body.message.includes("try again in"));
  assert.equal(rec("bounded").usage.jobs,2,"rate refusal consumes nothing");
  // Window slides: +61 minutes, accepted again.
  clock+=61*60000;
  r=await job(bounded.secret,"c5");assert.equal(r.status,202,"rate window slides");
  finish("c5");
  // Quiet hours: 23:30 local refused with resume; 07:30 accepted.
  clock=new Date(2027,0,2,23,30,0).getTime();
  r=await job(bounded.secret,"c6");
  assert.equal(r.status,429);
  body=await r.json();
  assert.equal(body.error,"guest-quiet-hours");
  assert.ok(body.message.includes("resumes at")&&body.resumeAt,"resume time named");
  assert.equal(rec("bounded").usage.jobs,3,"quiet refusal consumes nothing");
  assert.ok(store.receipts.some(x=>x.audit==="bound-refusal"&&x.bound==="quiet-hours"));
  clock=new Date(2027,0,3,7,30,0).getTime();
  r=await job(bounded.secret,"c7");assert.equal(r.status,202,"outside quiet hours ok");
  finish("c7");
  // Existing key without bounds: no Slice C refusals (legacy caps only).
  assert.equal(rec("legacy2").bounds,null);
  r=await job(legacy.secret,"l-big",{package:{intent:{prompt:"x".repeat(100)},
    render:{takeCount:1,width:1536,height:1536}}});
  assert.equal(r.status,202,"existing key unlimited by Slice C");
  finish("l-big");
  // Sync carries bounds; absent bounds leaves existing untouched.
  const defs=[{username:"bounded",scopes:["image.generate"],
    expiresAt:new Date(Date.now()+864e5).toISOString(),allowance:{jobs:50},
    bounds:{ratePerHour:5,sizePreset:"large",promptChars:100,queueDepth:4,
      quietHours:{enabled:false,start:"23:00",end:"07:00"}},
    secretHash:t.hashSecret(bounded.secret),fingerprint:bounded.record.fingerprint,revoked:false},
    {username:"legacy2",scopes:["image.generate"],
     expiresAt:new Date(Date.now()+864e5).toISOString(),allowance:{jobs:50},
     secretHash:t.hashSecret(legacy.secret),fingerprint:legacy.record.fingerprint,revoked:false}];
  assert.equal(t.syncGuestDefinitions(store,defs).ok,true);
  assert.equal(rec("bounded").bounds.ratePerHour,5,"sync updates bounds");
  assert.equal(rec("bounded").bounds.maxMegapixels,2,"large preset ceiling");
  assert.equal(rec("legacy2").bounds,null,"absent bounds stays unlimited");
  // Pure check: absent dimensions never guessed.
  assert.equal(t.checkBounds({ratePerHour:0,sizePreset:"portrait",promptChars:0,
    queueDepth:3,quietHours:{enabled:false}},
    {package:{intent:{prompt:"ok"},render:{takeCount:1}}},
    {nowMs:clock,activeJobs:0,recentJobTimes:[]}),null,
    "unmeasurable size allowed, fixed-lane defaults apply");
  srv.close();down.close();
  console.log("transport resource bounds slice C tests ok");
})().catch(e=>{console.error(e);process.exit(1);});

/* Slice D visibility + kill switch: manual pause, global pause,
   messages, audit, persistence, enforcement order. */
(async()=>{
  const http=require("http"),fs=require("fs"),os=require("os"),path=require("path");
  const down=http.createServer((req,res)=>{const cs=[];
    req.on("data",c=>cs.push(c));req.on("end",()=>{
      res.writeHead(req.method==="POST"?202:200,{"content-type":"application/json"});
      res.end(JSON.stringify({jobId:"j",state:"running",ok:true}));});});
  await new Promise(r=>down.listen(0,"127.0.0.1",r));
  const routes={"/image/":{port:down.address().port,scope:"image.generate",lane:"image",tag:"🖼"}};
  const storePath=path.join(os.tmpdir(),"anansi-slice-d-"+process.pid+".json");
  const store={};
  const bob=t.createGuest(store,{username:"bob",scopes:["image.generate"],
    allowance:{jobs:10},ipPolicy:{mode:"pause",quietMinutes:60}});
  const amy=t.createGuest(store,{username:"amy",scopes:["image.generate"],
    allowance:{jobs:10},ipPolicy:{mode:"off",quietMinutes:60}});
  let srv=t.createServer(store,"master",storePath,{routes,trustForwardedIp:true});
  await new Promise(r=>srv.listen(0,"127.0.0.1",r));
  let port=srv.address().port;
  const job=(secret,id,ip)=>fetch("http://127.0.0.1:"+port+"/image/v1/jobs",
    {method:"POST",headers:{Authorization:"Bearer "+secret,
      "Content-Type":"application/json","cf-connecting-ip":ip||"10.0.0.1"},
     body:JSON.stringify({jobId:id,capability:"image.generate",
       selection:{registryEntryId:t.FIXED_IMAGE_EXECUTABLE.registryEntryId},
       package:{intent:{prompt:"a wombat"},render:{takeCount:1}}})});
  const finish=id=>{if(store.guestJobs[id])store.guestJobs[id].state="succeeded";};
  const rec=u=>store.guests.find(g=>g.username===u);
  const def=(g,secret,over)=>Object.assign({username:g.username,
    scopes:["image.generate"],expiresAt:new Date(Date.now()+864e5).toISOString(),
    allowance:{jobs:10},ipPolicy:g.ipPolicy,
    secretHash:t.hashSecret(secret),fingerprint:g.fingerprint,revoked:false},over||{});
  const sync=(over,opts)=>t.syncGuestDefinitions(store,[
    def(rec("bob"),bob.secret,(over||{}).bob),
    def(rec("amy"),amy.secret,(over||{}).amy)],opts||{});
  // Baseline generation works.
  let r=await job(bob.secret,"d1");assert.equal(r.status,202);finish("d1");
  // Manual pause via sync definition, with message.
  let stamp=Date.now();
  assert.equal(sync({bob:{manualPause:{message:"GPU is training tonight — back at 7 AM",
    updatedAt:stamp}}}).ok,true);
  assert.ok(rec("bob").manualPause,"manual pause applied");
  let audit=store.receipts.filter(x=>x.audit==="manual-pause"&&x.guest==="bob");
  assert.equal(audit.length,1,"pause audit line");
  assert.equal(audit[0].message,"GPU is training tonight — back at 7 AM",
    "message on audit line");
  // Re-sync same state: no duplicate audit.
  sync({bob:{manualPause:{message:"GPU is training tonight — back at 7 AM",
    updatedAt:stamp}}});
  assert.equal(store.receipts.filter(x=>x.audit==="manual-pause").length,1,
    "auto-sync cannot spam pause audit");
  // Enforcement: plain line + verbatim message, no allowance, before IP
  // (different IP while manually paused must not IP-pause the key).
  const usedBefore=rec("bob").usage.jobs;
  r=await job(bob.secret,"d2","10.9.9.9");
  assert.equal(r.status,403);
  let body=await r.json();
  assert.equal(body.error,"guest-paused");
  assert.ok(body.message.startsWith("This guest pass is paused. Contact the operator."));
  assert.ok(body.message.includes("GPU is training tonight — back at 7 AM"),
    "operator message verbatim after plain line");
  assert.equal(rec("bob").usage.jobs,usedBefore,"paused refusal consumes nothing");
  assert.equal(rec("bob").paused,null,"manual pause checked before IP binding");
  // Amy unaffected by Bob's pause.
  r=await job(amy.secret,"d3");assert.equal(r.status,202);finish("d3");
  // Edit message while paused: guests see new text, still paused, audit.
  sync({bob:{manualPause:{message:"Back at 8 AM instead",updatedAt:stamp+1000}}});
  assert.ok(rec("bob").manualPause,"edit does not unpause");
  assert.ok(store.receipts.some(x=>x.audit==="manual-pause-message"&&
    x.message==="Back at 8 AM instead"),"message edit audit");
  r=await job(bob.secret,"d4");
  assert.equal(r.status,403);
  assert.ok((await r.json()).message.includes("Back at 8 AM instead"));
  // Message cap enforced server-side.
  sync({bob:{manualPause:{message:"x".repeat(400),updatedAt:stamp+2000}}});
  assert.equal(rec("bob").manualPause.message.length,280,"280 cap in Transport");
  // Resume clears manual pause only; audit; generation works again.
  sync({bob:{manualPause:null}});
  assert.equal(rec("bob").manualPause,null);
  assert.ok(store.receipts.some(x=>x.audit==="manual-resume"&&x.guest==="bob"));
  r=await job(bob.secret,"d5");assert.equal(r.status,202);finish("d5");
  // Absent manualPause field (old Dashboard) leaves pause untouched.
  sync({bob:{manualPause:{message:"hold",updatedAt:stamp+3000}}});
  sync({});
  assert.ok(rec("bob").manualPause,"absent field never unpauses");
  // Re-enable clears BOTH manual and IP pause.
  rec("bob").paused={at:new Date().toISOString(),boundIp:"10.0.0.1",
    seenIp:"10.0.0.2",reason:"ip-change"};
  sync({bob:{manualPause:{message:"hold",updatedAt:stamp+3000},
    ipResetAt:stamp+4000}});
  assert.equal(rec("bob").manualPause,null,"re-enable clears manual pause");
  assert.equal(rec("bob").paused,null,"re-enable clears IP pause");
  r=await job(bob.secret,"d6","10.0.0.2");assert.equal(r.status,202);finish("d6");
  // Kill switch on: every guest refused with message, owner unaffected.
  const killStamp=Date.now()+10000;
  // Through the real admin endpoint: handler must pass the kill
  // switch through and persist it to the store file.
  const killRes=await fetch("http://127.0.0.1:"+port+"/v1/admin/guest-sync",
    {method:"POST",headers:{Authorization:"Bearer master",
      "Content-Type":"application/json"},
     body:JSON.stringify({guestKillSwitch:{active:true,
       message:"Training night",updatedAt:killStamp},
       guests:[def(rec("bob"),bob.secret),def(rec("amy"),amy.secret)]})});
  assert.equal(killRes.status,200,"admin sync accepts kill switch");
  assert.equal((await killRes.json()).guestKillSwitch.active,true,
    "sync response mirrors kill switch");
  assert.equal(store.guestKillSwitch.active,true);
  assert.ok(store.receipts.some(x=>x.audit==="kill-switch"&&
    x.outcome==="all guests paused"&&x.message==="Training night"),
    "kill toggle audit with message");
  r=await job(bob.secret,"d7");
  assert.equal(r.status,403);
  body=await r.json();
  assert.equal(body.error,"guests-paused");
  assert.ok(body.message.includes("Training night"));
  r=await job(amy.secret,"d8");assert.equal(r.status,403,"all guests blocked");
  const ownerRes=await fetch("http://127.0.0.1:"+port+"/image/v1/health",
    {headers:{Authorization:"Bearer master"}});
  assert.equal(ownerRes.status,200,"owner generation unaffected by kill switch");
  // Stale Dashboard sync cannot clear the kill switch.
  sync({},{guestKillSwitch:{active:false,message:"",updatedAt:killStamp-5000}});
  assert.equal(store.guestKillSwitch.active,true,"stale toggle ignored");
  // Absent kill field leaves it untouched; pull payload reports it.
  sync({});
  assert.equal(store.guestKillSwitch.active,true,"absent field untouched");
  assert.equal(t.syncPullPayload(store).guestKillSwitch.active,true,
    "pull mirrors kill switch to Dashboard");
  // Persistence: restart from the store file, still paused.
  srv.close();
  const reloaded=JSON.parse(fs.readFileSync(storePath,"utf8"));
  assert.equal(reloaded.guestKillSwitch.active,true,"kill switch persisted");
  srv=t.createServer(reloaded,"master",storePath,{routes,trustForwardedIp:true});
  await new Promise(r2=>srv.listen(0,"127.0.0.1",r2));
  port=srv.address().port;
  r=await job(bob.secret,"d9");
  assert.equal(r.status,403,"kill switch survives Transport restart");
  // Message edit while active, then resume all.
  t.syncGuestDefinitions(reloaded,[
    def(reloaded.guests[0],bob.secret),def(reloaded.guests[1],amy.secret)],
    {guestKillSwitch:{active:true,message:"Almost done",updatedAt:killStamp+1000}});
  assert.ok(reloaded.receipts.some(x=>x.audit==="kill-switch"&&
    x.outcome==="kill-switch message updated"),"kill message edit audit");
  t.syncGuestDefinitions(reloaded,[
    def(reloaded.guests[0],bob.secret),def(reloaded.guests[1],amy.secret)],
    {guestKillSwitch:{active:false,message:"Almost done",updatedAt:killStamp+2000}});
  assert.equal(reloaded.guestKillSwitch.active,false);
  assert.ok(reloaded.receipts.some(x=>x.audit==="kill-switch"&&
    x.outcome==="all guests resumed"),"resume-all audit");
  r=await job(bob.secret,"d10","10.0.0.2"); // bound IP from d6
  assert.equal(r.status,202,"guests generate again after kill switch off");
  srv.close();down.close();
  try{fs.unlinkSync(storePath);}catch(e){}
  console.log("transport visibility + kill switch slice D tests ok");
})().catch(e=>{console.error(e);process.exit(1);});

/* F1 Transport song lane: fixed ACE, song bounds, receipts, health.
   Bounds are guest-only; owner/master path unbounded. */
(async()=>{
  const http=require("http");
  const seen=[];
  const downstream=http.createServer((req,res)=>{
    const cs=[];req.on("data",c=>cs.push(c));req.on("end",()=>{
      seen.push({method:req.method,url:req.url,auth:req.headers.authorization});
      const json=(c,o)=>{res.writeHead(c,{"content-type":"application/json"});res.end(JSON.stringify(o));};
      if(req.headers.authorization!=="Bearer "+"booth-owner")return json(401,{error:"unauthorized"});
      if(req.url==="/v1/health")return json(200,{ok:true,adapter:{adapterId:"comfy",mock:false}});
      if(req.method==="POST"&&req.url==="/v1/jobs"){
        const job=JSON.parse(Buffer.concat(cs).toString()||"{}");
        return json(202,{jobId:job.jobId,state:"running"});}
      return json(200,{jobId:"x",state:"succeeded"});
    });});
  await new Promise(r=>downstream.listen(0,"127.0.0.1",r));
  const dport=downstream.address().port;
  const store={};
  const singer=t.createGuest(store,{username:"singer",scopes:["song.generate"],
    allowance:{jobs:5},bounds:{ratePerHour:20,sizePreset:"standard",
      promptChars:4000,songChars:100,durationPreset:"240",queueDepth:3,
      quietHours:{enabled:false,start:"23:00",end:"07:00"}}});
  const server=t.createServer(store,"master",null,{
    routes:{"/song/":{port:dport,scope:"song.generate",lane:"song",tag:"🎵"}},
    ownerTokens:{song:"booth-owner"}});
  await new Promise(r=>server.listen(0,"127.0.0.1",r));
  const base="http://127.0.0.1:"+server.address().port;
  const call=async(method,path,secret,body)=>{
    const r=await fetch(base+path,{method,headers:{authorization:"Bearer "+secret,
      "content-type":"application/json"},body:body?JSON.stringify(body):undefined});
    return {status:r.status,body:await r.json().catch(()=>({}))};};
  const songJob=(id,over)=>Object.assign({contractVersion:"0.1",jobId:id,
    capability:"song.generate",
    selection:{registryEntryId:t.FIXED_SONG_EXECUTABLE.registryEntryId},
    privacy:{classification:"local-only"},
    terms:{version:"guest-terms-v1",hash:"a".repeat(64)},
    package:{title:"Wombat Waltz",styleInput:"bright folk",lyrics:"[Verse] wombat",
      parameters:{durationSeconds:{value:180}}}},over||{});
  // Health parity + unauthenticated refusal.
  let r=await call("GET","/song/v1/health",singer.secret);
  assert.equal(r.status,200,"guest song health ok");
  assert.equal(r.body.registryEntry.id,"ace-step-1.5-comfyui");
  r=await call("GET","/song/v1/health","bogus");
  assert.equal(r.status,401,"unauthenticated song health refused");
  // Accept matrix: fixed ACE job, auth swap, receipt.
  r=await call("POST","/song/v1/jobs",singer.secret,songJob("song-1"));
  assert.equal(r.status,202,"guest fixed ACE job accepted");
  assert.equal(seen.at(-1).auth,"Bearer "+"booth-owner","owner Booth token swapped");
  const receipt=store.receipts.find(x=>x.jobId==="song-1");
  assert.equal(receipt.lane,"🎵 song");assert.equal(receipt.title,"Wombat Waltz");
  assert.equal(receipt.durationSeconds,180);
  assert.ok(receipt.lyrics.includes("wombat"),"lyrics body operator-visible");
  assert.equal(receipt.termsHash,"a".repeat(64));
  assert.ok(receipt.sourceIp,"source IP on song receipt");
  assert.equal(store.guests[0].usage.jobs,1);
  // Refuse matrix: wrong executable, image capability, graph.
  const wrong=songJob("song-x");wrong.selection.registryEntryId="other";
  r=await call("POST","/song/v1/jobs",singer.secret,wrong);
  assert.equal(r.status,403,"non-fixed ACE executable refused");
  const img=songJob("song-y");img.capability="image.generate";
  r=await call("POST","/song/v1/jobs",singer.secret,img);
  assert.equal(r.status,403,"image capability on song lane refused");
  const evil=songJob("song-z");evil.package.graph={1:{}};
  r=await call("POST","/song/v1/jobs",singer.secret,evil);
  assert.equal(r.status,403,"guest graph refused on song lane");
  // Bounds fire: duration + lyrics, no allowance consumed, audit lines.
  const long=songJob("song-long");long.package.parameters.durationSeconds.value=300;
  r=await call("POST","/song/v1/jobs",singer.secret,long);
  assert.equal(r.status,429,"duration ceiling fires");
  assert.equal(r.body.error,"guest-song-too-long");
  const wordy=songJob("song-wordy");wordy.package.lyrics="x".repeat(200);
  r=await call("POST","/song/v1/jobs",singer.secret,wordy);
  assert.equal(r.status,429,"lyrics ceiling fires");
  assert.equal(store.guests[0].usage.jobs,1,"bound refusals consume no allowance");
  assert.ok(store.receipts.some(x=>x.audit==="bound-refusal"&&x.bound==="song-duration"));
  assert.ok(store.receipts.some(x=>x.audit==="bound-refusal"&&x.bound==="lyrics-length"));
  // Owner/master unbounded: 600s, huge lyrics, no guest bounds/refusal.
  const hog=songJob("owner-1");hog.package.parameters.durationSeconds.value=600;
  hog.package.lyrics="y".repeat(5000);
  r=await call("POST","/song/v1/jobs","master",hog);
  assert.equal(r.status,202,"owner unbounded on song lane");
  server.close();downstream.close();
  console.log("transport F1 song lane tests ok");
})().catch(e=>{console.error(e);process.exit(1);});
