/* Anansi Guest Visibility (Slice D): pure derivation for the Guest
   Keys attention panel + receipts filter. No DOM, no storage — the
   Dashboard feeds it sync data (guests, receipts, watermarks) and
   renders what comes back. Order is frozen by construction: alert
   groups in spec order, guests in key-list order inside each group,
   never re-sorted by severity or recency under the operator.
   UMD so Dashboard and tests share it. */
(function(root,factory){
  if(typeof module!=="undefined"&&module.exports)module.exports=factory();
  else root.AnansiGuestVisibility=factory();
})(typeof self!=="undefined"?self:this,function(){
  "use strict";
  var DAY_MS=24*3600*1000;
  function normalizePauseMessage(v){
    if(v==null)return "";
    return String(v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,"")
      .slice(0,280);
  }
  function isExpired(g,nowMs){
    var t=Date.parse(g&&g.expiresAt);
    return Number.isFinite(t)&&t<=nowMs;
  }
  /* guests: Dashboard key records (username, revoked, paused=IP pause
     mirror, autoRevoked, allowance, usedJobs, expiresAt).
     receipts: pulled ledger. sinceMs: watermark of the sync before
     the last one — auto-revokes after it are "since last sync".
     Returns {quiet, items:[{kind,username,index,...}]}. */
  function deriveAttention(input){
    var o=input||{},guests=o.guests||[],receipts=o.receipts||[];
    var nowMs=o.nowMs||Date.now(),sinceMs=o.sinceMs||0;
    var items=[],i,g;
    // ⏸ IP-paused keys (operator re-enables inline).
    for(i=0;i<guests.length;i++){g=guests[i];
      if(g.paused&&!g.revoked)items.push({kind:"ip-paused",
        username:g.username,index:i,
        boundIp:g.paused.boundIp||null,seenIp:g.paused.seenIp||null,
        at:g.paused.at||null});}
    // ⛔ Auto-revokes since last sync (receipt or record, deduped).
    var revokedSeen={};
    for(i=0;i<guests.length;i++){g=guests[i];
      if(g.revoked&&g.autoRevoked&&Date.parse(g.autoRevoked.at)>sinceMs){
        revokedSeen[g.username]=true;
        items.push({kind:"auto-revoked",username:g.username,index:i,
          at:g.autoRevoked.at});}}
    receipts.forEach(function(r){
      if(r&&r.audit==="ip-auto-revoke"&&r.guest&&!revokedSeen[r.guest]&&
         Date.parse(r.submittedAt)>sinceMs){
        revokedSeen[r.guest]=true;
        items.push({kind:"auto-revoked",username:r.guest,index:-1,
          at:r.submittedAt});}});
    // 🚧 Bound refusals in the last 24h, count per guest, key order.
    var boundCounts={},boundOrder=[];
    receipts.forEach(function(r){
      if(r&&r.audit==="bound-refusal"&&r.guest&&
         nowMs-Date.parse(r.submittedAt)<DAY_MS){
        if(!(r.guest in boundCounts)){boundCounts[r.guest]=0;
          boundOrder.push(r.guest);}
        boundCounts[r.guest]++;}});
    var emitted={};
    for(i=0;i<guests.length;i++){g=guests[i];
      if(boundCounts[g.username]){
        emitted[g.username]=true;
        items.push({kind:"bound-refusals",username:g.username,index:i,
          count:boundCounts[g.username]});}}
    boundOrder.forEach(function(name){
      if(!emitted[name])items.push({kind:"bound-refusals",username:name,
        index:-1,count:boundCounts[name]});});
    // 🎟 Allowance low (<=20% left) / exhausted. Unlimited, revoked,
    // and expired keys never nag.
    for(i=0;i<guests.length;i++){g=guests[i];
      if(g.revoked||isExpired(g,nowMs))continue;
      if(g.allowance==null||!(Number(g.allowance)>0))continue;
      var remaining=Number(g.allowance)-(Number(g.usedJobs)||0);
      if(remaining<=0)items.push({kind:"allowance-exhausted",
        username:g.username,index:i,remaining:0,
        allowance:Number(g.allowance)});
      else if(remaining/Number(g.allowance)<=0.2)
        items.push({kind:"allowance-low",username:g.username,index:i,
          remaining:remaining,allowance:Number(g.allowance)});}
    return {quiet:items.length===0,items:items};
  }
  /* Receipts filter by guest; empty/null filter = everyone. Order
     preserved (ledger order); the UI reverses for display. */
  function filterReceipts(receipts,guest){
    var list=receipts||[];
    if(!guest)return list.slice();
    return list.filter(function(r){return r&&r.guest===guest;});
  }
  function receiptGuests(receipts,guests){
    var seen={},out=[];
    (guests||[]).forEach(function(g){
      if(g&&g.username&&!seen[g.username]){seen[g.username]=true;
        out.push(g.username);}});
    (receipts||[]).forEach(function(r){
      if(r&&r.guest&&!seen[r.guest]){seen[r.guest]=true;out.push(r.guest);}});
    return out;
  }
  return {deriveAttention:deriveAttention,filterReceipts:filterReceipts,
    receiptGuests:receiptGuests,normalizePauseMessage:normalizePauseMessage};
});
