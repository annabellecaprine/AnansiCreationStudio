"use strict";
/* Anansi Transport courier — federation front door for guest generation.
   Pattern: docs in FEDERATION-GUEST-GENERATION-ARCHITECTURE.md (workspace).
   Guest secret terminates here: Transport authenticates the guest, checks
   lane policy, and forwards approved jobs with the OWNER pairing token
   server-side. Guests never address a courier, never supply a graph, and
   see only their own jobs. Slice 1 (Bradley, Jan 1 2027): image lane,
   fixed Krea executable only, FIFO, no cancel refund, 24h retention,
   prompt bodies logged operator-visible in receipts.
   Guest keys: secret shown once, stored as SHA-256 hash, expiry/revoke
   enforced here, logs use username+fingerprint, never the secret. */
const http=require("http"),crypto=require("crypto"),fs=require("fs");
function hashSecret(s){return crypto.createHash("sha256").update(String(s)).digest("hex");}
function fingerprint(s){return hashSecret(s).slice(0,8);}
function createGuest(store,opts){
  const secret="anansi_"+crypto.randomBytes(24).toString("base64url");
  const rec={username:opts.username,label:opts.label||opts.username,
    scopes:opts.scopes||["image.generate"], // minimum by default
    expiresAt:opts.expiresAt||new Date(Date.now()+7*864e5).toISOString(),
    createdAt:new Date().toISOString(),revoked:false,
    secretHash:hashSecret(secret),fingerprint:fingerprint(secret),
    usage:{jobs:0},allowance:opts.allowance||{jobs:50}};
  store.guests=store.guests||[];store.guests.push(rec);
  return {record:publicRecord(rec),secret}; // secret returned ONCE
}
function publicRecord(r){const{secretHash,...pub}=r;return pub;}
function regenerate(store,username){
  const r=(store.guests||[]).find(g=>g.username===username);
  if(!r)return null;
  const secret="anansi_"+crypto.randomBytes(24).toString("base64url");
  r.secretHash=hashSecret(secret);r.fingerprint=fingerprint(secret);r.revoked=false;
  return {record:publicRecord(r),secret};
}
function revoke(store,username){const r=(store.guests||[]).find(g=>g.username===username);
  if(r)r.revoked=true;return !!r;}
function authenticate(store,secret,scope,opts){
  if(!secret)return{ok:false,error:"missing-key"};
  const h=hashSecret(secret);
  const r=(store.guests||[]).find(g=>g.secretHash&&g.secretHash.length===h.length&&
    crypto.timingSafeEqual(Buffer.from(g.secretHash),Buffer.from(h)));
  if(!r)return{ok:false,error:"unknown-key"};
  if(r.revoked)return{ok:false,error:"revoked",username:r.username};
  if(Date.parse(r.expiresAt)<=Date.now())return{ok:false,error:"expired",username:r.username};
  if(scope&&!r.scopes.includes(scope))return{ok:false,error:"scope-denied",username:r.username};
  // Allowance gates NEW submissions only; polls/content of accepted jobs
  // stay free so a guest never loses a finished take mid-poll.
  if(!(opts&&opts.skipAllowance)&&r.usage.jobs>=(r.allowance.jobs??Infinity))
    return{ok:false,error:"allowance-exhausted",username:r.username};
  return{ok:true,guest:publicRecord(r)};
}
const ROUTES={"/image/":{port:8765,scope:"image.generate",lane:"image",tag:"🖼"},
              "/song/":{port:8766,scope:"song.generate",lane:"song",tag:"🎵"}};
/* Approved guest executables, server-side. Slice 1: fixed Krea lane only.
   Approved Engine Profiles (id+version+graph hash) join this list later;
   a client-supplied graph is never an approval. */
const FIXED_IMAGE_EXECUTABLE={registryEntryId:"krea2-turbo-local-comfyui-gallery-krea-v1",
  name:"🎨 Krea 2 Turbo — Local ComfyUI (default lane)"};
const GUEST_CAPS={maxBodyBytes:256*1024,maxPromptChars:4000,maxDimension:1536,
  maxMegapixels:2,submissionsPerMinute:6,concurrency:1,retentionMs:24*3600*1000};
