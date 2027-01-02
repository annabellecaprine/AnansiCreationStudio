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
/* IP binding (Slice B, Bradley Jan 2 2027): same key from a different
   IP inside the quiet window is a sharing/leak signal. Policy per key:
   off / pause (default for new keys) / revoke. Records created before
   Slice B carry no ipPolicy and are treated as Off — existing guests
   are never surprised; the operator opts them in by editing policy. */
function normalizeIpPolicy(v,fallback){
  if(!v||typeof v!=="object")return fallback||null;
  const mode=["off","pause","revoke"].includes(v.mode)?v.mode:"pause";
  const q=Number(v.quietMinutes);
  return {mode,quietMinutes:Number.isFinite(q)&&q>=0?Math.min(q,10080):60};
}
function normalizeIp(ip){
  let s=String(ip||"").trim().toLowerCase();
  if(s.startsWith("::ffff:"))s=s.slice(7);
  return s.slice(0,64);
}
/* Source IP: socket address on LAN. Forwarded headers are trusted ONLY
   in tunnel mode (ANANSI_TRANSPORT_TRUST_FORWARDED_IP=1), where the
   tunnel is the only way in; on direct LAN anyone could forge them. */
function sourceIp(req,trustForwarded){
  if(trustForwarded){
    const cf=req.headers["cf-connecting-ip"];
    if(cf)return normalizeIp(String(cf).split(",")[0]);
    const xf=req.headers["x-forwarded-for"];
    if(xf)return normalizeIp(String(xf).split(",")[0]);
  }
  return normalizeIp(req.socket&&req.socket.remoteAddress);
}
/* Visibility + kill switch (Slice D, Bradley Jan 2 2027): manual
   per-key pause is a Dashboard definition (Transport enforces); the
   global kill switch is Transport-persisted state the Dashboard
   toggle syncs down, guarded by updatedAt so a stale Dashboard sync
   can never clear a newer kill. Both carry an optional operator
   message (280 chars, plain text) shown verbatim to the guest after
   the plain paused line; IP-auto-pause keeps the generic message.
   Checked before IP binding, bounds, and allowance; refusals are
   plain and consume no allowance. Owner generation is unaffected. */
function normalizePauseMessage(v){
  if(v==null)return "";
  return String(v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,"")
    .slice(0,280);
}
function normalizeManualPause(v){
  if(!v||typeof v!=="object")return null;
  return {message:normalizePauseMessage(v.message),
    updatedAt:Number(v.updatedAt)||0};
}
function normalizeKillSwitch(v){
  if(!v||typeof v!=="object")return {active:false,message:"",updatedAt:0};
  return {active:v.active===true,message:normalizePauseMessage(v.message),
    updatedAt:Number(v.updatedAt)||0};
}
function pausedMessage(plain,message){
  const m=normalizePauseMessage(message);
  return m?plain+"\n"+m:plain;
}
/* Returns null, or a plain refusal {error,message} when the kill
   switch or a manual pause blocks this guest. Kill switch first:
   it is the operator's "stop everything" intent. */
function guestPauseRefusal(store,rec){
  const kill=normalizeKillSwitch(store&&store.guestKillSwitch);
  if(kill.active)return {error:"guests-paused",
    message:pausedMessage(
      "Guest generation is paused. Contact the operator.",kill.message)};
  if(rec&&rec.manualPause)return {error:"guest-paused",
    message:pausedMessage(
      "This guest pass is paused. Contact the operator.",
      rec.manualPause.message)};
  return null;
}
function pushAudit(store,entry){
  store.receipts=store.receipts||[];
  const at=new Date().toISOString();
  store.receipts.push(Object.assign({jobId:null,prompt:"",
    submittedAt:at,finishedAt:at,durationMs:0,allowanceConsumed:0},entry));
}
/* Check (and mutate) binding for an authenticated guest request.
   Returns {ok:true,event?} or {ok:false,error,message} with a plain
   refusal that leaks no addresses. Audit entries land in receipts. */
