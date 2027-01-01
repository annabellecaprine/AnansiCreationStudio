'use strict';
const assert = require('assert');
const fs = require('fs');
const builder = require('../utilities/template-builder.js');
const migration = require('../utilities/template-migration.js');
const { buildDryRunReport, reportMarkdown } = migration;

const components = [
  {
    id: 'clean-1', name: 'Clean Hero', category: 'character',
    content: [
      '## Identity & Background', 'Known.', '',
      '## Version Tag', 'Primary | Example', '',
      '## Guardrails', 'Never cruel.', '',
      '## Notes', 'Private.'
    ].join('\n')
  },
  {
    id: 'unknown-1', name: 'Odd Hero', category: 'character',
    content: '## Identity & Background\nKnown.\n\n## Appearance\nTall.\n\n## Example Dialogue\n"Hello."'
  },
  {
    id: 'unknown-2', name: 'Odd Place', category: 'institution',
    content: '## Identity\nA hall.\n\n## Example Dialogue\n"Echo."'
  },
  {
    id: 'no-headings-1', name: 'Loose Scenario', category: 'scenario',
    content: 'Just prose with no headings.'
  },
  {
    id: 'already-1', name: 'Zoe-like', category: 'character',
    content: '## Identity & Background\nMirror.',
    templateData: {
      schemaVersion: 1, templateVersion: 1, entryType: 'character',
      fields: { 'ACS-CHAR-IDENTITY': 'Mirror.' },
      raw: '', notes: { 'ACS-CHAR-NOTES': 'Zoogma!' },
      rawPopulated: false, versionTag: 'Primary | Example'
    }
  },
  {
    id: 'bio-1', name: 'Welcome Bio', category: 'bio',
    content: '## Welcome\nHello there.'
  },
  {
    id: 'initial-1', name: 'Opening', category: 'initial_message',
    content: 'The door opens.'
  }
];

const report = buildDryRunReport(components, builder.defaultState(), {
  generatedAt: '2026-12-31T19:42:50.000Z'
});
assert.strictEqual(report.dryRunOnly, true);
assert.strictEqual(report.writesPerformed, 0);
assert.strictEqual(report.total, 7);
assert.strictEqual(report.byCategory.character.total, 3);
assert.strictEqual(report.byCategory.character.clean, 1);
assert.strictEqual(report.byCategory.character.unknown, 1);
assert.strictEqual(report.byCategory.character.alreadyTemplateData, 1);
assert.strictEqual(report.byCategory.institution.unknown, 1);
assert.strictEqual(report.byCategory.scenario.noHeadings, 1);
assert.strictEqual(report.byCategory.bio.rawOnly, 1);
assert.strictEqual(report.byCategory.initial_message.rawOnly, 1);
assert.strictEqual(report.totals.versionTags, 2);
assert.deepStrictEqual(report.unknownHeadings, [
  { heading: 'Example Dialogue', count: 2 }
]);
// Raw-populated names keep frozen input order.
assert.deepStrictEqual(report.rawPopulatedRecords.map(record => record.name), [
  'Odd Hero', 'Odd Place', 'Loose Scenario', 'Welcome Bio', 'Opening'
]);
assert.deepStrictEqual(report.accountingFailures, []);
assert.strictEqual(report.templateIncomplete, false);
assert.ok(report.baselineNote.includes('647 components'));
assert.ok(report.baselineNote.includes('not forced to match'));

// Missing Delphi Approved box in the saved shape warns loudly.
const incompleteShape = builder.defaultState();
incompleteShape.templates.character.elements =
  incompleteShape.templates.character.elements
    .filter(element => element.id !== 'ACS-CHAR-GUARDRAILS');
const incomplete = buildDryRunReport(components, incompleteShape);
assert.strictEqual(incomplete.templateIncomplete, true);
assert.deepStrictEqual(incomplete.missingDelphiApproved, [{
  entryType: 'character', label: 'Character',
  missing: [{ id: 'ACS-CHAR-GUARDRAILS', label: 'Guardrails', type: 'guardrails' }]
}]);
assert.ok(reportMarkdown(incomplete).includes('Template incomplete'));
assert.ok(reportMarkdown(incomplete).includes('dump to Raw'));

