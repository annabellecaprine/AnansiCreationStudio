/**
 * Dashboard Launchpad data — pure normalization over Forge Release records.
 * Creator declaration moves sections; pills/receipts warn, never gate.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.AnansiLaunchpadData = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  const STEPS = [
    ['staged','Staged'],['bio','Bio'],['scenario','Scenario'],['initialMessage','Init Msg'],
    ['personalityLocked','Personality'],['thumbnail','Thumbnail'],['banner','Banner'],['tagsDone','Tags'],
    ['initialTest','Test 1'],['regressionTest','Regression'],['finalPolish','Polish'],['ready','Ready']
  ];
  const SECTIONS = [
    ['ready','Ready for Public Launch','Scheduled, or held while you decide order'],
    ['progress','In Progress','Story got serious; runway has begun'],
    ['testing','In Testing (Private Build)','Private testing phase'],
    ['released','Released','Public'],
    ['archived','Archived / Retired','Archived']
  ];

  function todayString(date = new Date()) {
    const pad = n => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  }

  function sectionFor(release, today = todayString()) {
    if (release.status === 'Archived') return 'archived';
    if (release.visibility === 'Public' || release.visibility === 'Unlisted') return 'released';
    if (release.visibility === 'Pre-Release') return 'ready';
    if (release.visibility === 'Private') return 'testing';
    return 'progress';
  }

  function latestReceipt(receipts, projectId, kinds) {
    return (receipts || [])
      .filter(r => r.projectId === projectId && kinds.includes(r.kind))
      .sort((a,b) => String(b.exportedAt || b.createdAt || '').localeCompare(String(a.exportedAt || a.createdAt || '')))[0] || null;
  }

  function buildReleases({ records = [], projects = [], receipts = [] } = {}, today = todayString()) {
    const projectById = new Map(projects.map(p => [p.id, p]));
    const storyById = new Map(records.filter(r => r.assetType === 'story').map(r => [r.id, r]));
    return records.filter(r => r.assetType === 'release').map(release => {
      const project = release.projectId ? projectById.get(release.projectId) || null : null;
      const story = release.sourceStoryId ? storyById.get(release.sourceStoryId) || null : null;
      const botReceipt = project ? latestReceipt(receipts, project.id, ['bot-freeze']) : null;
      const lorebookReceipt = project ? latestReceipt(receipts, project.id, ['lorebook-export']) : null;
      const pillCount = STEPS.filter(([key]) => release.pipeline?.[key]).length;
      const warnings = [];
      if (!project) warnings.push('No Project link');
      if (project && !botReceipt) warnings.push('No Bot freeze receipt');
      if (project && !lorebookReceipt) warnings.push('No lorebook receipt');
      if (release.visibility === 'Pre-Release' && !release.scheduledDate) warnings.push('Needs scheduled date');
      if (!release.janitorUrl && ['Private','Pre-Release','Public','Unlisted'].includes(release.visibility)) warnings.push('No publish URL');
      return {
        ...release,
        project,
        story,
        botReceipt,
        lorebookReceipt,
        pillCount,
        warnings,
        section: sectionFor(release, today),
        publicTransitionDue: duePublicTransition(release, today)
      };
    });
  }

  function filterReleases(releases, filters = {}) {
    const q = String(filters.search || '').trim().toLowerCase();
    let visible = releases.filter(release => {
      if (filters.universe && filters.universe !== 'all' && release.universe !== filters.universe) return false;
      if (filters.priority && filters.priority !== 'all' && release.priority !== filters.priority) return false;
      if (filters.series && filters.series !== 'all' && (release.series || 'standard') !== filters.series) return false;
      if (filters.source && filters.source !== 'all' && (release.releaseSource || 'manual') !== filters.source) return false;
      if (filters.schedule === 'scheduled' && !release.scheduledDate) return false;
      if (filters.schedule === 'unscheduled' && release.scheduledDate) return false;
      if (filters.schedule === 'due' && !release.publicTransitionDue) return false;
      if (filters.warnings === 'warnings' && !release.warnings.length) return false;
      if (filters.warnings === 'clean' && release.warnings.length) return false;
      if (!q) return true;
      return [release.name, release.universe, release.notes, release.story?.name, release.project?.name,
        ...(release.tags || [])].join(' ').toLowerCase().includes(q);
    });
    const byName = (a,b) => String(a.name).localeCompare(String(b.name));
    const sorts = {
      scheduled: (a,b) => String(a.scheduledDate || '9999').localeCompare(String(b.scheduledDate || '9999')) || byName(a,b),
      created: (a,b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')),
      name: byName,
      priority: (a,b) => String(a.priority || 'P9').localeCompare(String(b.priority || 'P9')) || byName(a,b),
      pills: (a,b) => b.pillCount - a.pillCount || byName(a,b)
    };
    return visible.sort(sorts[filters.sort] || sorts.scheduled);
  }

  function counts(releases) {
    const result = Object.fromEntries(SECTIONS.map(([id]) => [id, 0]));
    for (const release of releases) result[release.section]++;
    result.all = releases.length;
    result.due = releases.filter(r => r.publicTransitionDue).length;
    return result;
  }

  function applyReleasePatch(existing, patch = {}, now = new Date().toISOString()) {
    const next = { ...existing, ...patch, id: existing.id, assetType: 'release', updatedAt: now };
    next.pipeline = { ...(existing.pipeline || {}), ...(patch.pipeline || {}) };
    next.lifecycleEvents = [...(existing.lifecycleEvents || [])];
    const event = (type,label,icon) => next.lifecycleEvents.push({ type,label,icon,timestamp:now });
    if (existing.visibility !== 'Private' && next.visibility === 'Private') {
      if (!next.privateLaunchDate) next.privateLaunchDate = now;
      event('private_testing','Private Testing Started','🧪');
    }
    if (existing.visibility === 'Private' && next.visibility && next.visibility !== 'Private')
      event('private_testing_ended','Private Testing Ended','🔬');
    if (existing.visibility !== 'Pre-Release' && next.visibility === 'Pre-Release')
      event('pre_release','Scheduled Pre-Release','⏰');
    if (existing.visibility !== 'Public' && next.visibility === 'Public') {
      event('public_release','Public Release','🚀');
      if (!next.publishedDate) next.publishedDate = next.scheduledDate || now.slice(0,10);
      next.pipeline.released = true;
    }
    if (!existing.scheduledDate && next.scheduledDate)
      event('scheduled_release','Scheduled Release','📅');
    if (existing.status !== 'Archived' && next.status === 'Archived') event('archived','Archived','📦');
    if (existing.status === 'Archived' && next.status === 'Active') event('unarchived','Unarchived','📤');
    return next;
  }

  function duePublicTransition(release, today = todayString()) {
    return !!(release.scheduledDate && release.scheduledDate <= today && release.status !== 'Archived' &&
      ['Private','Pre-Release'].includes(release.visibility));
  }

  return { STEPS, SECTIONS, todayString, sectionFor, buildReleases, filterReleases, counts, applyReleasePatch, duePublicTransition };
});