function checkIpBinding(store,rec,ip,nowMs){
  const now=nowMs||Date.now(),at=new Date(now).toISOString();
  const policy=normalizeIpPolicy(rec.ipPolicy,{mode:"off",quietMinutes:60});
  if(rec.paused)return {ok:false,error:"guest-paused",
    message:"This guest pass is paused. Contact the operator."};
  if(!ip)return {ok:true};
  if(!rec.ipBinding||!rec.ipBinding.ip){
    rec.ipBinding={ip,boundAt:at,lastSeenAt:at};
    return {ok:true,event:{type:"ip-bound",to:ip,at}};
  }
  const b=rec.ipBinding;
  if(b.ip===ip){b.lastSeenAt=at;return {ok:true};}
  const quietMs=policy.quietMinutes*60000;
  if(policy.mode==="off"||now-Date.parse(b.lastSeenAt||b.boundAt)>=quietMs){
    const from=b.ip;
    rec.ipBinding={ip,boundAt:at,lastSeenAt:at};
    return {ok:true,event:{type:"ip-rebound",from,to:ip,at}};
  }
  // Different IP inside the quiet window: sharing/leak signal.
  const audit={audit:policy.mode==="revoke"?"ip-auto-revoke":"ip-pause",
    jobId:null,guest:rec.username,fingerprint:rec.fingerprint,
    boundIp:b.ip,seenIp:ip,submittedAt:at,finishedAt:at,durationMs:0,
    outcome:policy.mode==="revoke"?"auto-revoked — IP change":"paused — IP change",
    prompt:"",allowanceConsumed:0,
    allowanceRemaining:(rec.allowance.jobs??Infinity)-rec.usage.jobs};
  store.receipts=store.receipts||[];store.receipts.push(audit);
  if(policy.mode==="revoke"){
    rec.revoked=true;
    rec.autoRevoked={at,boundIp:b.ip,seenIp:ip,reason:"ip-change"};
    return {ok:false,error:"guest-revoked",audit,
      message:"This guest pass is no longer active. Contact the operator."};
  }
  rec.paused={at,boundIp:b.ip,seenIp:ip,reason:"ip-change"};
  return {ok:false,error:"guest-paused",audit,
    message:"This guest pass is paused. Contact the operator."};
}
/* Resource bounds (Slice C, Bradley Jan 2 2027): per-key rate / size /
   prompt / queue / quiet-hours ceilings so one guest key cannot
   monopolize the GPU. Dashboard definitions authoritative for bounds;
   Transport authoritative for usage windows. Records without bounds
   (existing keys) are unlimited by Slice C — only the legacy global
   GUEST_CAPS safety ceilings apply — until the operator edits them.
   Refusals never consume allowance and land as audit lines. */
