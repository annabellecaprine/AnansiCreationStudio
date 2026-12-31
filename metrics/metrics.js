(() => {
  const mount=document.getElementById('dashboard-metrics'); if(!mount||!window.AnansiMetricsData)return;
  const M=window.AnansiMetricsData;
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const fmt=v=>v===null||v===undefined?'—':Number(v).toLocaleString();
  let state={records:[],projects:[],receipts:[],tab:'overview',pool:{},notice:'',openId:null,sort:'total',search:'',universe:'all',series:'all',chart:'totalChats'};
  const req=r=>new Promise((res,rej)=>{r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error);});
  async function db(){const dbs=await indexedDB.databases();if(!dbs.some(d=>d.name==='anansi-forge'))return null;return req(indexedDB.open('anansi-forge'));}
  async function load(){const d=await db();if(!d){mount.innerHTML='<h2>Metrics</h2><p class="muted">Forge database not found on this origin. Nothing was written.</p>';return;}
    try{const get=s=>d.objectStoreNames.contains(s)?req(d.transaction(s,'readonly').objectStore(s).getAll()):Promise.resolve([]);
      [state.records,state.projects,state.receipts]=await Promise.all([get('tracker_records'),get('projects'),get('project_receipts')]);
    }finally{d.close();} render();}
  async function put(record){const d=await db();try{await req(d.transaction('tracker_records','readwrite').objectStore('tracker_records').put(record));}finally{d.close();}}
  async function putMany(records){const d=await db();try{const tx=d.transaction('tracker_records','readwrite');const store=tx.objectStore('tracker_records');records.forEach(r=>store.put(r));await new Promise((res,rej)=>{tx.oncomplete=res;tx.onerror=()=>rej(tx.error);});}finally{d.close();}}
  const releases=()=>state.records.filter(r=>r.assetType==='release');
  function overview(){const stories=state.records.filter(r=>r.assetType==='story');const stubs=state.records.filter(r=>r.assetType==='stub'&&!r.promotedToVaultId);
    const rel=releases();const seeded=rel.filter(r=>M.latest(state.records,r.id)).length;
    const failed=state.records.filter(r=>r.assetType==='metric-snapshot'&&r.status==='failed').length;
    const card=(t,b,p)=>`<div class="metrics-card"><div class="muted">${t}</div><div class="metrics-big">${b}</div><p>${p}</p></div>`;
    return `<div class="metrics-grid">
      ${card('Production funnel',`${stories.filter(s=>s.status!=='Archived').length} → ${rel.filter(r=>r.visibility==='Public').length}`,'Active Stories → Public Releases. Testing '+rel.filter(r=>r.visibility==='Private').length+' · Ready '+rel.filter(r=>r.visibility==='Pre-Release').length)}
      ${card('Backlog',stubs.length+' open stubs','P1 incomplete '+stubs.filter(s=>s.priority==='P1').length)}
      ${card('Receipts',state.receipts.length,'Bot freezes '+state.receipts.filter(r=>r.kind==='bot-freeze').length+' · Lorebooks '+state.receipts.filter(r=>r.kind==='lorebook-export').length)}
      ${card('Data health',seeded+' / '+rel.filter(r=>r.status!=='Archived').length,'Releases with canonical snapshot · Failed pulls '+failed)}
    </div>`;}
  function growthChart(rows){const ids=new Set(rows.map(r=>r.release.id));
    const snaps=state.records.filter(r=>r.assetType==='metric-snapshot'&&r.status==='accepted'&&ids.has(r.releaseId)).sort((a,b)=>String(a.capturedAt).localeCompare(String(b.capturedAt)));
    if(snaps.length<2)return '<p class="muted">Growth chart appears as canonical snapshots accrue. No fabricated legacy curve.</p>';
    const byDay={};const latestBy={};
    snaps.forEach(sn=>{latestBy[sn.releaseId]=sn;const day=String(sn.capturedAt).slice(0,10);
      byDay[day]=Object.values(latestBy).reduce((sum,x)=>sum+(x[state.chart]||0),0);});
    const points=Object.entries(byDay).sort();const max=Math.max(1,...points.map(p=>p[1]));const min=Math.min(...points.map(p=>p[1]));
    const coords=points.map((p,i)=>`${points.length===1?360:i/(points.length-1)*700+10},${150-(p[1]-min)/Math.max(1,max-min)*130}`).join(' ');
    const label={totalChats:'Total Chats',uniqueChats:'Unique Chats',favorites:'Favorites'}[state.chart];
    return `<svg viewBox="0 0 720 175" role="img" aria-label="${label} growth" style="width:100%;height:auto">
      <line x1="10" y1="150" x2="710" y2="150" stroke="currentColor" opacity=".4"/>
      <polyline points="${coords}" fill="none" stroke="#f0c75e" stroke-width="3"/>
      ${points.map((p,i)=>`<circle cx="${points.length===1?360:i/(points.length-1)*700+10}" cy="${150-(p[1]-min)/Math.max(1,max-min)*130}" r="4" fill="#f0c75e"><title>${p[0]}: ${fmt(p[1])}</title></circle>`).join('')}
      <text x="10" y="18" fill="currentColor">${label}: ${fmt(points[0][1])} → ${fmt(points[points.length-1][1])}</text>
      <text x="10" y="170" fill="currentColor">${points[0][0]}</text><text x="620" y="170" fill="currentColor">${points[points.length-1][0]}</text></svg>
      <details><summary>Chart data table</summary><table class="metrics-table"><tr><th>Date</th><th>${label}</th></tr>
      ${points.map(p=>`<tr><td>${p[0]}</td><td>${fmt(p[1])}</td></tr>`).join('')}</table></details>`;}
  function bots(){let rows=M.pool(releases(),state.records,state.pool);
    const universes=[...new Set(releases().map(r=>r.universe).filter(Boolean))].sort();
    const series=[...new Set(releases().map(r=>r.series||'standard'))].sort();
    rows=rows.filter(r=>(state.universe==='all'||r.release.universe===state.universe)&&(state.series==='all'||(r.release.series||'standard')===state.series)&&(!state.search||r.release.name.toLowerCase().includes(state.search)));
    const key={total:r=>r.snapshot?.totalChats||0,unique:r=>r.snapshot?.uniqueChats||0,favorites:r=>r.snapshot?.favorites||0,mpc:r=>r.mpc||0,name:r=>r.release.name}[state.sort];
    rows.sort((a,b)=>state.sort==='name'?String(key(a)).localeCompare(String(key(b))):key(b)-key(a));
    const total=rows.reduce((s,r)=>s+(r.snapshot?.totalChats||0),0),unique=rows.reduce((s,r)=>s+(r.snapshot?.uniqueChats||0),0),favs=rows.reduce((s,r)=>s+(r.snapshot?.favorites||0),0);
    const med=M.median(rows.map(r=>r.mpc));const max=Math.max(1,...rows.map(r=>r.snapshot?.totalChats||0));
    const toggle=(k,label)=>`<label><input type="checkbox" data-pool="${k}" ${state.pool[k]?'checked':''}> ${label}</label>`;
    const buckets=[[0,5,'0–5'],[5,10,'5–10'],[10,20,'10–20'],[20,40,'20–40'],[40,Infinity,'40+']].map(([lo,hi,label])=>({label,count:rows.filter(r=>r.mpc!==null&&r.mpc>=lo&&r.mpc<hi).length}));
    const bucketMax=Math.max(1,...buckets.map(b=>b.count));
    const leaders=[...rows].filter(r=>r.snapshot).slice(0,5);
    return `<div class="metrics-actions">${toggle('private','Private')}${toggle('preRelease','Pre-Release')}${toggle('archived','Archived')}
      <input data-search placeholder="Search Bots" value="${esc(state.search)}">
      <select data-universe><option value="all">All universes</option>${universes.map(u=>`<option ${state.universe===u?'selected':''}>${esc(u)}</option>`).join('')}</select>
      <select data-series><option value="all">All series</option>${series.map(u=>`<option ${state.series===u?'selected':''}>${esc(u)}</option>`).join('')}</select>
      <select data-sort>${[['total','Sort: Total Chats'],['unique','Sort: Unique Chats'],['favorites','Sort: Favorites'],['mpc','Sort: MpC'],['name','Sort: Name']].map(([v,l])=>`<option value="${v}" ${state.sort===v?'selected':''}>${l}</option>`).join('')}</select>
      <button data-act="seed">Seed canonical from current counts</button><button data-act="bulk">Run Metrics (Studio proxy)</button><button data-act="refresh">Refresh</button></div>
      <div class="metrics-grid">
      <div class="metrics-card"><div class="muted">Total Chats</div><div class="metrics-big">${fmt(total)}</div></div>
      <div class="metrics-card"><div class="muted">Unique Chats</div><div class="metrics-big">${fmt(unique)}</div></div>
      <div class="metrics-card"><div class="muted">Favorites</div><div class="metrics-big">${fmt(favs)}</div></div>
      <div class="metrics-card"><div class="muted">Median MpC</div><div class="metrics-big">${med===null?'—':med.toFixed(2)}</div></div></div>
      <div class="metrics-grid" style="margin-top:12px">
      <div class="metrics-card"><h3>Growth — canonical only</h3>
        <div class="metrics-actions">${[['totalChats','Total'],['uniqueChats','Unique'],['favorites','Favorites']].map(([v,l])=>`<button data-chart="${v}" aria-pressed="${state.chart===v}">${l}</button>`).join('')}</div>
        ${growthChart(rows)}</div>
      <div class="metrics-card"><h3>MpC distribution</h3>
        ${buckets.map(b=>`<div>${b.label} MpC · ${b.count} Bot(s)<div class="metrics-bar"><i style="width:${Math.round(b.count/bucketMax*100)}%"></i></div></div>`).join('')}
        <h3>Leaderboard — current sort</h3><ol>${leaders.map(r=>`<li>${esc(r.release.name)} — Total ${fmt(r.snapshot.totalChats)} · Unique ${fmt(r.snapshot.uniqueChats)} · MpC ${r.mpc===null?'—':r.mpc.toFixed(2)}</li>`).join('')||'<li>No snapshots yet.</li>'}</ol></div></div>
      <div class="metrics-card" style="margin-top:12px"><h3>Bots — canonical snapshots only</h3>
      <table class="metrics-table"><tr><th>Bot</th><th>Series</th><th>Universe</th><th>Tokens</th><th>Total</th><th>Unique</th><th>Favorites</th><th>MpC</th><th>Δ30d</th><th></th></tr>
      ${rows.map(r=>`<tr><td><button data-open="${r.release.id}">${esc(r.release.name)}</button><div class="metrics-bar"><i style="width:${Math.round((r.snapshot?.totalChats||0)/max*100)}%"></i></div></td>
        <td>${esc(r.release.series||'standard')}</td><td>${esc(r.release.universe||'—')}</td>
        <td><input data-tokens="${r.release.id}" type="number" min="0" value="${r.release.tokenCount||''}" placeholder="—" style="width:90px" title="Token count"></td>
        <td>${fmt(r.snapshot?.totalChats)}</td><td>${fmt(r.snapshot?.uniqueChats)}</td><td>${fmt(r.snapshot?.favorites)}</td>
        <td>${r.mpc===null?'—':r.mpc.toFixed(2)}</td><td>${r.delta30?('+'+fmt(r.delta30.totalChats)):'—'}</td>
        <td><button data-fetch="${r.release.id}">Fetch</button></td></tr>
        ${state.openId===r.release.id?hub(r.release):''}`).join('')||'<tr><td colspan="10">No Bots match. Seed from current counts or clear filters.</td></tr>'}
      </table></div>`;}
  function hub(release){const snaps=M.snapshotsFor(state.records,release.id);const notes=state.records.filter(r=>r.assetType==='timeline-note'&&r.releaseId===release.id).sort((a,b)=>String(b.timestamp).localeCompare(String(a.timestamp)));
    return `<tr><td colspan="10"><h4>${esc(release.name)} — timeline</h4>
      ${snaps.map(s=>`<div>◆ ${esc(s.capturedAt)} · Total ${fmt(s.totalChats)} · Unique ${fmt(s.uniqueChats)} · Favorites ${fmt(s.favorites)} · ${esc(s.source)}/${esc(s.transport)}${s.warning?' · ⚠ '+esc(s.warning):''}</div>`).join('')||'<p class="muted">No snapshots.</p>'}
      ${notes.map(n=>`<div class="metrics-note">◆ ${esc(n.timestamp)} ${esc(n.text)} ${n.tags?.length?'['+esc(n.tags.join(', '))+']':''}</div>`).join('')}
      <div class="metrics-actions"><input data-note="${release.id}" placeholder="Add timeline note" style="min-width:260px">
      <input data-tags="${release.id}" placeholder="tags, comma separated"><button data-add-note="${release.id}">Add note</button>
      <label>Favorites <input data-favs="${release.id}" type="number" min="0" style="width:90px"></label><button data-save-favs="${release.id}">Save Favorites snapshot</button></div>
    </td></tr>`;}

  function summaryTab(tool,title){
    let sum=null;try{sum=JSON.parse(localStorage.getItem('anansi-metrics-summary-'+tool)||'null');}catch(e){}
    if(!sum)return `<div class="metrics-card"><h3>${title}</h3><p class="muted">No summary receipt yet. Open ${title} on this origin and save once — it publishes its boilerplate envelope, receipts only.</p></div>`;
    const ageH=Math.max(0,(Date.now()-new Date(sum.generatedAt))/3600000);
    const age=ageH<1?Math.round(ageH*60)+'m ago':ageH<48?ageH.toFixed(1)+'h ago':Math.round(ageH/24)+'d ago';
    const c=sum.counts||{};
    return `<p class="muted">Summary receipt · generated ${esc(sum.generatedAt)} (${age}) · ${esc(sum.sourceVersion||'')} · stale labelled, never zeroed</p>
    <div class="metrics-grid">${Object.entries(c).map(([k,v])=>`<div class="metrics-card"><div class="muted">${esc(k)}</div><div class="metrics-big">${fmt(v)}</div></div>`).join('')}</div>
    <div class="metrics-card" style="margin-top:12px"><h3>Gaps (${(sum.gaps||[]).length})</h3>
    ${(sum.gaps||[]).length?`<ul>${sum.gaps.slice(0,50).map(g=>`<li>⚠ ${esc(g.name||'')} — ${esc(g.kind||'')}</li>`).join('')}</ul>`:'<p>✓ None in receipt.</p>'}</div>
    <div class="metrics-card" style="margin-top:12px"><h3>Attachments / Health</h3>
    <p>${(sum.attachments||[]).map(a=>esc(a.kind)+' '+fmt(a.count)).join(' · ')}</p>
    <p class="muted">${Object.entries(sum.health||{}).map(([k,v])=>esc(k)+' '+esc(v)).join(' · ')}</p></div>`;
  }
  function galleryTab(){return summaryTab('gallery','Gallery');}
  function render(){const tabs=[['overview','Overview'],['bots','Bots'],['gallery','Gallery'],['composer','Composer'],['writer','Writer'],['workbench','Workbench']];
    mount.innerHTML=`<h2>📊 Metrics — federation standup</h2><p class="muted">Public counters: Total Chats · Unique Chats · Favorites. Everything else internal derived. Canonical history only.</p>
    ${state.notice?`<p class="metrics-note">${esc(state.notice)}</p>`:''}
    <div class="metrics-tabs">${tabs.map(([id,label])=>`<button data-tab="${id}" aria-selected="${state.tab===id}">${label}</button>`).join('')}</div>
    ${state.tab==='overview'?overview():state.tab==='bots'?bots():state.tab==='gallery'?galleryTab():state.tab==='composer'?summaryTab('composer','Composer'):state.tab==='writer'?summaryTab('writer','Writer'):state.tab==='workbench'?summaryTab('workbench','Workbench'):`<div class="metrics-card"><h3>${esc(tabs.find(t=>t[0]===state.tab)[1])}</h3><p class="muted">Internal metrics contract not published yet. This tab lights up when the tool publishes its summary/receipts.</p></div>`}`;
    mount.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{state.tab=b.dataset.tab;render();});
    mount.querySelectorAll('[data-sort]').forEach(c=>c.onchange=()=>{state.sort=c.value;render();});
    mount.querySelectorAll('[data-search]').forEach(c=>c.oninput=()=>{state.search=c.value.toLowerCase();render();const n=mount.querySelector('[data-search]');n.focus();n.setSelectionRange(n.value.length,n.value.length);});
    mount.querySelectorAll('[data-universe]').forEach(c=>c.onchange=()=>{state.universe=c.value;render();});
    mount.querySelectorAll('[data-series]').forEach(c=>c.onchange=()=>{state.series=c.value;render();});
    mount.querySelectorAll('[data-chart]').forEach(c=>c.onclick=()=>{state.chart=c.dataset.chart;render();});
    mount.querySelectorAll('[data-pool]').forEach(c=>c.onchange=()=>{state.pool[c.dataset.pool]=c.checked;render();});
    mount.querySelectorAll('[data-open]').forEach(b=>b.onclick=()=>{state.openId=state.openId===b.dataset.open?null:b.dataset.open;render();});
    mount.querySelectorAll('[data-tokens]').forEach(c=>c.onchange=()=>saveTokens(c.dataset.tokens,c.value));
    mount.querySelectorAll('[data-fetch]').forEach(b=>b.onclick=()=>fetchOne(b.dataset.fetch));
    mount.querySelectorAll('[data-add-note]').forEach(b=>b.onclick=()=>addNote(b.dataset.addNote));
    mount.querySelectorAll('[data-save-favs]').forEach(b=>b.onclick=()=>saveFavs(b.dataset.saveFavs));
    const act=mount.querySelector('[data-act="seed"]');if(act)act.onclick=seed;
    const bulk=mount.querySelector('[data-act="bulk"]');if(bulk)bulk.onclick=bulkFetch;
    const refresh=mount.querySelector('[data-act="refresh"]');if(refresh)refresh.onclick=load;}
  async function saveTokens(id,value){const release=releases().find(r=>r.id===id);if(!release)return;
    const updated={...release,tokenCount:value===''?null:Math.max(0,Number(value)||0)};
    await put(updated);state.notice=`Tokens updated for ${release.name}.`;await load();}
  async function seed(){const candidates=M.seedCandidates(state.records);const snaps=candidates.map(r=>M.makeSnapshot(r,{totalChats:r.metrics?.messages,uniqueChats:r.metrics?.uniqueChats,favorites:r.metrics?.favorites},{source:'cutover-seed',transport:'none',favoritesSource:'manual-legacy-current',favoritesCapturedAt:null}));
    if(snaps.length)await putMany(snaps);state.notice=`Seeded ${snaps.length} canonical snapshot(s) from current counts. Already-seeded Releases skipped.`;await load();}
  async function fetchOne(id,quiet){const release=releases().find(r=>r.id===id);const uuid=M.uuidFromUrl(release?.janitorUrl);
    if(!uuid){state.notice=`${release?.name||'Bot'}: no publish UUID.`;if(!quiet)render();return{ok:false};}
    try{const response=await fetch(`/api/janitor-metrics?uuid=${encodeURIComponent(uuid)}`,{headers:{accept:'application/json'}});
      const data=await response.json().catch(()=>null);
      if(!data)throw new Error(`HTTP ${response.status} non-JSON — Studio proxy not running on this origin.`);
      if(!response.ok||!data.ok)throw new Error(data.error||`HTTP ${response.status}`);
      const prev=M.latest(state.records,id);
      const ev=M.evaluate(state.records,release,{totalChats:data.totalChats,uniqueChats:data.uniqueChats,favorites:prev?.favorites||0},{source:'janitor-fetch',transport:data.transport||'studio-proxy',favoritesSource:prev?'carried-forward':'manual',favoritesCapturedAt:prev?.favoritesCapturedAt||null});
      if(ev.action==='duplicate'){state.notice=`${release.name}: duplicate counters, nothing recorded.`;}
      else{await put(ev.snapshot);state.records.push(ev.snapshot);state.notice=`${release.name}: Total ${fmt(data.totalChats)} · Unique ${fmt(data.uniqueChats)} recorded.${ev.snapshot.warning?' ⚠ '+ev.snapshot.warning:''}`;}
      if(!quiet)await load();return{ok:true};
    }catch(error){const fail=M.makeSnapshot(release,{totalChats:0,uniqueChats:0,favorites:0},{source:'janitor-fetch',transport:'studio-proxy',status:'failed',error:error.message});
      await put(fail);state.records.push(fail);state.notice=`${release.name}: ⚠ ${error.message}`;if(!quiet)await load();return{ok:false,error:error.message};}}
  async function bulkFetch(){const targets=releases().filter(r=>r.status!=='Archived'&&M.uuidFromUrl(r.janitorUrl));let ok=0;const failures=[];
    for(const r of targets){const res=await fetchOne(r.id,true);if(res.ok)ok++;else failures.push(`${r.name}: ${res.error||'failed'}`);}
    state.notice=`Run Metrics: ${ok}/${targets.length} fetched.${failures.length?' Failures: '+failures.join(' · '):''}`;await load();}
  async function addNote(id){const text=mount.querySelector(`[data-note="${id}"]`)?.value.trim();if(!text)return;
    const tags=(mount.querySelector(`[data-tags="${id}"]`)?.value||'').split(',').map(s=>s.trim()).filter(Boolean);
    await put({id:'note-'+Math.random().toString(36).slice(2)+Date.now().toString(36),assetType:'timeline-note',releaseId:id,timestamp:new Date().toISOString(),text,tags,author:'Bradley'});
    state.notice='Timeline note added.';await load();}
  async function saveFavs(id){const release=releases().find(r=>r.id===id);const prev=M.latest(state.records,id);const favs=Number(mount.querySelector(`[data-favs="${id}"]`)?.value)||0;
    const ev=M.evaluate(state.records,release,{totalChats:prev?.totalChats||0,uniqueChats:prev?.uniqueChats||0,favorites:favs},{source:'manual',transport:'none',favoritesSource:'manual',favoritesCapturedAt:new Date().toISOString()});
    if(ev.action==='duplicate')state.notice='Duplicate counters, nothing recorded.';else{await put(ev.snapshot);state.notice=`Favorites snapshot recorded for ${release.name}.`;}await load();}
  load();
})();
