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

// Delete/Save warning incident (Dec 31): standard boxes are matched by
// ID, so renaming keeps a box present and deleting makes it missing.
const renamed = tb.clone(state.templates.character);
renamed.elements.find(el => el.id === 'ACS-CHAR-GUARDRAILS').label = 'Hard Lines';
assert.deepEqual(tb.missingStandardBoxes(renamed), []);
const guardrailsGone = tb.clone(state.templates.character);
guardrailsGone.elements = guardrailsGone.elements.filter(el => el.id !== 'ACS-CHAR-GUARDRAILS');
assert.deepEqual(tb.missingStandardBoxes(guardrailsGone),
  [{ id: 'ACS-CHAR-GUARDRAILS', label: 'Guardrails', type: 'guardrails' }]);
assert.deepEqual(tb.missingStandardBoxes(state.templates.character), []);
assert.deepEqual(tb.missingStandardBoxes(null), []);
// Notes are never a standard box.
const notesGone = tb.clone(state.templates.character);
notesGone.elements = notesGone.elements.filter(el => el.type !== 'notes');
assert.deepEqual(tb.missingStandardBoxes(notesGone), []);

// Removal warning fires before deleting Delphi Approved / special boxes,
// and stays silent for ordinary custom fields and dividers.
const guardrailsEl = state.templates.character.elements.find(el => el.id === 'ACS-CHAR-GUARDRAILS');
const warning = tb.removalWarning(guardrailsEl, state.templates.character);
assert(warning.includes('Guardrails'), warning);
assert(warning.includes('Delphi Approved'), warning);
assert(warning.includes('Template incomplete'), warning);
assert(warning.includes('dumps to Raw'), warning);
assert(warning.includes('Export a backup first'), warning);
const custom = tb.addElement(state.templates.character, 'text').elements.at(-1);
assert.equal(tb.removalWarning(custom, state.templates.character), '');
assert.equal(tb.removalWarning(divider, state.templates.character), '');
const customSpecial = { ...guardrailsEl, id: 'AF-CUSTOM-GUARDRAILS', delphiApproved: false };
assert(tb.removalWarning(customSpecial, state.templates.character).includes('special type'));

// Save guard: complete shapes save silently; missing boxes need
// confirmation listing entry type and labels, backup-first included.
assert.deepEqual(tb.saveGuard(state), { needsConfirmation: false, missingByType: [], message: '' });
const incompleteState = tb.clone(state);
incompleteState.templates.character = guardrailsGone;
incompleteState.templates.ensemble.elements =
  incompleteState.templates.ensemble.elements.filter(el => el.id !== 'ACS-ENS-MEMBERS');
const guard = tb.saveGuard(incompleteState);
assert.equal(guard.needsConfirmation, true);
assert.deepEqual(guard.missingByType.map(entry => entry.entryType), ['character', 'ensemble']);
assert(guard.message.includes('Character: missing Guardrails'), guard.message);
assert(guard.message.includes('Ensemble: missing Members'), guard.message);
assert(guard.message.includes('Template incomplete'), guard.message);
assert(guard.message.includes('dumps to Raw'), guard.message);
assert(guard.message.includes('Export a backup first'), guard.message);

// Wiring: confirm runs before removal and before any Save Shape write;
// cancelling Save writes nothing and says so.
const builderSource = fs.readFileSync('utilities/template-builder.js', 'utf8');
const removeHandler = builderSource.slice(builderSource.indexOf("querySelectorAll('[data-remove]')"));
assert(removeHandler.indexOf('removalWarning(') < removeHandler.indexOf('removeElement('));
assert(removeHandler.includes('if (warning && !confirm(warning)) return;'));
const saveHandler = builderSource.slice(builderSource.indexOf("querySelector('[data-save]')"));
assert(saveHandler.indexOf('saveGuard(draftState)') < saveHandler.indexOf('localStorage.setItem(SAVED_KEY'));
assert(saveHandler.includes('if (guard.needsConfirmation && !confirm(guard.message))'));
assert(saveHandler.includes('Save cancelled. Nothing was written'));
assert(saveHandler.includes('⚠ Template incomplete: missing Delphi Approved boxes'));
assert(builderSource.includes('Deleting a Delphi Approved or special-type box warns first'));

// Integration is targeted and identical in both static entry points.
for (const file of ['index.html', 'dashboard/index.html']) {
  const html = fs.readFileSync(file, 'utf8');
  assert(html.includes('id="dashboard-template-builder"'), file);
  assert(html.includes("template-builder.css?v=20261231-template-builder1"), file);
  assert(html.includes("template-builder.js?v=20261231-builder-warning1"), file);
  assert(html.includes("utilities.js?v=20261231-template-builder1"), file);
}
assert.equal(fs.readFileSync('index.html', 'utf8'), fs.readFileSync('dashboard/index.html', 'utf8'));

console.log('template builder ok');
