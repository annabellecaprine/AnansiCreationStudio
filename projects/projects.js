/**
 * Dashboard Projects — read-only slice.
 *
 * Reads same-origin Forge Projects, tracker records, Vault components,
 * universes, and Project receipts. Writes nothing. Forge remains the
 * assembly workbench; Dashboard is the production ledger.
 */
(function () {
  const Data = window.AnansiDashboardProjectsData;
  const mount = document.getElementById('dashboard-projects');
  if (!Data || !mount) return;

  const state = {
    loading: true,
    error: '',
    missingDatabase: false,
    projects: [],
    filters: { phase: 'all', search: '', sort: 'modified-desc' },
    expandedProjectId: null
  };

  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[ch]));
  const fmtDate = value => {
    const date = new Date(value || '');
    return Number.isFinite(date.getTime()) ? date.toLocaleString() : '—';
  };
  const shortHash = value => value ? String(value).slice(0, 12) : '—';
  const forgeHref = () =>
    location.hostname === 'annabellecaprine.github.io' ? '/AnansiForge/' : '/forge/';

  function requestResult(request) {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async function openForgeDB() {
    if (!window.indexedDB || typeof indexedDB.databases !== 'function') {
      throw new Error('This browser cannot verify the existing Forge database without creating one.');
    }
    const databases = await indexedDB.databases();
    if (!databases.some(db => db.name === 'anansi-forge')) return null;
    return requestResult(indexedDB.open('anansi-forge'));
  }

  async function readForgeStores() {
    const db = await openForgeDB();
    if (!db) return { missingDatabase: true };
    try {
      const readStore = async name => {
        if (!db.objectStoreNames.contains(name)) return [];
        return requestResult(db.transaction(name, 'readonly').objectStore(name).getAll());
      };
      const [projects, records, components, receipts, universes] = await Promise.all([
        readStore('projects'),
        readStore('tracker_records'),
        readStore('vault_components'),
        readStore('project_receipts'),
        readStore('universes')
      ]);
      return { projects, records, components, receipts, universes, missingDatabase: false };
    } finally {
      db.close();
    }
  }

  function badge(text, className = '') {
    return `<span class="dp-badge ${className}">${esc(text)}</span>`;
  }

  function receiptLine(receipt) {
    const label = {
      'lorebook-export': '📚 Lorebook export',
      'bot-freeze': `🤖 Bot freeze v${receipt.version || 1}`,
      'bot-keep-stored': '🤖 Keep Stored',
      'after-action': '📝 After-action'
    }[receipt.kind] || receipt.kind;
    const hash = receipt.payloadHash || receipt.cardHash || receipt.currentCardHash;
    return `<div class="dp-item"><strong>${esc(label)}</strong><br>${esc(fmtDate(receipt.exportedAt || receipt.createdAt))} · #${esc(shortHash(hash))}${receipt.appliedAt ? `<br>Applied ${esc(fmtDate(receipt.appliedAt))}` : ''}</div>`;
  }

  function hubHTML(project) {
    const staged = project.staged.filter(Boolean);
    const lorebook = project.lorebookReceipt;
    const bot = project.botReceipt;
    const assets = bot?.assetManifest || [];
    return `<tr><td class="dp-hub-cell" colspan="9"><section class="dp-hub" aria-label="Project Hub for ${esc(project.name)}">
      <div class="dp-hub-head">
        <div>
          <h3>Project Hub — ${esc(project.name)}</h3>
          <div class="dp-meta">
            ${badge(project.phase)}
            ${badge(`Cast mode: ${project.castMode || 'baked'}`)}
            ${project.universeName ? badge(`Universe: ${project.universeName}`) : ''}
            ${project.story ? badge(`Story: ${project.story.name}`) : badge('No origin Story linked', 'dp-warn')}
            ${project.release ? badge(`Release: ${project.release.name} · ${project.release.visibility || 'visibility unknown'}`) : badge('No Release linked')}
          </div>
        </div>
        <a class="dp-forge" href="${forgeHref()}">Open Forge Assembler</a>
      </div>

      <div class="dp-groups">
        <div class="dp-group">
          <h4>Assembly (${staged.length}${project.missingComponentIds.length ? ` + ${project.missingComponentIds.length} missing` : ''})</h4>
          ${staged.length ? staged.map(component => `<div class="dp-item">✓ ${esc(component.name || 'Unnamed')} <span class="muted">· ${esc(component.category || 'component')} · ${esc(project.mappings?.[component.id] || 'default mapping')}</span></div>`).join('') : '<div class="dp-empty">No staged Vault parts.</div>'}
          ${project.missingComponentIds.map(id => `<div class="dp-item">⚠ Missing Vault UUID ${esc(id)}</div>`).join('')}
          ${Object.keys(project.contentOverrides || {}).length ? `<div class="dp-item">${Object.keys(project.contentOverrides).length} project Tweak override(s)</div>` : ''}
          ${(project.ensembleRefs || []).length ? `<div class="dp-item">${project.ensembleRefs.length} Ensemble attachment(s)</div>` : ''}
        </div>

        <div class="dp-group">
          <h4>Lorebook</h4>
          ${lorebook ? `
            <div class="dp-item"><strong>${esc(project.lorebookState)}</strong></div>
            <div class="dp-item">${lorebook.entryCount || 0} entr${lorebook.entryCount === 1 ? 'y' : 'ies'} · ${esc(fmtDate(lorebook.exportedAt))}<br>#${esc(shortHash(lorebook.payloadHash))}</div>
            <div class="dp-item">${esc((lorebook.entries || lorebook.cast || []).map(entry => entry.name).join(', ') || 'No cast recorded')}</div>
            ${(lorebook.janitorNote || lorebook.note) ? `<div class="dp-note">${esc(lorebook.janitorNote || lorebook.note)}</div>` : ''}
          ` : '<div class="dp-empty">Unknown legacy — no lorebook export receipt recorded. Export once in Forge to establish the baseline.</div>'}
        </div>

        <div class="dp-group">
          <h4>Bot &amp; Release</h4>
          <div class="dp-item"><strong>${esc(project.botState)}</strong></div>
          ${bot ? `
            <div class="dp-item">Frozen ${esc(fmtDate(bot.frozenAt || bot.exportedAt))}<br>Card #${esc(shortHash(bot.cardHash))} · ${bot.cardBytes || 0} bytes</div>
            <div class="dp-item">${assets.length} asset manifest entr${assets.length === 1 ? 'y' : 'ies'}</div>
            ${assets.slice(0, 8).map(asset => `<div class="dp-item">${esc(asset.role || 'asset')}: ${esc(asset.name || asset.url || asset.reference || 'recorded')}</div>`).join('')}
            ${bot.janitorUrl ? `<div class="dp-item"><a href="${esc(bot.janitorUrl)}" target="_blank" rel="noreferrer">JanitorAI Bot</a></div>` : ''}
          ` : '<div class="dp-empty">No exact Character Card snapshot saved yet.</div>'}
        </div>

        <div class="dp-group">
          <h4>After-Action (${project.afterAction.length})</h4>
          ${project.afterAction.length ? project.afterAction.slice(0, 5).map(note => `
            <div class="dp-item">
              <strong>${esc(fmtDate(note.exportedAt || note.createdAt))} · ${esc(note.environment || '')}${note.model ? ' · ' + esc(note.model) : ''}</strong>
              ${note.traction?.friction ? `<br>Friction: ${esc(note.traction.friction)}` : ''}
              ${note.workedWell ? `<br>Worked: ${esc(note.workedWell)}` : ''}
              ${note.couldBeBetter ? `<br>Better: ${esc(note.couldBeBetter)}` : ''}
              ${note.performance ? `<br>Performance: ${esc(note.performance)}` : ''}
              ${note.nextChange ? `<br>Next: ${esc(note.nextChange)}` : ''}
            </div>`).join('') : '<div class="dp-empty">No findings saved yet.</div>'}
        </div>

        <div class="dp-group">
          <h4>Receipts (${project.receipts.length})</h4>
          ${project.receipts.length ? project.receipts.slice(0, 10).map(receiptLine).join('') : '<div class="dp-empty">No receipts yet. Legacy state remains unknown, not current.</div>'}
        </div>
      </div>
    </section></td></tr>`;
  }

  function render() {
    if (state.loading) {
      mount.innerHTML = '<h2>Projects</h2><p class="muted">Loading live Forge Projects…</p>';
      return;
    }
    if (state.error) {
      mount.innerHTML = `<div class="dp-shell"><h2>Projects</h2><div class="dp-message"><h3>Projects could not load</h3><p>${esc(state.error)}</p><p class="muted">Nothing was written.</p></div></div>`;
      return;
    }
    if (state.missingDatabase) {
      mount.innerHTML = `<div class="dp-shell"><h2>Projects</h2><div class="dp-message"><h3>No Forge database on this origin yet</h3><p>Open Forge on this same origin once, then refresh Projects.</p></div></div>`;
      return;
    }

    const counts = Data.counts(state.projects);
    const visible = Data.filterProjects(state.projects, state.filters);
    const phaseButtons = [
      ['all', `All Projects ${counts.all}`],
      ...Data.PHASES.filter(phase => counts[phase]).map(phase => [phase, `${phase} ${counts[phase]}`])
    ];

    mount.innerHTML = `<div class="dp-shell">
      <div class="dp-head">
        <div>
          <h2>🧩 Projects</h2>
          <p class="muted">Production ledger. Recipes stay live. Snapshots stay frozen. Receipts prove what happened.</p>
        </div>
        <div class="dp-source">Source: <strong>Forge IndexedDB</strong> · read-only</div>
      </div>

      <div class="dp-statusbar" role="group" aria-label="Project phase filter">
        ${phaseButtons.map(([phase, label]) => `<button type="button" class="dp-pill" data-dp-phase="${esc(phase)}" aria-pressed="${state.filters.phase === phase}">${esc(label)}</button>`).join('')}
        ${badge(`${counts.withReceipts} with receipts`, 'dp-good')}
        ${badge(`${counts.unknownLegacy} unknown legacy`, counts.unknownLegacy ? 'dp-warn' : 'dp-good')}
      </div>

      <div class="dp-tools">
        <input id="dp-search" type="search" placeholder="Search Projects, parts, Story, Release…" value="${esc(state.filters.search)}">
        <select id="dp-sort" aria-label="Sort Projects">
          ${[
            ['modified-desc', 'Most recently saved'],
            ['modified-asc', 'Least recently saved'],
            ['created-desc', 'Newest created'],
            ['name-asc', 'Name A→Z'],
            ['name-desc', 'Name Z→A'],
            ['parts-desc', 'Most parts'],
            ['receipts-desc', 'Most receipts']
          ].map(([value, label]) => `<option value="${value}" ${state.filters.sort === value ? 'selected' : ''}>${label}</option>`).join('')}
        </select>
        <button type="button" id="dp-refresh">Refresh</button>
        <span class="muted">${visible.length} shown</span>
      </div>

      ${visible.length ? `<div class="dp-table-wrap"><table class="dp-table">
        <thead><tr>
          <th>Project</th><th>Phase</th><th>Parts</th><th>Story / Release</th>
          <th>Lorebook</th><th>Bot</th><th>After-Action</th><th>Saved</th><th>Hub</th>
        </tr></thead>
        <tbody>
          ${visible.map(project => `
            <tr class="dp-row" aria-expanded="${state.expandedProjectId === project.id}">
              <td><button type="button" class="dp-name" data-dp-open="${esc(project.id)}">${esc(project.name)}</button>
                ${project.universeName ? `<br><span class="muted">${esc(project.universeName)}</span>` : ''}</td>
              <td>${badge(project.phase, project.phase.includes('Legacy') ? 'dp-warn' : '')}</td>
              <td>${(project.componentIds || []).length}${project.missingComponentIds.length ? `<br>${badge(`${project.missingComponentIds.length} missing`, 'dp-warn')}` : ''}</td>
              <td>${esc(project.story?.name || '—')}<br><span class="muted">${esc(project.release ? `${project.release.name} · ${project.release.visibility || ''}` : 'No Release')}</span></td>
              <td>${badge(project.lorebookState, project.lorebookReceipt ? 'dp-good' : 'dp-warn')}</td>
              <td>${badge(project.botState, project.botReceipt ? 'dp-good' : project.phase.includes('Legacy') ? 'dp-warn' : '')}</td>
              <td>${project.afterAction.length}</td>
              <td>${esc(fmtDate(project.savedAt || project.modifiedAt))}</td>
              <td><button type="button" data-dp-open="${esc(project.id)}">${state.expandedProjectId === project.id ? 'Close' : 'Hub'}</button></td>
            </tr>
            ${state.expandedProjectId === project.id ? hubHTML(project) : ''}
          `).join('')}
        </tbody>
      </table></div>` : '<div class="dp-message"><h3>No Projects match</h3><p class="muted">Try another phase or search.</p></div>'}
    </div>`;

    mount.querySelectorAll('[data-dp-phase]').forEach(button => {
      button.addEventListener('click', () => {
        state.filters.phase = button.dataset.dpPhase;
        render();
      });
    });
    mount.querySelectorAll('[data-dp-open]').forEach(button => {
      button.addEventListener('click', () => {
        const id = button.dataset.dpOpen;
        state.expandedProjectId = state.expandedProjectId === id ? null : id;
        render();
      });
    });
    const search = mount.querySelector('#dp-search');
    search?.addEventListener('input', () => {
      state.filters.search = search.value;
      const start = search.selectionStart;
      render();
      const next = mount.querySelector('#dp-search');
      next?.focus({ preventScroll: true });
      next?.setSelectionRange(start, start);
    });
    mount.querySelector('#dp-sort')?.addEventListener('change', event => {
      state.filters.sort = event.target.value;
      render();
    });
    mount.querySelector('#dp-refresh')?.addEventListener('click', load);
  }

  async function load() {
    state.loading = true;
    state.error = '';
    render();
    try {
      const data = await readForgeStores();
      state.missingDatabase = data.missingDatabase;
      state.projects = data.missingDatabase ? [] : Data.buildProjects(data);
      if (state.expandedProjectId && !state.projects.some(p => p.id === state.expandedProjectId)) {
        state.expandedProjectId = null;
      }
    } catch (err) {
      console.error(err);
      state.error = err.message || String(err);
    } finally {
      state.loading = false;
      render();
    }
  }

  load();
})();
