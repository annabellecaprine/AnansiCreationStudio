"use strict";
/* Slice D visibility: attention derivation, receipts filter, pause
   message cap, Dashboard wiring. Run: node tests/guest-visibility.test.js */
const assert=require("assert"),fs=require("fs");
const gv=require("../settings/guest-visibility.js");
const now=Date.parse("2027-01-02T12:00:00Z"),hour=3600000;
const future=new Date(now+86400000).toISOString();

// Quiet state: healthy keys, unlimited, revoked/expired never nag.
let panel=gv.deriveAttention({nowMs:now,sinceMs:now-hour,receipts:[],guests:[
  {username:"bob",allowance:10,usedJobs:2,expiresAt:future},
  {username:"unlim",allowance:null,usedJobs:999,expiresAt:future},
  {username:"gone",allowance:10,usedJobs:10,revoked:true,expiresAt:future},
  {username:"old",allowance:10,usedJobs:10,expiresAt:new Date(now-hour).toISOString()}]});
assert.equal(panel.quiet,true,"quiet when nothing needs eyes");
assert.deepEqual(panel.items,[]);

// Each alert type, frozen group order, key order inside groups.
panel=gv.deriveAttention({nowMs:now,sinceMs:now-hour,guests:[
  {username:"low",allowance:10,usedJobs:8,expiresAt:future},
  {username:"ipp",allowance:10,usedJobs:1,expiresAt:future,
   paused:{boundIp:"10.0.0.1",seenIp:"10.0.0.2",at:new Date(now).toISOString()}},
  {username:"out",allowance:5,usedJobs:5,expiresAt:future},
  {username:"rev",allowance:10,usedJobs:1,revoked:true,expiresAt:future,
   autoRevoked:{at:new Date(now-60000).toISOString()}},
  {username:"edge",allowance:10,usedJobs:7,expiresAt:future}],
  receipts:[
    {audit:"bound-refusal",guest:"low",submittedAt:new Date(now-hour).toISOString()},
    {audit:"bound-refusal",guest:"low",submittedAt:new Date(now-2*hour).toISOString()},
    {audit:"bound-refusal",guest:"low",submittedAt:new Date(now-25*hour).toISOString()},
    {audit:"bound-refusal",guest:"ipp",submittedAt:new Date(now-hour).toISOString()},
    {audit:"ip-auto-revoke",guest:"rev",submittedAt:new Date(now-60000).toISOString()},
    {audit:"ip-auto-revoke",guest:"ancient",submittedAt:new Date(now-2*hour).toISOString()}]});
assert.equal(panel.quiet,false);
assert.deepEqual(panel.items.map(i=>i.kind+":"+i.username),[
  "ip-paused:ipp","auto-revoked:rev","bound-refusals:low",
  "bound-refusals:ipp","allowance-low:low","allowance-exhausted:out"],
  "spec group order, key order within, deduped auto-revoke");
assert.equal(panel.items[2].count,2,"bound refusals count last 24h only");
assert.equal(panel.items[4].remaining,2,"20% left is low");
assert.ok(!panel.items.some(i=>i.username==="edge"),"30% left is fine");
assert.ok(!panel.items.some(i=>i.username==="ancient"),
  "auto-revoke before watermark not shown");

// Receipts filter by guest; empty = everyone; order preserved.
const receipts=[{guest:"bob",jobId:"1"},{guest:"amy",jobId:"2"},
  {guest:null,audit:"kill-switch"},{guest:"bob",jobId:"3"}];
assert.deepEqual(gv.filterReceipts(receipts,"bob").map(r=>r.jobId),["1","3"]);
assert.equal(gv.filterReceipts(receipts,"").length,4);
assert.equal(gv.filterReceipts(receipts,"nobody").length,0);
assert.deepEqual(gv.receiptGuests(receipts,[{username:"amy"},{username:"zed"}]),
  ["amy","zed","bob"],"filter names: key order then receipt-only guests");

// Pause message: 280 cap, control chars stripped, verbatim otherwise.
assert.equal(gv.normalizePauseMessage("x".repeat(300)).length,280);
assert.equal(gv.normalizePauseMessage("GPU training — back at 7 AM"),
  "GPU training — back at 7 AM");
assert.equal(gv.normalizePauseMessage("a\u0007b"),"ab");
assert.equal(gv.normalizePauseMessage(null),"");

// Dashboard wiring: panel, kill switch, pause/resume/edit, filter.
const settings=fs.readFileSync("settings/settings.js","utf8");
for(const needle of ["gkAttention","deriveAttention","Nothing needs attention",
  "data-attn-reenable","gkKillSwitch","Pause all guests","Resume all guests",
  "data-gk-pause","data-gk-resume","data-gk-pause-msg","gkKillMsgSave",
  "gkReceiptFilter","filterReceipts","guest-visibility.js",
  "manualPause:g.manualPause||null","guestKillSwitch:killState",
  "updateGuestCard","markAttentionResolved"])
  assert.ok(settings.includes(needle),"settings wiring: "+needle);
console.log("guest visibility slice D tests ok");
