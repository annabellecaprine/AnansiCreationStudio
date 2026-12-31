const assert = require('assert');
const fs = require('fs');
const tb = require('../utilities/template-builder.js');

// Defaults cover every entry type and keep Raw locked at the bottom.
const state = tb.defaultState();
assert.deepEqual(tb.validateState(state).errors, []);
for (const type of tb.ENTRY_TYPES) {
  const template = state.templates[type];
  assert.equal(template.raw.type, 'raw');
  assert.equal(template.raw.locked, true);
  assert(!template.elements.some(el => el.type === 'raw'), `${type} Raw must not be reorderable`);
}
assert(state.templates.institution.elements.some(el => el.label === 'Associated Characters' && el.type === 'members'));
assert.deepEqual(
  state.templates.ensemble.elements.map(el => el.label),
  ['Summary', 'Facts', 'Guardrails', 'Members', 'Relationships', 'Notes']
);

// Special types are once-only; Notes are unlimited; Raw cannot be added.
assert.equal(tb.canAddType(state.templates.character, 'appearance'), false);
assert.throws(() => tb.addElement(state.templates.character, 'appearance'), /once-only/);
assert.equal(tb.canAddType(state.templates.character, 'notes'), true);
assert.equal(tb.canAddType(state.templates.character, 'raw'), false);
assert.throws(() => tb.addElement(state.templates.character, 'raw'), /Cannot add/);

// Headers/divider flag round-trips and defaults form-only.
let character = tb.addElement(state.templates.character, 'divider');
const divider = character.elements.at(-1);
assert.equal(divider.kind, 'divider');
assert.equal(divider.includeHeading, false);
divider.includeHeading = true;
character = tb.moveElement(character, character.elements.length - 1, -1);
assert.equal(character.elements.at(-2).includeHeading, true);
character = tb.removeElement(character, character.elements.length - 2);
assert(!character.elements.some(el => el.kind === 'divider'));

// Validation catches duplicates and missing Delphi Approved boxes as warnings.
const duplicate = tb.clone(state.templates.character);
duplicate.elements.push({ ...duplicate.elements[0], id: 'AF-DUPLICATE-LABEL' });
assert(tb.validateTemplate(duplicate).warnings.some(w => w.includes('Duplicate label')));
const incomplete = tb.clone(state.templates.character);
incomplete.elements = incomplete.elements.filter(el => el.id !== 'ACS-CHAR-APPEARANCE');
assert(tb.validateTemplate(incomplete).warnings.some(w => w.includes('Template incomplete for Delphi')));

// Export/import round-trip preserves unknown fields and prefixed IDs.
const exported = tb.exportShape(state, 'character');
exported.template.futureField = { keep: true };
exported.template.elements[0].futureElementField = 'preserve me';
const imported = tb.importShape(exported, tb.defaultState());
assert.equal(imported.templates.character.futureField.keep, true);
assert.equal(imported.templates.character.elements[0].futureElementField, 'preserve me');
assert.equal(imported.templates.character.elements[0].id, 'ACS-CHAR-IDENTITY');
const full = tb.exportShape(imported);
assert.equal(tb.importShape(full).templates.ensemble.raw.id, 'ACS-RAW');
assert.throws(() => tb.importShape({ schema: 'nope', version: 1 }), /Unsupported schema/);
assert.throws(() => tb.importShape({ schema: tb.SCHEMA, version: 99 }), /Unsupported shape version/);

// Save Shape is pure draft-definition logic; it does not mutate the input.
const before = JSON.stringify(state);
const saved = tb.saveShape(state, 'character', '2026-12-31T21:00:00.000Z');
assert.equal(JSON.stringify(state), before);
assert.equal(saved.status, 'draft');
assert.equal(saved.savedAt, '2026-12-31T21:00:00.000Z');
assert.equal(saved.templates.character.savedAt, '2026-12-31T21:00:00.000Z');

// Integration is targeted and identical in both static entry points.
for (const file of ['index.html', 'dashboard/index.html']) {
  const html = fs.readFileSync(file, 'utf8');
  assert(html.includes('id="dashboard-template-builder"'), file);
  assert(html.includes("template-builder.css?v=20261231-template-builder1"), file);
  assert(html.includes("template-builder.js?v=20261231-template-builder1"), file);
  assert(html.includes("utilities.js?v=20261231-template-builder1"), file);
}
assert.equal(fs.readFileSync('index.html', 'utf8'), fs.readFileSync('dashboard/index.html', 'utf8'));

console.log('template builder ok');
