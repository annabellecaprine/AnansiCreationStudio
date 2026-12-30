/**
 * Dashboard Launchpad — queue management slice.
 * Calendar + Ready queue side-by-side; workflow accordions below.
 * Forge remains build/check; Dashboard tracks queue and links.
 */
(() => {
  const mount = document.getElementById('dashboard-launchpad');
  const Data = window.AnansiLaunchpadData;
  if (!mount || !Data) return;

  const state = {
    releases: [],
    raw: { records: [], projects: [], receipts: [] },
    missingDatabase: false,
    loading: true,
    error: '',
    expandedId: null,
    weekOffset: 0,
    openSections: new Set(['progress', 'testing']),
    filters: { search:'', universe:'all', priority:'all', series:'all', source:'all', schedule:'all', warnings:'all', sort:'scheduled' },
    notice: '', frozen: null
  };

  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({
    '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
  }[c]));
  const fmtDate = value => {
    if (!value) return 'Not scheduled';
    const date = new Date(`${String(value).slice(0,10)}T12:00:00`);
    return Number.isNaN(date) ? String(value) : date.toLocaleDateString('en-US', { weekday:'short', month:'short', day:'numeric' });
  };
  const forgeBase = () => location.pathname.includes('/AnansiCreationStudio/') ? '/AnansiForge/' : '/forge/';

  function requestResult(request) {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async function openForgeDB() {
    if (!window.indexedDB?.databases) return null;
    const databases = await indexedDB.databases();
    if (!databases.some(db => db.name === 'anansi-forge')) return null;
    return new Promise((resolve, reject) => {
      const request = indexedDB.open('anansi-forge');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async function readStores() {
    const db = await openForgeDB();
    if (!db) return { missingDatabase:true, records:[], projects:[], receipts:[] };
    try {
      const names = ['tracker_records','projects','project_receipts'].filter(name => db.objectStoreNames.contains(name));
      const tx = db.transaction(names, 'readonly');
      const getAll = name => names.includes(name) ? requestResult(tx.objectStore(name).getAll()) : Promise.resolve([]);
      const [records, projects, receipts] = await Promise.all([
        getAll('tracker_records'), getAll('projects'), getAll('project_receipts')
      ]);
      return { missingDatabase:false, records, projects, receipts };
    } finally { db.close(); }
  }

  async function writeRelease(id, patch) {
    const db = await openForgeDB();
    if (!db) throw new Error('Forge database not found on this origin.');
    try {
      const names = ['tracker_records','projects'].filter(n => db.objectStoreNames.contains(n));
      const tx = db.transaction(names, 'readwrite');
      const records = tx.objectStore('tracker_records');
      const existing = await requestResult(records.get(id));
      if (!existing || existing.assetType !== 'release') throw new Error('Release record not found.');
      const next = Data.applyReleasePatch(existing, patch);
      // Reciprocal Story/Project links, preserving complete records.
      if (patch.sourceStoryId !== undefined && patch.sourceStoryId !== existing.sourceStoryId) {
        if (existing.sourceStoryId) {
          const oldStory = await requestResult(records.get(existing.sourceStoryId));
          if (oldStory) records.put({ ...oldStory, releaseIds:(oldStory.releaseIds||[]).filter(x=>x!==id), updatedAt:next.updatedAt });
        }
        if (patch.sourceStoryId) {
          const story = await requestResult(records.get(patch.sourceStoryId));
          if (story) records.put({ ...story, releaseIds:[...new Set([...(story.releaseIds||[]),id])], updatedAt:next.updatedAt });
        }
      }
      if (patch.projectId !== undefined && patch.projectId !== existing.projectId && names.includes('projects')) {
        const projects = tx.objectStore('projects');
        if (existing.projectId) {
          const oldProject = await requestResult(projects.get(existing.projectId));
          if (oldProject?.linkedReleaseId === id) projects.put({ ...oldProject, linkedReleaseId:null, modifiedAt:next.updatedAt, savedAt:next.updatedAt });
        }
        if (patch.projectId) {
          const project = await requestResult(projects.get(patch.projectId));
          if (project) projects.put({ ...project, linkedReleaseId:id, modifiedAt:next.updatedAt, savedAt:next.updatedAt });
        }
      }
      records.put(next);
      await new Promise((resolve,reject)=>{ tx.oncomplete=resolve; tx.onerror=()=>reject(tx.error); tx.onabort=()=>reject(tx.error||new Error('Write aborted')); });
      return next;
    } finally { db.close(); }
  }

  async function applyDueTransitions(data) {
    const due = data.records.filter(r => r.assetType === 'release' && Data.duePublicTransition(r));
    const done = [];
    for (const release of due) {
      await writeRelease(release.id, { visibility:'Public' });
      done.push(release.name);
    }
    return done;
  }

  function options(values, selected, allLabel) {
    return `<option value="all">${esc(allLabel)}</option>` + values.map(value =>
      `<option value="${esc(value)}" ${selected === value ? 'selected' : ''}>${esc(value)}</option>`).join('');
  }

  function hubHTML(release) {
    const pills = Data.STEPS.map(([key,label]) =>
      `<button type="button" class="dl-pill ${release.pipeline?.[key] ? 'on' : ''}" data-dl-pill="${esc(release.id)}" data-pill="${key}" aria-pressed="${!!release.pipeline?.[key]}">${release.pipeline?.[key] ? '✓' : '○'} ${esc(label)}</button>`).join('');
    const stories = state.raw.records.filter(r=>r.assetType==='story').sort((a,b)=>String(a.name).localeCompare(String(b.name)));
    const projects = [...state.raw.projects].sort((a,b)=>String(a.name).localeCompare(String(b.name)));
    const selectOptions = (items,current,none) => `<option value="">${none}</option>` + items.map(x=>`<option value="${esc(x.id)}" ${current===x.id?'selected':''}>${esc(x.name)}</option>`).join('');
    const editForm = `<div class="dl-group dl-edit"><h4>Release controls</h4>
      <label>Visibility <select data-dl-field="visibility">${['','Private','Pre-Release','Unlisted','Public'].map(v=>`<option value="${v}" ${release.visibility===v||(!release.visibility&&!v)?'selected':''}>${v||'In Progress'}</option>`).join('')}</select></label>
      <label>Scheduled date <input type="date" data-dl-field="scheduledDate" value="${esc(release.scheduledDate||'')}"></label>
      <label>Publish URL <input type="url" data-dl-field="janitorUrl" value="${esc(release.janitorUrl||'')}" placeholder="https://…"></label>
      <label>Priority <select data-dl-field="priority">${['','P1','P2','P3','P4'].map(v=>`<option value="${v}" ${release.priority===v||(!release.priority&&!v)?'selected':''}>${v||'—'}</option>`).join('')}</select></label>
      <label>Universe <input data-dl-field="universe" value="${esc(release.universe||'')}"></label>
      <label>Series <select data-dl-field="series">${['standard','workshop','experimental','event_bot'].map(v=>`<option value="${v}" ${(release.series||'standard')===v?'selected':''}>${v}</option>`).join('')}</select></label>
      <label>Tags <input data-dl-field="tags" value="${esc((release.tags||[]).join(', '))}" placeholder="comma, separated"></label>
      <label>Story <select data-dl-field="sourceStoryId">${selectOptions(stories,release.sourceStoryId,'No Story link')}</select></label>
      <label>Project <select data-dl-field="projectId">${selectOptions(projects,release.projectId,'No Project link')}</select></label>
      <label>Notes <textarea data-dl-field="notes" rows="4">${esc(release.notes||'')}</textarea></label>
      <div class="dl-actions"><button type="button" data-dl-save="${esc(release.id)}">Save Release</button>
      <button type="button" data-dl-archive="${esc(release.id)}">${release.status==='Archived'?'Reactivate':'Archive'}</button></div></div>`;
    const links = [
      release.story ? `<span class="dl-badge">Story: ${esc(release.story.name)}</span>` : '',
      release.project ? `<span class="dl-badge">Project: ${esc(release.project.name)} · ${(release.project.componentIds || []).length} parts</span>` : '',
      release.project ? `<a class="dl-link" href="${forgeBase()}" target="_blank" rel="noreferrer">Open Forge Assembler</a>` : '',
      release.janitorUrl ? `<a class="dl-link" href="${esc(release.janitorUrl)}" target="_blank" rel="noreferrer">Publish Page</a>` : '',
      `<span class="dl-badge">Metrics: ${Number(release.metrics?.messages || 0).toLocaleString()} messages · ${Number(release.metrics?.uniqueChats || 0).toLocaleString()} chats</span>`
    ].filter(Boolean).join('');
    const lifecycle = (release.lifecycleEvents || []).slice(-6).reverse().map(event =>
      `<div class="dl-item">${esc(event.icon || '•')} ${esc(event.label || event.type)} · ${esc(fmtDate(event.timestamp))}</div>`).join('');
    return `<div class="dl-hub"><div class="dl-groups">${editForm}
      <div class="dl-group"><h4>Pipeline pills</h4><div class="dl-pills">${pills}</div>
        <p class="dl-muted">Creator decision. Missing pills warn, never gate.</p></div>
      <div class="dl-group"><h4>Notes</h4><div class="dl-note">${esc(release.notes || 'No notes recorded.')}</div>
        <p class="dl-muted">Tags: ${esc((release.tags || []).join(', ') || '—')} · Priority: ${esc(release.priority || '—')} · Series: ${esc(release.series || 'standard')} · Source: ${esc(release.releaseSource || 'manual')}</p></div>
      <div class="dl-group"><h4>Links &amp; warnings</h4><div class="dl-links">${links}</div>
        ${release.warnings.length ? `<div class="dl-warnings">${release.warnings.map(w => `<div>⚠ ${esc(w)}</div>`).join('')}</div>` : '<p class="dl-ok">✓ No launch warnings</p>'}
        <p class="dl-muted">Created ${esc(fmtDate(release.createdAt))} · Private ${esc(fmtDate(release.privateLaunchDate))} · Scheduled ${esc(fmtDate(release.scheduledDate))}</p>
        ${release.publicTransitionDue ? '<p class="dl-warnings">⚠ Public transition due — Refresh records it.</p>' : ''}
        ${lifecycle}</div>
    </div></div>`;
  }

  function rowHTML(release) {
    const expanded = state.expandedId === release.id;
    const meta = [
      release.story ? `Story: ${release.story.name}` : '',
      release.project ? `Project: ${release.project.name}` : 'No Project link',
      release.notes ? 'notes' : '',
      release.warnings.length ? `${release.warnings.length} warning${release.warnings.length === 1 ? '' : 's'}` : ''
    ].filter(Boolean).join(' · ');
    return `<div class="dl-row">
      <div><div class="dl-name">${esc(release.name)}</div><div class="dl-meta">${esc(meta)}</div></div>
      <span class="dl-hide">${esc(release.universe || '—')}</span>
      <span class="dl-badge">${release.pillCount} / 12</span>
      <span class="dl-badge dl-hide">${esc(release.visibility || '—')}</span>
      <span>${esc(fmtDate(release.scheduledDate))}</span>
      <button type="button" data-dl-hub="${esc(release.id)}">${expanded ? 'Close' : 'Hub'}</button>
      ${expanded ? hubHTML(release) : ''}
    </div>`;
  }

  function sectionHTML(id, title, definition, items) {
    const open = state.openSections.has(id);
    return `<details class="dl-section" data-dl-section="${id}" ${open ? 'open' : ''}>
      <summary>${open ? '▾' : '▸'} ${esc(title)} <span class="dl-count">${items.length}</span> <span class="dl-def">${esc(definition)}</span></summary>
      <div class="dl-row dl-head"><span>Release</span><span class="dl-hide">Universe</span><span>Pills</span><span class="dl-hide">Visibility</span><span>Date</span><span>Hub</span></div>
      ${items.length ? items.map(rowHTML).join('') : '<div class="dl-empty">None.</div>'}
    </details>`;
  }

  function calendarHTML(visible) {
    const today = new Date(); today.setHours(0,0,0,0);
    const monday = new Date(today);
    monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7) + state.weekOffset * 7);
    const days = Array.from({length:14}, (_,i) => { const d = new Date(monday); d.setDate(d.getDate()+i); return d; });
    const names = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun','Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
    return `<div class="dl-panel"><div class="dl-panel-head"><strong>Release Calendar</strong>
      <span><button type="button" data-dl-week="-1">← Prev</button> <button type="button" data-dl-week="1">Next →</button></span></div>
      <div class="dl-cal">${days.map((day,i) => {
        const key = Data.todayString(day);
        const events = visible.filter(r => r.scheduledDate === key && r.section !== 'archived');
        return `<div class="dl-day ${day.getDay() === 4 ? 'slot' : ''} ${key === Data.todayString(today) ? 'today' : ''}">
          <b>${names[i]} ${day.getDate()}</b>${day.getDay() === 4 ? '<span class="dl-slot">Release day</span>' : ''}
          ${events.map(r => `<div class="dl-event">${esc(r.name)}</div>`).join('')}</div>`;
      }).join('')}</div></div>`;
  }

  function readyHTML(items) {
    return `<div class="dl-panel"><div class="dl-panel-head"><strong>Ready for Public Launch</strong><span class="dl-count">${items.length}</span></div>
      <p class="dl-muted">Scheduled, or held while you decide order.</p>
      ${items.length ? items.map((release,index) => `<div class="dl-queue">
        <div><div class="dl-name">${index + 1}. ${esc(release.name)}</div>
        <div class="dl-meta">${esc(fmtDate(release.scheduledDate))} · ${esc(release.visibility)} · ${release.pillCount}/12 pills${release.warnings.length ? ` · ⚠ ${release.warnings.length}` : ''}</div></div>
        <button type="button" data-dl-hub="${esc(release.id)}">${state.expandedId === release.id ? 'Close' : 'Hub'}</button>
        ${state.expandedId === release.id ? hubHTML(release) : ''}
      </div>`).join('') : '<div class="dl-empty">No Ready queue.</div>'}
    </div>`;
  }

  function render() {
    if (state.loading) { mount.innerHTML = '<h2>Launchpad</h2><p class="muted">Loading live Forge Releases…</p>'; return; }
    if (state.error) { mount.innerHTML = `<h2>Launchpad</h2><p class="muted">${esc(state.error)}</p>`; return; }
    if (state.missingDatabase) {
      mount.innerHTML = '<h2>Launchpad</h2><p class="muted">Forge database not found on this origin yet. Open Forge here first; nothing was written.</p>';
      return;
    }
    let visible = Data.filterReleases(state.releases, state.filters);
    if (!state.frozen) state.frozen = {
      order: visible.map(r=>r.id),
      sections: Object.fromEntries(state.releases.map(r=>[r.id,r.section]))
    };
    const orderIndex = new Map(state.frozen.order.map((id,i)=>[id,i]));
    visible = visible.map(r=>({ ...r, section: state.frozen.sections[r.id] || r.section }))
      .sort((a,b)=>(orderIndex.get(a.id)??9999)-(orderIndex.get(b.id)??9999));
    const bySection = Object.fromEntries(Data.SECTIONS.map(([id]) => [id, visible.filter(r => r.section === id)]));
    const counts = Data.counts(state.releases);
    const universes = [...new Set(state.releases.map(r => r.universe).filter(Boolean))].sort();
    mount.innerHTML = `
      <div class="dl-top"><h2>🚀 Launchpad</h2><span class="dl-badge">Release day: Thursday</span></div>
      ${state.notice ? `<p class="dl-notice">${esc(state.notice)}</p>` : ''}
      <div class="dl-filters">
        <input id="dl-search" type="search" placeholder="Search releases, stories, projects, notes…" value="${esc(state.filters.search)}">
        <select id="dl-universe">${options(universes, state.filters.universe, 'All Universes')}</select>
        <select id="dl-priority">${options(['P1','P2','P3','P4'], state.filters.priority, 'All Priorities')}</select>
        <select id="dl-series">${options(['standard','workshop','experimental','event_bot'], state.filters.series, 'All Series')}</select>
        <select id="dl-source">${options(['story','manual','existing_bot','legacy_import','experiment'], state.filters.source, 'All Sources')}</select>
        <select id="dl-schedule">
          <option value="all">All schedules</option>
          <option value="scheduled" ${state.filters.schedule==='scheduled'?'selected':''}>Scheduled</option>
          <option value="unscheduled" ${state.filters.schedule==='unscheduled'?'selected':''}>Unscheduled</option>
          <option value="due" ${state.filters.schedule==='due'?'selected':''}>Public transition due</option>
        </select>
        <select id="dl-warnings">
          <option value="all">All warnings</option>
          <option value="warnings" ${state.filters.warnings==='warnings'?'selected':''}>With warnings</option>
          <option value="clean" ${state.filters.warnings==='clean'?'selected':''}>No warnings</option>
        </select>
        <select id="dl-sort">
          ${[['scheduled','Sort: Scheduled'],['created','Sort: Newest created'],['name','Sort: Name'],['priority','Sort: Priority'],['pills','Sort: Most pills']]
            .map(([v,l]) => `<option value="${v}" ${state.filters.sort===v?'selected':''}>${l}</option>`).join('')}
        </select>
        <button type="button" id="dl-refresh">Refresh</button>
      </div>
      <p class="dl-muted">${counts.all} Releases · ${counts.ready} Ready · ${counts.testing} Testing · ${counts.progress} In Progress · ${counts.released} Released · ${counts.archived} Archived${counts.due ? ` · ⚠ ${counts.due} Public transition due` : ''}</p>
      <div class="dl-schedule-grid">${calendarHTML(visible)}${readyHTML(bySection.ready)}</div>
      ${sectionHTML('progress','In Progress','Story got serious; runway has begun',bySection.progress)}
      ${sectionHTML('testing','In Testing (Private Build)','Private testing phase',bySection.testing)}
      ${sectionHTML('released','Released','Public',bySection.released)}
      ${sectionHTML('archived','Archived / Retired','Archived',bySection.archived)}
    `;
    bind();
  }

  function bind() {
    const search = mount.querySelector('#dl-search');
    search?.addEventListener('input', () => {
      state.filters.search = search.value; state.frozen = null;
      const pos = search.selectionStart;
      render();
      const next = mount.querySelector('#dl-search');
      next?.focus(); next?.setSelectionRange(pos,pos);
    });
    for (const key of ['universe','priority','series','source','schedule','warnings','sort']) {
      mount.querySelector(`#dl-${key}`)?.addEventListener('change', event => {
        state.filters[key] = event.target.value; state.frozen = null; render();
      });
    }
    mount.querySelector('#dl-refresh')?.addEventListener('click', load);
    mount.querySelectorAll('[data-dl-week]').forEach(button => button.addEventListener('click', () => {
      state.weekOffset += Number(button.dataset.dlWeek); render();
    }));
    mount.querySelectorAll('[data-dl-hub]').forEach(button => button.addEventListener('click', () => {
      state.expandedId = state.expandedId === button.dataset.dlHub ? null : button.dataset.dlHub;
      render();
    }));
    mount.querySelectorAll('[data-dl-pill]').forEach(button => button.addEventListener('click', async () => {
      const release = state.releases.find(r=>r.id===button.dataset.dlPill);
      if (!release) return;
      try {
        await writeRelease(release.id, { pipeline:{ [button.dataset.pill]: !release.pipeline?.[button.dataset.pill] } });
        state.notice = `Saved pill for ${release.name}. Row stays put until Refresh.`;
        await reloadKeepingFrozen();
      } catch (err) { state.notice = `Could not save: ${err.message}`; render(); }
    }));
    mount.querySelectorAll('[data-dl-save]').forEach(button => button.addEventListener('click', async () => {
      const hub = button.closest('.dl-hub');
      const get = name => hub.querySelector(`[data-dl-field="${name}"]`)?.value ?? '';
      const patch = {
        visibility:get('visibility') || null,
        scheduledDate:get('scheduledDate') || null,
        janitorUrl:get('janitorUrl').trim(),
        priority:get('priority') || null,
        universe:get('universe').trim(),
        series:get('series'),
        tags:get('tags').split(',').map(x=>x.trim()).filter(Boolean),
        sourceStoryId:get('sourceStoryId') || null,
        projectId:get('projectId') || null,
        notes:get('notes')
      };
      try {
        await writeRelease(button.dataset.dlSave, patch);
        state.notice = 'Release saved. Row/section stays put until Refresh.';
        await reloadKeepingFrozen();
      } catch (err) { state.notice = `Could not save: ${err.message}`; render(); }
    }));
    mount.querySelectorAll('[data-dl-archive]').forEach(button => button.addEventListener('click', async () => {
      const release = state.releases.find(r=>r.id===button.dataset.dlArchive);
      if (!release) return;
      try {
        await writeRelease(release.id, { status: release.status==='Archived' ? 'Active' : 'Archived' });
        state.notice = `${release.name} ${release.status==='Archived' ? 'reactivated' : 'archived'}. Refresh to re-section.`;
        await reloadKeepingFrozen();
      } catch (err) { state.notice = `Could not save: ${err.message}`; render(); }
    }));
    mount.querySelectorAll('[data-dl-section] > summary').forEach(summary => summary.addEventListener('click', () => {
      const details = summary.parentElement;
      // Click fires before native toggle; record the state it is about to enter.
      if (details.open) state.openSections.delete(details.dataset.dlSection);
      else state.openSections.add(details.dataset.dlSection);
    }));
  }

  async function reloadKeepingFrozen() {
    const data = await readStores();
    state.raw = data;
    state.releases = data.missingDatabase ? [] : Data.buildReleases(data);
    render();
  }

  async function load() {
    state.loading = true; state.error = ''; state.frozen = null; render();
    try {
      let data = await readStores();
      state.missingDatabase = data.missingDatabase;
      if (!data.missingDatabase) {
        const transitioned = await applyDueTransitions(data);
        if (transitioned.length) {
          state.notice = `🚀 Scheduled Public transition recorded: ${transitioned.join(', ')}.`;
          data = await readStores();
        }
      }
      state.raw = data;
      state.releases = data.missingDatabase ? [] : Data.buildReleases(data);
    } catch (err) {
      console.error(err);
      state.error = `Launchpad could not load Forge Releases: ${err.message}.`;
    } finally {
      state.loading = false; render();
    }
  }

  load();
})();
