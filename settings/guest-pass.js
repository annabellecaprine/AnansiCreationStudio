/* Anansi Guest Pass (Slice A): encrypted delivery + agreement for a guest
   key. The pass file carries credentials and rendered terms under a
   passphrase shared out-of-band; it is not a new credential type and the
   secret inside is the same copy-once guest secret, hash-only at rest
   everywhere else. UMD so Dashboard, tests, and future tools share it. */
(function(root,factory){
  if(typeof module!=="undefined"&&module.exports)module.exports=factory();
  else root.AnansiGuestPass=factory();
})(typeof self!=="undefined"?self:this,function(){
  "use strict";
  var TERMS_VERSION="guest-terms-v1", ITERATIONS=310000;
  var WORDS=["lantern","harbor","willow","copper","meadow","falcon","amber","velvet",
    "cobalt","juniper","marble","saffron","timber","orchard","beacon","harvest",
    "quiver","sable","tundra","walnut","zephyr","cinder","dahlia","ember"];
  function generatePassphrase(rand){
    var pick=rand||function(n){var a=new Uint32Array(1);
      (typeof crypto!=="undefined"?crypto:require("crypto").webcrypto)
        .getRandomValues(a);return a[0]%n;};
    return [0,1,2].map(function(){return WORDS[pick(WORDS.length)];}).join("-");
  }
  function laneLabel(lane){return lane==="song"?"generate music":"generate images";}
  /* Boilerplate rendered from the key's actual permissions. Operator
     notes append under their own heading; they never replace clauses. */
  function renderTerms(opts){
    var o=opts||{};
    var until=o.expiresAt?new Date(o.expiresAt).toLocaleDateString(undefined,
      {year:"numeric",month:"long",day:"numeric"}):"revoked";
    var allowance=(o.allowance==null)?"unlimited jobs":("up to "+o.allowance+" jobs");
    var retained=o.promptRetention===false
      ?"The operator retains a receipt of each job: time, result status, and connection address."
      :"The operator retains a receipt of each job: time, prompt text, result status, and connection address.";
    var text="This guest pass lets "+(o.label||"the guest")+" "+laneLabel(o.lane)+
      " on the operator's computer until "+until+", "+allowance+". "+retained+
      " Use is for private, lawful purposes within your applicable jurisdiction only."+
      " Access may be paused or revoked at any time, including for violation of these rules."+
      " This pass grants no other rights and implies no broader agreement."+
      " Using this key means you agree to these terms.";
    if(o.operatorNotes&&String(o.operatorNotes).trim())
      text+="\n\nOperator's additional rules: "+String(o.operatorNotes).trim();
    return text;
  }
  function subtle(){return (typeof crypto!=="undefined"&&crypto.subtle)
    ?crypto.subtle:require("crypto").webcrypto.subtle;}
  function randBytes(n){var a=new Uint8Array(n);
    (typeof crypto!=="undefined"?crypto:require("crypto").webcrypto)
      .getRandomValues(a);return a;}
  function b64(bytes){var s="";bytes.forEach(function(b){s+=String.fromCharCode(b);});
    return (typeof btoa!=="undefined"?btoa(s):Buffer.from(s,"binary").toString("base64"));}
  function unb64(str){var s=(typeof atob!=="undefined"?atob(str)
      :Buffer.from(str,"base64").toString("binary"));
    var a=new Uint8Array(s.length);
    for(var i=0;i<s.length;i++)a[i]=s.charCodeAt(i);return a;}
  function sha256Hex(text){
    return subtle().digest("SHA-256",new TextEncoder().encode(text))
      .then(function(b){return Array.from(new Uint8Array(b))
        .map(function(x){return x.toString(16).padStart(2,"0");}).join("");});
  }
  function deriveKey(passphrase,salt,iterations){
    return subtle().importKey("raw",new TextEncoder().encode(passphrase),
        "PBKDF2",false,["deriveKey"])
      .then(function(base){return subtle().deriveKey(
        {name:"PBKDF2",salt:salt,iterations:iterations||ITERATIONS,hash:"SHA-256"},
        base,{name:"AES-GCM",length:256},false,["encrypt","decrypt"]);});
  }
  /* payload: {v,label,transportUrl,lane,guestSecret,expiresAt,allowance,
     terms:{version,hash,text},issuedAt} — hash computed here if absent. */
  function encryptPass(payload,passphrase){
    if(!passphrase)throw new Error("A passphrase is required for a guest pass.");
    var p=Object.assign({},payload,{v:1,issuedAt:payload.issuedAt||new Date().toISOString()});
    var prep=p.terms&&p.terms.hash?Promise.resolve(p)
      :sha256Hex(p.terms.text).then(function(h){
          p.terms=Object.assign({},p.terms,{version:TERMS_VERSION,hash:h});return p;});
    return prep.then(function(){
      var salt=randBytes(16),iv=randBytes(12);
      return deriveKey(passphrase,salt).then(function(key){
        return subtle().encrypt({name:"AES-GCM",iv:iv},key,
          new TextEncoder().encode(JSON.stringify(p)));
      }).then(function(ct){
        return {kind:"anansi-guest-pass",v:1,kdf:"PBKDF2-SHA256",
          iterations:ITERATIONS,salt:b64(salt),iv:b64(iv),
          ciphertext:b64(new Uint8Array(ct))};
      });
    });
  }
  function decryptPass(envelope,passphrase){
    var env=envelope;
    if(typeof env==="string"){try{env=JSON.parse(env);}catch(e){
      return Promise.reject(new Error("That file is not a guest pass."));}}
    if(!env||env.kind!=="anansi-guest-pass"||!env.salt||!env.iv||!env.ciphertext)
      return Promise.reject(new Error("That file is not a guest pass."));
    if(!passphrase)return Promise.reject(new Error("Enter the pass passphrase."));
    return deriveKey(passphrase,unb64(env.salt),env.iterations)
      .then(function(key){return subtle().decrypt(
        {name:"AES-GCM",iv:unb64(env.iv)},key,unb64(env.ciphertext));})
      .then(function(pt){
        var payload=JSON.parse(new TextDecoder().decode(pt));
        if(!payload||!payload.guestSecret||!payload.transportUrl||!payload.terms)
          throw new Error("Guest pass is missing its credentials or terms.");
        return payload;
      })
      .catch(function(e){
        if(e&&/missing/.test(e.message))throw e;
        throw new Error("Could not open that pass — wrong passphrase or damaged file. Nothing was changed.");
      });
  }
  return {TERMS_VERSION:TERMS_VERSION,ITERATIONS:ITERATIONS,
    generatePassphrase:generatePassphrase,renderTerms:renderTerms,
    sha256Hex:sha256Hex,encryptPass:encryptPass,decryptPass:decryptPass};
});
