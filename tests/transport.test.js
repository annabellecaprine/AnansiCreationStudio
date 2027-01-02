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
