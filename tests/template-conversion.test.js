'use strict';
const assert = require('assert');
const builder = require('../utilities/template-builder.js');
const conversion = require('../utilities/template-conversion.js');
const { parseLegacyComponent, generateMarkdown, normalizeHeading } = conversion;
const template = type => builder.defaultTemplate(type);

// Heading normalization: numbering, bold, punctuation, case.
assert.strictEqual(normalizeHeading('**1. Identity & Background**'), 'identity and background');
assert.strictEqual(normalizeHeading('{{User}} Role'), 'user role');

// Character aliases, Version Tag metadata, name heading, Notes exclusion.
const character = parseLegacyComponent({
  id: 'c1', name: 'Example Hero', category: 'character',
  content: [
    '## Example Hero / The Example', '',
    '## 1. Identity & Background', 'Born somewhere.', '',
    '## Version Tag', 'Golden Era', '',
    '## **Portrayal Guardrails**', 'Never cruel.', '',
    '## Notes', 'Private thought.', '',
    '## Example Dialogue', '"Hello."'
  ].join('\n')
}, template('character'));
assert.strictEqual(character.metadata.versionTag, 'Golden Era');
assert.ok(character.fields['ACS-CHAR-IDENTITY'].includes('Example Hero / The Example'));
assert.ok(character.fields['ACS-CHAR-IDENTITY'].includes('Born somewhere.'));
assert.strictEqual(character.fields['ACS-CHAR-GUARDRAILS'], 'Never cruel.');
assert.strictEqual(character.notes['ACS-CHAR-NOTES'], 'Private thought.');
assert.deepStrictEqual(character.diagnostics.unknownHeadings, ['Example Dialogue']);
assert.ok(character.raw.includes('## Example Dialogue'));
assert.strictEqual(character.rawPopulated, true);
assert.strictEqual(character.diagnostics.accountedSections, character.diagnostics.totalSections);
const characterMd = generateMarkdown(character, template('character'));
assert.ok(!characterMd.includes('Private thought.'));
assert.ok(characterMd.indexOf('Identity & Background') < characterMd.indexOf('Guardrails'));
assert.ok(characterMd.trimEnd().endsWith('"Hello."'));

// Companion and Scenario aliases from the dry run.
const companion = parseLegacyComponent({
  category: 'companion',
  content: '## Communication & Voice\nSoft.\n\n## Bond & Host Relationship\nTrust first.'
}, template('companion'));
assert.strictEqual(companion.fields['ACS-COMP-COMMUNICATION'], 'Soft.');
assert.strictEqual(companion.fields['ACS-COMP-BOND-DEFAULTS'], 'Trust first.');
assert.strictEqual(companion.diagnostics.clean, true);

const scenario = parseLegacyComponent({
  category: 'scenario',
  content: [
    '## **Setting (The World)**', 'A port city.', '',
    '## {{User}}', 'The new keeper.', '',
    '## Character Dynamics', 'Old rivals.', '',
    '## Tone & Narrative Direction', 'Warm dread.'
  ].join('\n')
}, template('scenario'));
assert.strictEqual(scenario.fields['ACS-SCEN-SETTING'], 'A port city.');
assert.strictEqual(scenario.fields['ACS-SCEN-USER-ROLE'], 'The new keeper.');
assert.strictEqual(scenario.fields['ACS-SCEN-DYNAMICS'], 'Old rivals.');
assert.strictEqual(scenario.fields['ACS-SCEN-TONE'], 'Warm dread.');
assert.strictEqual(scenario.diagnostics.clean, true);

// Institution People Here alias; Ensemble structured preservation.
const institution = parseLegacyComponent({
  category: 'institution',
  content: '## Identity\nA school.\n\n## People Here\nThe faculty.'
}, template('institution'));
assert.strictEqual(institution.fields['ACS-INST-ASSOCIATED'], 'The faculty.');

