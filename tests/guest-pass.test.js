"use strict";
/* Slice A guest pass: crypto round-trip, terms from permissions.
   Run: node tests/guest-pass.test.js */
const assert=require("assert");
const gp=require("../settings/guest-pass.js");
(async()=>{
  const terms=gp.renderTerms({label:"frank",lane:"image",
    expiresAt:"2027-01-09T00:00:00Z",allowance:25,operatorNotes:"Daytime only."});
  assert.ok(terms.includes("frank")&&terms.includes("generate images"));
  assert.ok(terms.includes("up to 25 jobs")&&terms.includes("prompt text"));
  assert.ok(terms.includes("private, lawful")&&terms.includes("revoked at any time"));
  assert.ok(terms.includes("no broader agreement"));
  assert.ok(terms.endsWith("Operator's additional rules: Daytime only."),
    "operator notes append, never replace");
  const unlim=gp.renderTerms({label:"puppy",lane:"song",allowance:null,
    promptRetention:false});
  assert.ok(unlim.includes("generate music")&&unlim.includes("unlimited jobs"));
  assert.ok(!unlim.includes("prompt text"),"retention wording follows settings");

  const env=await gp.encryptPass({label:"frank",
    transportUrl:"http://127.0.0.1:8767/image",lane:"image",
    guestSecret:"anansi_topsecret",expiresAt:"2027-01-09T00:00:00Z",
    allowance:25,terms:{text:terms}},"correct-horse-lantern");
  assert.equal(env.kind,"anansi-guest-pass");
  assert.equal(env.iterations,310000);
  const wire=JSON.stringify(env);
  assert.ok(!wire.includes("anansi_topsecret"),"secret never plaintext in pass file");
  assert.ok(!wire.includes("frank")&&!wire.includes("Daytime"),
    "label/terms unreadable without passphrase");
  const back=await gp.decryptPass(env,"correct-horse-lantern");
  assert.equal(back.guestSecret,"anansi_topsecret");
  assert.equal(back.terms.version,"guest-terms-v1");
  assert.equal(back.terms.hash,await gp.sha256Hex(terms),
    "terms hash binds exact rendered text");
  await assert.rejects(()=>gp.decryptPass(env,"wrong-phrase"),
    /wrong passphrase or damaged file/);
  await assert.rejects(()=>gp.decryptPass({kind:"nope"},"x"),/not a guest pass/);
  await assert.rejects(()=>gp.decryptPass("not json","x"),/not a guest pass/);
  assert.ok(/^[a-z]+-[a-z]+-[a-z]+$/.test(gp.generatePassphrase()));

  // Loopback Transport URL warning: same-machine only, warn + confirm.
  for(const u of ["http://127.0.0.1:8767/image","http://127.5.0.9:8767/image",
      "http://localhost:8767/image","https://foo.localhost/image",
      "http://[::1]:8767/image","http://0.0.0.0:8767/image",
      "127.0.0.1:8767/image","http://LOCALHOST.:8767/image"]){
    const c=gp.transportUrlCheck(u);
    assert.ok(c.valid&&c.loopback,u+" flagged loopback");
    assert.ok(/only works on this computer/.test(c.warning),u+" warns plainly");
    assert.ok(/LAN address/.test(c.warning)&&/tunnel/.test(c.warning),
      u+" warning names the alternatives");
  }
  for(const u of ["http://192.168.1.250:8767/image","http://10.0.0.5:8767/image",
      "https://guest.example.com/image","https://abc.trycloudflare.com/image",
      "http://my-pc.local:8767/image","http://128.0.0.1:8767/image"]){
    const c=gp.transportUrlCheck(u);
    assert.ok(c.valid&&!c.loopback&&c.warning==="",u+" not flagged");
  }
  for(const u of ["","   ","http://","://nope",null,undefined]){
    const c=gp.transportUrlCheck(u);
    assert.ok(!c.valid&&!c.loopback&&c.warning.length>0,
      JSON.stringify(u)+" invalid handled plainly");
  }
  // Slice B terms clause follows IP policy.
  const pauseTerms=gp.renderTerms({label:"bob",lane:"image",allowance:10,ipPolicy:"pause"});
  assert.ok(pauseTerms.includes("pause automatically if your connection address changes rapidly"));
  assert.ok(pauseTerms.includes("contact the operator to re-enable"));
  const revokeTerms=gp.renderTerms({label:"bob",lane:"image",allowance:10,ipPolicy:"revoke"});
  assert.ok(revokeTerms.includes("revoked automatically if your connection address changes rapidly"));
  const offTerms=gp.renderTerms({label:"bob",lane:"image",allowance:10,ipPolicy:"off"});
  assert.ok(!offTerms.includes("connection address changes"),"off policy adds no clause");
  console.log("guest-pass tests ok");
})().catch(e=>{console.error(e);process.exit(1);});

