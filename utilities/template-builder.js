(() => {
  'use strict';

  const SCHEMA = 'anansi-template-shape';
  const VERSION = 1;
  const ENTRY_TYPES = ['character', 'companion', 'scenario', 'institution', 'ensemble'];
  const ENTRY_LABELS = {
    character: 'Character', companion: 'Companion', scenario: 'Scenario',
    institution: 'Institution', ensemble: 'Ensemble'
  };
  const SPECIAL_TYPES = ['appearance', 'relationships', 'members', 'guardrails'];
  const FIELD_TYPES = ['text', ...SPECIAL_TYPES, 'notes', 'raw'];
  const SIZES = ['small', 'medium', 'large', 'extra-large'];
  const DRAFT_KEY = 'anansi-template-builder-draft-v1';
  const SAVED_KEY = 'anansi-template-shapes-draft-v1';

  const clone = value => JSON.parse(JSON.stringify(value));
  const field = (id, label, type = 'text', size = 'medium', guidance = '', delphiApproved = true) => ({
    kind: 'field', id, label, type, size, guidance, delphiApproved
  });
  const rawField = () => ({
    kind: 'field', id: 'ACS-RAW', label: 'Raw', type: 'raw', size: 'large',
    guidance: 'Verbatim markdown. Always available, always at the bottom.',
    delphiApproved: true, locked: true
  });

  function defaultTemplate(entryType) {
    const templates = {
      character: [
        field('ACS-CHAR-IDENTITY', 'Identity & Background', 'text', 'large', 'Who they are, where they come from, and what shaped them.'),
        field('ACS-CHAR-CORE-PSYCHOLOGY', 'Core Psychology', 'text', 'large', 'What drives them when nobody is watching?'),
        field('ACS-CHAR-INTERPRETIVE-LENS', 'Interpretive Lens', 'text', 'medium', 'How do they read a room, a threat, or a kindness?'),
        field('ACS-CHAR-BEHAVIOR', 'Behavior & Decision-Making', 'text', 'large', 'What do they do under pressure, and how do they choose?'),
        field('ACS-CHAR-VOICE', 'Voice & Expression', 'text', 'medium', 'How do they sound, joke, argue, and go quiet?'),
        field('ACS-CHAR-STRENGTHS-FLAWS', 'Strengths, Flaws & Friction', 'text', 'large', 'Where are they capable, where do they rub, and what costs them?'),
        field('ACS-CHAR-RELATIONSHIPS', 'Relationships', 'relationships', 'large', 'The people who matter and how those bonds actually work.'),
        field('ACS-CHAR-ABILITIES', 'Abilities & Limitations', 'text', 'medium', 'What can they do, and where are the hard edges?'),
        field('ACS-CHAR-HABITS', 'Habits, Interests & Preferences', 'text', 'medium', 'The ordinary details that make them feel lived-in.'),
        field('ACS-CHAR-APPEARANCE', 'Appearance', 'appearance', 'medium', 'What your eyeballs see first.'),
        field('ACS-CHAR-GUARDRAILS', 'Guardrails', 'guardrails', 'medium', 'Portrayal boundaries that keep the character true.'),
        field('ACS-CHAR-NOTES', 'Notes', 'notes', 'medium', 'Private working notes. Never compiled.', false)
      ],
      companion: [
        field('ACS-COMP-OVERVIEW', 'Overview', 'text', 'large', 'What this companion is and why it exists.'),
        field('ACS-COMP-PERSONALITY', 'Personality', 'text', 'large', 'Temperament, values, and emotional shape.'),
        field('ACS-COMP-PERCEPTION', 'Perception', 'text', 'medium', 'How it notices and interprets the world.'),
        field('ACS-COMP-COMMUNICATION', 'Communication', 'text', 'medium', 'How it speaks, signals, and stays silent.'),
        field('ACS-COMP-AGENCY', 'Agency', 'text', 'medium', 'What it can choose, refuse, or initiate.'),
        field('ACS-COMP-MANIFESTATION', 'Manifestation', 'text', 'medium', 'How it appears or makes itself known.'),
        field('ACS-COMP-CAPABILITIES', 'Capabilities', 'text', 'medium', 'What it can do and where it stops.'),
        field('ACS-COMP-INITIATIVE', 'Initiative', 'text', 'medium', 'When it acts without being asked.'),
        field('ACS-COMP-COMBINED-IDENTITY', 'Combined Identity', 'text', 'large', 'How companion and host change one another.'),
        field('ACS-COMP-BOND-DEFAULTS', 'Bond Defaults', 'text', 'medium', 'Starting bond assumptions; variants fill these in.'),
        field('ACS-COMP-NOTES', 'Notes', 'notes', 'medium', 'Private working notes. Never compiled.', false)
      ],
      scenario: [
        field('ACS-SCEN-SETTING', 'Setting', 'text', 'large', 'Where and when this happens.'),
        field('ACS-SCEN-USER-ROLE', 'User Role', 'text', 'medium', 'Who the user is in this situation.'),
        field('ACS-SCEN-SITUATION', 'Opening Situation', 'text', 'large', 'The circumstance that starts play.'),
        field('ACS-SCEN-DYNAMICS', 'Group Dynamics', 'text', 'medium', 'How the people present pull on one another.'),
        field('ACS-SCEN-EXPECTATIONS', 'Story Expectations', 'text', 'medium', 'What kind of story this invites.'),
        field('ACS-SCEN-RELATIONSHIPS', 'Relationships', 'relationships', 'medium', 'Bonds and tensions already in motion.'),
        field('ACS-SCEN-RULES', 'Scenario Rules', 'guardrails', 'medium', 'Rules of the situation and portrayal boundaries.'),
        field('ACS-SCEN-TONE', 'Tone', 'text', 'small', 'The feeling to protect.'),
        field('ACS-SCEN-NOTES', 'Notes', 'notes', 'medium', 'Private working notes. Never compiled.', false)
      ],
      institution: [
        field('ACS-INST-IDENTITY', 'Identity', 'text', 'large', 'What this place or institution is.'),
        field('ACS-INST-RULE', 'The Rule', 'text', 'medium', 'The principle that governs life here.'),
        field('ACS-INST-TONE', 'Tone', 'text', 'small', 'How it feels to be here.'),
        field('ACS-INST-WHAT-MATTERS', 'What Matters Here', 'text', 'medium', 'Values, status, and unspoken priorities.'),
        field('ACS-INST-RULES', 'Rules of the Place', 'text', 'medium', 'Formal and informal rules people live by.'),
        field('ACS-INST-GUARDRAIL', 'Guardrail', 'guardrails', 'medium', 'Portrayal boundaries for this place.'),
        field('ACS-INST-ENTRY', 'Entry / Consequences', 'text', 'medium', 'How people arrive, belong, leave, or pay.'),
        field('ACS-INST-ASSOCIATED', 'Associated Characters', 'members', 'medium', 'Characters associated with this institution.'),
        field('ACS-INST-RELATIONSHIPS', 'Relationships', 'relationships', 'medium', 'Each member’s relationship to the group as a whole.'),
        field('ACS-INST-CANON', 'Canon Facts', 'text', 'medium', 'Facts that must stay true.'),
        field('ACS-INST-NOTES', 'Notes', 'notes', 'medium', 'Private working notes. Never compiled.', false)
      ],
      ensemble: [
        field('ACS-ENS-SUMMARY', 'Summary', 'text', 'large', 'What this team is and why it holds together.'),
        field('ACS-ENS-FACTS', 'Facts', 'text', 'medium', 'Shared facts, history, and operating assumptions.'),
        field('ACS-ENS-GUARDRAILS', 'Guardrails', 'guardrails', 'medium', 'Portrayal boundaries for the ensemble.'),
        field('ACS-ENS-MEMBERS', 'Members', 'members', 'medium', 'Characters who belong to this ensemble.'),
        field('ACS-ENS-RELATIONSHIPS', 'Relationships', 'relationships', 'large', 'Nuanced member-to-member connections.'),
        field('ACS-ENS-NOTES', 'Notes', 'notes', 'medium', 'Private working notes. Never compiled.', false)
      ]
    };
    if (!templates[entryType]) throw new Error(`Unknown entry type: ${entryType}`);
    return { entryType, elements: clone(templates[entryType]), raw: rawField() };
  }

  function defaultState() {
    const templates = {};
    ENTRY_TYPES.forEach(type => { templates[type] = defaultTemplate(type); });
    return { schema: SCHEMA, version: VERSION, status: 'draft', savedAt: null, templates };
  }

  function validateTemplate(template) {
    const errors = [], warnings = [];
    if (!template || typeof template !== 'object') return { errors: ['Template must be an object.'], warnings };
    if (!ENTRY_TYPES.includes(template.entryType)) errors.push(`Unknown entry type: ${template.entryType || '(missing)'}`);
    if (!Array.isArray(template.elements)) errors.push('Template elements must be an array.');
    const elements = Array.isArray(template.elements) ? template.elements : [];
    const labels = new Map(), ids = new Set(), specialCounts = {};
    elements.forEach((el, index) => {
      if (!el || typeof el !== 'object') { errors.push(`Element ${index + 1} must be an object.`); return; }
      if (!['field', 'divider'].includes(el.kind)) errors.push(`Element ${index + 1} has unknown kind: ${el.kind || '(missing)'}`);
      if (!el.id) errors.push(`Element ${index + 1} is missing an ID.`);
      else if (ids.has(el.id)) errors.push(`Duplicate element ID: ${el.id}`);
      else ids.add(el.id);
      const label = String(el.label || '').trim();
      if (!label) errors.push(`Element ${index + 1} is missing a label.`);
      else {
        const key = label.toLowerCase();
        labels.set(key, (labels.get(key) || 0) + 1);
      }
      if (el.kind === 'field') {
        if (!FIELD_TYPES.includes(el.type)) errors.push(`${label || el.id} has unknown field type: ${el.type || '(missing)'}`);
        if (el.type === 'raw') errors.push('Raw must stay locked at the bottom, not in the element list.');
        if (!SIZES.includes(el.size)) errors.push(`${label || el.id} has unknown box size: ${el.size || '(missing)'}`);
        if (SPECIAL_TYPES.includes(el.type)) specialCounts[el.type] = (specialCounts[el.type] || 0) + 1;
      }
      if (el.kind === 'divider' && typeof el.includeHeading !== 'undefined' && typeof el.includeHeading !== 'boolean') {
        errors.push(`${label || el.id} includeHeading must be true or false.`);
      }
    });
    Object.entries(specialCounts).forEach(([type, count]) => {
      if (count > 1) errors.push(`${type} is a once-only special type (${count} present).`);
    });
    [...labels.entries()].filter(([, count]) => count > 1).forEach(([label]) => {
      warnings.push(`Duplicate label: ${label}`);
    });
    if (!template.raw || template.raw.type !== 'raw' || template.raw.locked !== true) {
      errors.push('Raw field must be present, locked, and fixed at the bottom.');
    }
    if (ENTRY_TYPES.includes(template.entryType)) {
      const missing = missingStandardBoxes(template);
      if (missing.length) warnings.push(`Template incomplete for Delphi: missing ${missing.map(el => el.label).join(', ')}.`);
    }
    return { errors, warnings };
  }

  function validateState(state) {
    const errors = [], warnings = [];
    if (!state || typeof state !== 'object') return { errors: ['Shape must be an object.'], warnings };
    if (state.schema !== SCHEMA) errors.push(`Unsupported schema: ${state.schema || '(missing)'}`);
    if (state.version !== VERSION) errors.push(`Unsupported shape version: ${state.version ?? '(missing)'}`);
    if (!state.templates || typeof state.templates !== 'object') errors.push('Shape templates must be an object.');
    ENTRY_TYPES.forEach(type => {
      const template = state.templates && state.templates[type];
      if (!template) { errors.push(`Missing ${ENTRY_LABELS[type]} template.`); return; }
      const result = validateTemplate(template);
      result.errors.forEach(error => errors.push(`${ENTRY_LABELS[type]}: ${error}`));
      result.warnings.forEach(warning => warnings.push(`${ENTRY_LABELS[type]}: ${warning}`));
    });
    return { errors, warnings };
  }

  // Standard boxes are the default Delphi Approved fields for an entry
  // type, matched by ID so renaming a label never counts as missing.
  // Notes are private working space, never a standard box.
  function missingStandardBoxes(template) {
    if (!template || !ENTRY_TYPES.includes(template.entryType)) return [];
    const present = new Set((Array.isArray(template.elements) ? template.elements : [])
      .filter(el => el && el.kind === 'field').map(el => el.id));
    return defaultTemplate(template.entryType).elements
      .filter(el => el.delphiApproved && el.type !== 'notes' && !present.has(el.id))
      .map(el => ({ id: el.id, label: el.label, type: el.type }));
  }

  // Warning shown BEFORE a Delphi Approved or special-type field is
  // removed. Ordinary custom fields and dividers return '' so removal
  // friction stays targeted at the boxes that carry meaning.
  function removalWarning(element, template) {
    if (!element || element.kind !== 'field') return '';
    const special = SPECIAL_TYPES.includes(element.type);
    if (!element.delphiApproved && !special) return '';
    const entryLabel = template && ENTRY_LABELS[template.entryType]
      ? ENTRY_LABELS[template.entryType] : 'this';
    const kinds = [
      element.delphiApproved ? 'a Delphi Approved box' : '',
      special ? `the once-only ${element.type} special type` : ''
    ].filter(Boolean).join(' and ');
    return `Remove “${element.label}” from the ${entryLabel} template?\n\n` +
      `This is ${kinds}. Records using this template become Template incomplete for Delphi. ` +
      `Content stored in this box has nowhere mapped to go under the new shape: on migration, ` +
      `or when a record is saved under the new shape, it dumps to Raw.\n\n` +
      `Export a backup first if you have not already. Remove it anyway?`;
  }

  // Save Shape guard: saving a state with missing standard boxes needs
  // explicit confirmation first. Pure decision helper; the caller owns
  // confirm() and must write nothing when the user cancels.
  function saveGuard(state) {
    const missingByType = ENTRY_TYPES
      .map(type => ({
        entryType: type,
        label: ENTRY_LABELS[type],
        missing: missingStandardBoxes(state && state.templates && state.templates[type])
      }))
      .filter(entry => entry.missing.length);
    if (!missingByType.length) return { needsConfirmation: false, missingByType, message: '' };
    const lines = missingByType.map(entry =>
      `${entry.label}: missing ${entry.missing.map(box => box.label).join(', ')}`);
    const message = `Save this shape with missing Delphi Approved boxes?\n\n${lines.join('\n')}\n\n` +
      `Records using these templates become Template incomplete for Delphi, and content in the ` +
      `missing boxes dumps to Raw on migration or when saved under the new shape.\n\n` +
      `Export a backup first if you have not already. Save anyway?`;
    return { needsConfirmation: true, missingByType, message };
  }

  function canAddType(template, type) {
    if (type === 'raw') return false;
    if (!SPECIAL_TYPES.includes(type)) return true;
    return !template.elements.some(el => el.kind === 'field' && el.type === type);
  }

  function makeId(prefix) {
    const random = typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(16).slice(2, 10);
    return `${prefix}-${random.toUpperCase()}`;
  }

  function addElement(template, kindOrType) {
    const next = clone(template);
    if (kindOrType === 'divider') {
      next.elements.push({ kind: 'divider', id: makeId('AF-DIV'), label: 'New Header', includeHeading: false });
      return next;
    }
    const type = kindOrType;
    if (!FIELD_TYPES.includes(type) || type === 'raw') throw new Error(`Cannot add field type: ${type}`);
    if (!canAddType(next, type)) throw new Error(`${type} is already present and is once-only.`);
    const labels = {
      text: 'New Text Box', appearance: 'Appearance', relationships: 'Relationships',
      members: 'Members', guardrails: 'Guardrails', notes: 'Notes'
    };
    next.elements.push(field(makeId('AF'), labels[type], type, 'medium', '', false));
    return next;
  }

  function moveElement(template, index, direction) {
    const next = clone(template);
    const target = index + direction;
    if (index < 0 || index >= next.elements.length || target < 0 || target >= next.elements.length) return next;
    [next.elements[index], next.elements[target]] = [next.elements[target], next.elements[index]];
    return next;
  }

  function removeElement(template, index) {
    const next = clone(template);
    if (index < 0 || index >= next.elements.length) return next;
    next.elements.splice(index, 1);
    return next;
  }

  function exportShape(state, entryType) {
    const validation = validateState(state);
    if (validation.errors.length) throw new Error(validation.errors.join(' '));
    if (entryType) {
      return {
        schema: SCHEMA, version: VERSION, status: 'draft', entryType,
        template: clone(state.templates[entryType]), exportedAt: new Date().toISOString()
      };
    }
    return { ...clone(state), status: 'draft', exportedAt: new Date().toISOString() };
  }

  function importShape(payload, currentState) {
    if (!payload || typeof payload !== 'object') throw new Error('Imported shape must be a JSON object.');
    if (payload.schema !== SCHEMA) throw new Error(`Unsupported schema: ${payload.schema || '(missing)'}`);
    if (payload.version !== VERSION) throw new Error(`Unsupported shape version: ${payload.version ?? '(missing)'}`);
    let next;
    if (payload.template) {
      if (!ENTRY_TYPES.includes(payload.entryType)) throw new Error(`Unknown entry type: ${payload.entryType || '(missing)'}`);
      next = clone(currentState || defaultState());
      next.templates[payload.entryType] = clone(payload.template);
      next.templates[payload.entryType].entryType = payload.entryType;
    } else {
      next = { ...(currentState ? clone(currentState) : {}), ...clone(payload) };
      delete next.exportedAt;
      delete next.entryType;
      delete next.template;
    }
    next.schema = SCHEMA;
    next.version = VERSION;
    next.status = 'draft';
    const validation = validateState(next);
    if (validation.errors.length) throw new Error(validation.errors.join(' '));
    return next;
  }

  function saveShape(state, entryType, now = new Date().toISOString()) {
    const validation = validateState(state);
    if (validation.errors.length) throw new Error(validation.errors.join(' '));
    const next = clone(state);
    next.status = 'draft';
    next.savedAt = now;
    if (entryType) next.templates[entryType].savedAt = now;
    return next;
  }

  const api = {
    SCHEMA, VERSION, ENTRY_TYPES, ENTRY_LABELS, SPECIAL_TYPES, FIELD_TYPES, SIZES,
    clone, defaultTemplate, defaultState, validateTemplate, validateState,
    canAddType, addElement, moveElement, removeElement, exportShape, importShape, saveShape,
    missingStandardBoxes, removalWarning, saveGuard
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.AnansiTemplateBuilder = api;
  if (typeof document === 'undefined') return;

  const mount = document.getElementById('dashboard-template-builder');
  if (!mount) return;
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
  const load = (key, fallback) => {
    try {
      const parsed = JSON.parse(localStorage.getItem(key) || 'null');
      if (parsed && !validateState(parsed).errors.length) return parsed;
    } catch (_) { /* fall through to fallback */ }
    return clone(fallback);
  };

  let savedState = load(SAVED_KEY, defaultState());
  let draftState = load(DRAFT_KEY, savedState);
  let currentType = 'character';
  let status = 'Draft template only. Nothing is hooked into live Forge records.';
  let guideOpen = false;

  const currentTemplate = () => draftState.templates[currentType];
  const isDirty = () => JSON.stringify(currentTemplate()) !== JSON.stringify(savedState.templates[currentType]);
  function autosaveDraft() {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(draftState));
    const el = mount.querySelector('[data-tb-dirty]');
    if (el) el.textContent = isDirty() ? '● Unsaved shape changes' : '✓ Shape saved';
    renderValidation();
  }
  function renderValidation() {
    const el = mount.querySelector('[data-tb-validation]');
    if (!el) return;
    const result = validateTemplate(currentTemplate());
    const items = [
      ...result.errors.map(error => `<li><strong>Error:</strong> ${esc(error)}</li>`),
      ...result.warnings.map(warning => `<li><strong>Warning:</strong> ${esc(warning)}</li>`)
    ];
    el.innerHTML = items.length ? `<ul>${items.join('')}</ul>` : '<p>✓ Shape validates. Delphi Approved boxes present.</p>';
  }
  function download(name, payload) {
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  function paletteButton(type, label, note) {
    const disabled = !canAddType(currentTemplate(), type);
    return `<button type="button" class="tb-element" data-add="${type}" ${disabled ? 'disabled' : ''}>
      <span>${label}</span><small>${disabled ? 'Already present · once-only' : note}</small></button>`;
  }

  function elementCard(el, index) {
    const controls = `<span class="tb-spacer"></span>
      <button type="button" class="tb-icon" data-move="-1" data-index="${index}" aria-label="Move ${esc(el.label)} up">↑</button>
      <button type="button" class="tb-icon" data-move="1" data-index="${index}" aria-label="Move ${esc(el.label)} down">↓</button>
      <button type="button" class="tb-icon tb-remove" data-remove="${index}" aria-label="Remove ${esc(el.label)}">×</button>`;
    if (el.kind === 'divider') {
      return `<section class="tb-divider-card">
        <div class="tb-card-head"><input class="tb-divider-label" data-edit="label" data-index="${index}" value="${esc(el.label)}" aria-label="Header text">${controls}</div>
        <label class="tb-check"><input type="checkbox" data-edit="includeHeading" data-index="${index}" ${el.includeHeading ? 'checked' : ''}>
        Include as heading in generated output</label>
        <p class="tb-meta">Header · form-only by default · ${esc(el.id)}</p>
      </section>`;
    }
    const badge = el.delphiApproved ? '<span class="tb-badge">✓ Delphi Approved</span>' : '';
    const typeBadge = el.type !== 'text' ? `<span class="tb-badge">${esc(el.type)} type</span>` : '';
    return `<section class="tb-field">
      <div class="tb-card-head">
        <input class="tb-label" data-edit="label" data-index="${index}" value="${esc(el.label)}" aria-label="Field label">
        ${badge}${typeBadge}${controls}
      </div>
      <div class="tb-box tb-size-${esc(el.size)}">${esc(el.guidance || 'Guidance text will appear inside this empty box.')}</div>
      <div class="tb-field-controls">
        <label>Size <select data-edit="size" data-index="${index}" aria-label="Box size">
          ${SIZES.map(size => `<option value="${size}" ${el.size === size ? 'selected' : ''}>${size}</option>`).join('')}
        </select></label>
        <label class="tb-guidance">Guidance <input data-edit="guidance" data-index="${index}" value="${esc(el.guidance || '')}" placeholder="What belongs in this box?"></label>
        <span class="tb-meta">${esc(el.id)}</span>
      </div>
    </section>`;
  }

  function render() {
    const template = currentTemplate();
    mount.innerHTML = `<div class="tb-shell">
      <div class="tb-title"><div><h2>Template Builder</h2>
      <p>Draft shapes only. Toy with the layout all day; nothing changes live until a future migration is approved.</p></div>
      <button type="button" data-guide>${guideOpen ? 'Hide guide' : 'Guide'}</button></div>
      ${guideOpen ? `<div class="tb-guide"><strong>How this works:</strong>
        Categories switch forms. Elements add boxes or headers. Labels, order, sizes, guidance, and headers are presentation;
        prefixed IDs and special types carry meaning. Appearance, Relationships, Members, and Guardrails are once-only.
        Notes are private and never compiled. Raw is locked at the bottom. Bio and Initial Message are Raw-only.
        Deleting a Delphi Approved or special-type box warns first, and Save Shape warns again if standard boxes are
        missing: records become Template incomplete and content in a missing box dumps to Raw on migration or when
        saved under the new shape. Export a backup before removing standard boxes.
        Save Shape saves this draft definition only; Export Shape downloads JSON for validation or sharing.</div>` : ''}
      <div class="tb-tabs" role="tablist" aria-label="Template entry types">
        ${ENTRY_TYPES.map(type => `<button type="button" role="tab" aria-selected="${type === currentType}" class="${type === currentType ? 'on' : ''}" data-type="${type}">${ENTRY_LABELS[type]}</button>`).join('')}
      </div>
      <div class="tb-body">
        <aside class="tb-palette"><h3>Elements</h3>
          ${paletteButton('text', 'Text Box', 'Label + guidance')}
          <button type="button" class="tb-element" data-add="divider"><span>Header</span><small>Divider text</small></button>
          ${paletteButton('appearance', 'Appearance', 'Special type')}
          ${paletteButton('relationships', 'Relationships', 'Special type')}
          ${paletteButton('members', 'Members', 'Special type')}
          ${paletteButton('guardrails', 'Guardrails', 'Special type')}
          ${paletteButton('notes', 'Notes', 'Private · unlimited')}
          <button type="button" class="tb-element" disabled><span>Raw</span><small>Locked · bottom</small></button>
        </aside>
        <main class="tb-canvas" aria-label="${ENTRY_LABELS[currentType]} template canvas">
          ${template.elements.map(elementCard).join('')}
          <section class="tb-field tb-raw"><div class="tb-card-head"><span class="tb-raw-label">Raw</span>
            <span class="tb-badge">Locked</span><span class="tb-spacer"></span><span class="tb-meta">${esc(template.raw.id)}</span></div>
            <div class="tb-box tb-size-large">${esc(template.raw.guidance)}</div></section>
        </main>
      </div>
      <div class="tb-validation" data-tb-validation aria-live="polite"></div>
      <div class="tb-foot">
        <span data-tb-dirty>${isDirty() ? '● Unsaved shape changes' : '✓ Shape saved'}</span>
        <span class="tb-status" aria-live="polite">${esc(status)}</span>
        <span class="tb-spacer"></span>
        <button type="button" data-discard>Discard unsaved</button>
        <button type="button" data-reset>Reset default</button>
        <label class="tb-import">Import Shape<input type="file" accept="application/json,.json" data-import hidden></label>
        <button type="button" data-export-current>Export Shape</button>
        <button type="button" data-export-full>Export Full Set</button>
        <button type="button" class="tb-save" data-save>Save Shape</button>
      </div>
    </div>`;
    bind();
    renderValidation();
  }

  function replaceTemplate(template, nextStatus) {
    draftState.templates[currentType] = template;
    if (nextStatus) status = nextStatus;
    localStorage.setItem(DRAFT_KEY, JSON.stringify(draftState));
    render();
  }

  function bind() {
    mount.querySelector('[data-guide]').onclick = () => { guideOpen = !guideOpen; render(); };
    mount.querySelectorAll('[data-type]').forEach(button => {
      button.onclick = () => { currentType = button.dataset.type; status = `${ENTRY_LABELS[currentType]} draft shape.`; render(); };
    });
    mount.querySelectorAll('[data-add]').forEach(button => {
      button.onclick = () => {
        try { replaceTemplate(addElement(currentTemplate(), button.dataset.add), 'Element added to draft shape.'); }
        catch (error) { status = error.message; render(); }
      };
    });
    mount.querySelectorAll('[data-move]').forEach(button => {
      button.onclick = () => replaceTemplate(
        moveElement(currentTemplate(), Number(button.dataset.index), Number(button.dataset.move)),
        'Draft order updated. Nothing live changed.'
      );
    });
    mount.querySelectorAll('[data-remove]').forEach(button => {
      button.onclick = () => {
        const template = currentTemplate();
        const index = Number(button.dataset.remove);
        const warning = removalWarning(template.elements[index], template);
        if (warning && !confirm(warning)) return;
        replaceTemplate(removeElement(template, index), 'Removed from draft shape only.');
      };
    });
    mount.querySelectorAll('[data-edit]').forEach(input => {
      const eventName = input.type === 'checkbox' || input.tagName === 'SELECT' ? 'change' : 'input';
      input.addEventListener(eventName, () => {
        const el = currentTemplate().elements[Number(input.dataset.index)];
        if (!el) return;
        el[input.dataset.edit] = input.type === 'checkbox' ? input.checked : input.value;
        if (input.dataset.edit === 'guidance') {
          const box = input.closest('.tb-field')?.querySelector('.tb-box');
          if (box) box.textContent = input.value || 'Guidance text will appear inside this empty box.';
        }
        if (input.dataset.edit === 'size') {
          const box = input.closest('.tb-field')?.querySelector('.tb-box');
          if (box) box.className = `tb-box tb-size-${input.value}`;
        }
        autosaveDraft();
      });
    });
    mount.querySelector('[data-save]').onclick = () => {
      const guard = saveGuard(draftState);
      if (guard.needsConfirmation && !confirm(guard.message)) {
        status = 'Save cancelled. Nothing was written; current saved shape unchanged.';
        render();
        return;
      }
      try {
        savedState = saveShape(draftState, currentType);
        localStorage.setItem(SAVED_KEY, JSON.stringify(savedState));
        status = `✓ ${ENTRY_LABELS[currentType]} shape saved as draft definition. Live records unchanged.`;
        if (guard.needsConfirmation) {
          const missing = guard.missingByType
            .map(entry => `${entry.label}: ${entry.missing.map(box => box.label).join(', ')}`)
            .join('; ');
          status += ` ⚠ Template incomplete: missing Delphi Approved boxes (${missing}). ` +
            'Content in missing boxes dumps to Raw on migration or when saved under this shape.';
        }
      } catch (error) { status = `Save refused: ${error.message}`; }
      render();
    };
    mount.querySelector('[data-discard]').onclick = () => {
      draftState.templates[currentType] = clone(savedState.templates[currentType]);
      localStorage.setItem(DRAFT_KEY, JSON.stringify(draftState));
      status = 'Unsaved draft changes discarded.';
      render();
    };
    mount.querySelector('[data-reset]').onclick = () => {
      draftState.templates[currentType] = defaultTemplate(currentType);
      localStorage.setItem(DRAFT_KEY, JSON.stringify(draftState));
      status = 'Draft reset to default. Save Shape to keep it.';
      render();
    };
    mount.querySelector('[data-export-current]').onclick = () => {
      try {
        download(`anansi-template-${currentType}.json`, exportShape(draftState, currentType));
        status = `${ENTRY_LABELS[currentType]} shape exported for validation.`;
      } catch (error) { status = `Export refused: ${error.message}`; }
      render();
    };
    mount.querySelector('[data-export-full]').onclick = () => {
      try {
        download('anansi-template-shapes.json', exportShape(draftState));
        status = 'Full template set exported for validation.';
      } catch (error) { status = `Export refused: ${error.message}`; }
      render();
    };
    mount.querySelector('[data-import]').onchange = async event => {
      const file = event.target.files && event.target.files[0];
      if (!file) return;
      try {
        draftState = importShape(JSON.parse(await file.text()), draftState);
        localStorage.setItem(DRAFT_KEY, JSON.stringify(draftState));
        status = 'Shape imported into draft only. Save Shape to keep it.';
      } catch (error) {
        status = `Import refused: ${error.message}`;
      }
      render();
    };
  }

  render();
})();
