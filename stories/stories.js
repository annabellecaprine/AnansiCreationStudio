/**
 * Dashboard Stories — read-only slice.
 *
 * Reads the existing same-origin Forge database. It never creates that
 * database and never writes tracker records: write actions arrive in the
 * next slice after Bradley verifies counts, table shape, and the
 * pop-under Story Hub against his live records.
 */
(function () {
  const Data = window.AnansiDashboardStoriesData;
  const mount = document.getElementById('dashboard-stories');
  if (!Data || !mount) return;

  const state = {
    loading: true,
    error: '',
    records: [],
    components: [],
    stories: [],
    filters: { status: 'Active', search: '', universe: 'all', priority: 'all', sort: 'readiness-desc' },
    expandedStoryId: null,
    expandedStubId: null
  };

  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[ch]));

  function requestResult(request) {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async function readForgeStores() {
    if (!window.indexedDB || typeof indexedDB.databases !== 'function') {
      throw new Error('This browser cannot verify the existing Forge database without creating one.');
    }
    const databases = await indexedDB.databases();
    if (!databases.some(db => db.name === 'anansi-forge')) {
      return { records: [], components: [], missingDatabase: true };
    }
    const db = await requestResult(indexedDB.open('anansi-forge'));
    try {
      const readStore = async name => {
        if (!db.objectStoreNames.contains(name)) return [];
        return requestResult(db.transaction(name, 'readonly').objectStore(name).getAll());
      };
      const [records, components] = await Promise.all([
        readStore('tracker_records'),
        readStore('vault_components')
      ]);
      return { records: records || [], components: components || [], missingDatabase: false };
    } finally {
      db.close();
    }
  }

  function counts() {
    return {
      Active: state.stories.filter(story => story.status === 'Active').length,
      Promoted: state.stories.filter(story => story.status === 'Promoted').length,
      Archived: state.stories.filter(story => story.status === 'Archived').length,
      all: state.stories.length,
      ready: state.stories.filter(Data.readyToSpawn).length
    };
  }

  function universes() {
    return [...new Set(state.stories.map(story => story.universe).filter(Boolean))]
      .sort((a, b) => a.localeCompare(b));
  }

  function pipelineHTML(story) {
    return `<div class="ds-pipeline">${Data.STORY_PIPELINE.map(step =>
      `<span class="ds-step ${story.pipeline[step] ? 'done' : ''}">${story.pipeline[step] ? '✓' : '○'} ${esc(Data.STEP_LABELS[step])}</span>`
    ).join('')}</div>`;
  }

  function disabledAction(label, reason, className = '') {
    return `<button type="button" class="ds-btn ${className}" disabled title="${esc(reason)}">${esc(label)}</button>`;
  }

  function assetGroup(title, items) {
    return `<div class="ds-group"><h4>${esc(title)} (${items.length})</h4>${
      items.length
        ? items.map(component => `<div class="ds-asset">✓ ${esc(component.name || 'Unnamed asset')}</div>`).join('')
        : '<div class="ds-empty">None linked</div>'
    }</div>`;
  }

  function stubDetailHTML(stub) {
    if (!stub || state.expandedStubId !== stub.id) return '';
    const category = Data.CATEGORY_LABELS[stub.intendedCategory] || stub.intendedCategory;
    return `<div class="ds-stub-detail" aria-label="Stub detail">
      <strong>${stub.status === 'open' ? 'Open stub' : 'Built ticket stub'} — ${esc(stub.name)}</strong>
      <dl>
        <dt>Status</dt><dd>${stub.status === 'open' ? 'Open' : 'Built'}</dd>
        <dt>Category</dt><dd>${esc(category)}</dd>
        <dt>Universe</dt><dd>${esc(stub.universe || '—')}</dd>
        <dt>Task</dt><dd>${esc(stub.task || '—')}</dd>
        <dt>Priority</dt><dd>${esc(stub.priority || '—')}</dd>
        <dt>Tags</dt><dd>${stub.tags.length ? stub.tags.map(tag => `#${esc(tag)}`).join(' ') : '—'}</dd>
        <dt>Origin</dt><dd>${esc(stub.originLabel || 'Story')}</dd>
        <dt>Stub UUID</dt><dd>${esc(stub.id)}</dd>
        ${stub.promotedToVaultId ? `<dt>Vault UUID</dt><dd>${esc(stub.promotedToVaultId)}</dd>` : ''}
        <dt>Notes</dt><dd>${esc(stub.notes || '—')}</dd>
      </dl>
    </div>`;
  }

  function hubHTML(story) {
    const related = Data.relatedAssets(story, state.records, state.components);
    const releases = Data.storyReleases(state.records, story);
    const totalMessages = releases.reduce((sum, release) => sum + (release.metrics?.messages || 0), 0);
    const totalChats = releases.reduce((sum, release) => sum + (release.metrics?.uniqueChats || 0), 0);
    const selectedStub = related.stubs.find(stub => stub.id === state.expandedStubId);

    return `<tr><td class="ds-hub-cell" colspan="10"><section class="ds-hub" aria-label="Story Hub for ${esc(story.name)}">
      <div class="ds-hub-head">
        <div>
          <h3>Story Hub — ${esc(story.name)}</h3>
          <div class="ds-meta">
            <span class="ds-badge">${esc(story.status)}</span>
            <span class="ds-badge">${esc(story.universe || 'No universe')}</span>
            <span class="ds-badge">${esc(story.priority || 'No priority')}</span>
            ${story.project ? `<span class="ds-badge">Project: ${esc(story.project)}</span>` : ''}
            <span class="ds-badge">${Math.round(Data.readiness(story) * 100)}% ready</span>
          </div>
        </div>
        <div class="ds-hub-actions">
          ${disabledAction('+ Concept', 'Write actions arrive in the next Stories slice.', 'ds-primary')}
          ${disabledAction('Manage linked assets', 'Write actions arrive in the next Stories slice.')}
          ${disabledAction('Export Brief', 'Export parity arrives after the read-only verdict.')}
          <button type="button" data-ds-action="toggle-hub" data-story-id="${esc(story.id)}">Close Hub</button>
        </div>
      </div>
      ${story.notes ? `<div class="ds-notes">${esc(story.notes)}</div>` : '<p class="muted">No premise or notes recorded.</p>'}
      ${related.missingIds.length ? `<div class="ds-warning">Warning: ${related.missingIds.length} linked Vault asset reference(s) no longer exist. Read-only slice leaves them untouched.</div>` : ''}
      <h4>Related Assets (${related.count})</h4>
      <div class="ds-groups">
        ${assetGroup('Characters', related.groups.character)}
        ${assetGroup('Scenarios', related.groups.scenario)}
        ${assetGroup('Bios', related.groups.bio)}
        ${assetGroup('Initial Messages', related.groups.initial_message)}
        ${related.groups.other.length ? assetGroup('Other linked assets', related.groups.other) : ''}
        <div class="ds-group"><h4>Stubs (${related.stubs.length})</h4>${
          related.stubs.length ? related.stubs.map(stub => {
            const category = Data.CATEGORY_LABELS[stub.intendedCategory] || stub.intendedCategory;
            const label = stub.status === 'open'
              ? `${stub.name} · ${category}${stub.task ? ` · ${stub.task}` : ''} · Open`
              : `✓ ${stub.componentName || stub.name} → Vault ${Data.CATEGORY_LABELS[stub.componentCategory] || category}${stub.task ? ` · ${stub.task}` : ''}`;
            return `<button type="button" class="ds-asset ${stub.status === 'open' ? 'ds-asset-open' : ''}" data-ds-action="toggle-stub" data-stub-id="${esc(stub.id)}" aria-expanded="${state.expandedStubId === stub.id}">${esc(label)}</button>`;
          }).join('') : '<div class="ds-empty">None ordered</div>'
        }</div>
      </div>
      ${stubDetailHTML(selectedStub)}
      <div class="ds-releases">
        <h4>Spawned Releases (${releases.length})</h4>
        ${releases.length ? releases.map(release => `<div class="ds-release">
          <span><strong>${esc(release.name || 'Unnamed release')}</strong> <span class="ds-badge">${esc(release.status || 'Active')}</span></span>
          <span class="muted">${release.metrics?.messages || 0} messages · ${release.metrics?.uniqueChats || 0} chats</span>
        </div>`).join('') : '<p class="muted">No releases spawned yet.</p>'}
        ${releases.length ? `<p class="muted">Aggregate: ${totalMessages.toLocaleString()} messages · ${totalChats.toLocaleString()} unique chats</p>` : ''}
      </div>
      <div class="ds-hub-actions">
        ${disabledAction('Spawn Release', 'Write actions arrive in the next Stories slice.', 'ds-primary')}
        ${disabledAction('Create Project ↗ Forge', 'Forge Assembler handoff arrives with Projects parity.', 'ds-forge')}
        ${disabledAction('Ensemble: this Story ↗ Forge', 'Forge ensemble handoff arrives with Projects parity.', 'ds-forge')}
        ${disabledAction('Edit Metadata', 'Write actions arrive in the next Stories slice.')}
        ${disabledAction(story.status === 'Archived' ? 'Reactivate' : 'Archive', 'Write actions arrive in the next Stories slice.')}
      </div>
    </section></td></tr>`;
  }

  function rowHTML(story) {
    const related = Data.relatedAssets(story, state.records, state.components);
    const releases = Data.storyReleases(state.records, story);
    const expanded = state.expandedStoryId === story.id;
    return `<tr class="ds-story-row" aria-expanded="${expanded}">
      <td><input type="checkbox" disabled title="Bulk actions arrive in the write slice" aria-label="Select ${esc(story.name)}"></td>
      <td><button type="button" class="ds-name" data-ds-action="toggle-hub" data-story-id="${esc(story.id)}" aria-expanded="${expanded}">${expanded ? '⌄' : '›'} ${esc(story.name)}</button></td>
      <td><span class="ds-badge">${esc(story.status)}</span></td>
      <td>${esc(story.universe || '—')}</td>
      <td>${story.linkedVaultIds.length} linked${related.openStubs.length ? ` · <span class="ds-badge ds-open-badge">${related.openStubs.length} open stub${related.openStubs.length === 1 ? '' : 's'}</span>` : ''}</td>
      <td>${releases.length}</td>
      <td>${esc(story.priority || '—')}</td>
      <td>${pipelineHTML(story)}</td>
      <td><strong>${Math.round(Data.readiness(story) * 100)}%</strong></td>
      <td><div class="ds-actions">
        ${disabledAction('Spawn', 'Write actions arrive in the next Stories slice.', 'ds-primary')}
        ${disabledAction('Create Project ↗ Forge', 'Forge Assembler handoff arrives with Projects parity.', 'ds-forge')}
        <button type="button" data-ds-action="toggle-hub" data-story-id="${esc(story.id)}">${expanded ? 'Close Hub' : 'Hub'}</button>
        ${disabledAction('Edit', 'Write actions arrive in the next Stories slice.')}
        ${disabledAction(story.status === 'Archived' ? 'Reactivate' : 'Archive', 'Write actions arrive in the next Stories slice.')}
      </div></td>
    </tr>${expanded ? hubHTML(story) : ''}`;
  }

  function render() {
    const tally = counts();
    const visible = Data.filterStories(state.stories, state.filters);
    const statusPill = (value, label) =>
      `<button type="button" class="ds-pill" data-ds-filter="status" data-value="${value}" aria-pressed="${state.filters.status === value}">${label} (${tally[value]})</button>`;

    mount.innerHTML = `<div class="ds-shell">
      <div class="ds-head">
        <div>
          <h2>Stories</h2>
          <p class="muted">Possibilities, ingredients, and open orders. Read-only live slice.</p>
        </div>
        <div class="ds-source">Source: <strong>Forge tracker records</strong> · same origin</div>
      </div>
      <div class="ds-statusbar" aria-label="Story status filter">
        ${statusPill('Active', 'Active')}
        ${statusPill('Promoted', 'Promoted')}
        ${statusPill('Archived', 'Archived')}
        ${statusPill('all', 'All Stories')}
        <span class="ds-ready">● Ready to Spawn (${tally.ready})</span>
      </div>
      <div class="ds-tools">
        ${disabledAction('+ Story', 'Write actions arrive in the next Stories slice.', 'ds-primary')}
        ${disabledAction('+ Concept', 'Write actions arrive in the next Stories slice.')}
        ${disabledAction('Bulk cast', 'Write actions arrive in the next Stories slice.')}
        <input type="search" data-ds-input="search" placeholder="Search stories…" value="${esc(state.filters.search)}" aria-label="Search stories">
        <select data-ds-input="universe" aria-label="Filter by universe">
          <option value="all">Universe: All</option>
          ${universes().map(universe => `<option value="${esc(universe)}" ${state.filters.universe === universe ? 'selected' : ''}>${esc(universe)}</option>`).join('')}
        </select>
        <select data-ds-input="priority" aria-label="Filter by priority">
          <option value="all">Priority: All</option>
          ${['P1', 'P2', 'P3', 'P4'].map(priority => `<option value="${priority}" ${state.filters.priority === priority ? 'selected' : ''}>${priority}</option>`).join('')}
        </select>
        <select data-ds-input="sort" aria-label="Sort stories">
          <option value="readiness-desc" ${state.filters.sort === 'readiness-desc' ? 'selected' : ''}>Sort: Readiness high → low</option>
          <option value="readiness-asc" ${state.filters.sort === 'readiness-asc' ? 'selected' : ''}>Sort: Readiness low → high</option>
        </select>
        <button type="button" data-ds-action="refresh">Refresh</button>
      </div>
      ${state.loading ? '<div class="ds-message"><h3>Loading live Stories…</h3><p class="muted">Reading tracker records and Vault assets from this origin.</p></div>' : ''}
      ${state.error ? `<div class="ds-message"><h3>Stories could not be read</h3><p>${esc(state.error)}</p><p class="muted">Nothing was written. Open Forge on this same origin once, then refresh Stories.</p></div>` : ''}
      ${!state.loading && !state.error && state.stories.length === 0 ? '<div class="ds-message"><h3>No Stories found</h3><p class="muted">No story tracker records exist in the Forge database on this origin yet.</p></div>' : ''}
      ${!state.loading && !state.error && state.stories.length > 0 ? `<div class="ds-table-wrap"><table class="ds-table">
        <thead><tr><th></th><th>Story / Hub</th><th>Status</th><th>Universe</th><th>Assets</th><th>Releases</th><th>Priority</th><th>Pipeline</th><th>Ready</th><th>Actions</th></tr></thead>
        <tbody>${visible.length ? visible.map(rowHTML).join('') : '<tr><td colspan="10" class="ds-empty">No Stories match these filters.</td></tr>'}</tbody>
      </table></div>` : ''}
    </div>`;
  }

  async function load() {
    state.loading = true;
    state.error = '';
    render();
    try {
      const result = await readForgeStores();
      state.records = result.records;
      state.components = result.components;
      state.stories = result.records.map(Data.normalizeStory).filter(Boolean);
      if (result.missingDatabase) {
        state.error = 'The Forge database does not exist on this origin yet.';
      }
    } catch (error) {
      state.error = error?.message || String(error);
      state.records = [];
      state.components = [];
      state.stories = [];
    } finally {
      state.loading = false;
      render();
    }
  }

  mount.addEventListener('click', event => {
    const statusButton = event.target.closest('[data-ds-filter="status"]');
    if (statusButton) {
      state.filters.status = statusButton.dataset.value;
      render();
      return;
    }
    const action = event.target.closest('[data-ds-action]');
    if (!action) return;
    if (action.dataset.dsAction === 'refresh') load();
    if (action.dataset.dsAction === 'toggle-hub') {
      const storyId = action.dataset.storyId;
      state.expandedStoryId = state.expandedStoryId === storyId ? null : storyId;
      state.expandedStubId = null;
      render();
    }
    if (action.dataset.dsAction === 'toggle-stub') {
      const stubId = action.dataset.stubId;
      state.expandedStubId = state.expandedStubId === stubId ? null : stubId;
      render();
    }
  });

  mount.addEventListener('input', event => {
    const input = event.target.closest('[data-ds-input]');
    if (!input) return;
    state.filters[input.dataset.dsInput] = input.value;
    const cursor = input.selectionStart;
    render();
    const replacement = mount.querySelector(`[data-ds-input="${input.dataset.dsInput}"]`);
    replacement?.focus();
    if (replacement?.setSelectionRange && cursor !== null) replacement.setSelectionRange(cursor, cursor);
  });

  load();
})();
