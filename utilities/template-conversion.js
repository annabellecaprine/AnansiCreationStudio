(() => {
  'use strict';

  const SCHEMA_VERSION = 1;
  const TEMPLATE_VERSION = 1;
  const RAW_ID = 'ACS-RAW';

  const clone = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
  const text = value => value === null || value === undefined ? '' : String(value);
  const cleanBody = value => text(value).replace(/\r\n?/g, '\n').trim();

  function normalizeHeading(value) {
    return text(value)
      .replace(/[*_`~]/g, '')
      .replace(/^\s*(?:section\s+)?\d+\s*[.)\]:-]\s*/i, '')
      .replace(/:\s*$/, '')
      .toLowerCase()
      .replace(/&/g, ' and ')
      .replace(/\{\{\s*user\s*\}\}/g, 'user')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim()
      .replace(/\s+/g, ' ');
  }

  // Alias keys and targets are normalized heading text. Targets resolve
  // against the supplied template by label first, then by special type.
  const ALIASES = {
    character: {
      'identity': 'identity and background',
      'background': 'identity and background',
      'portrayal guardrails': 'guardrails',
      'portrayal guardrail': 'guardrails',
      'guardrail': 'guardrails',
      'strengths flaws and friction': 'strengths flaws and friction',
      'habits interests and preferences': 'habits interests and preferences'
    },
    companion: {
      'communication and voice': 'communication',
      'agency and control': 'agency',
      'manifestation and expression': 'manifestation',
      'capabilities and limitations': 'capabilities',
      'initiative and restraint': 'initiative',
      'bond and host relationship': 'bond defaults',
      'bond defaults': 'bond defaults',
      'host relationship': 'bond defaults'
    },
    scenario: {
      'setting the world': 'setting',
      'the world': 'setting',
      'premise': 'opening situation',
      'current situation': 'opening situation',
      'situation': 'opening situation',
      'user': 'user role',
      'user role': 'user role',
      'character dynamics': 'group dynamics',
      'group dynamic': 'group dynamics',
      'social dynamics': 'group dynamics',
      'household dynamics': 'group dynamics',
      'relationship progression': 'relationships',
      'relationship development': 'relationships',
      'narrative rules': 'scenario rules',
      'rules': 'scenario rules',
      'tone and narrative direction': 'tone',
      'narrative direction': 'tone',
      'story expectation': 'story expectations',
      'expectations': 'story expectations',
      'overview': 'opening situation',
      'background': 'setting',
      'user s role': 'user role',
      'central tone': 'tone',
      'interaction rules': 'scenario rules'
    },
    institution: {
      'people here': 'associated characters',
      'associated character': 'associated characters',
      'overview': 'identity',
      'guardrails': 'guardrail',
      'narrative tone': 'tone',
      'notes special instructions': 'notes',
      'special instructions': 'notes'
    },
    ensemble: {
      'overview': 'summary',
      'identity and background': 'summary',
      'organizational purpose': 'summary',
      'crew': 'members',
      'relationships and conflicts': 'relationships',
      'portrayal guardrails': 'guardrails',
      'guardrail': 'guardrails'
    }
  };

  function entryTypeFor(component, template) {
    if (template && template.entryType) return template.entryType;
    const category = text(component && component.category).toLowerCase();
    if (category === 'organization' || category === 'org') {
      return component.orgKind === 'ensemble' ? 'ensemble' : 'institution';
    }
    return category || 'character';
  }

  function splitSections(content) {
    const source = text(content).replace(/\r\n?/g, '\n');
    const lines = source.split('\n');
    const sections = [];
    let preamble = [];
    let current = null;
    lines.forEach(line => {
      const match = line.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/);
      if (match) {
        if (current) sections.push(current);
        current = { heading: match[2].trim(), level: match[1].length, bodyLines: [] };
      } else if (current) current.bodyLines.push(line);
      else preamble.push(line);
    });
    if (current) sections.push(current);
    return {
      preamble: preamble.join('\n'),
      sections: sections.map(section => ({
        heading: section.heading,
        level: section.level,
        body: section.bodyLines.join('\n'),
        verbatim: `${'#'.repeat(section.level)} ${section.heading}\n${section.bodyLines.join('\n')}`.trimEnd()
      }))
    };
  }

  function fieldIndex(template) {
    const byLabel = new Map();
    const byType = new Map();
    const elements = template && Array.isArray(template.elements) ? template.elements : [];
    elements.filter(el => el && el.kind === 'field').forEach(el => {
      byLabel.set(normalizeHeading(el.label), el);
      if (!byType.has(el.type)) byType.set(el.type, el);
    });
    return { byLabel, byType, elements };
  }

  function resolveField(heading, entryType, index) {
    const normalized = normalizeHeading(heading);
    if (index.byLabel.has(normalized)) return { field: index.byLabel.get(normalized), alias: null };
    const target = (ALIASES[entryType] || {})[normalized];
    if (target && index.byLabel.has(target)) {
      return { field: index.byLabel.get(target), alias: heading };
    }
    if (target && index.byType.has(target)) return { field: index.byType.get(target), alias: heading };
    return { field: null, alias: null };
  }

  function appendText(existing, addition) {
    const next = cleanBody(addition);
    if (!next) return existing;
    if (!existing) return next;
    if (typeof existing === 'string') return `${existing}\n\n${next}`;
    if (existing && typeof existing === 'object' && !Array.isArray(existing)) {
      return { ...existing, text: existing.text ? `${existing.text}\n\n${next}` : next };
    }
    return { structured: clone(existing), text: next };
  }

  function structuredValue(component, type) {
    if (type === 'members') {
      if (Array.isArray(component.members) && component.members.length) return clone(component.members);
      if (Array.isArray(component.memberIds) && component.memberIds.length) {
        return component.memberIds.map(id => ({ id }));
      }
    }
    if (type === 'relationships') {
      const boxes = component.relationshipBoxes || component.relationships;
      if (Array.isArray(boxes) && boxes.length) return clone(boxes);
      if (boxes && typeof boxes === 'object' && Object.keys(boxes).length) return clone(boxes);
    }
    return null;
  }

  function parseLegacyComponent(component, template) {
    const original = clone(component || {});
    const entryType = entryTypeFor(original, template);
    const content = text(original.content);
    const diagnostics = {
      clean: true,
      unknownHeadings: [],
      noHeadings: false,
      aliasesUsed: [],
      versionTag: null,
      nameHeadings: [],
      preambleToRaw: false,
      structuredFields: [],
      sections: [],
      accountedSections: 0,
      totalSections: 0,
      originalChars: content.length,
      accountedChars: 0,
      failures: []
    };
    const record = {
      schemaVersion: SCHEMA_VERSION,
      templateVersion: TEMPLATE_VERSION,
      entryType,
      fields: {},
      raw: '',
      notes: {},
      rawPopulated: false,
      metadata: {
        id: original.id || null,
        name: original.name || null,
        category: original.category || entryType,
        versionTag: null
      },
      diagnostics,
      original
    };

    if (entryType === 'bio' || entryType === 'initial_message' || entryType === 'initial-message') {
      record.entryType = entryType === 'initial-message' ? 'initial_message' : entryType;
      record.raw = content;
      record.rawPopulated = Boolean(cleanBody(content));
      diagnostics.noHeadings = !/^#{1,6}\s+/m.test(content);
      diagnostics.totalSections = cleanBody(content) ? 1 : 0;
      diagnostics.accountedSections = diagnostics.totalSections;
      diagnostics.accountedChars = content.length;
      diagnostics.sections.push({ heading: null, disposition: 'raw-only', chars: content.length });
      return record;
    }

    const index = fieldIndex(template);
    const { preamble, sections } = splitSections(content);
    diagnostics.noHeadings = sections.length === 0;
    diagnostics.totalSections = sections.length + (cleanBody(preamble) ? 1 : 0);

    const rawParts = [];
    const addRaw = (verbatim, heading, chars) => {
      if (cleanBody(verbatim)) rawParts.push(text(verbatim).trimEnd());
      diagnostics.sections.push({ heading: heading || null, disposition: 'raw', chars });
      diagnostics.accountedSections += 1;
      diagnostics.accountedChars += chars;
    };

    if (cleanBody(preamble)) {
      diagnostics.preambleToRaw = true;
      diagnostics.clean = false;
      addRaw(preamble, null, preamble.length);
    }
    if (diagnostics.noHeadings && cleanBody(content) && !cleanBody(preamble)) {
      addRaw(content, null, content.length);
    }

    const identityField = index.byLabel.get('identity and background') || index.byLabel.get('identity') || index.byLabel.get('summary') || index.byLabel.get('overview') || index.byLabel.get('opening situation');
    let sawIdentity = false;

    sections.forEach((section, sectionIndex) => {
      const normalized = normalizeHeading(section.heading);
      const body = cleanBody(section.body);
      const chars = section.verbatim.length;

      if (normalized === 'version tag' || normalized === 'version') {
        diagnostics.versionTag = body || section.heading;
        record.metadata.versionTag = diagnostics.versionTag;
        diagnostics.sections.push({ heading: section.heading, disposition: 'metadata', chars });
        diagnostics.accountedSections += 1;
        diagnostics.accountedChars += chars;
        return;
      }
      if (normalized === 'component name') {
        diagnostics.nameHeadings.push(section.heading);
        if (identityField && body) {
          record.fields[identityField.id] = appendText(record.fields[identityField.id], body);
        } else if (body) rawParts.push(section.verbatim);
        diagnostics.sections.push({ heading: section.heading, disposition: 'name-heading', chars });
        diagnostics.accountedSections += 1;
        diagnostics.accountedChars += chars;
        return;
      }

      const resolved = resolveField(section.heading, entryType, index);
      if (resolved.field) {
        const field = resolved.field;
        if (field.id === (identityField && identityField.id)) sawIdentity = true;
        if (resolved.alias) diagnostics.aliasesUsed.push({ heading: section.heading, fieldId: field.id, label: field.label });
        if (field.type === 'notes') {
          if (body) record.notes[field.id] = appendText(record.notes[field.id], body);
          diagnostics.sections.push({ heading: section.heading, disposition: 'notes', fieldId: field.id, chars });
        } else {
          if (body) record.fields[field.id] = appendText(record.fields[field.id], body);
          diagnostics.sections.push({ heading: section.heading, disposition: 'field', fieldId: field.id, chars });
        }
        diagnostics.accountedSections += 1;
        diagnostics.accountedChars += chars;
        return;
      }

      // Character name headings sit immediately before Identity or
      // immediately after it (before Version Tag) in the legacy corpus.
      const next = sections[sectionIndex + 1];
      const nextNormalized = next ? normalizeHeading(next.heading) : '';
      const componentName = normalizeHeading(text(original.name).replace(/\([^)]*\)/g, ''));
      const titleHeading = sectionIndex <= 1 && componentName && identityField &&
        (normalized.includes(componentName) || componentName.includes(normalized) ||
         normalized.replace(/^scenario /, '').includes(componentName));
      const looksLikeNameHeading = titleHeading ||
        (entryType === 'character' && identityField && sectionIndex <= 1 &&
        (nextNormalized === 'identity and background' || nextNormalized === 'version tag' || sawIdentity));
      if (looksLikeNameHeading) {
        diagnostics.nameHeadings.push(section.heading);
        const merged = body ? `${section.heading}\n\n${body}` : section.heading;
        record.fields[identityField.id] = appendText(record.fields[identityField.id], merged);
        diagnostics.sections.push({ heading: section.heading, disposition: 'name-heading', fieldId: identityField.id, chars });
        diagnostics.accountedSections += 1;
        diagnostics.accountedChars += chars;
        return;
      }

      diagnostics.unknownHeadings.push(section.heading);
      diagnostics.clean = false;
      addRaw(section.verbatim, section.heading, chars);
    });

    // Structured legacy data is preserved in its special field. If prose
    // also exists for that field, both are kept; neither overwrites.
    ['members', 'relationships'].forEach(type => {
      const field = index.byType.get(type);
      const structured = structuredValue(original, type);
      if (!field || structured === null) return;
      const existing = record.fields[field.id];
      record.fields[field.id] = existing
        ? { structured, text: typeof existing === 'string' ? existing : existing.text || '' }
        : structured;
      diagnostics.structuredFields.push(field.id);
    });

    // Phase C institution fields and private component notes, when a
    // backup carries them, fold into fields/notes without silent loss.
    const phaseC = [
      ['setting', 'identity'], ['culture', 'what matters here'],
      ['rules', 'rules of the place'], ['facilities', 'canon facts'],
      ['atmosphere', 'tone']
    ];
    phaseC.forEach(([key, label]) => {
      const field = index.byLabel.get(label);
      if (!field || !cleanBody(original[key])) return;
      record.fields[field.id] = appendText(record.fields[field.id], `${key}: ${cleanBody(original[key])}`);
      diagnostics.structuredFields.push(field.id);
    });
    if (cleanBody(original.notes)) {
      const notesField = index.byType.get('notes');
      const notesId = notesField ? notesField.id : 'AF-LEGACY-NOTES';
      record.notes[notesId] = appendText(record.notes[notesId], original.notes);
      diagnostics.structuredFields.push(notesId);
    }

    record.raw = rawParts.join('\n\n');
    record.rawPopulated = Boolean(cleanBody(record.raw));
    if (diagnostics.noHeadings && cleanBody(content)) diagnostics.clean = false;
    if (diagnostics.unknownHeadings.length || diagnostics.preambleToRaw) diagnostics.clean = false;
    if (diagnostics.accountedSections !== diagnostics.totalSections) {
      diagnostics.failures.push(`Accounted ${diagnostics.accountedSections}/${diagnostics.totalSections} sections.`);
      diagnostics.clean = false;
    }
    return record;
  }

  function renderStructured(value) {
    if (Array.isArray(value)) {
      return value.map(item => {
        if (item === null || item === undefined) return '';
        if (typeof item !== 'object') return `- ${item}`;
        const name = item.name || item.label || item.id || item.characterId || item.memberId || '';
        const role = item.role ? ` — ${item.role}` : '';
        const from = item.fromName || item.from || item.sourceName || item.sourceId || '';
        const to = item.toName || item.to || item.targetName || item.targetId || '';
        const body = item.text || item.body || item.content || item.description || '';
        if (from || to) return `- ${from}${to ? ` → ${to}` : ''}${body ? `: ${body}` : ''}`;
        if (name) return `- ${name}${role}${body ? `: ${body}` : ''}`;
        return `- ${JSON.stringify(item)}`;
      }).filter(Boolean).join('\n');
    }
    if (value && typeof value === 'object') {
      const parts = [];
      if (value.structured !== undefined) parts.push(renderStructured(value.structured));
      if (cleanBody(value.text)) parts.push(cleanBody(value.text));
      if (!parts.length) {
        Object.keys(value).sort().forEach(key => {
          const item = value[key];
          parts.push(typeof item === 'object' ? `- ${key}: ${JSON.stringify(item)}` : `- ${key}: ${item}`);
        });
      }
      return parts.filter(Boolean).join('\n\n');
    }
    return cleanBody(value);
  }

  function generateMarkdown(record, template) {
    if (!record) return '';
    if (!template || !Array.isArray(template.elements)) {
      return text(record.raw).trimEnd();
    }
    const parts = [];
    template.elements.forEach(element => {
      if (!element) return;
      if (element.kind === 'divider') {
        if (element.includeHeading || element.includeInOutput) parts.push(`## ${element.label}`);
        return;
      }
      if (element.kind !== 'field' || element.type === 'notes' || element.type === 'raw') return;
      const value = record.fields ? record.fields[element.id] : undefined;
      const rendered = renderStructured(value);
      if (cleanBody(rendered)) parts.push(`## ${element.label}\n\n${rendered.trim()}`);
    });
    if (cleanBody(record.raw)) parts.push(text(record.raw).trimEnd());
    return parts.join('\n\n');
  }

  function coverageDiagnostics(record, template) {
    const generated = generateMarkdown(record, template);
    const diagnostics = record.diagnostics || {};
    return {
      generatedChars: generated.length,
      originalChars: diagnostics.originalChars || 0,
      accountedSections: diagnostics.accountedSections || 0,
      totalSections: diagnostics.totalSections || 0,
      unknownHeadings: clone(diagnostics.unknownHeadings || []),
      rawPopulated: Boolean(record.rawPopulated),
      notesExcluded: !Object.values(record.notes || {}).some(note => cleanBody(note) && generated.includes(cleanBody(note))),
      failures: clone(diagnostics.failures || [])
    };
  }

  const api = {
    SCHEMA_VERSION, TEMPLATE_VERSION, RAW_ID, ALIASES,
    normalizeHeading, splitSections, parseLegacyComponent,
    generateMarkdown, coverageDiagnostics, renderStructured
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.AnansiTemplateConversion = api;
})();