// Accounting failures surface, never hide inside another bucket.
const failed = buildDryRunReport([
  { id: 'bad-1', name: 'Mystery', category: 'mystery', content: '## What\nThis.' },
  {
    id: 'bad-2', name: 'Broken Data', category: 'character',
    content: '## Identity & Background\nKnown.',
    templateData: { fields: [], raw: 42, notes: null }
  }
], builder.defaultState());
assert.strictEqual(failed.accountingFailures.length, 2);
assert.strictEqual(failed.totals.accountingFailures, 2);
assert.ok(failed.accountingFailures[0].message.includes('No template'));
assert.ok(failed.accountingFailures[1].message.includes('malformed'));
const failedMarkdown = reportMarkdown(failed);
assert.ok(failedMarkdown.includes('ACCOUNTING FAILURES: 2'));
assert.ok(failedMarkdown.includes('Do not migrate'));

// Invalid/absent saved shape falls back to defaults with a warning.
const fallback = buildDryRunReport(components, { nope: true });
assert.strictEqual(fallback.shapeSource, 'built-in defaults');
assert.ok(fallback.shapeWarning.includes('invalid'));
assert.strictEqual(fallback.total, 7);

// Markdown carries the gate and the counts Bradley must approve.
const markdown = reportMarkdown(report);
assert.ok(markdown.includes('Writes performed: 0'));
assert.ok(markdown.includes('| character | 3 | 1 | 1 | 0 | 1 | 1 | 0 | 0 | 2 |'));
assert.ok(markdown.includes('fresh full backup'));
assert.ok(markdown.includes('typed'));
assert.ok(markdown.includes('Bradley approving'));

// No-write wiring: the dry-run module must contain no record-writing
// calls at all, and the real migration control stays disabled.
const source = fs.readFileSync('utilities/template-migration.js', 'utf8');
assert.ok(!/\.put\s*\(/.test(source), 'dry-run module must not put records');
assert.ok(!/\.add\s*\(/.test(source), 'dry-run module must not add records');
assert.ok(!/\.delete\s*\(/.test(source), 'dry-run module must not delete records');
assert.ok(!/localStorage\.setItem/.test(source),
  'dry-run module must not write localStorage');
assert.ok(!/readwrite/.test(source), 'dry-run module must open readonly only');
assert.ok(source.includes("db.transaction('vault_components', 'readonly')"));
assert.ok(source.includes('data-migration-real disabled'));
assert.ok(source.includes('Run real migration (disabled)'));
assert.ok(source.includes('fresh full backup'));
assert.ok(source.includes('typed'));
assert.ok(source.includes('Bradley approving these dry-run counts'));
assert.ok(source.includes('Export report (.json)'));
assert.ok(source.includes('Export report (.md)'));

// Both entry points mount the panel below the Builder and load the
// conversion + migration scripts with cache bumps, in dependency order.
['index.html', 'dashboard/index.html'].forEach(file => {
  const html = fs.readFileSync(file, 'utf8');
  assert.ok(html.includes('id="dashboard-template-builder"'), file);
  assert.ok(html.includes('id="dashboard-template-migration"'), file);
  assert.ok(html.indexOf('id="dashboard-template-builder"') <
    html.indexOf('id="dashboard-template-migration"'), file);
  assert.ok(html.includes('template-builder.js?v=20261231-builder-warning2'), file);
  assert.ok(html.includes('template-conversion.js?v=20261231-migration-dry-run1'), file);
  assert.ok(html.includes('template-migration.js?v=20261231-migration-dry-run1'), file);
  assert.ok(html.indexOf('template-builder.js') <
    html.indexOf('template-conversion.js'), file);
  assert.ok(html.indexOf('template-conversion.js') <
    html.indexOf('template-migration.js'), file);
});

console.log('template migration dry run ok');
