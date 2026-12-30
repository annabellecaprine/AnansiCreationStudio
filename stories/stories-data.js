/**
 * Dashboard Stories data rules.
 *
 * Mirror of the Forge tracker-record rules that Stories needs:
 * story pipeline/readiness, ready-to-spawn criteria, ticket-stub
 * receipts, and write preparation. Keep this file pure so Forge and
 * Dashboard behavior can be compared in tests instead of drifting.
 */
(function (root) {
  const STORY_PIPELINE = [
    'concept', 'notesReady', 'initialMessage', 'bio',
    'otherMessages', 'testing', 'complete', 'published'
  ];
  const STEP_LABELS = {
    concept: 'Concept', notesReady: 'Notes', initialMessage: 'Init Msg',
    bio: 'Bio', otherMessages: 'Other Msgs', testing: 'Testing',
    complete: 'Complete', published: 'Published'
  };
  const STORY_STATUSES = ['Active', 'Promoted', 'Archived'];
  const CATEGORY_LABELS = {
    character: 'Character', companion: 'Companion', scenario: 'Scenario',
    bio: 'Bio', initial_message: 'Initial Message',
    organization: 'Organization', institution: 'Institution / Location',
    ensemble: 'Ensemble'
  };

  function asArray(value) {
    return Array.isArray(value) ? [...value] : [];
  }

  function normalizeStory(record) {
    if (!record || record.assetType !== 'story') return null;
    const pipeline = {};
    for (const step of STORY_PIPELINE) pipeline[step] = Boolean(record.pipeline?.[step]);
    return {
      ...record,
      id: String(record.id || ''),
      name: String(record.name || 'Untitled Story'),
      status: STORY_STATUSES.includes(record.status) ? record.status : 'Active',
      universe: String(record.universe || ''),
      project: String(record.project || ''),
      priority: record.priority || null,
      tags: asArray(record.tags),
      notes: String(record.notes || ''),
      linkedVaultIds: asArray(record.linkedVaultIds),
      releaseIds: asArray(record.releaseIds),
      pipeline
    };
  }

  function readiness(story) {
    if (!story?.pipeline) return 0;
    return STORY_PIPELINE.filter(step => story.pipeline[step]).length / STORY_PIPELINE.length;
  }

  function readyToSpawn(story) {
    // Archived Stories are finished/reference material and Promoted
    // Stories have already crossed the spawn/project threshold. Counting
    // either made Ready to Spawn larger than the live work queue.
    if (!story || story.status !== 'Active') return false;
    return readiness(story) >= 0.75 ||
      (story.linkedVaultIds || []).length >= 2 ||
      Boolean(story.pipeline?.concept && story.pipeline?.initialMessage);
  }

  function priorityBoost(priority) {
    return priority === 'P1' ? 0.005 : priority === 'P2' ? 0.003 : priority === 'P3' ? 0.001 : 0;
  }

  function stubTask(stub) {
    return String(stub?.task || stub?.project || '').trim();
  }

  function storyStubAssets(records, components, storyId) {
    const byStubId = new Map();
    const componentById = new Map((components || []).map(c => [c.id, c]));

    for (const stub of records || []) {
      if (stub?.assetType !== 'concept_stub' || stub.originStoryId !== storyId) continue;
      const component = stub.promotedToVaultId ? componentById.get(stub.promotedToVaultId) : null;
      byStubId.set(stub.id, {
        id: stub.id,
        name: stub.name || component?.name || 'Unnamed stub',
        intendedCategory: stub.intendedCategory || component?.category || 'character',
        universe: stub.universe || component?.tracker?.universe || '',
        task: stubTask(stub),
        priority: stub.priority || null,
        tags: asArray(stub.tags),
        originKind: stub.originKind || 'story',
        originLabel: stub.originLabel || 'Story',
        originStoryId: stub.originStoryId || storyId,
        notes: stub.notes || '',
        status: stub.promotedToVaultId ? 'built' : 'open',
        promotedToVaultId: stub.promotedToVaultId || null,
        promotedAt: stub.promotedAt || null,
        componentName: component?.name || '',
        componentCategory: component?.category || ''
      });
    }

    // Older Forge builds deleted the stub after Vault save. The component
    // tracker still carries sourceStubId + originStoryId, so reconstruct
    // the built receipt rather than losing the thread.
    for (const component of components || []) {
      const tracker = component?.tracker || {};
      if (tracker.originStoryId !== storyId || !tracker.sourceStubId) continue;
      const existing = byStubId.get(tracker.sourceStubId);
      byStubId.set(tracker.sourceStubId, {
        id: tracker.sourceStubId,
        name: existing?.name || component.name || 'Unnamed stub',
        intendedCategory: existing?.intendedCategory || component.category || 'character',
        universe: existing?.universe || tracker.universe || '',
        task: existing?.task || tracker.task || tracker.project || '',
        priority: existing?.priority || tracker.priority || null,
        tags: existing?.tags || asArray(component.tags),
        originKind: existing?.originKind || tracker.originKind || 'story',
        originLabel: existing?.originLabel || tracker.originLabel || 'Story',
        originStoryId: storyId,
        notes: existing?.notes || '',
        status: 'built',
        promotedToVaultId: component.id,
        promotedAt: existing?.promotedAt || null,
        componentName: component.name || '',
        componentCategory: component.category || ''
      });
    }

    return [...byStubId.values()].sort((a, b) => {
      if (a.status !== b.status) return a.status === 'open' ? -1 : 1;
      return String(a.name).localeCompare(String(b.name));
    });
  }

  function storyReleases(records, story) {
    return (records || []).filter(record =>
      record?.assetType === 'release' &&
      record.status !== 'Archived' &&
      (record.sourceStoryId === story.id || (story.releaseIds || []).includes(record.id))
    );
  }

  function filterStories(stories, filters) {
    const search = String(filters?.search || '').trim().toLowerCase();
    let items = [...stories];
    if (filters?.status && filters.status !== 'all') {
      items = items.filter(story => story.status === filters.status);
    }
    if (search) {
      items = items.filter(story =>
        story.name.toLowerCase().includes(search) ||
        story.project.toLowerCase().includes(search) ||
        story.universe.toLowerCase().includes(search) ||
        story.tags.some(tag => String(tag).toLowerCase().includes(search))
      );
    }
    if (filters?.universe && filters.universe !== 'all') {
      items = items.filter(story => story.universe === filters.universe);
    }
    if (filters?.priority && filters.priority !== 'all') {
      items = items.filter(story => (story.priority || null) === filters.priority);
    }
    if (filters?.readyOnly) items = items.filter(readyToSpawn);

    const time = value => {
      const parsed = Date.parse(value || '');
      return Number.isFinite(parsed) ? parsed : 0;
    };
    const priorityRank = story => ({ P1: 1, P2: 2, P3: 3, P4: 4 }[story.priority] || 99);
    const byName = (a, b) => a.name.localeCompare(b.name);
    const byReadiness = (a, b) =>
      (readiness(b) + priorityBoost(b.priority)) -
      (readiness(a) + priorityBoost(a.priority)) || byName(a, b);
    const sorters = {
      'updated-desc': (a, b) => time(b.updatedAt || b.createdAt) - time(a.updatedAt || a.createdAt) || byName(a, b),
      'updated-asc': (a, b) => time(a.updatedAt || a.createdAt) - time(b.updatedAt || b.createdAt) || byName(a, b),
      'created-desc': (a, b) => time(b.createdAt) - time(a.createdAt) || byName(a, b),
      'created-asc': (a, b) => time(a.createdAt) - time(b.createdAt) || byName(a, b),
      'name-asc': byName,
      'name-desc': (a, b) => byName(b, a),
      priority: (a, b) => priorityRank(a) - priorityRank(b) || byReadiness(a, b),
      'linked-desc': (a, b) => (b.linkedVaultIds || []).length - (a.linkedVaultIds || []).length || byReadiness(a, b),
      'releases-desc': (a, b) => (b.releaseIds || []).length - (a.releaseIds || []).length || byName(a, b),
      'readiness-asc': (a, b) => -byReadiness(a, b),
      'readiness-desc': byReadiness
    };
    items.sort(sorters[filters?.sort] || sorters['readiness-desc']);
    return items;
  }

  function relatedAssets(story, records, components) {
    const componentById = new Map((components || []).map(c => [c.id, c]));
    const linked = [];
    const missingIds = [];
    for (const id of story.linkedVaultIds || []) {
      const component = componentById.get(id);
      if (component) linked.push(component);
      else missingIds.push(id);
    }
    const stubs = storyStubAssets(records, components, story.id);
    const openStubs = stubs.filter(stub => stub.status === 'open');
    const builtUnlinked = stubs.filter(stub =>
      stub.status === 'built' &&
      stub.promotedToVaultId &&
      !(story.linkedVaultIds || []).includes(stub.promotedToVaultId)
    );
    return {
      linked,
      missingIds,
      stubs,
      openStubs,
      count: (story.linkedVaultIds || []).length + openStubs.length + builtUnlinked.length,
      groups: {
        character: linked.filter(c => c.category === 'character'),
        scenario: linked.filter(c => c.category === 'scenario'),
        bio: linked.filter(c => c.category === 'bio'),
        initial_message: linked.filter(c => c.category === 'initial_message'),
        other: linked.filter(c => !['character', 'scenario', 'bio', 'initial_message'].includes(c.category))
      }
    };
  }

  const STUB_CATEGORIES = [
    'character', 'companion', 'scenario', 'bio',
    'initial_message', 'organization'
  ];

  function defaultPipeline(assetType) {
    if (assetType === 'story') {
      return Object.fromEntries(STORY_PIPELINE.map(step => [step, false]));
    }
    if (assetType === 'release') {
      return {
        staged: false, bio: false, scenario: false, initialMessage: false,
        personalityLocked: false, thumbnail: false, banner: false,
        tagsDone: false, initialTest: false, regressionTest: false,
        finalPolish: false, ready: false, released: false, hotfixNeeded: false
      };
    }
    return {
      generated: false, goldenTemplate: false, test1: false, trimmed: false,
      test2: false, complete: false, published: false
    };
  }

  function parseList(value) {
    if (Array.isArray(value)) return value.map(item => String(item).trim()).filter(Boolean);
    return String(value || '').split(',').map(item => item.trim()).filter(Boolean);
  }

  function parseNames(value) {
    return String(value || '').split(/[\n,]/).map(item => item.trim()).filter(Boolean);
  }

  /**
   * Prepare a tracker record exactly as Forge's saveTrackerRecord does,
   * while preserving unknown fields from the complete existing record.
   * The caller supplies id/now so this stays deterministic in tests.
   */
  function prepareTrackerRecord(input, options = {}) {
    const rec = { ...(input || {}) };
    const assetType = rec.assetType || 'concept_stub';
    const now = options.now || new Date().toISOString();
    const id = rec.id || options.id;
    if (!id) throw new Error('Tracker record id is required.');
    const task = String(rec.task || rec.project || '').trim();
    let status = rec.status;
    if (assetType === 'story') status = STORY_STATUSES.includes(status) ? status : 'Active';
    else if (assetType === 'release') status = status === 'Archived' ? 'Archived' : 'Active';
    else status = status || 'Active';

    return {
      ...rec,
      id,
      assetType,
      name: String(rec.name || 'Unnamed').trim(),
      universe: rec.universe || '',
      project: assetType === 'concept_stub' ? task : (rec.project || ''),
      priority: rec.priority || null,
      tags: Array.isArray(rec.tags) ? [...rec.tags] : parseList(rec.tags),
      notes: rec.notes || '',
      linkedVaultIds: Array.isArray(rec.linkedVaultIds) ? [...new Set(rec.linkedVaultIds)] : [],
      pipeline: rec.pipeline ? { ...rec.pipeline } : defaultPipeline(assetType),
      status,
      releaseIds: Array.isArray(rec.releaseIds)
        ? [...rec.releaseIds]
        : (rec.promotedToReleaseId ? [rec.promotedToReleaseId] : []),
      releaseSource: rec.releaseSource || (rec.sourceStoryId ? 'story' : 'manual'),
      series: assetType === 'release'
        ? (['standard', 'workshop', 'experimental', 'event_bot'].includes(rec.series) ? rec.series : 'standard')
        : rec.series,
      sourceStoryId: rec.sourceStoryId || null,
      iterationLabel: rec.iterationLabel || '',
      previousMetrics: rec.previousMetrics || null,
      metricsHistory: Array.isArray(rec.metricsHistory) ? [...rec.metricsHistory] : [],
      lifecycleEvents: Array.isArray(rec.lifecycleEvents) ? [...rec.lifecycleEvents] : [],
      projectId: rec.projectId || null,
      visibility: rec.visibility || null,
      scheduledDate: rec.scheduledDate || null,
      metrics: rec.metrics || { messages: 0, uniqueChats: 0, favorites: 0 },
      intendedCategory: rec.intendedCategory || 'character',
      promotedToVaultId: rec.promotedToVaultId || null,
      promotedAt: rec.promotedAt || null,
      task: assetType === 'concept_stub' ? task : (rec.task || ''),
      originKind: assetType === 'concept_stub' ? (rec.originKind || 'forge') : (rec.originKind || null),
      originLabel: rec.originLabel || '',
      originStoryId: rec.originStoryId || null,
      createdAt: rec.createdAt || now,
      updatedAt: now
    };
  }

  function togglePipeline(record, step, options = {}) {
    if (!STORY_PIPELINE.includes(step)) throw new Error(`Unknown Story pipeline step: ${step}`);
    const pipeline = { ...defaultPipeline('story'), ...(record?.pipeline || {}) };
    pipeline[step] = !pipeline[step];
    return prepareTrackerRecord({ ...record, pipeline }, options);
  }

  function withStoryFields(record, fields, options = {}) {
    return prepareTrackerRecord({
      ...record,
      name: fields.name,
      universe: fields.universe || '',
      priority: fields.priority || null,
      project: fields.project || '',
      tags: parseList(fields.tags),
      notes: fields.notes || '',
      status: STORY_STATUSES.includes(fields.status) ? fields.status : (record?.status || 'Active')
    }, options);
  }

  function withStubFields(record, fields, options = {}) {
    const task = String(fields.task || '').trim();
    return prepareTrackerRecord({
      ...record,
      name: fields.name,
      intendedCategory: fields.intendedCategory || record?.intendedCategory || 'character',
      universe: fields.universe || '',
      priority: fields.priority || null,
      task,
      project: task,
      tags: parseList(fields.tags),
      notes: fields.notes || ''
    }, options);
  }

  function withLinkedVaultIds(record, linkedVaultIds, options = {}) {
    return prepareTrackerRecord({
      ...record,
      linkedVaultIds: [...new Set(linkedVaultIds || [])]
    }, options);
  }


  function spawnRelease(story, label, options = {}) {
    const iterationLabel = String(label || '').trim() || `Release #${(story.releaseIds || []).length + 1}`;
    const pipeline = defaultPipeline('release');
    if (story.pipeline?.concept) pipeline.staged = true;
    if (story.pipeline?.bio) pipeline.bio = true;
    if (story.pipeline?.initialMessage) pipeline.initialMessage = true;
    const release = prepareTrackerRecord({
      assetType:'release', name:`${story.name} (${iterationLabel})`, iterationLabel,
      universe:story.universe || '', project:story.project || '', priority:story.priority || null,
      tags:[...(story.tags || [])],
      notes:story.notes ? `Spawned from Story "${story.name}".\n\n${story.notes}` : `Spawned from Story "${story.name}".`,
      pipeline, releaseSource:'story', sourceStoryId:story.id,
      linkedVaultIds:[...(story.linkedVaultIds || [])], status:'Active', series:'standard'
    }, options);
    const updatedStory = prepareTrackerRecord({
      ...story, status:'Promoted',
      releaseIds:[...new Set([...(story.releaseIds || []), release.id])]
    }, { now: options.now });
    return { release, updatedStory };
  }

  function storyBrief(story, records, components, date = new Date()) {
    const componentById = new Map((components || []).map(c=>[c.id,c]));
    const linked = (story.linkedVaultIds || []).map(id=>componentById.get(id)).filter(Boolean);
    const groups = [
      ['👤 Characters', linked.filter(c=>c.category==='character')],
      ['🎭 Scenarios', linked.filter(c=>c.category==='scenario')],
      ['📋 Bios', linked.filter(c=>c.category==='bio')],
      ['💬 Initial Messages', linked.filter(c=>c.category==='initial_message')],
      ['🏢 Organizations', linked.filter(c=>['organization','institution','ensemble'].includes(c.category))]
    ];
    const releases = storyReleases(records, story);
    let md = `# 📖 Story Brief: ${story.name}\n\n**Universe:** ${story.universe || 'None'}\n**Status:** ${story.status || 'Active'}\n**Priority:** ${story.priority || 'Unassigned'}\n`;
    if (story.project) md += `**Project / Group:** ${story.project}\n`;
    if (story.tags?.length) md += `**Tags:** ${story.tags.join(', ')}\n`;
    md += `**Readiness Score:** ${Math.round(readiness(story)*100)}%\n`;
    if (story.createdAt) md += `**Created:** ${new Date(story.createdAt).toLocaleDateString()}\n`;
    md += `\n---\n\n`;
    if (story.notes) md += `## 📝 Premise & Notes\n\n${story.notes}\n\n---\n\n`;
    md += `## 🔗 Linked Vault Assets (${linked.length})\n\n`;
    for (const [title,items] of groups) {
      if (!items.length) continue;
      md += `### ${title} (${items.length})\n\n`;
      for (const c of items) {
        md += `#### ${c.name}\n`;
        if (c.tags?.length) md += `*Tags: ${c.tags.join(', ')}*\n\n`;
        if (c.content) md += `${String(c.content).trim()}\n\n`;
        md += `---\n\n`;
      }
    }
    if (releases.length) {
      md += `## 🚀 Spawned Releases (${releases.length})\n\n`;
      for (const r of releases) {
        const m = r.metrics || {};
        md += `- **${r.name}** [${r.status || 'Active'}]\n`;
        if (r.releaseSource) md += `  - Source: ${r.releaseSource}\n`;
        if (m.messages || m.uniqueChats) md += `  - Messages: ${m.messages || 0} | Unique Chats: ${m.uniqueChats || 0} | MpC: ${m.msgPerChat || '—'}\n`;
      }
      md += `\n`;
    }
    md += `*Exported from Anansi Creation Studio Dashboard on ${date.toLocaleDateString()}*\n`;
    return md;
  }

  const api = {
    STORY_PIPELINE,
    STEP_LABELS,
    STORY_STATUSES,
    CATEGORY_LABELS,
    STUB_CATEGORIES,
    defaultPipeline,
    parseList,
    parseNames,
    prepareTrackerRecord,
    togglePipeline,
    withStoryFields,
    withStubFields,
    withLinkedVaultIds,
    normalizeStory,
    readiness,
    readyToSpawn,
    storyStubAssets,
    storyReleases,
    filterStories,
    relatedAssets,
    spawnRelease,
    storyBrief
  };
  root.AnansiDashboardStoriesData = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