const SIZE_PRESETS={portrait:1.1,standard:1.2,large:2,unlimited:null};
const DURATION_PRESETS={"120":120,"240":240,"360":360,unlimited:null};
function normalizeBounds(v){
  if(!v||typeof v!=="object")return null;
  const num=(x,d,max)=>{const n=Number(x);
    return Number.isFinite(n)&&n>=0?Math.min(n,max):d;};
  const preset=Object.prototype.hasOwnProperty.call(SIZE_PRESETS,v.sizePreset)
    ?v.sizePreset:"standard";
  const qh=(v.quietHours&&typeof v.quietHours==="object")?v.quietHours:{};
  const hhmm=x=>/^([01]\d|2[0-3]):[0-5]\d$/.test(String(x||""))?String(x):null;
  return {ratePerHour:num(v.ratePerHour,20,10000),
    sizePreset:preset,
    maxMegapixels:preset==="unlimited"?null:SIZE_PRESETS[preset],
    promptChars:num(v.promptChars,4000,100000),
    songChars:num(v.songChars,6000,100000),
    durationPreset:Object.prototype.hasOwnProperty.call(DURATION_PRESETS,v.durationPreset)?v.durationPreset:"240",
    maxDurationSeconds:DURATION_PRESETS[Object.prototype.hasOwnProperty.call(DURATION_PRESETS,v.durationPreset)?v.durationPreset:"240"],
    queueDepth:Math.max(1,num(v.queueDepth,3,100)),
    quietHours:{enabled:qh.enabled===true,
      start:hhmm(qh.start)||"23:00",end:hhmm(qh.end)||"07:00"}};
}
function quietHoursState(qh,nowMs){
  if(!qh||!qh.enabled)return {quiet:false};
  const d=new Date(nowMs),mins=d.getHours()*60+d.getMinutes();
  const toMin=x=>{const[a,b]=x.split(":").map(Number);return a*60+b;};
  const start=toMin(qh.start),end=toMin(qh.end);
  const quiet=start===end?false:(start<end?(mins>=start&&mins<end)
    :(mins>=start||mins<end));
  if(!quiet)return {quiet:false};
  const resume=new Date(d);resume.setSeconds(0,0);
  resume.setHours(Math.floor(end/60),end%60);
  if(resume.getTime()<=nowMs)resume.setDate(resume.getDate()+1);
  return {quiet:true,resumeAt:resume.toISOString(),
    resumeLabel:resume.toLocaleTimeString([],{hour:"numeric",minute:"2-digit"})};
}
/* Pure bound check for a parsed guest job. ctx: {nowMs, activeJobs,
   recentJobTimes[]}. Returns null when within bounds, else
   {bound,error,message,retryAfterMinutes?}. Size is enforced only
   when measurable from render width/height or megapixels — absent
   dimensions fall back to the fixed lane's own defaults, never guessed. */
