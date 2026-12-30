const assert = require('node:assert/strict');
const fs = require('node:fs');
const Data = require('../launchpad/launchpad-data.js');

assert.equal(Data.sectionFor({ visibility: null }), 'progress');
assert.equal(Data.sectionFor({ visibility: 'Private', scheduledDate: '2026-01-01' }), 'testing');
assert.equal(Data.sectionFor({ visibility: 'Pre-Release' }), 'ready');
assert.equal(Data.sectionFor({ visibility: 'Public' }), 'released');
assert.equal(Data.sectionFor({ visibility: 'Public', status: 'Archived' }), 'archived');

const releases = Data.buildReleases({
  records: [
    { id:'s1', assetType:'story', name:'Iron Man: Howl at the Moon' },
    { id:'r1', assetType:'release', name:'Iron Man', visibility:'Private', sourceStoryId:'s1', pipeline:{ready:true} },
    { id:'r2', assetType:'release', name:'Tony Stark', visibility:'Pre-Release', scheduledDate:'2026-12-31', projectId:'p1', pipeline:{staged:true,ready:true} }
  ],
  projects: [{ id:'p1', name:'Tony Project', componentIds:[1,2] }],
  receipts: [{ id:'b1', kind:'bot-freeze', projectId:'p1', exportedAt:'2026-12-30' }]
}, '2026-12-30');
assert.equal(releases[0].section, 'testing');
assert.equal(releases[0].story.name, 'Iron Man: Howl at the Moon');
assert.ok(releases[0].warnings.includes('No Project link'));
assert.equal(releases[1].section, 'ready');
assert.equal(releases[1].publicTransitionDue, false);
assert.ok(releases[1].warnings.includes('No lorebook receipt'));
assert.equal(Data.counts(releases).ready, 1);
assert.equal(Data.filterReleases(releases, { search:'tony' }).length, 1);

const ui = fs.readFileSync('launchpad/launchpad.js', 'utf8');
assert.doesNotMatch(ui, /readwrite|store\.put|store\.delete/);
assert.match(ui, /Ready for Public Launch/);
assert.match(ui, /Release Calendar/);
console.log('launchpad.test.js: all assertions passed');

assert.match(ui, /length:14/);
assert.doesNotMatch(ui, /Private JanitorAI testing/);