const ensemble = parseLegacyComponent({
  category: 'ensemble',
  content: '## Summary\nA crew.\n\n## Relationships\nThey bicker.',
  members: [{ id: 'a', name: 'Ada', role: 'Captain' }, { id: 'b', name: 'Bo' }],
  relationshipBoxes: [{ from: 'Ada', to: 'Bo', text: 'Trusts her aim.' }],
  notes: 'Private ensemble note.'
}, template('ensemble'));
assert.deepStrictEqual(ensemble.fields['ACS-ENS-MEMBERS'], [
  { id: 'a', name: 'Ada', role: 'Captain' }, { id: 'b', name: 'Bo' }
]);
assert.strictEqual(ensemble.fields['ACS-ENS-RELATIONSHIPS'].text, 'They bicker.');
assert.deepStrictEqual(ensemble.fields['ACS-ENS-RELATIONSHIPS'].structured,
  [{ from: 'Ada', to: 'Bo', text: 'Trusts her aim.' }]);
const ensembleMd = generateMarkdown(ensemble, template('ensemble'));
assert.ok(ensembleMd.includes('- Ada — Captain'));
assert.ok(ensembleMd.includes('Ada → Bo: Trusts her aim.'));
assert.ok(ensembleMd.includes('They bicker.'));
assert.ok(!ensembleMd.includes('Private ensemble note.'));

// memberIds-only preservation.
const idsOnly = parseLegacyComponent(
  { category: 'ensemble', content: '## Summary\nCrew.', memberIds: ['x', 'y'] },
  template('ensemble'));
assert.deepStrictEqual(idsOnly.fields['ACS-ENS-MEMBERS'], [{ id: 'x' }, { id: 'y' }]);

// No headings and preamble go to Raw verbatim; Raw keeps its own headings/quotes.
const rawOnly = parseLegacyComponent(
  { category: 'scenario', content: 'Just prose.\n\n> A quote.' }, template('scenario'));
assert.strictEqual(rawOnly.diagnostics.noHeadings, true);
assert.strictEqual(rawOnly.raw, 'Just prose.\n\n> A quote.');

const preamble = parseLegacyComponent({
  category: 'character',
  content: 'Loose opening line.\n\n## Identity & Background\nKnown.'
}, template('character'));
assert.strictEqual(preamble.diagnostics.preambleToRaw, true);
assert.ok(preamble.raw.includes('Loose opening line.'));

// Bio / Initial Message are Raw-only even with headings.
['bio', 'initial_message'].forEach(category => {
  const record = parseLegacyComponent(
    { category, content: '## Welcome\nHello there.' }, null);
  assert.strictEqual(record.raw, '## Welcome\nHello there.');
  assert.deepStrictEqual(record.fields, {});
  assert.strictEqual(generateMarkdown(record, null), '## Welcome\nHello there.');
});

// Divider output flag and template order.
const custom = template('character');
custom.elements.unshift(
  { kind: 'divider', id: 'AF-DIV-1', label: 'Inner Workings', includeHeading: false },
  { kind: 'divider', id: 'AF-DIV-2', label: 'Outer Workings', includeHeading: true });
const divided = parseLegacyComponent({
  category: 'character',
  content: '## Appearance\nTall.\n\n## Identity & Background\nKnown.'
}, custom);
const dividedMd = generateMarkdown(divided, custom);
assert.ok(!dividedMd.includes('Inner Workings'));
assert.ok(dividedMd.includes('## Outer Workings'));
assert.ok(dividedMd.indexOf('Identity & Background') < dividedMd.indexOf('Appearance'));

// No-loss accounting across a mixed component.
const mixed = parseLegacyComponent({
  category: 'character',
  content: 'Preamble.\n\n## Identity & Background\nA.\n\n## Version Tag\nV1\n\n## Notes\nN.\n\n## Odd Heading\nO.'
}, template('character'));
assert.strictEqual(mixed.diagnostics.accountedSections, mixed.diagnostics.totalSections);
assert.deepStrictEqual(mixed.diagnostics.failures, []);
const coverage = conversion.coverageDiagnostics(mixed, template('character'));
assert.strictEqual(coverage.notesExcluded, true);
assert.strictEqual(coverage.accountedSections, coverage.totalSections);

console.log('template conversion ok');
