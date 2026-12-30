const assert = require('node:assert/strict');
const fs = require('node:fs');
const Data = require('../projects/projects-data.js');

assert.equal(Data.derivePhase(null, null), 'Project only');
assert.equal(Data.derivePhase({ visibility: 'Private' }, null), 'Private Testing');
assert.equal(Data.derivePhase({ visibility: 'Pre-Release' }, { id: 'b' }), 'Pre-Release Bot');
assert.equal(Data.derivePhase({ visibility: 'Public' }, null), 'Legacy Bot · snapshot unknown');
assert.equal(Data.derivePhase(null, { id: 'b' }), 'Snapshot saved · no Release');

const built = Data.buildProjects({
  projects: [{
    id: 'p1', name: 'Bucky', componentIds: ['c1', 'missing'],
    originStoryId: 's1', linkedReleaseId: 'r1', universeId: 'u1',
    modifiedAt: '2026-12-30T17:00:00Z'
  }],
  records: [
    { id: 's1', name: 'Winter Story', assetType: 'story' },
    { id: 'r1', name: 'Bucky Release', visibility: 'Private' }
  ],
  components: [{ id: 'c1', name: 'James Buchanan Barnes', category: 'character' }],
  receipts: [
    { id: 'l1', projectId: 'p1', kind: 'lorebook-export', entryCount: 1, exportedAt: '2026-12-30T16:53:00Z' },
    { id: 'a1', projectId: 'p1', kind: 'after-action', exportedAt: '2026-12-30T17:10:00Z', workedWell: 'Distinct voice' }
  ],
  universes: [{ id: 'u1', name: 'MCU' }]
});
assert.equal(built[0].phase, 'Private Testing');
assert.equal(built[0].story.name, 'Winter Story');
assert.equal(built[0].missingComponentIds.length, 1);
assert.equal(built[0].lorebookState, 'Exported · not marked applied');
assert.equal(built[0].afterAction.length, 1);
assert.equal(Data.filterProjects(built, { search: 'barnes' }).length, 1);
assert.equal(Data.counts(built).withReceipts, 1);

const ui = fs.readFileSync('projects/projects.js', 'utf8');
assert.match(ui, /readStore\('projects'\)/);
assert.match(ui, /readStore\('project_receipts'\)/);
assert.match(ui, /mutateStores\(\['projects', 'tracker_records'\]/);
assert.match(ui, /data-dp-mark-applied/);
assert.match(ui, /data-dp-save-after-action/);
assert.match(ui, /frozenOrder/);
assert.match(ui, /lorebook\.entries/);
assert.match(ui, /lorebook\.janitorNote/);
const html = fs.readFileSync('index.html', 'utf8');
assert.match(html, /id="dashboard-projects"/);
assert.match(html, /projects\/projects-data\.js|projects-data\.js/);
assert.equal(html, fs.readFileSync('dashboard/index.html', 'utf8'));
console.log('projects.test.js: all assertions passed');

const patched = Data.patchRecord(
  { id: 'p1', createdAt: '2026-01-01', futureField: { keep: true }, name: 'Old' },
  { name: 'New', originStoryId: null },
  '2026-12-30T18:00:00Z'
);
assert.equal(patched.futureField.keep, true);
assert.equal(patched.createdAt, '2026-01-01');
assert.equal(patched.originStoryId, null);
assert.equal(Data.hasFinding(Data.normalizeAfterAction({ traction: { friction: 'traction' } })), true);
assert.equal(Data.hasFinding(Data.normalizeAfterAction({})), false);
