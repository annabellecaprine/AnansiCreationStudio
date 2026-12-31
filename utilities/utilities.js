(() => {
  const mount=document.getElementById('dashboard-utilities'); if(!mount)return;
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const req=r=>new Promise((res,rej)=>{r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error);});
  let report=null,notice='',raw=null;
  async function load(){const dbs=await indexedDB.databases();
    if(!dbs.some(d=>d.name==='anansi-forge')){mount.innerHTML='<h2>🛠 Utilities</h2><p class="muted">Forge database not found on this origin. Nothing was written.</p>';return;}
    const db=await req(indexedDB.open('anansi-forge'));
    try{const get=s=>db.objectStoreNames.contains(s)?req(db.transaction(s,'readonly').objectStore(s).getAll()):Promise.resolve([]);
      const [records,components,projects,receipts,identities]=await Promise.all([get('tracker_records'),get('vault_components'),get('projects'),get('project_receipts'),get('identities')]);
      raw={records,components,projects,receipts,identities};report=audit(raw);
    }finally{db.close();} render();}
  function audit({records,components,projects,receipts,identities}){
    const releases=records.filter(r=>r.assetType==='release');
    const stories=records.filter(r=>r.assetType==='story');
    const stubs=records.filter(r=>r.assetType==='stub');
    const compIds=new Set(components.map(c=>c.id));
    const missingUrls=releases.filter(r=>r.status!=='Archived'&&['Private','Pre-Release','Public','Unlisted'].includes(r.visibility)&&!r.janitorUrl);
    const orphanStoryAssets=stories.flatMap(s=>(s.linkedVaultIds||[]).filter(id=>!compIds.has(id)).map(id=>({story:s.name,storyId:s.id,id})));
    const orphanProjectParts=projects.flatMap(p=>{const ids=new Set([...(p.componentIds||[]),
      ...(Array.isArray(p.parts)?p.parts.map(x=>typeof x==='string'?x:x.componentId||x.id):[]),
      ...Object.keys(p.mappings||{}),...Object.keys(p.contentOverrides||{}),...Object.keys(p.tweaks||{})]);
      return [...ids].filter(id=>id&&!compIds.has(id)).map(id=>({project:p.name,projectId:p.id,id}));});
    const names={};identities.forEach(i=>{const k=String(i.name||'').trim().toLowerCase();if(k)(names[k]=names[k]||[]).push(i);});
    const duplicateIdentities=Object.entries(names).filter(([,v])=>v.length>1).map(([name,v])=>({name,count:v.length}));
    const failedPulls=records.filter(r=>r.assetType==='metric-snapshot'&&r.status==='failed');
    const snapshots=records.filter(r=>r.assetType==='metric-snapshot'&&r.status==='accepted');
    const notes=records.filter(r=>r.assetType==='timeline-note');
    const legacyOrgs=components.filter(c=>c.category==='organization');
    const embeddedCovers=components.filter(c=>Object.values(c).some(v=>typeof v==='string'&&v.startsWith('data:image')));
    const coverBytes=embeddedCovers.reduce((sum,c)=>sum+Object.values(c).filter(v=>typeof v==='string'&&v.startsWith('data:image')).reduce((a,v)=>a+v.length,0),0);
    const byCategory={};components.forEach(c=>byCategory[c.category]=(byCategory[c.category]||0)+1);
    return{generatedAt:new Date().toISOString(),
      counts:{releases:releases.length,stories:stories.length,stubs:stubs.length,openStubs:stubs.filter(s=>!s.promotedToVaultId).length,
        components:components.length,projects:projects.length,receipts:receipts.length,identities:identities.length,
        snapshots:snapshots.length,timelineNotes:notes.length,legacyOrgs:legacyOrgs.length,embeddedCovers:embeddedCovers.length,coverBytes,byCategory},
      health:{missingUrls:missingUrls.map(r=>({name:r.name,visibility:r.visibility})),
        orphanStoryAssets,orphanProjectParts,duplicateIdentities,
        failedPulls:failedPulls.map(r=>({releaseId:r.releaseId,release:(releases.find(x=>x.id===r.releaseId)||{}).name||r.releaseId,publishUrl:r.publishUrl||'',capturedAt:r.capturedAt,error:r.error}))}};
  }
  function list(title,items,renderItem){return `<div class="metrics-card"><h3>${title} (${items.length})</h3>${items.length?`<ul>${items.slice(0,50).map(i=>`<li>${renderItem(i)}</li>`).join('')}</ul>${items.length>50?`<p class="muted">…and ${items.length-50} more in exported report.</p>`:''}`:'<p>✓ None found.</p>'}</div>`;}
  function render(){const c=report.counts,h=report.health;
    mount.innerHTML=`<h2>🛠 Utilities</h2><p class="muted">Metrics observes. Utilities repairs — preview-first, durable report, nothing silent. Read-only audit until stability cycle completes.</p>
    ${notice?`<p class="metrics-note">${esc(notice)}</p>`:''}
    <div class="metrics-actions"><button data-act="refresh">Re-run audit</button><button data-act="export">Export audit report (.json)</button></div>
    <div class="metrics-grid">
      <div class="metrics-card"><div class="muted">Releases / Stories</div><div class="metrics-big">${c.releases} / ${c.stories}</div><p>Open stubs ${c.openStubs}</p></div>
      <div class="metrics-card"><div class="muted">Vault components</div><div class="metrics-big">${c.components}</div><p>${Object.entries(c.byCategory).map(([k,v])=>esc(k)+' '+v).join(' · ')}</p></div>
      <div class="metrics-card"><div class="muted">Projects / Receipts</div><div class="metrics-big">${c.projects} / ${c.receipts}</div><p>Identities ${c.identities}</p></div>
      <div class="metrics-card"><div class="muted">Canonical Metrics</div><div class="metrics-big">${c.snapshots}</div><p>Snapshots · Timeline notes ${c.timelineNotes} · Legacy orgs ${c.legacyOrgs}</p></div>
    </div>
    <div class="metrics-grid" style="margin-top:12px">
      ${list('⚠ Missing publish URLs',h.missingUrls,i=>`${esc(i.name)} (${esc(i.visibility)})`)}
      <div class="metrics-card"><h3>⚠ Orphan references (${h.orphanStoryAssets.length+h.orphanProjectParts.length})</h3>
      <p class="muted">Dangling UUIDs only. Uncheck any to keep. Removal touches references, never components.</p>
      ${h.orphanStoryAssets.map((i,n)=>`<label style="display:block"><input type="checkbox" checked data-orphan-story="${n}"> Story: ${esc(i.story)} → ${esc(i.id)}</label>`).join('')}
      ${h.orphanProjectParts.map((i,n)=>`<label style="display:block"><input type="checkbox" checked data-orphan-project="${n}"> Project: ${esc(i.project)} → ${esc(i.id)}</label>`).join('')}
      ${(h.orphanStoryAssets.length+h.orphanProjectParts.length)?'<button data-act="repair-orphans">Remove selected dangling references</button>':'<p>✓ None found.</p>'}</div>
      <div class="metrics-card"><h3>🪪 Identity registry</h3><p>${c.identities} identities · ${c.byCategory.character||0} characters</p>
      <p class="muted">Additive only: create missing identity records (slug+UUID), no auto-merge, duplicates untouched.</p>
      <button data-act="seed-identities">Create missing identities</button></div>
      ${list('⚠ Duplicate identity names',h.duplicateIdentities,i=>`${esc(i.name)} ×${i.count}`)}
      ${list('⚠ Failed Metrics pulls',h.failedPulls,i=>`${esc(i.release)} · ${esc(i.capturedAt)} · ${esc(i.error||'')}${i.publishUrl?' · '+esc(i.publishUrl):''}`)}
      <div class="metrics-card"><h3>🖼 Covers out of Forge (preview)</h3><p>${c.embeddedCovers} component(s) with embedded cover data · ≈${(c.coverBytes/1048576).toFixed(1)} MB</p><p class="muted">Preview only. Purge stays in Forge until this preview is verified against Forge Cover References, then moves here one-cycle.</p></div>
      <div class="metrics-card"><h3>Migration one-cycle (held)</h3><p>Covers out of Forge · legacy orgs · old metrics reference export.</p><p class="muted">Kept until stability cycle completes, then curated tightly or retired. No destructive action here yet.</p></div>
      <div class="metrics-card"><h3>Optional timers (off)</h3><p>Audit timer · Work timer</p><p class="muted">Off by default. Enable only on your word.</p></div>
    </div>`;
    mount.querySelector('[data-act="refresh"]').onclick=load;
    const repairBtn=mount.querySelector('[data-act="repair-orphans"]');
    if(repairBtn)repairBtn.onclick=repairOrphans;
    mount.querySelector('[data-act="seed-identities"]').onclick=seedIdentities;
    mount.querySelector('[data-act="export"]').onclick=()=>{const blob=new Blob([JSON.stringify(report,null,2)],{type:'application/json'});
      const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='anansi-utilities-audit.json';a.click();URL.revokeObjectURL(a.href);
      notice='Audit report exported.';render();};}
  async function openDb(){return req(indexedDB.open('anansi-forge'));}
  async function repairOrphans(){
    const storySel=[...mount.querySelectorAll('[data-orphan-story]:checked')].map(c=>report.health.orphanStoryAssets[Number(c.dataset.orphanStory)]);
    const projSel=[...mount.querySelectorAll('[data-orphan-project]:checked')].map(c=>report.health.orphanProjectParts[Number(c.dataset.orphanProject)]);
    if(!storySel.length&&!projSel.length)return;
    if(!confirm(`Remove ${storySel.length+projSel.length} dangling reference(s)? Components untouched.`))return;
    const db=await openDb();let removed=0;
    try{const tx=db.transaction(['tracker_records','projects'],'readwrite');
      const done=new Promise((res,rej)=>{tx.oncomplete=res;tx.onerror=()=>rej(tx.error);});
      for(const item of storySel){const story=raw.records.find(r=>r.id===item.storyId);
        if(story){story.linkedVaultIds=(story.linkedVaultIds||[]).filter(id=>id!==item.id);tx.objectStore('tracker_records').put(story);removed++;}}
      for(const item of projSel){const project=raw.projects.find(p=>p.id===item.projectId);
        if(project){if(Array.isArray(project.parts))project.parts=project.parts.filter(x=>(typeof x==='string'?x:x.componentId||x.id)!==item.id);
          if(Array.isArray(project.componentIds))project.componentIds=project.componentIds.filter(id=>id!==item.id);
          for(const k of ['mappings','contentOverrides','tweaks'])if(project[k]&&typeof project[k]==='object')delete project[k][item.id];
          tx.objectStore('projects').put(project);removed++;}}
      await done;
    }finally{db.close();}
    notice=`Removed ${removed} dangling reference(s). Re-running audit.`;await load();}
  async function seedIdentities(){
    const chars=raw.components.filter(c=>c.category==='character');
    const linked=new Set(raw.identities.flatMap(i=>i.componentIds||[]));
    const missing=chars.filter(c=>!linked.has(c.id));
    if(!missing.length){notice='No missing identities.';render();return;}
    if(!confirm(`Create ${missing.length} missing identity record(s)? Additive, no auto-merge.`))return;
    const slugify=n=>String(n||'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
    const db=await openDb();
    try{const tx=db.transaction('identities','readwrite');
      const done=new Promise((res,rej)=>{tx.oncomplete=res;tx.onerror=()=>rej(tx.error);});
      for(const c of missing)tx.objectStore('identities').put({uuid:crypto.randomUUID(),slug:slugify(c.name),type:'character',name:c.name,representations:[],memberships:[],componentIds:[c.id],createdAt:new Date().toISOString()});
      await done;
    }finally{db.close();}
    notice=`Created ${missing.length} identity record(s). Duplicates untouched.`;await load();}
  load();
})();