const TERMINAL=new Set(["succeeded","failed","cancelled"]);
/* Auto-sync (Bradley, Jan 1 2027): Dashboard key DEFINITIONS are
   authoritative (create/revoke/regenerate/expiry/allowance/scopes/hash);
   Transport USAGE + receipts + job ownership are authoritative and are
   never overwritten by a sync push. Hash only — a plaintext secret in a
   sync payload is refused outright. Guests absent from the Dashboard
   definitions are revoked (not deleted) so receipts/usage survive. */
function syncGuestDefinitions(store,definitions){
  if(!Array.isArray(definitions))return{ok:false,error:"guests array required"};
  const seen=new Set();
  for(const d of definitions){
    if(!d||typeof d!=="object"||!d.username||typeof d.username!=="string")
      return{ok:false,error:"each guest needs a username"};
    if(seen.has(d.username))return{ok:false,error:"duplicate guest "+d.username};
    seen.add(d.username);
    if("secret"in d)return{ok:false,error:"plaintext secret refused; sync hash only"};
    if(!/^[0-9a-f]{64}$/i.test(d.secretHash||""))
      return{ok:false,error:"guest "+d.username+" needs a SHA-256 secretHash"};
    if(!Array.isArray(d.scopes)||!d.scopes.every(x=>typeof x==="string"))
      return{ok:false,error:"guest "+d.username+" needs scopes[]"};
  }
  store.guests=store.guests||[];
  for(const d of definitions){
    const existing=store.guests.find(g=>g.username===d.username);
    const allowance=d.allowance&&typeof d.allowance==="object"?{jobs:d.allowance.jobs??null}
      :{jobs:d.allowance??null};
    const def={username:d.username,label:d.label||d.username,scopes:d.scopes.slice(),
      expiresAt:typeof d.expiresAt==="number"?new Date(d.expiresAt).toISOString():d.expiresAt,
      revoked:!!d.revoked,secretHash:d.secretHash.toLowerCase(),
      fingerprint:d.fingerprint||d.secretHash.slice(0,8),allowance};
    if(existing)Object.assign(existing,def); // usage untouched: Transport wins
    else store.guests.push(Object.assign({createdAt:d.createdAt||new Date().toISOString(),
      usage:{jobs:0}},def));
  }
  for(const g of store.guests)if(!seen.has(g.username))g.revoked=true;
  return{ok:true,syncedAt:new Date().toISOString()};
}
function syncPullPayload(store){
  return{ok:true,syncedAt:new Date().toISOString(),
    guests:(store.guests||[]).map(g=>{const{secretHash,...pub}=g;return pub;}),
    receipts:store.receipts||[]};
}
/* Browser access (Bradley rehearsal, Jan 1 2027): Gallery sends
   X-Anansi-Contract + Authorization, so preflight must allow both, and a
   public HTTPS origin reaching a LAN Transport needs the Private Network
   Access opt-in. PowerShell ignores CORS, which masked this. */
const CORS_HEADERS={"access-control-allow-origin":"*",
  "access-control-allow-headers":"Authorization, Content-Type, X-Anansi-Contract",
  "access-control-allow-methods":"GET, POST, OPTIONS",
  "access-control-allow-private-network":"true",
  "access-control-max-age":"600"};
function containsGraphKey(v,depth){
  if(!v||typeof v!=="object"||depth>8)return false;
  for(const[k,val]of Object.entries(v)){
    if(k==="profile"||k==="graph"||k==="profileTests")return true;
    if(containsGraphKey(val,depth+1))return true;
  }
  return false;
}
/* Returns null when the envelope is an approved fixed-lane guest job,
   else a plain refusal reason. */
