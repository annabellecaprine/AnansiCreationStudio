/**
 * Dashboard Stories — write slice.
 *
 * Reads and writes the existing same-origin Forge tracker_records store.
 * Vault components remain read-only here: Dashboard links and orders work,
 * Forge remains where Vault objects are built. Complete tracker records
 * are preserved on every write through stories-data.js.
 */
(function () {
  const Data = window.AnansiDashboardStoriesData;
  const mount = document.getElementById('dashboard-stories');
  if (!Data || !mount) return;

  const state = {
    loading: true, busy: false, error: '', notice: '',
    records: [], components: [], stories: [],
    filters: { status: 'Active', search: '', universe: 'all', priority: 'all', sort: 'readiness-desc', readyOnly: false },
    expandedStoryId: null, expandedStubId: null, dialog: null,
    busyPills: new Set(), linkDraft: new Set(), linkFilters: { search: '', category: 'all', universe: 'all' }
  };

  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[ch]));
  const nowISO = () => new Date().toISOString();
  const newId = () => window.crypto?.randomUUID
    ? window.crypto.randomUUID()
    : `dashboard-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const rawRecord = id => state.records.find(record => record.id === id) || null;
  const storyById = id => state.stories.find(story => story.id === id) || null;

  function requestResult(request) {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }
  function transactionDone(tx) {
    return new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted.'));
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
    if (!db) return { records: [], components: [], missingDatabase: true };
    try {
      const readStore = async name => {
        if (!db.objectStoreNames.contains(name)) return [];
        return requestResult(db.transaction(name, 'readonly').objectStore(name).getAll());
      };
      const [records, components] = await Promise.all([
        readStore('tracker_records'), readStore('vault_components')
      ]);
      return { records: records || [], components: components || [], missingDatabase: false };
    } finally { db.close(); }
  }
  async function writeTrackerRecords(records) {
    const db = await openForgeDB();
    if (!db) throw new Error('The Forge database does not exist on this origin yet.');
    try {
      if (!db.objectStoreNames.contains('tracker_records')) {
        throw new Error('Forge tracker_records store is missing on this origin.');
      }
      const tx = db.transaction('tracker_records', 'readwrite');
      const store = tx.objectStore('tracker_records');
      for (const record of records) store.put(record);
      await transactionDone(tx);
    } finally { db.close(); }
  }
  async function mutateTrackerRecord(id, mutator) {
    const db = await openForgeDB();
    if (!db) throw new Error('The Forge database does not exist on this origin yet.');
    try {
      const tx = db.transaction('tracker_records', 'readwrite');
      const store = tx.objectStore('tracker_records');
      const existing = await requestResult(store.get(id));
      if (!existing) {
        tx.abort();
        throw new Error('That record no longer exists. Refresh Stories and try again.');
      }
      const updated = mutator(existing);
      store.put(updated);
      await transactionDone(tx);
      return updated;
    } finally { db.close(); }
  }
  async function deleteTrackerRecord(id) {
    const db = await openForgeDB();
    if (!db) throw new Error('The Forge database does not exist on this origin yet.');
    try {
      const tx = db.transaction('tracker_records', 'readwrite');
      tx.objectStore('tracker_records').delete(id);
      await transactionDone(tx);
    } finally { db.close(); }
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
    const values = new Set();
    for (const story of state.stories) if (story.universe) values.add(story.universe);
    for (const record of state.records) if (record.universe) values.add(record.universe);
    for (const component of state.components) {
      const universe = component.tracker?.universe || component.universe;
      if (universe) values.add(universe);
    }
    return [...values].sort((a, b) => a.localeCompare(b));
  }
  function actionButton(label, action, attrs = '', className = '') {
    return `<button type="button" class="ds-btn ${className}" data-ds-action="${action}" ${attrs} ${state.busy ? 'disabled' : ''}>${esc(label)}</button>`;
  }
  const forgeBase = () => location.pathname.includes('/AnansiCreationStudio/') ? '/AnansiForge/' : '/forge/';
  const forgeStoryLink = (story, action, label) =>
    `<a class="ds-btn ds-forge" href="${forgeBase()}?dashboardStoryAction=${action}&storyId=${encodeURIComponent(story.id)}" target="_blank" rel="noreferrer">${esc(label)}</a>`;
  function pipelineHTML(story) {
    return `<div class="ds-pipeline">${Data.STORY_PIPELINE.map(step => {
      const done = Boolean(story.pipeline[step]);
      return `<button type="button" class="ds-step ${done ? 'done' : ''}" data-ds-action="toggle-pipeline" data-story-id="${esc(story.id)}" data-step="${step}" aria-pressed="${done}" title="Toggle ${esc(Data.STEP_LABELS[step])} — pipeline steps can be worked in any order" ${state.busy ? 'disabled' : ''}>${done ? '✓' : '○'} ${esc(Data.STEP_LABELS[step])}</button>`;
    }).join('')}</div>`;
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
      ${stub.status === 'open' ? `<div class="ds-hub-actions">
        ${actionButton('Edit stub', 'edit-stub', `data-stub-id="${esc(stub.id)}"`)}
        ${actionButton('Delete stub', 'delete-stub', `data-stub-id="${esc(stub.id)}"`, 'ds-danger')}
        <span class="muted">Build in Vault remains in Forge, where the ticket stub closes into its receipt.</span>
      </div>` : ''}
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
          ${actionButton('+ Concept', 'new-concept', `data-story-id="${esc(story.id)}"`, 'ds-primary')}
          ${actionButton('Bulk cast', 'bulk-cast', `data-story-id="${esc(story.id)}"`)}
          ${actionButton('Manage linked assets', 'manage-links', `data-story-id="${esc(story.id)}"`)}
          ${actionButton('Export Brief', 'export-brief', `data-story-id="${esc(story.id)}"`)}
          <button type="button" data-ds-action="toggle-hub" data-story-id="${esc(story.id)}">Close Hub</button>
        </div>
      </div>
      ${story.notes ? `<div class="ds-notes">${esc(story.notes)}</div>` : '<p class="muted">No premise or notes recorded.</p>'}
      ${related.missingIds.length ? `<div class="ds-warning">Warning: ${related.missingIds.length} linked Vault asset reference(s) no longer exist. They are preserved until you remove them in Manage linked assets.</div>` : ''}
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
        ${actionButton('Spawn Release', 'spawn-release', `data-story-id="${esc(story.id)}"`, 'ds-primary')}
        ${forgeStoryLink(story,'create-project','Create Project ↗ Forge')}
        ${story.linkedVaultIds.length ? forgeStoryLink(story,'ensemble',`Ensemble: this Story (${story.linkedVaultIds.length}) ↗ Forge`) : ''}
        ${actionButton('Edit Metadata', 'edit-story', `data-story-id="${esc(story.id)}"`)}
        ${actionButton(story.status === 'Archived' ? 'Reactivate' : 'Archive', 'toggle-archive', `data-story-id="${esc(story.id)}"`)}
      </div>
    </section></td></tr>`;
  }

  function rowHTML(story) {
    const related = Data.relatedAssets(story, state.records, state.components);
    const releases = Data.storyReleases(state.records, story);
    const expanded = state.expandedStoryId === story.id;
    return `<tr class="ds-story-row" aria-expanded="${expanded}">
      <td><input type="checkbox" disabled title="Bulk Story actions arrive later" aria-label="Select ${esc(story.name)}"></td>
      <td><button type="button" class="ds-name" data-ds-action="toggle-hub" data-story-id="${esc(story.id)}" aria-expanded="${expanded}">${expanded ? '⌄' : '›'} ${esc(story.name)}</button></td>
      <td><span class="ds-badge">${esc(story.status)}</span></td>
      <td>${esc(story.universe || '—')}</td>
      <td>${story.linkedVaultIds.length} linked${related.openStubs.length ? ` · <span class="ds-badge ds-open-badge">${related.openStubs.length} open stub${related.openStubs.length === 1 ? '' : 's'}</span>` : ''}</td>
      <td>${releases.length}</td>
      <td>${esc(story.priority || '—')}</td>
      <td>${pipelineHTML(story)}</td>
      <td><strong>${Math.round(Data.readiness(story) * 100)}%</strong></td>
      <td><div class="ds-actions">
        ${actionButton('Spawn', 'spawn-release', `data-story-id="${esc(story.id)}"`, 'ds-primary')}
        ${forgeStoryLink(story,'create-project','Create Project ↗ Forge')}
        <button type="button" data-ds-action="toggle-hub" data-story-id="${esc(story.id)}">${expanded ? 'Close Hub' : 'Hub'}</button>
        ${actionButton('Edit', 'edit-story', `data-story-id="${esc(story.id)}"`)}
        ${actionButton(story.status === 'Archived' ? 'Reactivate' : 'Archive', 'toggle-archive', `data-story-id="${esc(story.id)}"`)}
      </div></td>
    </tr>${expanded ? hubHTML(story) : ''}`;
  }

  function universeField(value) {
    return `<label>Universe
      <input name="universe" list="ds-universes" value="${esc(value || '')}" placeholder="—" autocomplete="off" data-1p-ignore="true" data-lpignore="true" data-bwignore="true">
    </label>
    <datalist id="ds-universes">${universes().map(universe => `<option value="${esc(universe)}"></option>`).join('')}</datalist>`;
  }
  function priorityField(value) {
    return `<label>Priority
      <select name="priority">
        <option value="">—</option>
        ${['P1', 'P2', 'P3', 'P4'].map(priority => `<option value="${priority}" ${value === priority ? 'selected' : ''}>${priority}</option>`).join('')}
      </select>
    </label>`;
  }
  function categoryField(value) {
    const categories = [...Data.STUB_CATEGORIES];
    if (value && !categories.includes(value)) categories.push(value);
    return `<label>Category
      <select name="intendedCategory">
        ${categories.map(category => `<option value="${esc(category)}" ${value === category ? 'selected' : ''}>${esc(Data.CATEGORY_LABELS[category] || category)}</option>`).join('')}
      </select>
    </label>`;
  }
  function dialogShell(title, body, saveLabel) {
    return `<div class="ds-dialog-backdrop" data-ds-dialog-backdrop>
      <section class="ds-dialog" role="dialog" aria-modal="true" aria-label="${esc(title)}">
        <div class="ds-dialog-head">
          <h3>${esc(title)}</h3>
          <button type="button" data-ds-action="close-dialog" aria-label="Close dialog">×</button>
        </div>
        <form data-ds-form="${esc(state.dialog.type)}">
          ${body}
          <div class="ds-dialog-actions">
            <button type="button" data-ds-action="close-dialog">Cancel</button>
            <button type="submit" class="ds-primary" ${state.busy ? 'disabled' : ''}>${esc(saveLabel)}</button>
          </div>
        </form>
      </section>
    </div>`;
  }

  function storyDialogHTML() {
    const story = state.dialog.storyId ? rawRecord(state.dialog.storyId) : null;
    const isNew = !story;
    return dialogShell(isNew ? 'New Story' : `Edit Story: ${story.name}`, `
      <label>Name
        <input name="name" required value="${esc(story?.name || '')}" placeholder="Story name…" autocomplete="off" data-1p-ignore="true" data-lpignore="true" data-bwignore="true">
      </label>
      <div class="ds-form-grid">
        ${universeField(story?.universe)}
        ${priorityField(story?.priority)}
        <label>Status
          <select name="status">
            ${Data.STORY_STATUSES.map(status => `<option value="${status}" ${(story?.status || 'Active') === status ? 'selected' : ''}>${status}</option>`).join('')}
          </select>
        </label>
      </div>
      <label>Project / Group
        <input name="project" value="${esc(story?.project || '')}" placeholder="e.g. Young Justice" autocomplete="off" data-1p-ignore="true" data-lpignore="true" data-bwignore="true">
      </label>
      <label>Tags (comma separated)
        <input name="tags" value="${esc((story?.tags || []).join(', '))}" placeholder="e.g. hero, DC, tested" autocomplete="off" data-1p-ignore="true" data-lpignore="true" data-bwignore="true">
      </label>
      <label>Premise / Notes
        <textarea name="notes" rows="6">${esc(story?.notes || '')}</textarea>
      </label>
    `, isNew ? 'Create Story' : 'Save Story');
  }

  function conceptDialogHTML() {
    const stub = state.dialog.stubId ? rawRecord(state.dialog.stubId) : null;
    const originLabel = stub?.originLabel || state.dialog.originLabel || 'Story';
    return dialogShell(stub ? `Edit Concept Stub: ${stub.name}` : 'New Concept Stub', `
      <label>Name
        <input name="name" required value="${esc(stub?.name || '')}" placeholder="e.g. Kamala Khan" autocomplete="off" data-1p-ignore="true" data-lpignore="true" data-bwignore="true">
      </label>
      <div class="ds-form-grid">
        ${categoryField(stub?.intendedCategory || 'character')}
        ${universeField(stub?.universe || state.dialog.universe)}
        ${priorityField(stub?.priority)}
      </div>
      <div class="ds-form-grid">
        <label>Task
          <input name="task" value="${esc(stub?.task || stub?.project || '')}" placeholder="e.g. ExpandedCast, ArtIdea" autocomplete="off" data-1p-ignore="true" data-lpignore="true" data-bwignore="true">
        </label>
        <label>Origin
          <input value="${esc(originLabel)}" readonly title="Set automatically from where Concept was clicked">
        </label>
      </div>
      <label>Tags (comma separated)
        <input name="tags" value="${esc((stub?.tags || []).join(', '))}" placeholder="e.g. hero, Marvel" autocomplete="off" data-1p-ignore="true" data-lpignore="true" data-bwignore="true">
      </label>
      <label>Notes
        <textarea name="notes" rows="5" placeholder="Why does this stub exist? What does the builder need to know?">${esc(stub?.notes || '')}</textarea>
      </label>
    `, stub ? 'Save Stub' : 'Create Stub');
  }

  function bulkCastDialogHTML() {
    return dialogShell('Bulk cast — Concept Stubs', `
      <p class="muted">Set shared metadata once, then list every name below — one per line or comma-separated. Each name becomes its own UUID-tracked Concept Stub.</p>
      <div class="ds-form-grid">
        ${categoryField('character')}
        ${universeField(state.dialog.universe)}
        ${priorityField(null)}
      </div>
      <div class="ds-form-grid">
        <label>Task
          <input name="task" placeholder="e.g. ExpandedCast" autocomplete="off" data-1p-ignore="true" data-lpignore="true" data-bwignore="true">
        </label>
        <label>Origin
          <input value="${esc(state.dialog.originLabel || 'Story')}" readonly title="Set automatically from where Bulk cast was clicked">
        </label>
      </div>
      <label>Tags (shared, comma separated)
        <input name="tags" placeholder="e.g. hero, DC, tested" autocomplete="off" data-1p-ignore="true" data-lpignore="true" data-bwignore="true">
      </label>
      <label>Names
        <textarea name="names" rows="7" required placeholder="Robin&#10;Superboy&#10;Aqualad&#10;Kid Flash&#10;Artemis"></textarea>
      </label>
      <label>Shared notes
        <textarea name="notes" rows="3" placeholder="Optional context carried onto every stub"></textarea>
      </label>
    `, 'Create Cast Stubs');
  }

  function linkDialogHTML() {
    const story = storyById(state.dialog.storyId);
    if (!story) return '';
    const componentIds = new Set(state.components.map(component => component.id));
    const missingIds = [...state.linkDraft].filter(id => !componentIds.has(id));
    const search = state.linkFilters.search.trim().toLowerCase();
    const visible = state.components
      .filter(component => state.linkFilters.category === 'all' || component.category === state.linkFilters.category)
      .filter(component => state.linkFilters.universe === 'all' ||
        (component.tracker?.universe || component.universe || '') === state.linkFilters.universe)
      .filter(component => !search || String(component.name || '').toLowerCase().includes(search))
      .sort((a, b) =>
        String(Data.CATEGORY_LABELS[a.category] || a.category).localeCompare(String(Data.CATEGORY_LABELS[b.category] || b.category)) ||
        String(a.name || '').localeCompare(String(b.name || '')));
    const categories = [...new Set(state.components.map(component => component.category).filter(Boolean))]
      .sort((a, b) => String(Data.CATEGORY_LABELS[a] || a).localeCompare(String(Data.CATEGORY_LABELS[b] || b)));
    return dialogShell(`Manage linked assets: ${story.name}`, `
      <p class="muted">Choose the Vault objects this Story claims. Saving preserves every other field on the complete Story record.</p>
      <div class="ds-form-grid">
        <label>Search
          <input type="search" data-ds-link-filter="search" value="${esc(state.linkFilters.search)}" placeholder="Search Vault assets…" autocomplete="off" data-1p-ignore="true" data-lpignore="true" data-bwignore="true">
        </label>
        <label>Category
          <select data-ds-link-filter="category">
            <option value="all">All categories</option>
            ${categories.map(category => `<option value="${esc(category)}" ${state.linkFilters.category === category ? 'selected' : ''}>${esc(Data.CATEGORY_LABELS[category] || category)}</option>`).join('')}
          </select>
        </label>
        <label>Universe
          <select data-ds-link-filter="universe">
            <option value="all">All universes</option>
            ${universes().map(universe => `<option value="${esc(universe)}" ${state.linkFilters.universe === universe ? 'selected' : ''}>${esc(universe)}</option>`).join('')}
          </select>
        </label>
      </div>
      <p><strong data-ds-link-count>${state.linkDraft.size} linked</strong> <span class="muted">· showing ${visible.length} of ${state.components.length} Vault assets</span></p>
      ${missingIds.length ? `<div class="ds-warning">
        <strong>Missing references (${missingIds.length})</strong>
        <p>These UUIDs no longer resolve to Vault objects. Leave checked to preserve them; uncheck to remove them when saving.</p>
        ${missingIds.map(id => `<label class="ds-link-row"><input type="checkbox" data-ds-link-id="${esc(id)}" checked> <span>Missing Vault UUID · ${esc(id)}</span></label>`).join('')}
      </div>` : ''}
      <div class="ds-link-list">
        ${visible.length ? visible.map(component => {
          const universe = component.tracker?.universe || component.universe || '';
          const role = component.tracker?.role || '';
          return `<label class="ds-link-row">
            <input type="checkbox" data-ds-link-id="${esc(component.id)}" ${state.linkDraft.has(component.id) ? 'checked' : ''}>
            <span><strong>${esc(component.name || 'Unnamed asset')}</strong>
              <span class="muted"> · ${esc(Data.CATEGORY_LABELS[component.category] || component.category || 'Asset')}${universe ? ` · ${esc(universe)}` : ''}${role ? ` · ${esc(role)}` : ''}</span>
            </span>
          </label>`;
        }).join('') : '<p class="muted">No Vault assets match these filters.</p>'}
      </div>
    `, 'Save linked assets');
  }

  function deleteStubDialogHTML() {
    const stub = rawRecord(state.dialog.stubId);
    if (!stub) return '';
    return dialogShell(`Delete Concept Stub: ${stub.name}`, `
      <p>Delete this open stub?</p>
      <p class="muted">Origin: ${esc(stub.originLabel || 'Story')} · Task: ${esc(stub.task || stub.project || '—')} · Stub UUID: ${esc(stub.id)}</p>
      <p class="muted">Built ticket stubs are receipts and cannot be deleted here. This open stub has not been built yet.</p>
    `, 'Delete stub');
  }

  function spawnDialogHTML() {
    const story = storyById(state.dialog.storyId);
    if (!story) return '';
    const label = `Release #${(story.releaseIds || []).length + 1}`;
    return dialogShell(`Spawn Release: ${story.name}`, `
      <p class="muted">Creates the Release in Launchpad, links it back to this Story, and marks the Story Promoted. Universe, priority, tags, notes, linked assets, and Concept/Bio/Init Msg pipeline carry over.</p>
      <label>Iteration label
        <input name="iterationLabel" required value="${esc(label)}" autocomplete="off">
      </label>`, '🚀 Spawn Release');
  }

  function briefDialogHTML() {
    const story = storyById(state.dialog.storyId);
    if (!story) return '';
    const md = Data.storyBrief(story, state.records, state.components);
    return `<div class="ds-dialog-backdrop" data-ds-dialog-backdrop>
      <section class="ds-dialog ds-dialog-wide" role="dialog" aria-modal="true" aria-label="Story Brief">
        <div class="ds-dialog-head"><h3>📄 Story Brief: ${esc(story.name)}</h3>
        <button type="button" data-ds-action="close-dialog" aria-label="Close dialog">×</button></div>
        <p class="muted">Markdown ready to copy or download.</p>
        <textarea class="ds-brief" rows="18" readonly>${esc(md)}</textarea>
        <div class="ds-dialog-actions">
          <button type="button" data-ds-action="copy-brief" data-story-id="${esc(story.id)}">📋 Copy to Clipboard</button>
          <button type="button" class="ds-primary" data-ds-action="download-brief" data-story-id="${esc(story.id)}">💾 Download .md</button>
          <button type="button" data-ds-action="close-dialog">Close</button>
        </div>
      </section></div>`;
  }

  function dialogHTML() {
    if (!state.dialog) return '';
    if (state.dialog.type === 'story') return storyDialogHTML();
    if (state.dialog.type === 'concept') return conceptDialogHTML();
    if (state.dialog.type === 'bulk-cast') return bulkCastDialogHTML();
    if (state.dialog.type === 'links') return linkDialogHTML();
    if (state.dialog.type === 'delete-stub') return deleteStubDialogHTML();
    if (state.dialog.type === 'spawn') return spawnDialogHTML();
    if (state.dialog.type === 'brief') return briefDialogHTML();
    return '';
  }

  function render() {
    const scrollX = window.scrollX || 0;
    const scrollY = window.scrollY || 0;
    const oldTableWrap = mount.querySelector('.ds-table-wrap');
    const tableScrollLeft = oldTableWrap?.scrollLeft || 0;
    const tableScrollTop = oldTableWrap?.scrollTop || 0;
    const tally = counts();
    const visible = Data.filterStories(state.stories, state.filters);
    const statusPill = (value, label) =>
      `<button type="button" class="ds-pill" data-ds-filter="status" data-value="${value}" aria-pressed="${state.filters.status === value}">${label} (${tally[value]})</button>`;
    mount.innerHTML = `<div class="ds-shell">
      <div class="ds-head">
        <div>
          <h2>Stories</h2>
          <p class="muted">Possibilities, ingredients, and open orders.</p>
        </div>
        <div class="ds-source">Source: <strong>Forge tracker records</strong> · same origin</div>
      </div>
      <div class="ds-statusbar" aria-label="Story status filter">
        ${statusPill('Active', 'Active')}
        ${statusPill('Promoted', 'Promoted')}
        ${statusPill('Archived', 'Archived')}
        ${statusPill('all', 'All Stories')}
        <button type="button" class="ds-ready" data-ds-action="toggle-ready" aria-pressed="${state.filters.readyOnly}" title="Active Stories only: readiness at least 75%, at least 2 linked Vault assets, or Concept + Init Msg complete">● Ready to Spawn (${tally.ready})</button>
      </div>
      <div class="ds-tools">
        ${actionButton('+ Story', 'new-story', '', 'ds-primary')}
        ${actionButton('+ Concept', 'new-concept')}
        ${actionButton('Bulk cast', 'bulk-cast')}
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
          <option value="updated-desc" ${state.filters.sort === 'updated-desc' ? 'selected' : ''}>Sort: Most recently updated</option>
          <option value="updated-asc" ${state.filters.sort === 'updated-asc' ? 'selected' : ''}>Sort: Least recently updated</option>
          <option value="created-desc" ${state.filters.sort === 'created-desc' ? 'selected' : ''}>Sort: Newest created</option>
          <option value="created-asc" ${state.filters.sort === 'created-asc' ? 'selected' : ''}>Sort: Oldest created</option>
          <option value="readiness-desc" ${state.filters.sort === 'readiness-desc' ? 'selected' : ''}>Sort: Readiness high → low</option>
          <option value="readiness-asc" ${state.filters.sort === 'readiness-asc' ? 'selected' : ''}>Sort: Readiness low → high</option>
          <option value="priority" ${state.filters.sort === 'priority' ? 'selected' : ''}>Sort: Priority</option>
          <option value="name-asc" ${state.filters.sort === 'name-asc' ? 'selected' : ''}>Sort: Name A → Z</option>
          <option value="name-desc" ${state.filters.sort === 'name-desc' ? 'selected' : ''}>Sort: Name Z → A</option>
          <option value="linked-desc" ${state.filters.sort === 'linked-desc' ? 'selected' : ''}>Sort: Most linked assets</option>
          <option value="releases-desc" ${state.filters.sort === 'releases-desc' ? 'selected' : ''}>Sort: Most releases</option>
        </select>
        <button type="button" data-ds-action="refresh" ${state.busy ? 'disabled' : ''}>Refresh</button>
      </div>
      ${state.notice ? `<div class="ds-notice" role="status">${esc(state.notice)}</div>` : ''}
      ${state.loading ? '<div class="ds-message"><h3>Loading live Stories…</h3><p class="muted">Reading tracker records and Vault assets from this origin.</p></div>' : ''}
      ${state.error ? `<div class="ds-message"><h3>Stories could not be completed</h3><p>${esc(state.error)}</p><p class="muted">Open Forge on this same origin once, then refresh Stories.</p></div>` : ''}
      ${!state.loading && state.stories.length === 0 ? '<div class="ds-message"><h3>No Stories found</h3><p class="muted">No story tracker records exist in the Forge database on this origin yet. Use + Story to create the first one.</p></div>' : ''}
      ${!state.loading && state.stories.length > 0 ? `<div class="ds-table-wrap"><table class="ds-table">
        <thead><tr><th></th><th>Story / Hub</th><th>Status</th><th>Universe</th><th>Assets</th><th>Releases</th><th>Priority</th><th>Pipeline</th><th>Ready</th><th>Actions</th></tr></thead>
        <tbody>${visible.length ? visible.map(rowHTML).join('') : '<tr><td colspan="10" class="ds-empty">No Stories match these filters.</td></tr>'}</tbody>
      </table></div>` : ''}
      ${dialogHTML()}
    </div>`;
    const tableWrap = mount.querySelector('.ds-table-wrap');
    if (tableWrap) {
      tableWrap.scrollLeft = tableScrollLeft;
      tableWrap.scrollTop = tableScrollTop;
    }
    window.scrollTo(scrollX, scrollY);
    if (state.dialog?.focusFirst) {
      state.dialog.focusFirst = false;
      mount.querySelector('.ds-dialog input:not([readonly]), .ds-dialog textarea, .ds-dialog select')?.focus({ preventScroll: true });
    }
  }

  async function load(options = {}) {
    if (!options.quiet) state.loading = true;
    if (!options.keepError) state.error = '';
    render();
    try {
      const result = await readForgeStores();
      state.records = result.records;
      state.components = result.components;
      state.stories = result.records.map(Data.normalizeStory).filter(Boolean);
      if (result.missingDatabase) state.error = 'The Forge database does not exist on this origin yet.';
      if (state.expandedStoryId && !storyById(state.expandedStoryId)) {
        state.expandedStoryId = null;
        state.expandedStubId = null;
      }
    } catch (error) {
      state.error = error?.message || String(error);
      if (!options.quiet) {
        state.records = [];
        state.components = [];
        state.stories = [];
      }
    } finally {
      state.loading = false;
      render();
    }
  }

  function showNotice(message, isError = false) {
    state.notice = isError ? '' : message;
    state.error = isError ? message : '';
    let notice = mount.querySelector('.ds-notice');
    if (!notice) {
      notice = document.createElement('div');
      notice.className = 'ds-notice';
      notice.setAttribute('role', 'status');
      mount.querySelector('.ds-shell')?.appendChild(notice);
    }
    notice.classList.toggle('ds-notice-error', isError);
    notice.textContent = message;
  }

  function paintPipelinePill(button, story, step) {
    const done = Boolean(story.pipeline?.[step]);
    button.classList.toggle('done', done);
    button.setAttribute('aria-pressed', String(done));
    button.textContent = `${done ? '✓' : '○'} ${Data.STEP_LABELS[step]}`;
    const row = button.closest('tr');
    const readinessCell = row?.querySelector('td:nth-child(9) strong');
    if (readinessCell) readinessCell.textContent = `${Math.round(Data.readiness(story) * 100)}%`;
    const hubBadge = row?.nextElementSibling?.querySelector('.ds-meta .ds-badge:last-child');
    if (hubBadge && hubBadge.textContent.includes('% ready')) {
      hubBadge.textContent = `${Math.round(Data.readiness(story) * 100)}% ready`;
    }
    const readyButton = mount.querySelector('[data-ds-action="toggle-ready"]');
    if (readyButton) readyButton.textContent = `● Ready to Spawn (${counts().ready})`;
  }

  async function togglePipelineInPlace(button, storyId, step) {
    const key = `${storyId}:${step}`;
    if (state.busyPills.has(key)) return;
    const story = storyById(storyId);
    if (!story) return;
    const previous = Boolean(story.pipeline?.[step]);
    state.busyPills.add(key);
    button.setAttribute('aria-disabled', 'true');
    // Optimistic in-place update: no table re-render, no re-sort, no
    // focus loss, and therefore no scroll jump. The row stays exactly
    // where Bradley clicked it until he refreshes or changes sort.
    story.pipeline = { ...story.pipeline, [step]: !previous };
    paintPipelinePill(button, story, step);
    try {
      const updated = await mutateTrackerRecord(storyId, existing =>
        Data.togglePipeline(existing, step, { now: nowISO() }));
      const recordIndex = state.records.findIndex(record => record.id === storyId);
      if (recordIndex >= 0) state.records[recordIndex] = updated;
      const normalized = Data.normalizeStory(updated);
      const storyIndex = state.stories.findIndex(item => item.id === storyId);
      if (storyIndex >= 0 && normalized) state.stories[storyIndex] = normalized;
      paintPipelinePill(button, normalized || story, step);
      showNotice(`${story.name}: ${Data.STEP_LABELS[step]} ${previous ? 'cleared' : 'marked done'}.`);
    } catch (error) {
      story.pipeline = { ...story.pipeline, [step]: previous };
      paintPipelinePill(button, story, step);
      showNotice(error?.message || String(error), true);
    } finally {
      state.busyPills.delete(key);
      button.removeAttribute('aria-disabled');
    }
  }


  async function perform(successNotice, work) {
    if (state.busy) return;
    state.busy = true;
    state.error = '';
    state.notice = '';
    render();
    try {
      await work();
      state.dialog = null;
      state.notice = successNotice;
      await load({ quiet: true });
    } catch (error) {
      state.error = error?.message || String(error);
      render();
    } finally {
      state.busy = false;
      render();
    }
  }

  function openDialog(dialog) {
    state.dialog = { ...dialog, focusFirst: true };
    state.error = '';
    render();
  }
  function conceptContext(storyId) {
    const story = storyId ? storyById(storyId) : null;
    return story
      ? { originKind: 'story', originLabel: `Story: ${story.name}`, originStoryId: story.id, universe: story.universe || '' }
      : { originKind: 'story', originLabel: 'Story', originStoryId: null, universe: '' };
  }

  mount.addEventListener('click', event => {
    if (event.target.matches('[data-ds-dialog-backdrop]')) {
      state.dialog = null;
      render();
      return;
    }
    const statusButton = event.target.closest('[data-ds-filter="status"]');
    if (statusButton) {
      state.filters.status = statusButton.dataset.value;
      if (state.filters.status !== 'Active' && state.filters.status !== 'all') {
        state.filters.readyOnly = false;
      }
      render();
      return;
    }
    const action = event.target.closest('[data-ds-action]');
    if (!action || action.disabled) return;
    const storyId = action.dataset.storyId || null;
    const stubId = action.dataset.stubId || null;
    switch (action.dataset.dsAction) {
      case 'refresh': load(); break;
      case 'toggle-ready':
        state.filters.readyOnly = !state.filters.readyOnly;
        if (state.filters.readyOnly && state.filters.status !== 'Active' && state.filters.status !== 'all') {
          state.filters.status = 'Active';
        }
        render();
        break;
      case 'toggle-hub':
        state.expandedStoryId = state.expandedStoryId === storyId ? null : storyId;
        state.expandedStubId = null;
        render();
        break;
      case 'toggle-stub':
        state.expandedStubId = state.expandedStubId === stubId ? null : stubId;
        render();
        break;
      case 'close-dialog':
        state.dialog = null;
        render();
        break;
      case 'new-story': openDialog({ type: 'story' }); break;
      case 'edit-story': openDialog({ type: 'story', storyId }); break;
      case 'new-concept': openDialog({ type: 'concept', ...conceptContext(storyId) }); break;
      case 'bulk-cast': openDialog({ type: 'bulk-cast', ...conceptContext(storyId) }); break;
      case 'edit-stub': openDialog({ type: 'concept', stubId }); break;
      case 'delete-stub': openDialog({ type: 'delete-stub', stubId }); break;
      case 'manage-links': {
        const story = storyById(storyId);
        state.linkDraft = new Set(story?.linkedVaultIds || []);
        state.linkFilters = { search: '', category: 'all', universe: 'all' };
        openDialog({ type: 'links', storyId });
        break;
      }
      case 'toggle-pipeline':
        togglePipelineInPlace(action, storyId, action.dataset.step);
        break;
      case 'spawn-release': openDialog({ type:'spawn', storyId }); break;
      case 'export-brief': openDialog({ type:'brief', storyId }); break;
      case 'copy-brief': {
        const story = storyById(storyId);
        if (story) navigator.clipboard?.writeText(Data.storyBrief(story,state.records,state.components))
          .then(()=>showNotice('📄 Story Brief copied to clipboard!'))
          .catch(err=>showNotice(err.message,true));
        break;
      }
      case 'download-brief': {
        const story = storyById(storyId);
        if (story) {
          const md = Data.storyBrief(story,state.records,state.components);
          const fileName = `${story.name.toLowerCase().replace(/[^a-z0-9]/g,'_')}_brief.md`;
          const url = URL.createObjectURL(new Blob([md],{type:'text/markdown;charset=utf-8'}));
          const a = document.createElement('a'); a.href=url; a.download=fileName;
          document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
          showNotice(`💾 Downloaded ${fileName}`);
        }
        break;
      }
      case 'toggle-archive': {
        const story = storyById(storyId);
        const nextStatus = story?.status === 'Archived' ? 'Active' : 'Archived';
        perform(`${story?.name || 'Story'} ${nextStatus === 'Archived' ? 'archived' : 'reactivated'}.`, async () => {
          await mutateTrackerRecord(storyId, existing =>
            Data.prepareTrackerRecord({ ...existing, status: nextStatus }, { now: nowISO() }));
        });
        break;
      }
    }
  });

  mount.addEventListener('submit', event => {
    const form = event.target.closest('[data-ds-form]');
    if (!form) return;
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(form).entries());
    const dialog = state.dialog;
    if (!dialog) return;

    if (dialog.type === 'story') {
      const existing = dialog.storyId ? rawRecord(dialog.storyId) : null;
      perform(existing ? `${fields.name} saved.` : `${fields.name} created.`, async () => {
        if (existing) {
          await mutateTrackerRecord(existing.id, current =>
            Data.withStoryFields(current, fields, { now: nowISO() }));
        } else {
          const record = Data.withStoryFields({
            assetType: 'story', linkedVaultIds: [], releaseIds: [],
            pipeline: Data.defaultPipeline('story')
          }, fields, { id: newId(), now: nowISO() });
          await writeTrackerRecords([record]);
          state.expandedStoryId = record.id;
          if (state.filters.status !== 'all') state.filters.status = record.status;
        }
      });
    }

    if (dialog.type === 'spawn') {
      const story = rawRecord(dialog.storyId);
      perform(`🚀 Release spawned from ${story?.name || 'Story'} — see Launchpad.`, async () => {
        if (!story) throw new Error('Story record not found.');
        const { release, updatedStory } = Data.spawnRelease(story, fields.iterationLabel, { id:newId(), now:nowISO() });
        await writeTrackerRecords([release, updatedStory]);
        state.expandedStoryId = story.id;
        if (state.filters.status === 'Active') state.filters.status = 'Promoted';
      });
    }

    if (dialog.type === 'concept') {
      const existing = dialog.stubId ? rawRecord(dialog.stubId) : null;
      perform(existing ? `${fields.name} stub saved.` : `${fields.name} stub created.`, async () => {
        if (existing) {
          await mutateTrackerRecord(existing.id, current =>
            Data.withStubFields(current, fields, { now: nowISO() }));
          state.expandedStubId = existing.id;
        } else {
          const record = Data.withStubFields({
            assetType: 'concept_stub',
            originKind: dialog.originKind || 'story',
            originLabel: dialog.originLabel || 'Story',
            originStoryId: dialog.originStoryId || null,
            linkedVaultIds: [], pipeline: Data.defaultPipeline('concept_stub')
          }, fields, { id: newId(), now: nowISO() });
          await writeTrackerRecords([record]);
          if (record.originStoryId) {
            state.expandedStoryId = record.originStoryId;
            state.expandedStubId = record.id;
          }
        }
      });
    }

    if (dialog.type === 'bulk-cast') {
      const names = Data.parseNames(fields.names);
      if (!names.length) {
        state.error = 'Enter at least one name for Bulk cast.';
        render();
        return;
      }
      perform(`${names.length} Concept Stub${names.length === 1 ? '' : 's'} created.`, async () => {
        const now = nowISO();
        const records = names.map(name => Data.withStubFields({
          assetType: 'concept_stub',
          originKind: dialog.originKind || 'story',
          originLabel: dialog.originLabel || 'Story',
          originStoryId: dialog.originStoryId || null,
          linkedVaultIds: [], pipeline: Data.defaultPipeline('concept_stub')
        }, { ...fields, name }, { id: newId(), now }));
        await writeTrackerRecords(records);
        if (dialog.originStoryId) state.expandedStoryId = dialog.originStoryId;
      });
    }

    if (dialog.type === 'links') {
      const story = storyById(dialog.storyId);
      perform(`${story?.name || 'Story'} linked assets saved (${state.linkDraft.size}).`, async () => {
        await mutateTrackerRecord(dialog.storyId, existing =>
          Data.withLinkedVaultIds(existing, [...state.linkDraft], { now: nowISO() }));
      });
    }

    if (dialog.type === 'delete-stub') {
      const stub = rawRecord(dialog.stubId);
      perform(`${stub?.name || 'Stub'} deleted.`, async () => {
        if (stub?.promotedToVaultId) {
          throw new Error('Built ticket stubs are receipts and cannot be deleted here.');
        }
        await deleteTrackerRecord(dialog.stubId);
        if (state.expandedStubId === dialog.stubId) state.expandedStubId = null;
      });
    }
  });

  mount.addEventListener('change', event => {
    const link = event.target.closest('[data-ds-link-id]');
    if (!link) return;
    if (link.checked) state.linkDraft.add(link.dataset.dsLinkId);
    else state.linkDraft.delete(link.dataset.dsLinkId);
    const count = mount.querySelector('[data-ds-link-count]');
    if (count) count.textContent = `${state.linkDraft.size} linked`;
  });

  mount.addEventListener('input', event => {
    const linkFilter = event.target.closest('[data-ds-link-filter]');
    if (linkFilter) {
      state.linkFilters[linkFilter.dataset.dsLinkFilter] = linkFilter.value;
      const cursor = linkFilter.selectionStart;
      render();
      const replacement = mount.querySelector(`[data-ds-link-filter="${linkFilter.dataset.dsLinkFilter}"]`);
      replacement?.focus();
      if (replacement?.setSelectionRange && cursor !== null) replacement.setSelectionRange(cursor, cursor);
      return;
    }
    const input = event.target.closest('[data-ds-input]');
    if (!input) return;
    state.filters[input.dataset.dsInput] = input.value;
    const cursor = input.selectionStart;
    render();
    const replacement = mount.querySelector(`[data-ds-input="${input.dataset.dsInput}"]`);
    replacement?.focus();
    if (replacement?.setSelectionRange && cursor !== null) replacement.setSelectionRange(cursor, cursor);
  });

  mount.addEventListener('keydown', event => {
    if (event.key === 'Escape' && state.dialog) {
      state.dialog = null;
      render();
    }
  });

  load();
})();
