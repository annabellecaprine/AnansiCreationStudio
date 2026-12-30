/**
 * Dashboard Projects data rules.
 *
 * Production ledger over Forge Projects. A Project is the live
 * assembled recipe; a Bot exists once a Character Card snapshot is frozen.
 * Phase is derived from linked Release visibility + Bot receipt, never
 * stored as a second status that can drift.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.AnansiDashboardProjectsData = api;
})(typeof window !== 'undefined' ? window : null, function () {
  const PHASES = [
    'Project only',
    'Private Testing',
    'Pre-Release Bot',
    'Released Bot',
    'Unlisted Bot',
    'Legacy Bot · snapshot unknown',
    'Snapshot saved · no Release'
  ];

  const time = value => {
    const parsed = Date.parse(value || '');
    return Number.isFinite(parsed) ? parsed : 0;
  };
  const byNewest = (a, b) =>
    time(b.exportedAt || b.createdAt || b.modifiedAt) -
    time(a.exportedAt || a.createdAt || a.modifiedAt);

  function latestReceipt(receipts, kind) {
    return (receipts || []).filter(r => r.kind === kind).sort(byNewest)[0] || null;
  }

  function derivePhase(release, botReceipt) {
    const visibility = String(release?.visibility || '').trim();
    if (!release) return botReceipt ? 'Snapshot saved · no Release' : 'Project only';
    if (/private/i.test(visibility)) return 'Private Testing';
    if (/pre-?release/i.test(visibility)) {
      return botReceipt ? 'Pre-Release Bot' : 'Legacy Bot · snapshot unknown';
    }
    if (/public/i.test(visibility)) {
      return botReceipt ? 'Released Bot' : 'Legacy Bot · snapshot unknown';
    }
    if (/unlisted|archived|retired/i.test(visibility)) {
      return botReceipt ? 'Unlisted Bot' : 'Legacy Bot · snapshot unknown';
    }
    return botReceipt ? 'Snapshot saved · no Release' : 'Project only';
  }

  function buildProjects({ projects = [], records = [], components = [], receipts = [], universes = [] } = {}) {
    const componentById = new Map(components.map(c => [c.id, c]));
    const recordById = new Map(records.map(r => [r.id, r]));
    const universeById = new Map(universes.map(u => [u.id, u]));
    const receiptsByProject = new Map();
    for (const receipt of receipts) {
      if (!receipt.projectId) continue;
      if (!receiptsByProject.has(receipt.projectId)) receiptsByProject.set(receipt.projectId, []);
      receiptsByProject.get(receipt.projectId).push(receipt);
    }

    return projects.map(project => {
      const projectReceipts = (receiptsByProject.get(project.id) || []).sort(byNewest);
      const lorebookReceipt = latestReceipt(projectReceipts, 'lorebook-export');
      const botReceipt = latestReceipt(projectReceipts, 'bot-freeze');
      const afterAction = projectReceipts.filter(r => r.kind === 'after-action');
      const release =
        recordById.get(project.linkedReleaseId) ||
        records.find(r => r.projectId === project.id && r.assetType !== 'story') ||
        null;
      const story =
        recordById.get(project.originStoryId) ||
        records.find(r => r.projectId === project.id && r.assetType === 'story') ||
        null;
      const staged = (project.componentIds || []).map(id => componentById.get(id) || null);
      const missingComponentIds = (project.componentIds || []).filter(id => !componentById.has(id));
      const universe = universeById.get(project.universeId) || null;
      const phase = derivePhase(release, botReceipt);
      return {
        ...project,
        name: project.name || 'Untitled Project',
        phase,
        release,
        story,
        universeName: universe?.name || project.universeId || '',
        staged,
        missingComponentIds,
        receipts: projectReceipts,
        lorebookReceipt,
        botReceipt,
        afterAction,
        lorebookState: !lorebookReceipt
          ? 'Unknown legacy'
          : lorebookReceipt.appliedAt
            ? 'Exported · applied'
            : 'Exported · not marked applied',
        botState: !botReceipt
          ? (release && !/private/i.test(release.visibility || '')
              ? 'Legacy Bot · snapshot unknown'
              : 'No frozen Bot snapshot')
          : `Bot v${botReceipt.version || 1} frozen${botReceipt.appliedAt ? ' · applied' : ' · not marked applied'}`
      };
    });
  }

  function filterProjects(projects, filters = {}) {
    const search = String(filters.search || '').trim().toLowerCase();
    let items = (projects || []).filter(project => {
      if (filters.phase && filters.phase !== 'all' && project.phase !== filters.phase) return false;
      if (!search) return true;
      const haystack = [
        project.name,
        project.phase,
        project.universeName,
        project.story?.name,
        project.release?.name,
        ...(project.staged || []).filter(Boolean).map(c => c.name)
      ].join(' ').toLowerCase();
      return haystack.includes(search);
    });
    const byName = (a, b) => a.name.localeCompare(b.name);
    const sorters = {
      'modified-desc': (a, b) => time(b.savedAt || b.modifiedAt) - time(a.savedAt || a.modifiedAt) || byName(a, b),
      'modified-asc': (a, b) => time(a.savedAt || a.modifiedAt) - time(b.savedAt || b.modifiedAt) || byName(a, b),
      'created-desc': (a, b) => time(b.createdAt) - time(a.createdAt) || byName(a, b),
      'name-asc': byName,
      'name-desc': (a, b) => byName(b, a),
      'parts-desc': (a, b) => (b.componentIds || []).length - (a.componentIds || []).length || byName(a, b),
      'receipts-desc': (a, b) => (b.receipts || []).length - (a.receipts || []).length || byName(a, b)
    };
    items.sort(sorters[filters.sort] || sorters['modified-desc']);
    return items;
  }

  function counts(projects) {
    const result = { all: projects.length };
    for (const phase of PHASES) result[phase] = projects.filter(p => p.phase === phase).length;
    result.unknownLegacy = projects.filter(p =>
      p.phase === 'Legacy Bot · snapshot unknown' || !p.lorebookReceipt
    ).length;
    result.withReceipts = projects.filter(p => p.receipts.length).length;
    return result;
  }


  function patchRecord(existing, patch, now = new Date().toISOString()) {
    const updated = { ...existing };
    for (const [key, value] of Object.entries(patch || {})) {
      if (value !== undefined) updated[key] = value;
    }
    updated.id = existing.id;
    if (existing.createdAt) updated.createdAt = existing.createdAt;
    updated.modifiedAt = now;
    updated.savedAt = now;
    return updated;
  }

  function normalizeAfterAction(input = {}) {
    const clean = value => String(value || '').trim();
    const traction = {};
    const allowed = {
      friction: ['wheelspin', 'traction', 'stalling'],
      momentum: ['stalls', 'builds', 'runs-away'],
      cast: ['distinct', 'blending', 'one-voice-dominates'],
      lorebook: ['missed', 'clean', 'over-firing'],
      agency: ['respected', 'crowded', 'dictated']
    };
    for (const [key, values] of Object.entries(allowed)) {
      if (values.includes(input.traction?.[key])) traction[key] = input.traction[key];
    }
    return {
      environment: clean(input.environment) || 'Forge playtest',
      model: clean(input.model),
      workedWell: clean(input.workedWell),
      couldBeBetter: clean(input.couldBeBetter),
      performance: clean(input.performance),
      nextChange: clean(input.nextChange),
      traction
    };
  }

  function hasFinding(note) {
    return !!(note.workedWell || note.couldBeBetter || note.performance ||
      note.nextChange || Object.keys(note.traction || {}).length);
  }

  return { PHASES, latestReceipt, derivePhase, buildProjects, filterProjects, counts, patchRecord, normalizeAfterAction, hasFinding };
});
