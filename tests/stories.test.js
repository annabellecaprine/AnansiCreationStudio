const assert = require('assert');
const fs = require('fs');
const Data = require('../stories/stories-data.js');

const story = Data.normalizeStory({
  id: 'story-1',
  assetType: 'story',
  name: 'Welcome to Hellfire Academy',
  status: 'Active',
  universe: 'X-Men',
  priority: 'P1',
  linkedVaultIds: ['alex', 'scenario'],
  releaseIds: ['release-1'],
  pipeline: { concept: true, notesReady: true, bio: true }
});
assert.equal(Data.readiness(story), 3 / 8);
assert.equal(Data.readyToSpawn(story), true, 'two linked assets means ready');

const records = [
  story,
  {
    id: 'steve-stub', assetType: 'concept_stub', name: 'Steve from Accounting',
    intendedCategory: 'character', universe: 'X-Men', task: 'ExpandedCast',
    originKind: 'story', originLabel: 'Story: Welcome to Hellfire Academy',
    originStoryId: 'story-1', notes: 'Bobby was booked already', tags: []
  },
  {
    id: 'release-1', assetType: 'release', name: 'Hellfire Academy (Release #1)',
    status: 'Active', sourceStoryId: 'story-1', metrics: { messages: 12, uniqueChats: 3 }
  }
];
const components = [
  { id: 'alex', name: 'Alex Danvers', category: 'character', tracker: {} },
  { id: 'scenario', name: 'Hellfire Academy', category: 'scenario', tracker: {} },
  {
    id: 'cliff', name: 'Cliff Seacord', category: 'character',
    tracker: {
      sourceStubId: 'cliff-stub', originStoryId: 'story-1',
      originLabel: 'Story: Welcome to Hellfire Academy', task: 'ExpandedCast'
    }
  }
];

const related = Data.relatedAssets(story, records, components);
assert.equal(related.count, 4, '2 linked + 1 open stub + 1 built-unlinked receipt');
assert.equal(related.openStubs[0].name, 'Steve from Accounting');
assert.equal(related.stubs.find(stub => stub.id === 'cliff-stub').status, 'built');
assert.equal(Data.storyReleases(records, story).length, 1);
assert.deepEqual(
  Data.filterStories([story], { status: 'Active', search: 'hellfire', universe: 'X-Men', priority: 'P1' }).map(s => s.id),
  ['story-1']
);

assert.equal(Data.readyToSpawn({ ...story, status: 'Archived' }), false,
  'Archived Stories never count as Ready to Spawn');
assert.equal(Data.readyToSpawn({ ...story, status: 'Promoted' }), false,
  'Promoted Stories have already crossed the spawn threshold');
const sortable = [
  { ...story, id: 'old', name: 'Old', createdAt: '2026-01-01', updatedAt: '2026-01-03', priority: 'P3', linkedVaultIds: ['a'], releaseIds: [] },
  { ...story, id: 'new', name: 'New', createdAt: '2026-01-02', updatedAt: '2026-01-04', priority: 'P1', linkedVaultIds: ['a', 'b', 'c'], releaseIds: ['r1'] }
];
assert.deepEqual(Data.filterStories(sortable, { status: 'all', sort: 'updated-desc' }).map(s => s.id),
  ['new', 'old'], 'most recently updated sort');
assert.deepEqual(Data.filterStories(sortable, { status: 'all', sort: 'created-asc' }).map(s => s.id),
  ['old', 'new'], 'oldest created sort');
assert.deepEqual(Data.filterStories(sortable, { status: 'all', sort: 'priority' }).map(s => s.id),
  ['new', 'old'], 'priority sort');
assert.deepEqual(Data.filterStories(sortable, { status: 'all', sort: 'linked-desc' }).map(s => s.id),
  ['new', 'old'], 'most linked sort');
assert.deepEqual(Data.filterStories(sortable, { status: 'all', readyOnly: true }).map(s => s.id).sort(),
  ['new'], 'ready-only filter uses Active criteria');


// Write preparation mirrors Forge saveTrackerRecord and preserves the
// complete existing record, including fields Dashboard does not display.
const existingStory = {
  id: 'story-existing', assetType: 'story', name: 'Old Name',
  status: 'Active', universe: 'Marvel', project: 'Keep Me', priority: 'P2',
  tags: ['old'], notes: 'old notes', linkedVaultIds: ['alex'],
  releaseIds: ['release-1'], pipeline: { concept: true, bio: false },
  createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-02T00:00:00.000Z',
  customFutureField: { keep: true }, metrics: { messages: 4, uniqueChats: 2, favorites: 1 },
  lifecycleEvents: [{ type: 'created' }]
};
const toggled = Data.togglePipeline(existingStory, 'bio', { now: '2026-12-30T08:00:00.000Z' });
assert.equal(toggled.pipeline.concept, true);
assert.equal(toggled.pipeline.bio, true, 'pipeline pills toggle independently, any order');
assert.equal(toggled.customFutureField.keep, true, 'unknown fields preserved');
assert.equal(toggled.createdAt, existingStory.createdAt);
assert.equal(toggled.updatedAt, '2026-12-30T08:00:00.000Z');

