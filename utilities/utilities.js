(() => {
  const mount=document.getElementById('dashboard-utilities'); if(!mount)return;
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const req=r=>new Promise((res,rej)=>{r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error);});
  let report=null,notice='';
  async function load(){const dbs=await indexedDB.databases();
    if(!dbs.some(d=>d.name==='anansi-forge')){mount.innerHTML='<h2>🛠 Utilities</h2><p class="muted">Forge database not found on this origin. Nothing was written.</p>';return;}
    const db=await req(indexedDB.open('anansi-forge'));
    try{const get=s=>db.objectStoreNames.contains(s)?req(db.transaction(s,'readonly').objectStore(s).getAll()):Promise.resolve([]);
      const [records,components,projects,receipts,identities]=await Promise.all([get('tracker_records'),get('vault_components'),get('projects'),get('project_receipts'),get('identities')]);
      report=audit({records,components,projects,receipts,identities});
    }finally{db.close();} render();}
  function audit({records,components,projects,receipts,identities}){
    const releases=records.filter(r=>r.assetType==='release');
    const stories=records.filter(r=>r.assetType==='story');
    const stubs=records.filter(r=>r.assetType==='stub');
    const compIds=new Set(components.map(c=>c.id));
    const missingUrls=releases.filter(r=>r.status!=='Archived'&&['Private','Pre-Release','Public','Unlisted'].includes(r.visibility)&&!r.janitorUrl);
    const orphanStoryAssets=stories.flatMap(s=>(s.linkedVaultIds||[]).filter(id=>!compIds.has(id)).map(id=>({story:s.name,id})));
    const orphanProjectParts=projects.flatMap(p=>(p.parts||p.componentIds||[]).map(x=>typeof x==='string'?x:x.componentId||x.id).filter(id=>id&&!compIds.has(id)).map(id=>({project:p.name,id})));
    const names={};identities.forEach(i=>{const k=String(i.name||'').trim().toLowerCase();if(k)(names[k]=names[k]||[]).push(i);});
    const duplicateIdentities=Object.entries(names).filter(([,v])=>v.length>1).map(([name,v])=>({name,count:v.length}));
    const failedPulls=records.filter(r=>r.assetType==='metric-snapshot'&&r.status==='failed');
    const snapshots=records.filter(r=>r.assetType==='metric-snapshot'&&r.status==='accepted');
    const notes=records.filter(r=>r.assetType==='timeline-note');
    const legacyOrgs=components.filter(c=>c.category==='organization');
    const byCategory={};components.forEach(c=>byCategory[c.category]=(byCategory[c.category]||0)+1);
    return{generatedAt:new Date().toISOString(),
      counts:{releases:releases.length,stories:stories.length,stubs:stubs.length,openStubs:stubs.filter(s=>!s.promotedToVaultId).length,
        components:components.length,projects:projects.length,receipts:receipts.length,identities:identities.length,
        snapshots:snapshots.length,timelineNotes:notes.length,legacyOrgs:legacyOrgs.length,byCategory},
      health:{missingUrls:missingUrls.map(r=>({name:r.name,visibility:r.visibility})),
        orphanStoryAssets,orphanProjectParts,duplicateIdentities,
        failedPulls:failedPulls.map(r=>({releaseId:r.releaseId,capturedAt:r.capturedAt,error:r.error}))}};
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
      ${list('⚠ Orphan Story assets',h.orphanStoryAssets,i=>`${esc(i.story)} → ${esc(i.id)}`)}
      ${list('⚠ Orphan Project parts',h.orphanProjectParts,i=>`${esc(i.project)} → ${esc(i.id)}`)}
      ${list('⚠ Duplicate identity names',h.duplicateIdentities,i=>`${esc(i.name)} ×${i.count}`)}
      ${list('⚠ Failed Metrics pulls',h.failedPulls,i=>`${esc(i.capturedAt)} · ${esc(i.error||'')}`)}
      <div class="metrics-card"><h3>Migration one-cycle (held)</h3><p>Covers out of Forge · legacy orgs · old metrics reference export.</p><p class="muted">Kept until stability cycle completes, then curated tightly or retired. No destructive action here yet.</p></div>
      <div class="metrics-card"><h3>Optional timers (off)</h3><p>Audit timer · Work timer</p><p class="muted">Off by default. Enable only on your word.</p></div>
    </div>`;
    mount.querySelector('[data-act="refresh"]').onclick=load;
    mount.querySelector('[data-act="export"]').onclick=()=>{const blob=new Blob([JSON.stringify(report,null,2)],{type:'application/json'});
      const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='anansi-utilities-audit.json';a.click();URL.revokeObjectURL(a.href);
      notice='Audit report exported.';render();};}
  load();
})();
