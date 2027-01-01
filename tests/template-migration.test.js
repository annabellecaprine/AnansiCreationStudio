'use strict';
const assert = require('assert');
const fs = require('fs');
const builder = require('../utilities/template-builder.js');
const migration = require('../utilities/template-migration.js');
const { buildDryRunReport, reportMarkdown, planMigration, applyPlanToRecord,
  migrationGateState, confirmMigrationMessage, buildBackupBundle,
  auditMigration } = migration;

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

// --- Real migration plan (pure; nothing here runs a migration) ---
const shape = builder.defaultState();
const plan = planMigration(components, shape);
assert.strictEqual(plan.counts.total, 7);
assert.strictEqual(plan.counts.toWrite, 6);
assert.strictEqual(plan.counts.alreadyTemplateData, 1);
assert.deepStrictEqual(plan.failures, []);
assert.deepStrictEqual(plan.skips.map(skip => skip.id), ['already-1']);

// Zoe-like clean character: Notes and Version Tag stay out of the mirror,
// Version Tag lands as templateData metadata, unknown fields preserved.
const zoePlan = planMigration([{
  id: 'zoe-1', name: 'Zoe-like', category: 'character',
  content: '## Identity & Background\nKnown.\n\n## Version Tag\nPrimary | Example\n\n' +
    '## Appearance\nBrown coat.\n\n## Guardrails\nNever cruel.\n\n## Notes\nZoogma!',
  futureField: { keep: true }
}], shape);
const zoeWrite = zoePlan.writes[0];
assert.strictEqual(zoeWrite.templateData.versionTag, 'Primary | Example');
assert.ok(!zoeWrite.content.includes('Version Tag'));
assert.ok(!zoeWrite.content.includes('Primary | Example'));
assert.ok(!zoeWrite.content.includes('Zoogma'));
assert.ok(zoeWrite.content.includes('## Guardrails'));
const zoeApplied = applyPlanToRecord(
  { id: 'zoe-1', name: 'Zoe-like', category: 'character', futureField: { keep: true } },
  zoeWrite);
assert.deepStrictEqual(zoeApplied.futureField, { keep: true });
assert.strictEqual(zoeApplied.templateData.notes['ACS-CHAR-NOTES'], 'Zoogma!');

// Unknown heading -> Raw verbatim, flagged.
const oddWrite = plan.writes.find(write => write.id === 'unknown-1');
assert.ok(oddWrite.templateData.raw.includes('## Example Dialogue'));
assert.ok(oddWrite.templateData.raw.includes('"Hello."'));
assert.strictEqual(oddWrite.templateData.rawPopulated, true);
assert.ok(oddWrite.content.includes('## Example Dialogue'));

// Bio/Initial Raw-only templateData, content mirror is the raw body.
const bioWrite = plan.writes.find(write => write.id === 'bio-1');
assert.strictEqual(bioWrite.templateData.entryType, 'bio');
assert.deepStrictEqual(bioWrite.templateData.fields, {});
assert.strictEqual(bioWrite.content, '## Welcome\nHello there.');

// Ensemble structured members/boxes preserved, not duplicated in mirror.
const ensemble = {
  id: 'ens-1', name: 'Crew', category: 'ensemble',
  content: '## Summary\nA crew.\n\n## Guardrails\nNo mutiny.',
  members: [{ id: 'zoe-1', name: 'Zoe-like', role: 'second' }],
  memberIds: ['zoe-1'],
  relationshipBoxes: [{ from: 'zoe-1', to: 'zoe-1', text: 'Trusts herself.' }],
  setting: 'A ship', culture: 'Loyal', rules: 'No lies',
  facilities: 'Galley', atmosphere: 'Warm', notes: 'Private ensemble note',
  unknownEnsembleField: 42
};
const ensPlan = planMigration([ensemble], shape);
assert.deepStrictEqual(ensPlan.failures, []);
const ensApplied = applyPlanToRecord(ensemble, ensPlan.writes[0]);
assert.deepStrictEqual(ensApplied.members, ensemble.members);
assert.deepStrictEqual(ensApplied.relationshipBoxes, ensemble.relationshipBoxes);
assert.strictEqual(ensApplied.setting, 'A ship');
assert.strictEqual(ensApplied.unknownEnsembleField, 42);
assert.ok(!ensApplied.content.includes('second'),
  'structured members must not duplicate into the mirror');
assert.ok(!ensApplied.content.includes('Private ensemble note'));

// Idempotent: applying the plan then replanning writes 0.
const migrated = components.map(component => {
  const write = plan.writes.find(w => w.id === component.id);
  return write ? applyPlanToRecord(component, write) : component;
});
const replan = planMigration(migrated, shape);
assert.strictEqual(replan.counts.toWrite, 0);
assert.strictEqual(replan.counts.alreadyTemplateData, 7);
assert.deepStrictEqual(replan.failures, []);