const editedStory = Data.withStoryFields(existingStory, {
  name: 'New Name', universe: 'X-Men', priority: 'P1', project: 'Hellfire',
  tags: 'hero, school', notes: 'new premise', status: 'Promoted'
}, { now: '2026-12-30T08:01:00.000Z' });
assert.equal(editedStory.name, 'New Name');
assert.deepEqual(editedStory.tags, ['hero', 'school']);
assert.deepEqual(editedStory.linkedVaultIds, ['alex'], 'metadata edit does not drop links');
assert.deepEqual(editedStory.releaseIds, ['release-1']);
assert.equal(editedStory.customFutureField.keep, true);

const linked = Data.withLinkedVaultIds(existingStory, ['alex', 'scenario', 'alex', 'missing-id'], {
  now: '2026-12-30T08:02:00.000Z'
});
assert.deepEqual(linked.linkedVaultIds, ['alex', 'scenario', 'missing-id'],
  'links dedupe and missing references can be preserved explicitly');

const newStub = Data.withStubFields({
  assetType: 'concept_stub', originKind: 'story',
  originLabel: 'Story: Welcome to Hellfire Academy', originStoryId: 'story-1',
  linkedVaultIds: [], pipeline: Data.defaultPipeline('concept_stub')
}, {
  name: 'Steve from Accounting', intendedCategory: 'character', universe: 'X-Men',
  priority: 'P2', task: 'ExpandedCast', tags: 'support, comedy',
  notes: 'Bobby was booked already'
}, { id: 'steve-new', now: '2026-12-30T08:03:00.000Z' });
assert.equal(newStub.id, 'steve-new');
assert.equal(newStub.task, 'ExpandedCast');
assert.equal(newStub.project, 'ExpandedCast', 'legacy project stays in sync with Task');
assert.equal(newStub.originLabel, 'Story: Welcome to Hellfire Academy');
assert.equal(newStub.originStoryId, 'story-1');
assert.equal(newStub.promotedToVaultId, null);
assert.deepEqual(Data.parseNames('Robin\nSuperboy, Aqualad'), ['Robin', 'Superboy', 'Aqualad']);


const html = fs.readFileSync('index.html', 'utf8');
assert(html.includes('id="dashboard-stories"'), 'Stories mount exists');
assert(html.includes("load('stories-data.js')"), 'Stories data module loads');
assert(html.includes("load('stories.js')"), 'Stories UI module loads');
assert(html.includes("base+'stories.css'"), 'Stories stylesheet loads');
assert(!html.includes('id="story-grid"'), 'simulated Stories grid removed');
assert(!html.includes('anansi-dashboard-stories'), 'simulated localStorage Stories removed');

const ui = fs.readFileSync('stories/stories.js', 'utf8');
assert(ui.includes("db.transaction(name, 'readonly')"), 'Forge stores are read before writing');
assert(ui.includes("db.transaction('tracker_records', 'readwrite')"),
  'write slice writes tracker records only');
assert(!ui.includes("db.transaction('vault_components', 'readwrite')"),
  'Vault components remain read-only in Dashboard Stories');
assert(ui.includes("data-ds-action=\"toggle-pipeline\""), 'pipeline pills are clickable');
assert(ui.includes('aria-pressed="${done}"'), 'pipeline pills expose pressed state');
assert(ui.includes('Manage linked assets'), 'linked asset manager is present');
assert(ui.includes('Bulk cast'), 'bulk cast is present');
assert(ui.includes('Most recently updated'), 'recent sort is present');
assert(ui.includes('window.scrollTo(scrollX, scrollY)'), 'render preserves page scroll');
assert(ui.includes('togglePipelineInPlace'), 'pipeline pills update in place without table re-render');
assert(ui.includes('no table re-render, no re-sort, no'), 'pipeline scroll fix is explicit');
assert(ui.includes('toggle-ready'), 'Ready to Spawn is a filter');
assert(ui.includes('indexedDB.databases()'), 'existing database is verified before opening');
assert(ui.includes('state.expandedStoryId = state.expandedStoryId === storyId ? null : storyId'),
  'pop-under Hub is an accordion: expanding one Story closes the previous');

console.log('dashboard stories write checks ok');

const spawned = Data.spawnRelease(
  { id:'s9', name:'Birds of Prey', universe:'Batman', tags:['dc'], notes:'Pizza.',
    linkedVaultIds:['a'], releaseIds:[], pipeline:{concept:true,bio:true,initialMessage:true} },
  '', { id:'r9', now:'2026-12-30T12:00:00.000Z' });
assert.equal(spawned.release.name, 'Birds of Prey (Release #1)');
assert.equal(spawned.release.sourceStoryId, 's9');
assert.equal(spawned.release.pipeline.staged, true);
assert.equal(spawned.updatedStory.status, 'Promoted');
assert.deepEqual(spawned.updatedStory.releaseIds, ['r9']);
const brief = Data.storyBrief(
  { id:'s9', name:'Birds of Prey', linkedVaultIds:['a'], pipeline:{concept:true} },
  [spawned.release], [{ id:'a', name:'Oracle', category:'character', content:'Eyes everywhere.' }]);
assert.match(brief, /Story Brief: Birds of Prey/);
assert.match(brief, /Oracle/);
assert.match(brief, /Spawned Releases \(1\)/);
assert.doesNotMatch(ui, /parity arrives/);
assert.match(ui, /dashboardStoryAction/);
