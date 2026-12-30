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

const html = fs.readFileSync('index.html', 'utf8');
assert(html.includes('id="dashboard-stories"'), 'Stories mount exists');
assert(html.includes("load('stories-data.js')"), 'Stories data module loads');
assert(html.includes("load('stories.js')"), 'Stories UI module loads');
assert(html.includes("base+'stories.css'"), 'Stories stylesheet loads');
assert(!html.includes('id="story-grid"'), 'simulated Stories grid removed');
assert(!html.includes('anansi-dashboard-stories'), 'simulated localStorage Stories removed');

const ui = fs.readFileSync('stories/stories.js', 'utf8');
assert(ui.includes("db.transaction(name, 'readonly')"), 'Forge stores open read-only');
assert(!ui.includes("'readwrite'"), 'read-only slice contains no write transaction');
assert(ui.includes('indexedDB.databases()'), 'existing database is verified before opening');
assert(ui.includes('state.expandedStoryId = state.expandedStoryId === storyId ? null : storyId'),
  'pop-under Hub is an accordion: expanding one Story closes the previous');

console.log('dashboard stories read-only checks ok');