// Post-migration audit passes on the migrated set, fails loudly otherwise.
const audit = auditMigration(report, replan.report);
assert.strictEqual(audit.ok, true, audit.problems.join(' '));
const badAudit = auditMigration(report, report);
assert.strictEqual(badAudit.ok, false);
assert.ok(badAudit.problems.some(problem => problem.includes('Already-templateData')));

// Failures block: plan carries them and the gate refuses.
const failedPlan = planMigration([
  { id: 'bad-1', name: 'Mystery', category: 'mystery', content: '## What\nThis.' }
], shape);
assert.strictEqual(failedPlan.failures.length, 1);
assert.strictEqual(
  migrationGateState({ report: failedPlan.report }).canBackup, false);
assert.strictEqual(
  migrationGateState({ report: incomplete }).canBackup, false,
  'missing Delphi Approved box blocks backup/migration');
assert.strictEqual(
  migrationGateState({ report: fallback }).canBackup, false,
  'invalid/absent saved shape blocks migration');

// Gate sequencing: dry -> backup -> typed MIGRATE exact.
let gate = migrationGateState({});
assert.strictEqual(gate.canBackup, false);
assert.strictEqual(gate.canMigrate, false);
gate = migrationGateState({ report });
assert.strictEqual(gate.canBackup, true);
assert.strictEqual(gate.canMigrate, false);
assert.ok(gate.reasons.join(' ').includes('fresh full backup'));
const backupInfo = {
  filename: 'anansi-forge-pre-migration-backup-test.json',
  exportedAt: '2026-12-31T20:48:00.000Z',
  componentCount: report.total
};
gate = migrationGateState({ report, backup: backupInfo, typed: 'migrate' });
assert.strictEqual(gate.canMigrate, false, 'typed confirmation is case-exact');
gate = migrationGateState({ report, backup: backupInfo, typed: 'MIGRATE ' });
assert.strictEqual(gate.canMigrate, false, 'typed confirmation is exact, no trim');
gate = migrationGateState({ report, backup: backupInfo, typed: 'MIGRATE' });
assert.strictEqual(gate.canMigrate, true);
assert.strictEqual(gate.counts.toWrite, 6);
assert.strictEqual(gate.counts.rawPopulated, 5);
gate = migrationGateState({
  report, backup: { ...backupInfo, componentCount: 999 }, typed: 'MIGRATE'
});
assert.strictEqual(gate.canMigrate, false, 'backup count mismatch blocks');
const confirmText = confirmMigrationMessage(gate.counts, backupInfo);
assert.ok(confirmText.includes('Records to write: 6 of 7'));
assert.ok(confirmText.includes('Raw-populated records: 5'));
assert.ok(confirmText.includes('preserved verbatim in Raw'));
assert.ok(confirmText.includes('Rollback is restoring that backup in Forge'));

// Backup bundle: Forge export shape + templateShapes envelope.
const bundle = buildBackupBundle({
  stores: {
    vault_components: components,
    projects: [{ id: 'p1' }],
    identities: [{ uuid: 'i1' }]
  },
  savedShape: JSON.stringify(shape),
  draftShape: null,
  exportedAt: '2026-12-31T20:48:00.000Z'
});
assert.strictEqual(bundle._version, 3);
assert.strictEqual(bundle._manifest.slim, false);
assert.strictEqual(bundle.components.length, 7);
assert.strictEqual(bundle.projects.length, 1);
assert.strictEqual(bundle.identities.length, 1);
assert.strictEqual(bundle.templateShapes.schema, 'anansi-template-shapes-backup');
assert.ok(bundle.templateShapes.saved);
assert.strictEqual(bundle.templateShapes.draft, null);
const badBundle = buildBackupBundle({
  stores: { vault_components: [] }, savedShape: '{"nope":true}', draftShape: null
});
assert.strictEqual(badBundle.templateShapes.saved, null);
assert.ok(badBundle.templateShapes.warnings.length);

// Wiring: gates in order, backup before enable, single transaction with
// abort, post-migration audit, rollback instructions.
const source = fs.readFileSync('utilities/template-migration.js', 'utf8');
assert.ok(source.includes("db.transaction('vault_components', 'readwrite')"));
assert.ok(source.includes('tx.abort()'));
assert.ok(source.includes('tx.onabort'));
assert.ok(source.includes('applyPlanToRecord(byId.get(write.id), write)'));
assert.ok(source.includes('auditMigration(preReport, postReport)'));
assert.ok(source.includes('Rollback: restore'));
assert.ok(source.includes('data-migration-backup'));
assert.ok(source.includes('data-migration-typed'));
assert.ok(source.includes('window.confirm(confirmMigrationMessage(g.counts, backup))'));
assert.ok(source.includes('backup = null;'),
  'new dry run / failure invalidates earlier backup');
assert.ok(!source.includes('Run real migration (disabled)'));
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
  assert.ok(html.includes('template-migration.js?v=20261231-migration-write1'), file);
  assert.ok(html.indexOf('template-builder.js') <
    html.indexOf('template-conversion.js'), file);
  assert.ok(html.indexOf('template-conversion.js') <
    html.indexOf('template-migration.js'), file);
});

console.log('template migration dry run + gated write ok');
