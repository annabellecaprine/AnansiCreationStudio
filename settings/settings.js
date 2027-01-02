(() => {
  const mount=document.getElementById('settings-root'); if(!mount)return;
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const load=(k,f)=>{try{return JSON.parse(localStorage.getItem(k)||JSON.stringify(f))}catch(e){return f}};
  const save=(k,v)=>localStorage.setItem(k,JSON.stringify(v));
  const TOOLS=['Forge','Workbench','Gallery','Composer','Writer'];
  const DAYS=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
  let notice='';
  // Slice D state: one mutable copy each, updated in place so acting
  // on a key never re-sorts or re-renders the list under the operator.
  let guestState=[],receiptState=[],
    killState={active:false,message:'',updatedAt:0};
  let receiptFilter=load('anansi-guest-receipt-filter','');
  const pauseMsg=v=>String(v??'')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,'').slice(0,280);
  const hash=async s=>{const b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s));
    return [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('');};
  const secretGen=()=>{const a=new Uint8Array(24);crypto.getRandomValues(a);
    return 'anansi_'+btoa(String.fromCharCode(...a)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');};

  /* Slice D: visibility + kill switch. Acting updates the card/item
     in place — the list never re-sorts or vanishes under the operator;
     only an explicit Sync now / re-render redraws the panel. */
  function guestCardHtml(g,i){
    const expired=new Date(g.expiresAt)<new Date();
    const status=g.revoked?'· <strong>Revoked</strong>'+(g.autoRevoked?' (auto — IP change)':'')
      :g.manualPause?'· <strong>⏸ Paused by operator</strong>'+(g.paused?' · <strong>⏸ IP change too</strong>':'')
      :g.paused?'· <strong>⏸ Paused — IP change</strong>'
      :expired?'· <strong>Expired</strong>':'· Active';
    return `<strong>${esc(g.username)}</strong> · ${esc((g.scopes||[]).join(', '))}
        · expires ${new Date(g.expiresAt).toLocaleDateString()} · used ${g.usedJobs||0}/${g.allowance??'∞'}
        ${status}
        ${g.manualPause&&g.manualPause.message?`<br><span class="muted">Guest sees: “${esc(g.manualPause.message)}”</span>`:''}
        <br><span class="muted">IP binding: ${esc(g.ipPolicy?.mode||'off')}${g.ipPolicy&&g.ipPolicy.mode!=='off'?' · quiet '+esc(g.ipPolicy.quietMinutes??60)+' min':''}${g.boundIp?' · bound '+esc(g.boundIp):''}${g.lastSeenAt?' · last seen '+esc(new Date(g.lastSeenAt).toLocaleString()):''}${g.paused?' · '+esc(g.paused.boundIp||'')+' → '+esc(g.paused.seenIp||''):''}</span>
        <br><span class="muted">Bounds: ${g.bounds?esc((g.bounds.ratePerHour>0?g.bounds.ratePerHour+'/hour':'unlimited rate')+' · '+(g.bounds.sizePreset||'standard')+' size · song ≤'+(g.bounds.durationPreset==='unlimited'?'∞':(g.bounds.durationPreset||'240')+'s')+' · queue '+(g.bounds.queueDepth??3)+(g.bounds.quietHours?.enabled?' · quiet '+g.bounds.quietHours.start+'–'+g.bounds.quietHours.end:'')):'unlimited (existing key)'}</span>
        <br>${(g.paused||g.manualPause)&&!g.revoked?`<button data-gk-reenable="${i}">▶ Re-enable (clear pauses, reset binding)</button> `:''}${!g.revoked&&!g.manualPause?`<button data-gk-pause="${i}">⏸ Pause</button> `:''}${!g.revoked&&g.manualPause?`<button data-gk-resume="${i}">▶ Resume</button> <button data-gk-pause-msg="${i}">✎ Edit pause message</button> `:''}<button data-gk-regen="${i}">Regenerate</button> <button data-gk-revoke="${i}">Revoke</button>`;
  }
  function updateGuestCard(i){
    const card=mount.querySelector('[data-gk-card="'+i+'"]');
    if(!card||!guestState[i])return;
    card.innerHTML=guestCardHtml(guestState[i],i);
    wireGuestCardButtons(card,i);
  }
  function markAttentionResolved(i){
    const btn=mount.querySelector('[data-attn-reenable="'+i+'"]');
    const item=btn&&btn.closest('[data-attn-item]');
    if(item&&guestState[i]){item.className='muted';
      item.textContent='✓ '+guestState[i].username+
        ' re-enabled — pauses cleared, next request binds fresh.';}
  }
  function reenableGuest(i){
    const g=guestState[i];if(!g)return;
    g.ipResetAt=Date.now();g.paused=null;g.manualPause=null;
    g.boundIp=null;g.lastSeenAt=null;
    save('anansi-guest-keys',guestState);updateGuestCard(i);
    markAttentionResolved(i);syncGuests(false);
  }
  function pauseGuest(i){
    const g=guestState[i];if(!g)return;
    const msg=prompt('Pause '+g.username+
      '? Optional message shown to the guest (280 characters, blank for none):','');
    if(msg===null)return;
    g.manualPause={message:pauseMsg(msg),updatedAt:Date.now()};
    save('anansi-guest-keys',guestState);updateGuestCard(i);syncGuests(false);
  }
  function resumeGuest(i){
    const g=guestState[i];if(!g)return;
    g.manualPause=null; // IP pause, if any, still stands until Re-enable
    save('anansi-guest-keys',guestState);updateGuestCard(i);syncGuests(false);
  }
  function editPauseMessage(i){
    const g=guestState[i];if(!g||!g.manualPause)return;
    const msg=prompt('Message shown to '+g.username+
      ' while paused (280 characters, blank for none):',g.manualPause.message||'');
    if(msg===null)return;
    g.manualPause={message:pauseMsg(msg),updatedAt:Date.now()};
    save('anansi-guest-keys',guestState);updateGuestCard(i);syncGuests(false);
  }
  function wireGuestCardButtons(scope,i){
    if(!scope)return;
    const on=(sel,fn)=>{const b=scope.querySelector(sel);if(b)b.onclick=fn;};
    on('[data-gk-reenable]',()=>reenableGuest(i));
    on('[data-gk-pause]',()=>pauseGuest(i));
    on('[data-gk-resume]',()=>resumeGuest(i));
    on('[data-gk-pause-msg]',()=>editPauseMessage(i));
    on('[data-gk-regen]',async()=>{
      if(prompt('Type REGENERATE')!=='REGENERATE')return;
      const g=guestState[i];const secret=secretGen();
      g.secretHash=await hash(secret);g.fingerprint=g.secretHash.slice(0,8);
      g.revoked=false;g.paused=null;g.manualPause=null;g.boundIp=null;
      save('anansi-guest-keys',guestState);render();
      const el=document.getElementById('gkSecret');
      if(el)el.innerHTML='Copy once for <strong>'+esc(g.username)+'</strong>: <code>'+secret+'</code> — never shown again.';
      syncGuests(false);});
    on('[data-gk-revoke]',()=>{
      if(prompt('Type REVOKE')!=='REVOKE')return;
      guestState[i].revoked=true;save('anansi-guest-keys',guestState);
      render();syncGuests(false);});
  }
  function drawKillSwitch(){
    const el=document.getElementById('gkKillSwitch');if(!el)return;
    const active=killState.active===true;
    el.innerHTML=`<div class="card" ${active?'style="border-color:#e86a6a"':''}>
      <strong>${active?'⏸ All guests paused':'⏸ Pause all guests'}</strong>
      <span class="muted">${active?'Every guest request is refused plainly; your own generation is unaffected.'
        :'Kill switch for training nights or incidents; your own generation is unaffected.'}</span>
      ${active&&killState.message?`<br><span>Guest sees: “${esc(killState.message)}”</span>`:''}
      <br><label>Message <input id="gkKillMsg" maxlength="280" autocomplete="off"
        placeholder="e.g. GPU is training tonight — back at 7 AM" style="width:320px"
        value="${esc(killState.message||'')}"></label>
      <button id="gkKillToggle">${active?'▶ Resume all guests':'⏸ Pause all guests'}</button>
      ${active?'<button id="gkKillMsgSave">✎ Update message</button>':''}</div>`;
    document.getElementById('gkKillToggle').onclick=()=>{
      const msg=pauseMsg(document.getElementById('gkKillMsg').value);
      killState={active:!active,message:active?killState.message:msg,
        updatedAt:Date.now()};
      save('anansi-guest-kill-switch',killState);drawKillSwitch();
      syncGuests(false);};
    const saveBtn=document.getElementById('gkKillMsgSave');
    if(saveBtn)saveBtn.onclick=()=>{
      killState={active:true,
        message:pauseMsg(document.getElementById('gkKillMsg').value),
        updatedAt:Date.now()};
      save('anansi-guest-kill-switch',killState);drawKillSwitch();
      syncGuests(false);};
  }
  function drawAttention(){
    const el=document.getElementById('gkAttention');if(!el)return;
    const GV=window.AnansiGuestVisibility;
    if(!GV){el.innerHTML='<p class="muted">Loading attention panel…</p>';return;}
    const syncCfg=load('anansi-transport-sync',{});
    const sinceMs=syncCfg.attentionSince?Date.parse(syncCfg.attentionSince)
      :(syncCfg.lastSync?Date.parse(syncCfg.lastSync):0);
    const panel=GV.deriveAttention({guests:guestState,receipts:receiptState,
      sinceMs:sinceMs||0,nowMs:Date.now()});
    if(panel.quiet){el.innerHTML='<p class="muted">✓ Nothing needs attention.</p>';return;}
    const line=item=>{
      if(item.kind==='ip-paused')return `⏸ <strong>${esc(item.username)}</strong> paused — IP change ${esc(item.boundIp||'')} → ${esc(item.seenIp||'')} <button data-attn-reenable="${item.index}">▶ Re-enable</button>`;
      if(item.kind==='auto-revoked')return `⛔ <strong>${esc(item.username)}</strong> auto-revoked — IP change${item.at?' · '+esc(new Date(item.at).toLocaleString()):''}`;
      if(item.kind==='bound-refusals')return `🚧 <strong>${esc(item.username)}</strong> ${item.count} bound refusal${item.count===1?'':'s'} in the last 24h`;
      if(item.kind==='allowance-exhausted')return `🎟 <strong>${esc(item.username)}</strong> allowance exhausted (${item.allowance}/${item.allowance} used)`;
      return `🎟 <strong>${esc(item.username)}</strong> allowance low — ${item.remaining} of ${item.allowance} left`;
    };
    el.innerHTML='<div class="card"><strong>👀 Needs attention</strong>'+
      panel.items.map(item=>`<div data-attn-item>${line(item)}</div>`).join('')+'</div>';
    el.querySelectorAll('[data-attn-reenable]').forEach(b=>
      b.onclick=()=>reenableGuest(Number(b.dataset.attnReenable)));
  }
  function receiptHtml(r){
    if(r.audit){
      const icon=r.audit==='ip-auto-revoke'?'⛔':r.audit==='bound-refusal'?'🚧'
        :r.audit==='manual-resume'?'▶':'⏸';
      const detail=r.audit==='bound-refusal'?('bound: '+esc(r.bound||''))
        :(r.boundIp||r.seenIp)?(esc(r.boundIp||'')+' → '+esc(r.seenIp||'')):'';
      return `<div class="card"><strong>${icon} ${esc(r.guest||'All guests')}</strong> · ${esc(r.outcome||r.audit)}
        ${r.message?`<br><span class="muted">Guest sees: “${esc(r.message)}”</span>`:''}
        <br><span class="muted">${detail?detail+' · ':''}${r.submittedAt?esc(new Date(r.submittedAt).toLocaleString()):''} · no allowance consumed</span></div>`;
    }
    return `<div class="card"><strong>${esc(r.guest)}</strong> · ${esc(r.lane||'')} · ${esc(r.executable||'')}
        <br>“${esc(String(r.prompt||'').slice(0,120))}”
        <br><span class="muted">${esc(r.outcome||'')} · ${r.submittedAt?esc(new Date(r.submittedAt).toLocaleString()):''}${r.durationMs!=null?' · '+Math.round(r.durationMs/1000)+'s':''} · allowance remaining ${esc(r.allowanceRemaining??'∞')} · ${r.termsHash?'terms '+esc(String(r.termsHash).slice(0,8))+' ('+esc(r.termsVersion||'')+')':'terms: none'}${r.sourceIp?' · from '+esc(r.sourceIp):''}${r.ipReboundFrom?' · rebound from '+esc(r.ipReboundFrom):''}</span></div>`;
  }
  function drawReceipts(){
    const list=document.getElementById('gkReceiptsList'),
      select=document.getElementById('gkReceiptFilter');
    if(!list)return;
    const GV=window.AnansiGuestVisibility;
    if(select&&GV&&document.activeElement!==select){
      const names=GV.receiptGuests(receiptState,guestState);
      if(receiptFilter&&!names.includes(receiptFilter))receiptFilter='';
      select.innerHTML='<option value="">All guests</option>'+names.map(n=>
        `<option value="${esc(n)}" ${n===receiptFilter?'selected':''}>${esc(n)}</option>`).join('');
    }
    const filtered=GV?GV.filterReceipts(receiptState,receiptFilter):receiptState;
    list.innerHTML=filtered.length?filtered.slice(-20).reverse().map(receiptHtml).join('')
      :'<p class="muted">'+(receiptFilter?'No receipts for '+esc(receiptFilter)+'.'
        :'No receipts yet — sync with Transport to pull the ledger.')+'</p>';
  }
  /* Sync split: Dashboard authoritative for definitions (incl. manual
     pause); Transport authoritative for binding/usage/receipts and
     the persisted kill switch. Newer updatedAt wins for kill/manual
     mirrors, so a stale Dashboard can never un-pause anyone. */
  async function syncGuests(rerender){
    const urlEl=document.getElementById('gkSyncUrl'),
      tokenEl=document.getElementById('gkSyncToken');
    const prevCfg=load('anansi-transport-sync',{});
    const cfg={url:(urlEl?.value||prevCfg.url||'').trim().replace(/\/$/,''),
      token:tokenEl?.value??prevCfg.token??''};
    const status=document.getElementById('gkSyncStatus');
    if(!cfg.url||!cfg.token){if(status)status.textContent='○ Auto-sync not configured — manual export still works.';return false;}
    save('anansi-transport-sync',{...prevCfg,...cfg});
    if(status)status.textContent='● Syncing with Transport…';
    try{
      const r=await fetch(cfg.url+'/v1/admin/guest-sync',{method:'POST',
        headers:{Authorization:'Bearer '+cfg.token,'Content-Type':'application/json'},
        body:JSON.stringify({guestKillSwitch:killState,
          guests:guestState.map(g=>({username:g.username,scopes:g.scopes,
          expiresAt:new Date(g.expiresAt).toISOString(),allowance:{jobs:g.allowance},
          ipPolicy:g.ipPolicy||undefined,bounds:g.bounds||undefined,
          ipResetAt:g.ipResetAt||undefined,manualPause:g.manualPause||null,
          secretHash:g.secretHash,fingerprint:g.fingerprint,revoked:!!g.revoked}))})});
      const data=await r.json().catch(()=>({}));
      if(!r.ok)throw new Error(data.message||data.error||('HTTP '+r.status));
      for(const tg of data.guests||[]){const g=guestState.find(x=>x.username===tg.username);
        if(!g)continue;
        g.usedJobs=tg.usage?.jobs??g.usedJobs;
        g.boundIp=tg.ipBinding?.ip||null;g.lastSeenAt=tg.ipBinding?.lastSeenAt||null;
        g.paused=tg.paused||null;g.autoRevoked=tg.autoRevoked||null;
        if(tg.manualPause&&(!g.manualPause||
           (tg.manualPause.updatedAt||0)>(g.manualPause.updatedAt||0)))
          g.manualPause=tg.manualPause;
        if(!tg.manualPause&&g.manualPause&&
           (tg.ipResetAppliedAt||0)>=(g.manualPause.updatedAt||0))
          g.manualPause=null; // cleared by a re-enable elsewhere
        if(tg.revoked&&tg.autoRevoked)g.revoked=true;}
      save('anansi-guest-keys',guestState);
      receiptState=data.receipts||[];
      save('anansi-guest-receipts',receiptState);
      if(data.guestKillSwitch&&
         (data.guestKillSwitch.updatedAt||0)>(killState.updatedAt||0)){
        killState=data.guestKillSwitch;
        save('anansi-guest-kill-switch',killState);
        if(!rerender&&document.activeElement?.id!=='gkKillMsg')drawKillSwitch();
      }
      save('anansi-transport-sync',{...prevCfg,...cfg,
        lastSync:data.syncedAt||new Date().toISOString(),
        // Explicit Sync now acknowledges the panel: auto-revokes since
        // the previous sync show until the next explicit refresh.
        attentionSince:rerender?(prevCfg.lastSync||new Date(0).toISOString())
          :prevCfg.attentionSince});
      if(rerender){notice='✓ Synced with Transport — usage + receipts current, revocations live.';render();}
      else{const st=document.getElementById('gkSyncStatus');if(st)st.textContent='✓ Synced '+new Date().toLocaleTimeString()+' — usage + receipts pulled.';}
      return true;
    }catch(e){const st=document.getElementById('gkSyncStatus');if(st)st.textContent='⚠ Sync failed: '+e.message+' — definitions saved locally, export still works.';return false;}
  }
  function render(){
    const pool=load('anansi-llm-pool',[]), guests=load('anansi-guest-keys',[]),
      syncCfg=load('anansi-transport-sync',{url:'http://127.0.0.1:8767',token:''}),
      receipts=load('anansi-guest-receipts',[]),
      root=localStorage.getItem('anansi-document-root')||'',
      sched=load('anansi-release-schedule',{days:[4],autoPublic:true});
    guestState=guests;receiptState=receipts;
    killState=load('anansi-guest-kill-switch',{active:false,message:'',updatedAt:0});
    mount.innerHTML=`<h2>⚙ Settings</h2>
    <p class="muted">You own the studio. You issue the keys. Even the studio doesn't keep a readable copy.</p>
    ${notice?`<p class="metrics-note">${esc(notice)}</p>`:''}
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:12px">
    <div class="card"><h3>📁 Document Root</h3>
      <p>Your files will all be stored here. Creates <strong>AnansiCreationStudio</strong> with a folder per tool.</p>
      <p id="docRootName">${root?esc(root)+'/AnansiCreationStudio':'Not set'}</p>
      <button id="docRootPick">Choose folder…</button></div>
    <div class="card"><h3>🗓 Release Schedule</h3>
      <p class="muted">Your release days. Scheduled date reaching makes a Release Public when auto-Public is on.</p>
      <p>${DAYS.map((d,i)=>`<label style="margin-right:8px"><input type="checkbox" data-day="${i}" ${sched.days.includes(i)?'checked':''}> ${d}</label>`).join('')}</p>
      <label><input type="checkbox" id="schedAuto" ${sched.autoPublic?'checked':''}> Auto-Public on scheduled date</label></div>
    <div class="card"><h3>🤖 LLM API (Text Chat)</h3>
      <p class="muted">Enter models once. Tick which tools may pick from each. Keys stay isolated here — tools borrow access, never hold secrets.</p>
      <div id="llmPool">${pool.length?pool.map((m,i)=>`<div class="card"><strong>${esc(m.source)}</strong> · ${esc(m.name)}${m.comment?' · '+esc(m.comment):''}
        <div>${TOOLS.map(t=>`<label style="margin-right:10px"><input type="checkbox" data-llm-tool="${i}:${t}" ${(m.tools||[]).includes(t)?'checked':''}> ${t}</label>`).join('')}</div>
        <button data-llm-edit="${i}">Edit</button> <button data-llm-del="${i}">Delete</button></div>`).join(''):'<p class="muted">No models registered. Pool starts empty — add your own.</p>'}</div>
      <button id="llmAdd">+ Add model</button></div>
    <div class="card"><h3>🎨 ComfyUI (Image &amp; Music Generation)</h3>
      <p>ComfyUI runs on your computer and does the actual generating. The Studio talks to it through small courier programs so guest keys can borrow your GPU without touching ComfyUI directly.</p>
      <ul><li>Gallery courier · port 8765</li><li>Booth courier · port 8766</li><li>Transport courier · port 8767</li></ul>
      <p><strong>WARNING:</strong> Only run commands you are personally comfortable with.</p>
      <button id="psUnlock">Click here to unlock the PowerShell command to be copied</button>
      <pre id="psCmd" hidden># Gallery courier (8765)
$env:ANANSI_COURIER_HOST="0.0.0.0"; node courier/server.js --serve-gallery --adapter comfy
# Booth courier (8766)
node booth/server.js
# Transport courier (8767) — guest front door; set the owner pairing
# tokens Transport swaps in server-side (guest secrets stop at Transport)
$env:ANANSI_TRANSPORT_TOKEN="&lt;your Transport owner token&gt;"
$env:ANANSI_TRANSPORT_IMAGE_TOKEN="&lt;Gallery courier pairing token&gt;"
$env:ANANSI_TRANSPORT_SONG_TOKEN="&lt;Booth courier pairing token&gt;"
node transport/courier.js</pre></div>
    <div class="card"><h3>🧪 Engine Profiles</h3><div id="epRoot"><p class="muted">Loading Engine Profiles…</p></div></div>
    <div class="card"><h3>🔑 Guest Keys</h3>
      <p class="muted">Let someone borrow your computer's generation power for a limited time. Copy-once secrets, hash-only storage. Composer/Both keys now generate songs on the fixed ACE lane too — existing keys work, no reissue needed. Library Sharing: Coming Soon.</p>
      <div id="gkKillSwitch"></div>
      <div id="gkAttention"></div>
      <p><label>Guest Label <input id="gkLabel" placeholder="Who is this for?" autocomplete="off"></label></p>
      <fieldset><legend>Engine Permissions</legend>
        <label><input type="radio" name="gkEngine" value="image.generate"> Gallery · Krea</label>
        <label><input type="radio" name="gkEngine" value="song.generate"> Composer · ACE</label>
        <label><input type="radio" name="gkEngine" value="both" checked> Both</label></fieldset>
      <fieldset><legend>Expires</legend>
        ${[[1,'1 hour'],[24,'24 hours'],[72,'3 days'],[168,'7 days']].map(([v,l])=>`<label><input type="radio" name="gkExp" value="${v}" ${v===24?'checked':''}> ${l}</label>`).join(' ')}</fieldset>
      <fieldset><legend>Work Limit</legend>
        <label><input type="radio" name="gkWork" value="jobs" checked> <input id="gkJobs" type="number" value="10" min="1" style="width:70px"> Jobs</label>
        <label><input type="radio" name="gkWork" value="unlimited"> Unlimited</label></fieldset>
      <fieldset><legend>IP binding</legend>
        <p class="muted">If this key appears from a different connection address too soon after use, that can mean the key was shared or leaked. Guests behind one home network share an address — change is the signal, not identity. VPN/mobile address churn can trip this; Pause plus one-click re-enable is the gentle default.</p>
        <label><input type="radio" name="gkIpPolicy" value="off"> Off — no binding</label>
        <label><input type="radio" name="gkIpPolicy" value="pause" checked> Pause — operator re-enables</label>
        <label><input type="radio" name="gkIpPolicy" value="revoke"> Revoke — key dies immediately</label>
        <p><label>Quiet window before a new address is accepted silently
        <input id="gkIpQuiet" type="number" value="60" min="0" style="width:70px"> minutes</label></p></fieldset>
      <fieldset><legend>Resource bounds</legend>
        <p class="muted">Ceilings so one guest key can't monopolize the GPU. Refusals never consume allowance. Existing keys stay unlimited until edited; your own generation is never bounded.</p>
        <p><label>Rate cap <input id="gkRate" type="number" value="20" min="0" style="width:70px"> jobs/hour (0 = unlimited)</label></p>
        <p><label>Max image size <select id="gkSize">
          <option value="portrait">Portrait ~1.1 MP</option>
          <option value="standard" selected>Standard ~1.2 MP</option>
          <option value="large">Large ~2 MP</option>
          <option value="unlimited">Unlimited</option></select></label></p>
        <p><label>Max song duration <select id="gkDuration">
          <option value="120">2 minutes</option>
          <option value="240" selected>4 minutes</option>
          <option value="360">6 minutes</option>
          <option value="unlimited">Unlimited</option></select></label>
        <label>Lyrics + style length <input id="gkSongChars" type="number" value="6000" min="0" style="width:80px"> characters</label></p>
        <p><label>Prompt length <input id="gkPromptChars" type="number" value="4000" min="0" style="width:80px"> characters</label>
        <label>Queue depth <input id="gkQueue" type="number" value="3" min="1" style="width:60px"> waiting jobs</label></p>
        <p><label><input type="checkbox" id="gkQuietOn"> Quiet hours</label>
        <input id="gkQuietStart" type="time" value="23:00"> – <input id="gkQuietEnd" type="time" value="07:00">
        <span class="muted">guest jobs refused overnight, resume time named</span></p></fieldset>
      <div class="card"><strong>Permission preview</strong><p id="gkPreview"></p></div>
      <fieldset><legend>🎟 Guest pass (optional)</legend>
        <p class="muted">An encrypted pass file carrying the credentials and the terms, opened with a passphrase you share separately. The guest imports it and Gallery configures itself — no copy-paste secrets.</p>
        <p><label>Transport URL <input id="gkPassUrl" value="${esc(load('anansi-guest-pass-url','http://127.0.0.1:8767/image'))}" autocomplete="off" style="width:260px"></label></p>
        <p id="gkPassUrlWarn" role="alert" hidden></p>
        <p><label>Operator notes (appended to terms) <input id="gkPassNotes" placeholder="e.g. Daytime only, please" autocomplete="off" style="width:260px"></label></p>
        <p><label>Pass passphrase <input id="gkPassPhrase" autocomplete="off" placeholder="generated on create if blank"></label>
        <span class="muted">Shown once in the result, never stored.</span></p></fieldset>
      <p><button id="gkCreate">🔑 Create guest key</button>
      <button id="gkCreatePass">🎟 Create key + download guest pass</button>
      <button id="gkExport">⬇ Export Transport guest store</button></p>
      <p id="gkSecret"></p>
      <div class="card"><strong>🔄 Transport auto-sync</strong>
      <p class="muted">Dashboard key definitions push to Transport; usage + receipts pull back. Revoke takes effect immediately. Hash only — secrets never sync. Master token stays in this browser.</p>
      <p><label>Transport URL <input id="gkSyncUrl" value="${esc(syncCfg.url||'http://127.0.0.1:8767')}" autocomplete="off"></label>
      <label>Master token <input id="gkSyncToken" type="password" value="${esc(syncCfg.token||'')}" autocomplete="off" placeholder="ANANSI_TRANSPORT_TOKEN"></label></p>
      <p><button id="gkSyncNow">🔄 Sync now</button> <span id="gkSyncStatus" class="muted">${syncCfg.lastSync?'Last synced '+esc(new Date(syncCfg.lastSync).toLocaleString()):'Not synced yet — set URL + master token, then Sync now. Changes auto-sync once configured.'}</span></p></div>
      <div>${guests.length?guests.map((g,i)=>`<div class="card" data-gk-card="${i}">${guestCardHtml(g,i)}</div>`).join(''):'<p class="muted">No guest keys yet.</p>'}</div></div>
    <div class="card"><h3>🧾 Guest Receipts</h3>
      <p><label>Filter by guest <select id="gkReceiptFilter"></select></label></p>
      <div id="gkReceiptsList"></div>
    </div>
    <div class="card"><h3>💾 Backup / Exports</h3>
      <p>Slim backup of Studio settings, per-tool exports live in each tool. API keys and guest secrets are never included.</p>
      <button id="bkNow">⬇ Export settings backup (.json)</button>
      <p><label>Restore preview <input type="file" id="bkRestore" accept=".json"></label></p>
      <p id="bkStatus" class="muted"></p></div>
    <div class="card" style="border-color:#e86a6a"><h3>⚠ Danger Zone</h3>
      <p>Reset any or all. Check boxes, read the warning, then type PURGE.</p>
      <div id="dzBoxes">${['Guest keys','LLM model pool','Document root setting','Release schedule'].map((x,i)=>
        `<label style="display:block"><input type="checkbox" data-dz="${i}"> ${x}</label>`).join('')}</div>
      <p id="dzWarn" class="muted">Nothing selected.</p>
      <button id="dzOkay" disabled>Okay</button>
      <div id="dzConfirm" hidden><p id="dzRepeat"></p>
      <input id="dzType" placeholder="Type PURGE" autocomplete="off"> <button id="dzPurge">Purge</button></div>
      <p id="dzStatus"></p></div>
    </div>`;
    wire(pool,guests,sched);
    mountEngineProfiles();
  }
  // Engine Profiles: registry cards + upload/map/save + courier test
  // generation (slice 2). A profile is confirmed on this machine only when
  // the courier returns a real test image; every failure path leaves it
  // assumed working with a plain note — never a fake pass.
  let epDraft=null; const epThumbs={};
  function mountEngineProfiles(){
    const rootEl=document.getElementById('epRoot'); if(!rootEl)return;
    const draw=()=>{
      const EP=window.AnansiEngineProfiles;
      if(!EP){rootEl.innerHTML='<p class="muted">Engine Profiles module unavailable.</p>';return;}
      const profiles=load(EP.REGISTRY_KEY,[]), machine=EP.machineId(localStorage), courier=EP.courierConfig(localStorage);
      const cards=profiles.map((p,i)=>`<div class="card"><strong>${EP.capabilityEmoji(p.capability)} ${esc(p.name)}</strong>
        <br>${esc(p.capability)} · v${esc(p.version)}<br>${EP.statusLabel(EP.profileStatus(p,machine))}${p.confirmedOn&&p.confirmedOn[machine]?' · '+esc(new Date(p.confirmedOn[machine]).toLocaleString()):''}
        <br><span class="muted">${(p.manifest||[]).map(m=>esc(m.file)+' → '+esc(m.path)).join('<br>')||'No file requirements derived'}</span>
        ${p.visualMapName?'<br><span class="muted">🗺 Visual map: '+esc(p.visualMapName)+'</span>':''}
        ${p.lastTest?'<br><span class="muted">'+(p.lastTest.state==='succeeded'?'✓':'⚠')+' Last test '+esc(new Date(p.lastTest.at).toLocaleString())+': '+esc(p.lastTest.note||p.lastTest.state)+'</span>':''}
        ${(epThumbs[p.id]||(p.lastTest&&p.lastTest.thumbnail))?'<br><img alt="Test generation result" style="max-width:160px;border-radius:8px" src="'+esc(epThumbs[p.id]||p.lastTest.thumbnail)+'">':''}
        <br><button data-ep-test="${i}">▶ Test generation</button> <button data-ep-del="${i}">Delete</button>
        <span class="muted" data-ep-test-note="${i}"></span></div>`).join('');
      rootEl.innerHTML=`<p class="muted">A recipe that actually drives generation: ComfyUI workflow + mapped slots + requirements. Handcuffs on Comfy, not on any one model. Test generation runs through the Gallery courier at ${esc(courier.courierUrl)} (URL + pairing token from Gallery bridge settings). Same shared registry as Gallery Art Department → 🧪 Engine Profiles — set up in either place, no back-and-forth. Canonical setup guide for your Comfy/GPU computer: <a href="https://github.com/annabellecaprine/AnansiGallery/blob/main/docs/ENGINE-PROFILES-SETUP.md" target="_blank" rel="noopener">ENGINE-PROFILES-SETUP.md</a>.</p>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:8px">${cards}
      <div class="card"><strong>+ Add profile</strong>
        <p><label>Name <input id="epName" placeholder="Frank Flux" autocomplete="off"></label></p>
        <p><label>Type <select id="epCap">${Object.keys(EP.CAPABILITY_EMOJI).map(c=>`<option value="${c}">${EP.capabilityEmoji(c)} ${c}</option>`).join('')}</select></label></p>
        <p><label>ComfyUI Workflow API JSON <input type="file" id="epGraph" accept=".json"></label></p>
        <p><label>Visual map image (optional) <input type="file" id="epVisual" accept="image/*"></label></p>
        <p id="epDraft" class="muted">Upload a workflow to map its slots.</p>
        <button id="epSave" disabled>Save profile</button></div></div>`;
      rootEl.querySelectorAll('[data-ep-test]').forEach(b=>b.onclick=async()=>{
        const i=Number(b.dataset.epTest), note=rootEl.querySelector('[data-ep-test-note="'+i+'"]');
        b.disabled=true; note.textContent=' ● Sending test graph to courier…';
        const outcome=await EP.runProfileTest(profiles[i],{config:courier,
          onState:s=>{note.textContent=' ● Test '+s+' — waiting on courier…';}});
        if(outcome.ok&&outcome.result.imageDataUrl)epThumbs[profiles[i].id]=outcome.result.imageDataUrl;
        else if(outcome.ok&&outcome.result.contentUrl){
          // Content route needs the pairing token, so fetch as blob for display.
          try{const r=await fetch(outcome.result.contentUrl,{headers:courier.token?{Authorization:'Bearer '+courier.token}:{}});
            if(r.ok)epThumbs[profiles[i].id]=URL.createObjectURL(await r.blob());}catch(e){/* note still records success */}
        }
        profiles[i]=EP.markTestResult(profiles[i],machine,outcome);
        save(EP.REGISTRY_KEY,profiles); draw();
        const fresh=rootEl.querySelector('[data-ep-test-note="'+i+'"]');
        if(fresh)fresh.textContent=outcome.ok?' ✓ Confirmed working on this machine.':' ⚠ '+(outcome.error?outcome.error.message:'Test failed.');
      });
      rootEl.querySelectorAll('[data-ep-del]').forEach(b=>b.onclick=()=>{
        if(!confirm('Delete profile '+profiles[b.dataset.epDel].name+'?'))return;
        profiles.splice(b.dataset.epDel,1);save(EP.REGISTRY_KEY,profiles);draw();});
      const graphInput=document.getElementById('epGraph');
      graphInput.onchange=async()=>{
        const f=graphInput.files[0]; if(!f)return;
        try{
          const {graph,nodes}=EP.parseWorkflow(await f.text());
          const slots=EP.detectSlots(nodes), manifest=EP.deriveManifest(nodes);
          epDraft={graph,slots,manifest};
          document.getElementById('epDraft').innerHTML='<strong>Map slots</strong> (auto-detected, unmapped values frozen):<br>'+
            (slots.map(s=>esc(s.label)+' → '+esc(s.classType)+' #'+esc(s.nodeId)+' ✓ auto').join('<br>')||'No slots detected')+
            '<br><strong>Requirements:</strong><br>'+(manifest.map(m=>esc(m.file)+' → '+esc(m.path)).join('<br>')||'None derived');
          document.getElementById('epSave').disabled=false;
        }catch(e){epDraft=null;document.getElementById('epSave').disabled=true;
          document.getElementById('epDraft').textContent='⚠ '+e.message;}
      };
      document.getElementById('epSave').onclick=()=>{
        if(!epDraft)return;
        const visual=document.getElementById('epVisual').files[0];
        profiles.push(EP.makeProfile({name:document.getElementById('epName').value.trim()||'Untitled profile',
          capability:document.getElementById('epCap').value,graph:epDraft.graph,slots:epDraft.slots,
          manifest:epDraft.manifest,visualMapName:visual?visual.name:null}));
        save(EP.REGISTRY_KEY,profiles);epDraft=null;
        notice='Engine Profile saved — assumed working until a test generation confirms it on this machine.';render();
      };
    };
    if(window.AnansiEngineProfiles){draw();return;}
    const base=location.pathname.includes('/dashboard/')?'../settings/':'settings/';
    const s=document.createElement('script');s.src=base+'engine-profiles.js';
    s.onload=draw;s.onerror=draw;document.body.appendChild(s);
  }
  function wire(pool,guests,sched){
    const $=id=>document.getElementById(id);
    $('docRootPick').onclick=async()=>{try{const h=await showDirectoryPicker();
      const root=await h.getDirectoryHandle('AnansiCreationStudio',{create:true});
      for(const t of ['AnansiForge','AnansiGallery','AnansiComposer','AnansiWriter','AnansiWorkbench'])
        await root.getDirectoryHandle(t,{create:true});
      localStorage.setItem('anansi-document-root',h.name);
      await new Promise((res,rej)=>{const r=indexedDB.open('anansi-studio',1);r.onupgradeneeded=()=>r.result.createObjectStore('handles');r.onsuccess=()=>{const tx=r.result.transaction('handles','readwrite');tx.objectStore('handles').put(root,'documentRoot');tx.oncomplete=res;tx.onerror=()=>rej(tx.error);};r.onerror=()=>rej(r.error);});
      notice=`Document Root set: ${h.name}/AnansiCreationStudio with per-tool folders.`;render();
    }catch(e){if(e.name!=='AbortError'){notice='Folder pick failed: '+e.message;render();}}};
    mount.querySelectorAll('[data-day]').forEach(c=>c.onchange=()=>{
      sched.days=[...mount.querySelectorAll('[data-day]:checked')].map(x=>Number(x.dataset.day));
      save('anansi-release-schedule',sched);});
    $('schedAuto').onchange=e=>{sched.autoPublic=e.target.checked;save('anansi-release-schedule',sched);};
    mount.querySelectorAll('[data-llm-tool]').forEach(cb=>cb.onchange=()=>{
      const [i,t]=cb.dataset.llmTool.split(':');const set=new Set(pool[i].tools||[]);
      cb.checked?set.add(t):set.delete(t);pool[i].tools=[...set];save('anansi-llm-pool',pool);});
    mount.querySelectorAll('[data-llm-del]').forEach(b=>b.onclick=()=>{
      if(!confirm('Delete model '+pool[b.dataset.llmDel].name+'?'))return;
      pool.splice(b.dataset.llmDel,1);save('anansi-llm-pool',pool);render();});
    mount.querySelectorAll('[data-llm-edit]').forEach(b=>b.onclick=()=>{
      const m=pool[b.dataset.llmEdit];
      const name=prompt('Model name',m.name);if(!name)return;
      m.name=name;m.source=prompt('Source: Chutes, Local, or Omni',m.source)||m.source;
      m.endpoint=prompt('Endpoint',m.endpoint||'')||m.endpoint;
      m.comment=prompt('Comment',m.comment||'')||'';
      save('anansi-llm-pool',pool);render();});
    $('llmAdd').onclick=()=>{const name=prompt('Model name');if(!name)return;
      const source=prompt('Source: Chutes, Local, or Omni','Chutes')||'Chutes';
      const endpoint=prompt('Endpoint',source==='Local'?'http://localhost:11434':'')||'';
      const apiKey=prompt('API key (stored only in Dashboard)')||'';
      const comment=prompt('Comment (optional)')||'';
      pool.push({name,source,endpoint,apiKey,comment,tools:[...TOOLS]});
      save('anansi-llm-pool',pool);render();};
    $('psUnlock').onclick=()=>{$('psCmd').hidden=!$('psCmd').hidden;};
    const preview=()=>{const label=$('gkLabel').value||'(unnamed guest)';
      const eng=mount.querySelector('[name=gkEngine]:checked').value;
      const exp=mount.querySelector('[name=gkExp]:checked').value;
      const work=mount.querySelector('[name=gkWork]:checked').value;
      $('gkPreview').textContent=label+': '+
        (eng!=='song.generate'?'✓ Image generation ':'○ Image generation ')+
        (eng!=='image.generate'?'· ✓ Music generation':'· ○ Music generation')+
        ' · Library sharing coming soon · Expires in '+exp+' hours · '+
        (work==='unlimited'?'Unlimited jobs':'Up to '+$('gkJobs').value+' jobs')+
        ' · IP binding: '+mount.querySelector('[name=gkIpPolicy]:checked').value+
        ' · Bounds: '+($('gkRate').value>0?$('gkRate').value+'/hour':'unlimited rate')+
        ', '+$('gkSize').value+' size, queue '+$('gkQueue').value+
        ($('gkQuietOn').checked?', quiet '+$('gkQuietStart').value+'–'+$('gkQuietEnd').value:'');};
    mount.addEventListener('input',preview);preview();
    // Loopback Transport URL in a pass only reaches this computer;
    // warn inline as the operator types/prefills (guest-pass.js may
    // still be loading — its onload re-runs this via the window hook).
    const passUrlWarn=()=>{const el=$('gkPassUrlWarn'),field=$('gkPassUrl');
      if(!el||!field)return;
      const GP=window.AnansiGuestPass;
      const check=GP&&GP.transportUrlCheck?GP.transportUrlCheck(field.value):null;
      el.hidden=!check||!check.warning;
      el.textContent=check?check.warning:'';};
    window.__anansiPassUrlWarn=passUrlWarn;
    $('gkPassUrl').addEventListener('input',passUrlWarn);passUrlWarn();
    $('gkSyncNow').onclick=()=>syncGuests(true);
    $('gkSyncUrl').onchange=$('gkSyncToken').onchange=()=>save('anansi-transport-sync',
      {...load('anansi-transport-sync',{}),
       url:$('gkSyncUrl').value.trim(),token:$('gkSyncToken').value});
    drawKillSwitch();drawAttention();drawReceipts();
    guestState.forEach((g,i)=>
      wireGuestCardButtons(mount.querySelector('[data-gk-card="'+i+'"]'),i));
    $('gkReceiptFilter').onchange=e=>{receiptFilter=e.target.value;
      save('anansi-guest-receipt-filter',receiptFilter);drawReceipts();};
    const createGuest=async()=>{
      const name=$('gkLabel').value.trim();
      if(!name){alert('Guest Label required');return null;}
      const eng=mount.querySelector('[name=gkEngine]:checked').value;
      const scopes=eng==='both'?['image.generate','song.generate']:[eng];
      const hours=Number(mount.querySelector('[name=gkExp]:checked').value);
      const unlimited=mount.querySelector('[name=gkWork]:checked').value==='unlimited';
      const secret=secretGen();
      const rec={username:name,scopes,expiresAt:Date.now()+hours*3600000,
        allowance:unlimited?null:Number($('gkJobs').value)||10,usedJobs:0,
        ipPolicy:{mode:mount.querySelector('[name=gkIpPolicy]:checked').value,
          quietMinutes:Math.max(0,Number($('gkIpQuiet').value)||0)},
        bounds:{ratePerHour:Math.max(0,Number($('gkRate').value)||0),
          sizePreset:$('gkSize').value,
          promptChars:Math.max(0,Number($('gkPromptChars').value)||0),
          songChars:Math.max(0,Number($('gkSongChars').value)||0),
          durationPreset:$('gkDuration').value,
          queueDepth:Math.max(1,Number($('gkQueue').value)||3),
          quietHours:{enabled:$('gkQuietOn').checked,
            start:$('gkQuietStart').value||'23:00',end:$('gkQuietEnd').value||'07:00'}},
        manualPause:null,secretHash:await hash(secret),fingerprint:(await hash(secret)).slice(0,8),revoked:false};
      guests.push(rec);save('anansi-guest-keys',guests);
      return {rec,secret};};
    $('gkCreate').onclick=async()=>{const made=await createGuest();if(!made)return;
      notice='';render();
      $('gkSecret').innerHTML='Copy once for <strong>'+esc(made.rec.username)+'</strong>: <code>'+made.secret+'</code> — never shown again.';
      syncGuests(false);};
    $('gkCreatePass').onclick=async()=>{
      const GP=window.AnansiGuestPass;
      if(!GP)return alert('Guest pass module unavailable — reload Settings.');
      const url=$('gkPassUrl').value.trim(),notes=$('gkPassNotes').value;
      const urlCheck=GP.transportUrlCheck(url);
      if(!urlCheck.valid)return alert(urlCheck.warning);
      if(urlCheck.loopback&&!confirm(urlCheck.warning+
        '\n\nCreate the pass with this same-machine URL anyway?'))
        return; // cancelled: no key created, no pass downloaded
      let phrase=$('gkPassPhrase').value.trim()||GP.generatePassphrase();
      const made=await createGuest();if(!made)return;
      save('anansi-guest-pass-url',url);
      const lane=made.rec.scopes.includes('image.generate')?'image':'song';
      const termsText=GP.renderTerms({label:made.rec.username,lane,
        expiresAt:made.rec.expiresAt,allowance:made.rec.allowance,operatorNotes:notes,
        ipPolicy:made.rec.ipPolicy?.mode,bounds:made.rec.bounds});
      const envelope=await GP.encryptPass({label:made.rec.username,transportUrl:url,lane,
        guestSecret:made.secret,expiresAt:new Date(made.rec.expiresAt).toISOString(),
        allowance:made.rec.allowance,terms:{text:termsText}},phrase);
      const a=document.createElement('a');
      a.href=URL.createObjectURL(new Blob([JSON.stringify(envelope,null,2)],{type:'application/json'}));
      a.download=made.rec.username.replace(/[^a-z0-9_-]+/gi,'-')+'.anansipass';a.click();
      URL.revokeObjectURL(a.href);
      notice='';render();
      $('gkSecret').innerHTML='🎟 Guest pass downloaded for <strong>'+esc(made.rec.username)+'</strong>. '+
        'Passphrase (share separately, shown once, never stored): <code>'+esc(phrase)+'</code>';
      syncGuests(false);};
    $('gkExport').onclick=()=>{const data={guestKillSwitch:killState,
      guests:guests.map(g=>({username:g.username,scopes:g.scopes,
      expiresAt:new Date(g.expiresAt).toISOString(),allowance:{jobs:g.allowance},
      usage:{jobs:g.usedJobs||0},ipPolicy:g.ipPolicy||undefined,bounds:g.bounds||undefined,
      manualPause:g.manualPause||null,
      secretHash:g.secretHash,fingerprint:g.fingerprint,revoked:!!g.revoked}))};
      const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
      a.download='transport-guests.json';a.click();URL.revokeObjectURL(a.href);};
    mount.querySelectorAll('[data-gk-revoke]').forEach(b=>b.onclick=()=>{
      if(prompt('Type REVOKE')!=='REVOKE')return;
      guests[b.dataset.gkRevoke].revoked=true;save('anansi-guest-keys',guests);render();syncGuests(false);});
    mount.querySelectorAll('[data-gk-reenable]').forEach(b=>b.onclick=()=>{
      const g=guests[b.dataset.gkReenable];
      g.ipResetAt=Date.now();g.paused=null;g.boundIp=null;g.lastSeenAt=null;
      save('anansi-guest-keys',guests);render();syncGuests(false);});
    $('bkNow').onclick=()=>{const data={exportedAt:new Date().toISOString(),
      documentRoot:localStorage.getItem('anansi-document-root'),
      releaseSchedule:load('anansi-release-schedule',null),
      llmPool:pool.map(m=>({...m,apiKey:undefined}))};
      const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
      a.download='anansi-settings-backup.json';a.click();URL.revokeObjectURL(a.href);};
    $('bkRestore').onchange=async e=>{const f=e.target.files[0];if(!f)return;
      try{const data=JSON.parse(await f.text());
        $('bkStatus').textContent='Restore preview: exported '+(data.exportedAt||'unknown')+
          ' · documentRoot '+(data.documentRoot||'none')+' · models '+((data.llmPool||[]).length)+
          ' · release days '+JSON.stringify(data.releaseSchedule?.days||[])+
          '. Preview only — nothing restored. Confirm restore in chat before applying.';
      }catch(err){$('bkStatus').textContent='Could not read backup: '+err.message;}};
    const dzItems=['Guest keys','LLM model pool','Document root setting','Release schedule'];
    const sel=()=>[...mount.querySelectorAll('[data-dz]:checked')].map(c=>dzItems[c.dataset.dz]);
    $('dzBoxes').onchange=()=>{const s=sel();
      $('dzWarn').textContent=s.length?'⚠ You are about to delete: '+s.join(', ')+'. This cannot be undone.':'Nothing selected.';
      $('dzOkay').disabled=!s.length;};
    $('dzOkay').onclick=()=>{$('dzConfirm').hidden=false;
      $('dzRepeat').textContent='⚠ Final warning. You are deleting: '+sel().join(', ')+'. Type PURGE to confirm.';};
    $('dzPurge').onclick=()=>{if($('dzType').value!=='PURGE'){$('dzStatus').textContent='Type PURGE exactly.';return;}
      const s=sel();
      if(s.includes('Guest keys'))localStorage.removeItem('anansi-guest-keys');
      if(s.includes('LLM model pool'))localStorage.removeItem('anansi-llm-pool');
      if(s.includes('Document root setting'))localStorage.removeItem('anansi-document-root');
      if(s.includes('Release schedule'))localStorage.removeItem('anansi-release-schedule');
      notice='Purged: '+s.join(', ')+'.';render();};
  }
  render();
  if(!window.AnansiGuestVisibility){
    const base=location.pathname.includes('/dashboard/')?'../settings/':'settings/';
    const s=document.createElement('script');s.src=base+'guest-visibility.js';
    s.onload=()=>{drawAttention();drawReceipts();};
    document.body.appendChild(s);}
  if(!window.AnansiGuestPass){
    const base=location.pathname.includes('/dashboard/')?'../settings/':'settings/';
    const s=document.createElement('script');s.src=base+'guest-pass.js';
    s.onload=()=>{if(window.__anansiPassUrlWarn)window.__anansiPassUrlWarn();};
    document.body.appendChild(s);}
})();