function checkBounds(bounds,job,ctx){
  const b=normalizeBounds(bounds);if(!b)return null;
  const now=ctx&&ctx.nowMs||Date.now();
  const q=quietHoursState(b.quietHours,now);
  if(q.quiet)return {bound:"quiet-hours",error:"guest-quiet-hours",
    message:"Outside guest hours — generation resumes at "+q.resumeLabel+".",
    resumeAt:q.resumeAt};
  const pkg=job.package||{};
  if(job.capability==="song.generate"){
    const chars=String(pkg.lyrics||"").length+String(pkg.styleInput||"").length;
    if(b.songChars>0&&chars>b.songChars)
      return {bound:"lyrics-length",error:"guest-lyrics-too-long",
        message:"Those lyrics and style are above this pass's ceiling ("+
          b.songChars.toLocaleString()+" characters)."};
    const dur=songDurationSeconds(pkg);
    if(b.maxDurationSeconds!=null&&dur!=null&&dur>b.maxDurationSeconds)
      return {bound:"song-duration",error:"guest-song-too-long",
        message:"That song duration is above this pass's ceiling ("+
          b.maxDurationSeconds+" seconds)."};
  }else{
  const prompt=String((pkg.intent||{}).prompt||"");
  if(b.promptChars>0&&prompt.length>b.promptChars)
    return {bound:"prompt-length",error:"guest-prompt-too-long",
      message:"That prompt is above this pass's ceiling ("+
        b.promptChars.toLocaleString()+" characters)."};
  const render=pkg.render||{};
  let mp=null;
  const w=Number(render.width),h=Number(render.height);
  if(Number.isFinite(w)&&Number.isFinite(h)&&w>0&&h>0)mp=w*h/1e6;
  if(render.megapixels!=null&&Number.isFinite(Number(render.megapixels)))
    mp=Math.max(mp||0,Number(render.megapixels));
  if(b.maxMegapixels!=null&&mp!=null&&mp>b.maxMegapixels)
    return {bound:"image-size",error:"guest-image-too-large",
      message:"That image size is above this pass's ceiling ("+
        b.sizePreset+" ~"+b.maxMegapixels+" MP)."};
  }
  if(ctx&&ctx.activeJobs!=null&&ctx.activeJobs>=b.queueDepth)
    return {bound:"queue-depth",error:"guest-queue-full",
      message:"This pass already has "+b.queueDepth+
        " jobs in line — wait for one to finish."};
  if(b.ratePerHour>0&&ctx&&Array.isArray(ctx.recentJobTimes)){
    const inWindow=ctx.recentJobTimes.filter(t=>now-t<3600000).sort((x,y)=>x-y);
    if(inWindow.length>=b.ratePerHour){
      const retryMs=inWindow[0]+3600000-now;
      const retryMin=Math.max(1,Math.ceil(retryMs/60000));
      return {bound:"rate",error:"guest-rate-limited",
        message:"Rate limit reached — try again in "+retryMin+
          (retryMin===1?" minute.":" minutes."),
        retryAfterMinutes:retryMin};
    }
  }
  return null;
}
function createGuest(store,opts){
  const secret="anansi_"+crypto.randomBytes(24).toString("base64url");
  const rec={username:opts.username,label:opts.label||opts.username,
    scopes:opts.scopes||["image.generate"], // minimum by default
    expiresAt:opts.expiresAt||new Date(Date.now()+7*864e5).toISOString(),
    createdAt:new Date().toISOString(),revoked:false,
    ipPolicy:normalizeIpPolicy(opts.ipPolicy,{mode:"pause",quietMinutes:60}),
    ipBinding:null,paused:null,manualPause:null,bounds:normalizeBounds(opts.bounds),jobTimes:[],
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
  r.ipBinding=null;r.paused=null;r.manualPause=null; // new credential, fresh binding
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
/* F1 (Bradley Jan 2 2027): song lane opens, fixed ACE executable only.
   Bounds are guest-key ceilings; owner/master path never bounded. */
const FIXED_SONG_EXECUTABLE={registryEntryId:"ace-step-1.5-comfyui",
  name:"🎵 ACE-Step 1.5 XL Turbo — Local ComfyUI (default lane)"};
function songDurationSeconds(pkg){
  pkg=pkg||{};
  const raw=pkg.durationSeconds!=null?pkg.durationSeconds:
    (pkg.parameters&&pkg.parameters.durationSeconds&&
     typeof pkg.parameters.durationSeconds==="object"
     ?pkg.parameters.durationSeconds.value:null);
  const n=Number(raw);
  return Number.isFinite(n)&&n>0?n:null;
}
const GUEST_CAPS={maxBodyBytes:256*1024,maxPromptChars:4000,maxDimension:1536,
  maxMegapixels:2,maxSongChars:6000,maxDurationSeconds:600,submissionsPerMinute:6,concurrency:1,retentionMs:24*3600*1000};
const TERMINAL=new Set(["succeeded","failed","cancelled"]);
/* Manual pause is a Dashboard definition; absent field = untouched
   (pre-Slice-D Dashboard / existing keys unaffected). Transitions
   and message edits audit once; re-syncing the same state is a
   no-op, so auto-sync cannot spam the ledger. */
function applyManualPause(store,rec,d,clearedThrough){
  if(!("manualPause" in d))return;
  let incoming=normalizeManualPause(d.manualPause);
  if(incoming&&clearedThrough&&incoming.updatedAt<=clearedThrough)incoming=null;
  const current=rec.manualPause||null;
  const remaining=(rec.allowance.jobs??Infinity)-(rec.usage?rec.usage.jobs:0);
  if(incoming&&!current){
    rec.manualPause={message:incoming.message,updatedAt:incoming.updatedAt,
      at:new Date().toISOString()};
    pushAudit(store,{audit:"manual-pause",guest:rec.username,
      fingerprint:rec.fingerprint,outcome:"paused by operator",
      message:incoming.message||null,allowanceRemaining:remaining});
  }else if(!incoming&&current){
    rec.manualPause=null;
    pushAudit(store,{audit:"manual-resume",guest:rec.username,
      fingerprint:rec.fingerprint,outcome:"resumed by operator",
      allowanceRemaining:remaining});
  }else if(incoming&&current&&incoming.updatedAt>current.updatedAt){
    const changed=incoming.message!==current.message;
    rec.manualPause={message:incoming.message,updatedAt:incoming.updatedAt,
      at:current.at||new Date().toISOString()};
    if(changed)pushAudit(store,{audit:"manual-pause-message",
      guest:rec.username,fingerprint:rec.fingerprint,
      outcome:"pause message updated",message:incoming.message||null,
      allowanceRemaining:remaining});
  }
}
/* Kill switch: Transport-persisted, Dashboard toggle syncs down.
   Absent field = untouched; stale updatedAt = ignored, so an old
   Dashboard state can never silently un-pause every guest. */
function applyKillSwitch(store,incomingRaw){
  if(incomingRaw==null||typeof incomingRaw!=="object")return;
  const incoming=normalizeKillSwitch(incomingRaw);
  const current=normalizeKillSwitch(store.guestKillSwitch);
  if(incoming.updatedAt<=current.updatedAt&&
     (incoming.active!==current.active||incoming.message!==current.message))
    return; // stale toggle loses to the persisted state
  if(incoming.active===current.active&&incoming.message===current.message){
    store.guestKillSwitch={active:current.active,message:current.message,
      updatedAt:Math.max(current.updatedAt,incoming.updatedAt)};
    return;
  }
  store.guestKillSwitch=incoming;
  // Audit toggles and message edits while active; staging a message
  // while inactive is not an event guests can see.
  if(incoming.active!==current.active||incoming.active)
    pushAudit(store,{audit:"kill-switch",guest:null,fingerprint:null,
      outcome:incoming.active
        ?(current.active?"kill-switch message updated":"all guests paused")
        :"all guests resumed",
      message:incoming.active?(incoming.message||null):null,
      allowanceRemaining:null});
}
/* Auto-sync (Bradley, Jan 1 2027): Dashboard key DEFINITIONS are
   authoritative (create/revoke/regenerate/expiry/allowance/scopes/hash);
   Transport USAGE + receipts + job ownership are authoritative and are
   never overwritten by a sync push. Hash only — a plaintext secret in a
   sync payload is refused outright. Guests absent from the Dashboard
   definitions are revoked (not deleted) so receipts/usage survive. */
function syncGuestDefinitions(store,definitions,opts){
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
    // Policy is a Dashboard definition; binding/pause state is
    // Transport-authoritative and never overwritten by sync. A
    // definition without ipPolicy (pre-Slice-B Dashboard / existing
    // key) leaves policy untouched — existing keys stay Off.
    const policy=normalizeIpPolicy(d.ipPolicy,null);
    if(policy)def.ipPolicy=policy;
    // Bounds likewise: absent = existing key stays unlimited.
    const bounds=normalizeBounds(d.bounds);
    if(bounds)def.bounds=bounds;
    if(existing){
      Object.assign(existing,def); // usage/binding untouched: Transport wins
      if(policy&&policy.mode==="off")existing.paused=null;
      // Operator re-enable: reset timestamp newer than last applied
      // clears BOTH pauses (IP + manual) + binding; next request
      // binds fresh. A manual pause stamped at/before the reset is
      // the one being cleared and is not re-applied from this payload.
      const resetAt=Number(d.ipResetAt)||0;
      const resetApplied=resetAt>(existing.ipResetAppliedAt||0);
      if(resetApplied){
        existing.ipResetAppliedAt=resetAt;
        existing.paused=null;existing.ipBinding=null;
        if(existing.manualPause){
          existing.manualPause=null;
          pushAudit(store,{audit:"manual-resume",guest:existing.username,
            fingerprint:existing.fingerprint,
            outcome:"resumed — re-enable cleared pauses",
            allowanceRemaining:(existing.allowance.jobs??Infinity)-existing.usage.jobs});
        }
      }
      applyManualPause(store,existing,d,resetApplied?resetAt:0);
    }
    else{
      const rec=Object.assign({createdAt:d.createdAt||new Date().toISOString(),
        usage:{jobs:0},ipBinding:null,paused:null,manualPause:null,jobTimes:[],
        ipResetAppliedAt:Number(d.ipResetAt)||0},def);
      store.guests.push(rec);
      applyManualPause(store,rec,d,0);
    }
  }
  for(const g of store.guests)if(!seen.has(g.username))g.revoked=true;
  if(opts&&"guestKillSwitch" in opts)applyKillSwitch(store,opts.guestKillSwitch);
  return{ok:true,syncedAt:new Date().toISOString()};
}
function syncPullPayload(store){
  return{ok:true,syncedAt:new Date().toISOString(),
    guests:(store.guests||[]).map(g=>{const{secretHash,...pub}=g;return pub;}),
    guestKillSwitch:normalizeKillSwitch(store.guestKillSwitch),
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
function guestJobRefusal(job,lane){
  if(!job||typeof job!=="object"||Array.isArray(job))return"job envelope is not an object";
  if(containsGraphKey(job,0))return"guests may not supply an Engine Profile or graph";
  if(!job.jobId||typeof job.jobId!=="string")return"jobId is required";
  const pkg=job.package||{};
  if(lane==="song"||(!lane&&job.capability==="song.generate")){
    if(job.capability!=="song.generate")return"guests may submit song.generate jobs only on the song lane";
    if(!job.selection||job.selection.registryEntryId!==FIXED_SONG_EXECUTABLE.registryEntryId)
      return"guests may run the fixed ACE lane only";
    if(pkg.toolSelection&&pkg.toolSelection.entryId&&
       pkg.toolSelection.entryId!==FIXED_SONG_EXECUTABLE.registryEntryId)
      return"guests may run the fixed ACE lane only";
    const lyrics=String(pkg.lyrics||""),style=String(pkg.styleInput||"");
    if(!lyrics.trim()&&!style.trim())return"package lyrics or styleInput is required";
    if(lyrics.length+style.length>GUEST_CAPS.maxSongChars)
      return"lyrics and style exceed guest cap";
    const dur=songDurationSeconds(pkg);
    if(dur!=null&&dur>GUEST_CAPS.maxDurationSeconds)
      return"duration exceeds guest cap "+GUEST_CAPS.maxDurationSeconds+" seconds";
    return null;
  }
  if(job.capability!=="image.generate")return"guests may submit image.generate jobs only";
  if(!job.selection||job.selection.registryEntryId!==FIXED_IMAGE_EXECUTABLE.registryEntryId)
    return"guests may run the fixed Krea lane only";
  const prompt=String((pkg.intent||{}).prompt||"");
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
      const jobRoute=Object.values(routes).find(x=>x.lane===j.lane)||route;
      const r=await downstream(jobRoute,"GET","/v1/jobs/"+encodeURIComponent(id),null,guest);
      if(r&&r.status<300){try{noteJobState(id,JSON.parse(r.body.toString("utf8")).state);}catch(e){}}
    }
  }
  async function handleGuestSubmit(req,res,route,guest,body,send,ipInfo){
    let job;try{job=JSON.parse(body.toString("utf8")||"{}");}
    catch(e){return send(400,{error:"invalid-json"});}
    const refusal=guestJobRefusal(job,route.lane);
    if(refusal)return send(403,{error:"guest-job-refused",message:refusal});
    const rec=store.guests.find(g=>g.username===guest.username);
    // Idempotent resubmission of own accepted job: no double count.
    const existing=store.guestJobs[job.jobId];
    if(existing&&existing.username===guest.username){
      const r=await downstream(route,"GET","/v1/jobs/"+encodeURIComponent(job.jobId),null,guest);
      if(!r)return send(502,{error:"engine-courier-offline",route:"/"+route.lane+"/"});
      return relay(res,r);
    }
    if(existing)return send(404,{error:"job-not-found"}); // someone else's id: indistinguishable
    if(rec.usage.jobs>=(rec.allowance.jobs??Infinity))
      return send(403,{error:"allowance-exhausted"});
    const now=(opts.now?opts.now():Date.now());
    const times=(submitTimes.get(guest.username)||[]).filter(t=>now-t<60000);
    if(times.length>=caps.submissionsPerMinute)return send(429,{error:"guest-rate-limited"});
    await refreshActive(guest,route);
    const active=Object.values(store.guestJobs)
      .filter(j=>j.username===guest.username&&!TERMINAL.has(j.state)).length;
    // Slice C bounds, before allowance accounting. Bounded keys use
    // their queue depth; unbounded (existing) keys keep concurrency 1.
    const bounds=normalizeBounds(rec.bounds);
    if(bounds){
      rec.jobTimes=(rec.jobTimes||[]).filter(t=>now-t<3600000);
      const hit=checkBounds(bounds,job,{nowMs:now,activeJobs:active,
        recentJobTimes:rec.jobTimes});
      if(hit){
        store.receipts.push({audit:"bound-refusal",bound:hit.bound,jobId:null,
          guest:rec.username,fingerprint:rec.fingerprint,
          submittedAt:new Date(now).toISOString(),
          finishedAt:new Date(now).toISOString(),durationMs:0,
          outcome:"refused — "+hit.bound,prompt:"",allowanceConsumed:0,
          allowanceRemaining:(rec.allowance.jobs??Infinity)-rec.usage.jobs,
          sourceIp:(ipInfo&&ipInfo.ip)||null});
        persist();
        return send(429,{error:hit.error,message:hit.message,
          retryAfterMinutes:hit.retryAfterMinutes||undefined,
          resumeAt:hit.resumeAt||undefined});
      }
    }else if(active>=caps.concurrency)return send(429,{error:"guest-busy",
      message:"One active guest job at a time; poll or cancel the current job."});
    times.push(now);submitTimes.set(guest.username,times);
    const r=await downstream(route,"POST","/v1/jobs",body,guest);
    if(!r)return send(502,{error:"engine-courier-offline",route:"/"+route.lane+"/"});
    if(r.status>=200&&r.status<300){
      rec.usage.jobs++; // accepted jobs only
      if(bounds){rec.jobTimes=(rec.jobTimes||[]).filter(t=>now-t<3600000);
        rec.jobTimes.push(now);}
      const submittedAt=new Date().toISOString();
      const exec=route.lane==="song"?FIXED_SONG_EXECUTABLE:FIXED_IMAGE_EXECUTABLE;
      store.guestJobs[job.jobId]={username:guest.username,fingerprint:guest.fingerprint,
        lane:route.lane,executable:exec.registryEntryId,
        state:"queued",submittedAt,finishedAt:null};
      store.receipts.push({jobId:job.jobId,guest:guest.username,
        fingerprint:guest.fingerprint,lane:route.tag+" "+route.lane,
        executable:exec.name,
        registryEntryId:exec.registryEntryId,
        title:route.lane==="song"?String((job.package||{}).title||"").slice(0,200)||null:null,
        durationSeconds:route.lane==="song"?songDurationSeconds(job.package):null,
        lyrics:route.lane==="song"?String((job.package||{}).lyrics||""):null,
        styleInput:route.lane==="song"?String((job.package||{}).styleInput||""):null,
        prompt:route.lane==="song"
          ?String((job.package||{}).lyrics||(job.package||{}).styleInput||"")
          :String(((job.package||{}).intent||{}).prompt||""), // operator-visible by decision
        submittedAt,finishedAt:null,durationMs:null,outcome:"accepted",
        sourceIp:(ipInfo&&ipInfo.ip)||null,
        ipReboundFrom:(ipInfo&&ipInfo.event&&ipInfo.event.type==="ip-rebound")
          ?ipInfo.event.from:null,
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
        const merged=syncGuestDefinitions(store,payload.guests,payload);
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
      const ip=sourceIp(req,opts.trustForwardedIp===true);
      const rec=store.guests.find(g=>g.username===guest.username);
      // Slice D: kill switch + manual pause before IP/bounds/allowance.
      const pauseRefusal=guestPauseRefusal(store,rec);
      if(pauseRefusal)return send(403,pauseRefusal);
      const bind=checkIpBinding(store,rec,ip);
      if(bind.event||bind.audit)persist();
      if(!bind.ok)return send(403,{error:bind.error,message:bind.message});
      const ipInfo={ip,event:bind.event||null};
      if(tooLarge)return send(413,{error:"guest-request-too-large"});
      // F1: image + song lanes open, fixed executable only per lane.
      if(req.method==="GET"&&downPath==="/v1/health"){
        const r=await downstream(route,"GET","/v1/health",null,guest);
        const up=!!(r&&r.status<300);
        let adapter=null;
        if(up){try{const h=JSON.parse(r.body.toString("utf8"));
          if(h.adapter)adapter={adapterId:h.adapter.adapterId||null,
            mock:h.adapter.mock===true};}catch(e){}}
        // Shape Gallery's health handler reads, without courier internals.
        const exec=route.lane==="song"?FIXED_SONG_EXECUTABLE:FIXED_IMAGE_EXECUTABLE;
        return send(up?200:502,{ok:up,lane:route.tag+" "+route.lane,
          executable:exec.name,adapter,
          registryEntry:{id:exec.registryEntryId,displayName:exec.name},
          workflow:route.lane==="song"
            ?{id:"ace-step1.5-xl-turbo-workflow-v1",version:1}
            :{id:"gallery-krea-v1",version:1}});
      }
      if(req.method==="POST"&&downPath==="/v1/jobs"){
        // FIFO: submissions serialize in arrival order.
        submitChain=submitChain.then(()=>handleGuestSubmit(req,res,route,guest,body,send,ipInfo))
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
  // Tunnel mode: set ANANSI_TRANSPORT_TRUST_FORWARDED_IP=1 ONLY when
  // Transport is reachable solely through the tunnel (e.g. Cloudflare),
  // so forwarded client IPs can be trusted for IP binding. On direct
  // LAN exposure leave it unset — forwarded headers are forgeable there.
  const trustForwardedIp=process.env.ANANSI_TRANSPORT_TRUST_FORWARDED_IP==="1";
  createServer(store,process.env.ANANSI_TRANSPORT_TOKEN,storePath,{
    trustForwardedIp,
    ownerTokens:{image:process.env.ANANSI_TRANSPORT_IMAGE_TOKEN,
                 song:process.env.ANANSI_TRANSPORT_SONG_TOKEN}
  }).listen(port,process.env.ANANSI_TRANSPORT_HOST||"127.0.0.1",
    ()=>console.log("Anansi Transport courier port "+port+" image->8765 song->8766"+
      (trustForwardedIp?" (tunnel mode: forwarded IPs trusted)":"")));
}
module.exports={createGuest,regenerate,revoke,authenticate,publicRecord,hashSecret,
  fingerprint,createServer,ROUTES,FIXED_IMAGE_EXECUTABLE,FIXED_SONG_EXECUTABLE,songDurationSeconds,GUEST_CAPS,guestJobRefusal,
  syncGuestDefinitions,syncPullPayload,normalizeIpPolicy,normalizeIp,sourceIp,
  checkIpBinding,normalizeBounds,checkBounds,quietHoursState,SIZE_PRESETS,DURATION_PRESETS,
  normalizePauseMessage,normalizeManualPause,normalizeKillSwitch,guestPauseRefusal};