/* Transport receipt terms fields: present when client sends them,
   null (UI: "terms: none") for old clients. No new guest endpoints. */
(async()=>{
  const http=require("http");const t=require("../transport/courier.js");
  const down=http.createServer((req,res)=>{const cs=[];
    req.on("data",c=>cs.push(c));req.on("end",()=>{
      res.writeHead(202,{"content-type":"application/json"});
      res.end(JSON.stringify({jobId:"j",state:"running"}));});});
  await new Promise(r=>down.listen(0,"127.0.0.1",r));
  const store={};const {secret}=t.createGuest(store,{username:"frank"});
  const srv=t.createServer(store,"master",null,
    {routes:{"/image/":{port:down.address().port,scope:"image.generate",lane:"image",tag:"🖼"}}});
  await new Promise(r=>srv.listen(0,"127.0.0.1",r));
  const port=srv.address().port;
  const submit=(jobId,terms)=>fetch("http://127.0.0.1:"+port+"/image/v1/jobs",
    {method:"POST",headers:{Authorization:"Bearer "+secret,
      "Content-Type":"application/json"},
     body:JSON.stringify({jobId,capability:"image.generate",
       selection:{registryEntryId:t.FIXED_IMAGE_EXECUTABLE.registryEntryId},
       package:{intent:{prompt:"a wombat"},render:{takeCount:1}},terms})});
  let r=await submit("job-terms",{version:"guest-terms-v1",hash:"b".repeat(64)});
  assert.equal(r.status,202);
  assert.equal(store.receipts[0].termsHash,"b".repeat(64));
  assert.equal(store.receipts[0].termsVersion,"guest-terms-v1");
  // finish first job so concurrency allows the old-client job
  store.guestJobs["job-terms"].state="succeeded";
  r=await submit("job-old",undefined);
  assert.equal(r.status,202);
  assert.equal(store.receipts[1].termsHash,null);
  assert.equal(store.receipts[1].termsVersion,null);
  srv.close();down.close();
  console.log("transport receipt terms tests ok");
})().catch(e=>{console.error(e);process.exit(1);});

/* Slice C terms line: bounds stated plainly when set. */
(()=>{
  const gp=require("../settings/guest-pass.js");
  const withBounds=gp.renderTerms({label:"bob",lane:"image",allowance:10,
    bounds:{ratePerHour:20,sizePreset:"standard",
      quietHours:{enabled:true,start:"23:00",end:"07:00"}}});
  assert.ok(withBounds.includes("Limits on this pass: up to 20 jobs per hour, "+
    "standard image size, no generation during quiet hours 23:00–07:00."),
    "bounds line rendered");
  const noBounds=gp.renderTerms({label:"bob",lane:"image",allowance:10});
  assert.ok(!noBounds.includes("Limits on this pass"),"no bounds, no line");
  const unlimited=gp.renderTerms({label:"bob",lane:"image",allowance:10,
    bounds:{ratePerHour:0,sizePreset:"unlimited",quietHours:{enabled:false}}});
  assert.ok(!unlimited.includes("Limits on this pass"),"unlimited bounds add no line");
  console.log("guest-pass bounds terms tests ok");
})();