function guestJobRefusal(job){
  if(!job||typeof job!=="object"||Array.isArray(job))return"job envelope is not an object";
  if(containsGraphKey(job,0))return"guests may not supply an Engine Profile or graph";
  if(job.capability!=="image.generate")return"guests may submit image.generate jobs only";
  if(!job.jobId||typeof job.jobId!=="string")return"jobId is required";
  if(!job.selection||job.selection.registryEntryId!==FIXED_IMAGE_EXECUTABLE.registryEntryId)
    return"guests may run the fixed Krea lane only";
  const pkg=job.package||{},prompt=String((pkg.intent||{}).prompt||"");
  if(!prompt.trim())return"package.intent.prompt is required";
  if(prompt.length>GUEST_CAPS.maxPromptChars)return"prompt exceeds guest cap";
  const render=pkg.render||{};
  if(render.takeCount!=null&&render.takeCount!==1)return"guests get one take per job";
  for(const d of["width","height"])
    if(render[d]!=null&&Number(render[d])>GUEST_CAPS.maxDimension)
      return"render."+d+" exceeds guest cap "+GUEST_CAPS.maxDimension;
  if(render.megapixels!=null&&Number(render.megapixels)>GUEST_CAPS.maxMegapixels)
    return"render.megapixels exceeds guest cap "+GUEST_CAPS.maxMegapixels;
  return null;
}
function createServer(store,ownerToken,storePath,opts){
  opts=opts||{};
  const routes=Object.assign({},ROUTES,opts.routes||{});
  const caps=Object.assign({},GUEST_CAPS,opts.caps||{});
  // Downstream owner pairing tokens, operator machine only. Fall back to
  // the Transport owner token when a lane shares it.
  const laneToken=lane=>(opts.ownerTokens&&opts.ownerTokens[lane])||ownerToken;
  store.guests=store.guests||[];store.guestJobs=store.guestJobs||{};store.receipts=store.receipts||[];
  const submitTimes=new Map(); // username -> [timestamps] rate limit
  let submitChain=Promise.resolve(); // FIFO submission order
  const persist=()=>{if(storePath){try{fs.writeFileSync(storePath,JSON.stringify(store,null,2));}catch(e){}}};
  const prune=()=>{
    const cutoff=Date.now()-caps.retentionMs;
    store.receipts=store.receipts.filter(r=>Date.parse(r.finishedAt||r.submittedAt)>cutoff);
    for(const[id,j]of Object.entries(store.guestJobs))
      if(j.finishedAt&&Date.parse(j.finishedAt)<=cutoff)delete store.guestJobs[id];
  };
  function downstream(route,method,path,body,guest){
    return new Promise(resolve=>{
      const headers={"content-type":"application/json",
        authorization:"Bearer "+laneToken(route.lane)};
      if(guest){headers["x-anansi-guest"]=guest.username;
        headers["x-anansi-guest-fingerprint"]=guest.fingerprint;}
      const up=http.request({host:"127.0.0.1",port:route.port,path,method,headers},u=>{
        const uc=[];u.on("data",c=>uc.push(c));
        u.on("end",()=>resolve({status:u.statusCode,headers:u.headers,body:Buffer.concat(uc)}));});
      up.on("error",()=>resolve(null));
      up.end(body&&body.length?body:undefined);
    });
  }
  const relay=(res,r)=>{res.writeHead(r.status,Object.assign(
    {"content-type":r.headers["content-type"]||"application/json"},CORS_HEADERS));
    res.end(r.body);};
  function noteJobState(jobId,state){
    const j=store.guestJobs[jobId];if(!j||!state)return;
    j.state=state;
    if(TERMINAL.has(state)&&!j.finishedAt){
      j.finishedAt=new Date().toISOString();
      const r=store.receipts.find(x=>x.jobId===jobId);
      if(r){r.outcome=state;r.finishedAt=j.finishedAt;
        r.durationMs=Date.parse(j.finishedAt)-Date.parse(r.submittedAt);}
      persist();
    }
  }
  async function refreshActive(guest,route){
    for(const[id,j]of Object.entries(store.guestJobs)){
      if(j.username!==guest.username||TERMINAL.has(j.state))continue;
      const r=await downstream(route,"GET","/v1/jobs/"+encodeURIComponent(id),null,guest);
      if(r&&r.status<300){try{noteJobState(id,JSON.parse(r.body.toString("utf8")).state);}catch(e){}}
    }
  }
  async function handleGuestSubmit(req,res,route,guest,body,send){
    let job;try{job=JSON.parse(body.toString("utf8")||"{}");}
    catch(e){return send(400,{error:"invalid-json"});}
    const refusal=guestJobRefusal(job);
    if(refusal)return send(403,{error:"guest-job-refused",message:refusal});
    const rec=store.guests.find(g=>g.username===guest.username);
    // Idempotent resubmission of own accepted job: no double count.
    const existing=store.guestJobs[job.jobId];
    if(existing&&existing.username===guest.username){
      const r=await downstream(route,"GET","/v1/jobs/"+encodeURIComponent(job.jobId),null,guest);
      if(!r)return send(502,{error:"engine-courier-offline",route:"/image/"});
      return relay(res,r);
    }
    if(existing)return send(404,{error:"job-not-found"}); // someone else's id: indistinguishable
    if(rec.usage.jobs>=(rec.allowance.jobs??Infinity))
      return send(403,{error:"allowance-exhausted"});
    const now=Date.now(),times=(submitTimes.get(guest.username)||[]).filter(t=>now-t<60000);
    if(times.length>=caps.submissionsPerMinute)return send(429,{error:"guest-rate-limited"});
    await refreshActive(guest,route);
    const active=Object.values(store.guestJobs)
      .filter(j=>j.username===guest.username&&!TERMINAL.has(j.state)).length;
    if(active>=caps.concurrency)return send(429,{error:"guest-busy",
      message:"One active guest job at a time; poll or cancel the current job."});
    times.push(now);submitTimes.set(guest.username,times);
    const r=await downstream(route,"POST","/v1/jobs",body,guest);
    if(!r)return send(502,{error:"engine-courier-offline",route:"/image/"});
    if(r.status>=200&&r.status<300){
      rec.usage.jobs++; // accepted jobs only
      const submittedAt=new Date().toISOString();
      store.guestJobs[job.jobId]={username:guest.username,fingerprint:guest.fingerprint,
        lane:route.lane,executable:FIXED_IMAGE_EXECUTABLE.registryEntryId,
        state:"queued",submittedAt,finishedAt:null};
      store.receipts.push({jobId:job.jobId,guest:guest.username,
        fingerprint:guest.fingerprint,lane:route.tag+" "+route.lane,
        executable:FIXED_IMAGE_EXECUTABLE.name,
        registryEntryId:FIXED_IMAGE_EXECUTABLE.registryEntryId,
        prompt:String(job.package.intent.prompt), // operator-visible by decision
        submittedAt,finishedAt:null,durationMs:null,outcome:"accepted",
        termsHash:/^[0-9a-f]{64}$/i.test((job.terms||{}).hash||"")?job.terms.hash.toLowerCase():null,
        termsVersion:typeof (job.terms||{}).version==="string"?job.terms.version.slice(0,64):null,
        allowanceConsumed:1,
        allowanceRemaining:(rec.allowance.jobs??Infinity)-rec.usage.jobs});
      persist();
      console.log("transport guest job accepted guest="+guest.username+
        " fp="+guest.fingerprint+" job="+job.jobId);
    }
    return relay(res,r);
  }
  return http.createServer((req,res)=>{
    const send=(c,o)=>{res.writeHead(c,Object.assign(
      {"content-type":"application/json"},CORS_HEADERS));
      res.end(JSON.stringify(o));};
    if(req.method==="OPTIONS"){res.writeHead(204,CORS_HEADERS);return res.end();}
    const url=new URL(req.url,"http://127.0.0.1");
    if(url.pathname==="/v1/health")
      return send(200,{ok:true,service:"anansi-transport",routes:Object.keys(routes)});
    const isAdminSync=url.pathname==="/v1/admin/guest-sync";
    const prefix=isAdminSync?null:Object.keys(routes).find(p=>url.pathname.startsWith(p));
    if(!prefix&&!isAdminSync)return send(404,{error:"unknown-route"});
    const route=prefix?routes[prefix]:null,
      downPath=prefix?url.pathname.slice(prefix.length-1)+url.search:"";
    const secret=(req.headers.authorization||"").replace(/^Bearer\s+/,"");
    const isOwner=!!ownerToken&&secret===ownerToken;
    const chunks=[];let size=0,tooLarge=false;
    req.on("data",c=>{size+=c.length;
      if(size>(isAdminSync?1024*1024:caps.maxBodyBytes)&&!isOwner)tooLarge=true;
      else if(isAdminSync&&size>1024*1024)tooLarge=true;
      else chunks.push(c);});
    req.on("end",async()=>{
      const body=Buffer.concat(chunks);
      if(isAdminSync){
        // Master token only. A valid guest key is explicitly denied;
        // lane pairing tokens are not master tokens.
        if(!isOwner){
          const a=authenticate(store,secret,null,{skipAllowance:true});
          return send(a.ok?403:401,{error:a.ok?"admin-owner-only":"unauthorized",
            message:"Guest sync requires the Transport master token."});
        }
        if(tooLarge)return send(413,{error:"sync-payload-too-large"});
        if(req.method==="GET"){prune();return send(200,syncPullPayload(store));}
        if(req.method!=="POST")return send(405,{error:"method-not-allowed"});
        let payload;try{payload=JSON.parse(body.toString("utf8")||"{}");}
        catch(e){return send(400,{error:"invalid-json"});}
        const merged=syncGuestDefinitions(store,payload.guests);
        if(!merged.ok)return send(400,{error:"sync-refused",message:merged.error});
        prune();persist();
        console.log("transport guest sync definitions="+(payload.guests||[]).length);
        return send(200,syncPullPayload(store));
      }
      if(isOwner){ // owner: full proxy, downstream token swapped server-side
        const r=await downstream(route,req.method,downPath,body,null);
        if(!r)return send(502,{error:"engine-courier-offline",route:prefix});
        return relay(res,r);
      }
      const a=authenticate(store,secret,route.scope,{skipAllowance:true});
      if(!a.ok)return send(401,{error:a.error});
      const guest=a.guest;prune();
      if(tooLarge)return send(413,{error:"guest-request-too-large"});
      // Slice 1 guest surface: image lane only, fixed executable only.
      if(route.lane!=="image")return send(403,{error:"guest-lane-not-open",
        message:"Guest generation is open on the image lane only for now."});
      if(req.method==="GET"&&downPath==="/v1/health"){
        const r=await downstream(route,"GET","/v1/health",null,guest);
        const up=!!(r&&r.status<300);
        let adapter=null;
        if(up){try{const h=JSON.parse(r.body.toString("utf8"));
          if(h.adapter)adapter={adapterId:h.adapter.adapterId||null,
            mock:h.adapter.mock===true};}catch(e){}}
        // Shape Gallery's health handler reads, without courier internals.
        return send(up?200:502,{ok:up,lane:"🖼 image",
          executable:FIXED_IMAGE_EXECUTABLE.name,adapter,
          registryEntry:{id:FIXED_IMAGE_EXECUTABLE.registryEntryId,
            displayName:FIXED_IMAGE_EXECUTABLE.name},
          workflow:{id:"gallery-krea-v1",version:1}});
      }
      if(req.method==="POST"&&downPath==="/v1/jobs"){
        // FIFO: submissions serialize in arrival order.
        submitChain=submitChain.then(()=>handleGuestSubmit(req,res,route,guest,body,send))
          .catch(()=>{try{send(500,{error:"transport-error"});}catch(e){}});
        return;
      }
      const m=downPath.match(/^\/v1\/jobs\/([^/]+)(\/cancel|\/takes\/[^/]+\/content)?$/);
      if(m&&((!m[2]&&req.method==="GET")||(m[2]==="/cancel"&&req.method==="POST")||
             (m[2]&&m[2].endsWith("/content")&&req.method==="GET"))){
        const jobId=decodeURIComponent(m[1]),own=store.guestJobs[jobId];
        if(!own||own.username!==guest.username)
          return send(404,{error:"job-not-found"}); // indistinguishable
        const r=await downstream(route,req.method,downPath,body,guest);
        if(!r)return send(502,{error:"engine-courier-offline",route:prefix});
        if(!m[2]||m[2]==="/cancel"){
          try{noteJobState(jobId,JSON.parse(r.body.toString("utf8")).state);}catch(e){}
        }
        return relay(res,r); // polls/content/cancel: no allowance, no refund
      }
      // Profile tests, arbitrary graphs, registry, health internals: owner only.
      return send(403,{error:"guest-route-denied",
        message:"Guests may submit fixed-lane jobs and retrieve their own jobs only."});
    });
  });
}
if(require.main===module){
  const storePath=process.env.ANANSI_TRANSPORT_STORE||"transport-guests.json";
  let store={guests:[]};try{store=JSON.parse(fs.readFileSync(storePath,"utf8"));}catch(e){}
  const port=Number(process.env.ANANSI_TRANSPORT_PORT||8767);
  createServer(store,process.env.ANANSI_TRANSPORT_TOKEN,storePath,{
    ownerTokens:{image:process.env.ANANSI_TRANSPORT_IMAGE_TOKEN,
                 song:process.env.ANANSI_TRANSPORT_SONG_TOKEN}
  }).listen(port,process.env.ANANSI_TRANSPORT_HOST||"127.0.0.1",
    ()=>console.log("Anansi Transport courier port "+port+" image->8765 song->8766"));
}
module.exports={createGuest,regenerate,revoke,authenticate,publicRecord,hashSecret,
  fingerprint,createServer,ROUTES,FIXED_IMAGE_EXECUTABLE,GUEST_CAPS,guestJobRefusal,
  syncGuestDefinitions,syncPullPayload};
