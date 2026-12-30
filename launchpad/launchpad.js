/**
 * Dashboard Launchpad — read-only slice.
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
    filters: { search:'', universe:'all', priority:'all', series:'all', source:'all', schedule:'all', warnings:'all', sort:'scheduled' }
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

  function options(values, selected, allLabel) {
    return `<option value="all">${esc(allLabel)}</option>` + values.map(value =>
      `<option value="${esc(value)}" ${selected === value ? 'selected' : ''}>${esc(value)}</option>`).join('');
  }

  function hubHTML(release) {
    const pills = Data.STEPS.map(([key,label]) =>
      `<span class="dl-pill ${release.pipeline?.[key] ? 'on' : ''}">${release.pipeline?.[key] ? '✓' : '○'} ${esc(label)}</span>`).join('');
    const links = [
      release.story ? `<span class="dl-badge">Story: ${esc(release.story.name)}</span>` : '',
      release.project ? `<span class="dl-badge">Project: ${esc(release.project.name)} · ${(release.project.componentIds || []).length} parts</span>` : '',
      release.project ? `<a class="dl-link" href="${forgeBase()}" target="_blank" rel="noreferrer">Open Forge Assembler</a>` : '',
      release.janitorUrl ? `<a class="dl-link" href="${esc(release.janitorUrl)}" target="_blank" rel="noreferrer">Publish Page</a>` : '',
      `<span class="dl-badge">Metrics: ${Number(release.metrics?.messages || 0).toLocaleString()} messages · ${Number(release.metrics?.uniqueChats || 0).toLocaleString()} chats</span>`
    ].filter(Boolean).join('');
    const lifecycle = (release.lifecycleEvents || []).slice(-6).reverse().map(event =>
      `<div class="dl-item">${esc(event.icon || '•')} ${esc(event.label || event.type)} · ${esc(fmtDate(event.timestamp))}</div>`).join('');
    return `<div class="dl-hub"><div class="dl-groups">
      <div class="dl-group"><h4>Pipeline pills</h4><div class="dl-pills">${pills}</div>
        <p class="dl-muted">Creator decision. Missing pills warn, never gate.</p></div>
      <div class="dl-group"><h4>Notes</h4><div class="dl-note">${esc(release.notes || 'No notes recorded.')}</div>
        <p class="dl-muted">Tags: ${esc((release.tags || []).join(', ') || '—')} · Priority: ${esc(release.priority || '—')} · Series: ${esc(release.series || 'standard')} · Source: ${esc(release.releaseSource || 'manual')}</p></div>
      <div class="dl-group"><h4>Links &amp; warnings</h4><div class="dl-links">${links}</div>
        ${release.warnings.length ? `<div class="dl-warnings">${release.warnings.map(w => `<div>⚠ ${esc(w)}</div>`).join('')}</div>` : '<p class="dl-ok">✓ No launch warnings</p>'}
        <p class="dl-muted">Created ${esc(fmtDate(release.createdAt))} · Private ${esc(fmtDate(release.privateLaunchDate))} · Scheduled ${esc(fmtDate(release.scheduledDate))}</p>
        ${release.publicTransitionDue ? '<p class="dl-warnings">⚠ Public transition due — write slice will record it.</p>' : ''}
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
    const visible = Data.filterReleases(state.releases, state.filters);
    const bySection = Object.fromEntries(Data.SECTIONS.map(([id]) => [id, visible.filter(r => r.section === id)]));
    const counts = Data.counts(state.releases);
    const universes = [...new Set(state.releases.map(r => r.universe).filter(Boolean))].sort();
    mount.innerHTML = `
      <div class="dl-top"><div><h2>🚀 Launchpad</h2>
      <p class="muted">Calendar + Ready queue first; runway below. Source: <strong>Forge IndexedDB</strong> · read-only.</p></div>
      <span class="dl-badge">Release day: Thursday</span></div>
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
      state.filters.search = search.value;
      const pos = search.selectionStart;
      render();
      const next = mount.querySelector('#dl-search');
      next?.focus(); next?.setSelectionRange(pos,pos);
    });
    for (const key of ['universe','priority','series','source','schedule','warnings','sort']) {
      mount.querySelector(`#dl-${key}`)?.addEventListener('change', event => {
        state.filters[key] = event.target.value; render();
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
    mount.querySelectorAll('[data-dl-section] > summary').forEach(summary => summary.addEventListener('click', () => {
      const details = summary.parentElement;
      // Click fires before native toggle; record the state it is about to enter.
      if (details.open) state.openSections.delete(details.dataset.dlSection);
      else state.openSections.add(details.dataset.dlSection);
    }));
  }

  async function load() {
    state.loading = true; state.error = ''; render();
    try {
      const data = await readStores();
      state.missingDatabase = data.missingDatabase;
      state.raw = data;
      state.releases = data.missingDatabase ? [] : Data.buildReleases(data);
    } catch (err) {
      console.error(err);
      state.error = `Launchpad could not read Forge Releases: ${err.message}. Nothing was written.`;
    } finally {
      state.loading = false; render();
    }
  }

  load();
})();
