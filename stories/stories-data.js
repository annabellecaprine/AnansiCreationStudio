/**
 * Dashboard Stories data rules.
 *
 * Read-only mirror of the Forge tracker-record rules that Stories needs:
 * story pipeline/readiness, ready-to-spawn criteria, and ticket-stub
 * receipts. Keep this file pure so Forge and Dashboard behavior can be
 * compared in tests instead of drifting silently.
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
    const direction = filters?.sort === 'readiness-asc' ? 1 : -1;
    items.sort((a, b) => {
      const scoreA = readiness(a) + priorityBoost(a.priority);
      const scoreB = readiness(b) + priorityBoost(b.priority);
      return direction * (scoreA - scoreB) || a.name.localeCompare(b.name);
    });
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

  const api = {
    STORY_PIPELINE,
    STEP_LABELS,
    STORY_STATUSES,
    CATEGORY_LABELS,
    normalizeStory,
    readiness,
    readyToSpawn,
    storyStubAssets,
    storyReleases,
    filterStories,
    relatedAssets
  };
  root.AnansiDashboardStoriesData = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
