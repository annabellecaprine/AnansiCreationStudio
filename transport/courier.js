"use strict";
/* Anansi Transport courier — one front door for image.generate (Gallery
   courier :8765) and song.generate (Booth courier :8766).
   Courier, not owner: transient routing + guest-key auth only.
   Guest keys: secret shown once, stored as SHA-256 hash, expiry/revoke
   enforced here, logs use username+fingerprint, never the secret.
   Spec: docs/GUEST-KEY-SPEC.md */
const http=require("http"),crypto=require("crypto"),fs=require("fs");
function hashSecret(s){return crypto.createHash("sha256").update(String(s)).digest("hex");}
function fingerprint(s){return hashSecret(s).slice(0,8);}
function createGuest(store,opts){
  const secret="anansi_"+crypto.randomBytes(24).toString("base64url");
  const rec={username:opts.username,label:opts.label||opts.username,
    scopes:opts.scopes||["image.generate"], // minimum by default
    expiresAt:opts.expiresAt||new Date(Date.now()+7*864e5).toISOString(), // default expiry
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
  return {record:publicRecord(r),secret}; // permissions/usage/history survive
}
function revoke(store,username){const r=(store.guests||[]).find(g=>g.username===username);
  if(r)r.revoked=true;return !!r;}
function authenticate(store,secret,scope){
  if(!secret)return{ok:false,error:"missing-key"};
  const h=hashSecret(secret);
  const r=(store.guests||[]).find(g=>crypto.timingSafeEqual(Buffer.from(g.secretHash),Buffer.from(h)));
  if(!r)return{ok:false,error:"unknown-key"};
  if(r.revoked)return{ok:false,error:"revoked",username:r.username};
  if(Date.parse(r.expiresAt)<=Date.now())return{ok:false,error:"expired",username:r.username};
  if(scope&&!r.scopes.includes(scope))return{ok:false,error:"scope-denied",username:r.username};
  if(r.usage.jobs>=(r.allowance.jobs??Infinity))return{ok:false,error:"allowance-exhausted",username:r.username};
  return{ok:true,guest:publicRecord(r)};
}
const ROUTES={"/image/":{port:8765,scope:"image.generate"},"/song/":{port:8766,scope:"song.generate"}};
function createServer(store,ownerToken,storePath){
  return http.createServer((req,res)=>{
    const send=(c,o)=>{res.writeHead(c,{"content-type":"application/json","access-control-allow-origin":"*"});res.end(JSON.stringify(o));};
    if(req.url==="/v1/health")return send(200,{ok:true,service:"anansi-transport",routes:Object.keys(ROUTES)});
    const prefix=Object.keys(ROUTES).find(p=>req.url.startsWith(p));
    if(!prefix)return send(404,{error:"unknown-route"});
    const auth=req.headers.authorization||"";
    const secret=auth.replace(/^Bearer\s+/,"");
    const isOwner=ownerToken&&secret===ownerToken;
    if(!isOwner){
      const a=authenticate(store,secret,ROUTES[prefix].scope);
      if(!a.ok)return send(401,{error:a.error});
      const rec=store.guests.find(g=>g.username===a.guest.username);rec.usage.jobs++; if(storePath){try{fs.writeFileSync(storePath,JSON.stringify(store,null,2));}catch(e){}}
      console.log("transport job guest="+a.guest.username+" fp="+a.guest.fingerprint+" route="+prefix);
    }
    const target="http://127.0.0.1:"+ROUTES[prefix].port+req.url.slice(prefix.length-1);
    const chunks=[];req.on("data",c=>chunks.push(c));req.on("end",()=>{
      const body=Buffer.concat(chunks);
      const up=http.request(target,{method:req.method,headers:{"content-type":req.headers["content-type"]||"application/json",authorization:auth}},u=>{
        const uc=[];u.on("data",c=>uc.push(c));u.on("end",()=>{
          res.writeHead(u.statusCode,{"content-type":u.headers["content-type"]||"application/json","access-control-allow-origin":"*"});
          res.end(Buffer.concat(uc));});});
      up.on("error",()=>send(502,{error:"engine-courier-offline",route:prefix}));
      up.end(body);});
  });
}
if(require.main===module){
  const storePath=process.env.ANANSI_TRANSPORT_STORE||"transport-guests.json";
  let store={guests:[]};try{store=JSON.parse(fs.readFileSync(storePath,"utf8"));}catch(e){}
  const port=Number(process.env.ANANSI_TRANSPORT_PORT||8767);
  createServer(store,process.env.ANANSI_TRANSPORT_TOKEN,storePath).listen(port,process.env.ANANSI_TRANSPORT_HOST||"127.0.0.1",
    ()=>console.log("Anansi Transport courier port "+port+" image->8765 song->8766"));
}
module.exports={createGuest,regenerate,revoke,authenticate,publicRecord,hashSecret,fingerprint,createServer,ROUTES};
