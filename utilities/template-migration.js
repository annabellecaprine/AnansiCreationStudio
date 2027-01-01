(() => {
  'use strict';

  // Template Migration: dry run first, then a gated real write path.
  // Gates in order: clean dry run this session (0 accounting failures,
  // valid saved shape, no missing Delphi Approved boxes), fresh full
  // backup exported from this panel this session, exact counts shown,
  // typed MIGRATE plus a confirm dialog. The write is one IndexedDB
  // transaction; any error aborts the whole transaction. Rollback is
  // restoring the pre-migration backup in Forge.

  const SAVED_SHAPE_KEY = 'anansi-template-shapes-draft-v1';
  const BASELINE_NOTE = 'Dec 31, 2026 backup shadow baseline: 647 components; ' +
    'Character 361 clean / 6 unknown / 0 no-headings, Companion 6 clean, ' +
    'Scenario 53 clean / 13 unknown / 26 no-headings, Institution and ' +
    'Ensemble Raw-flagged as expected, Bio + Initial Message Raw-only, ' +
    '0 accounting failures. Live counts below are reported as found; ' +
    'the live database may differ and is not forced to match.';
  const REAL_MIGRATION_GATE = 'Real migration unlocks only after, in order: ' +
    'a clean dry run this session (0 accounting failures, valid saved shape, ' +
    'no missing Delphi Approved boxes), a fresh full backup exported from ' +
    'this panel in the same session, the exact record count shown, a typed ' +
    'MIGRATE confirmation plus confirm dialog, and Bradley approving these ' +
    'dry-run counts. Rollback is restoring the pre-migration backup in Forge.';
  const DRAFT_SHAPE_KEY = 'anansi-template-builder-draft-v1';
  const TYPED_CONFIRMATION = 'MIGRATE';

  const text = value => value === null || value === undefined ? '' : String(value);
  const clean = value => text(value).trim();
  const clone = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));

  function dependencies(injected) {
    if (injected && injected.builder && injected.conversion) return injected;
    if (typeof module !== 'undefined' && module.exports &&
        typeof require === 'function') {
      return {
        builder: require('./template-builder.js'),
        conversion: require('./template-conversion.js')
      };
    }
    return {
      builder: typeof window !== 'undefined' ? window.AnansiTemplateBuilder : null,
      conversion: typeof window !== 'undefined' ? window.AnansiTemplateConversion : null
    };
  }

  function resolveShape(shapeState, builder) {
    if (!shapeState) {
      return {
        state: builder.defaultState(),
        source: 'built-in defaults',
        warning: 'No saved template shape found; dry run used built-in defaults.'
      };
    }
    const validation = builder.validateState(shapeState);
    if (validation.errors.length) {
      return {
        state: builder.defaultState(),
        source: 'built-in defaults',
        warning: `Saved template shape is invalid (${validation.errors.join(' ')}); ` +
          'dry run used built-in defaults and changed nothing.'
      };
    }
    return { state: clone(shapeState), source: 'saved template shape', warning: '' };
  }

  function emptyCategory() {
    return {
      total: 0, clean: 0, unknown: 0, noHeadings: 0, rawPopulated: 0,
      alreadyTemplateData: 0, rawOnly: 0, accountingFailures: 0,
      versionTags: 0
    };
  }

  function validTemplateData(value) {
    return Boolean(value && typeof value === 'object' &&
      value.fields && typeof value.fields === 'object' && !Array.isArray(value.fields) &&
      typeof value.raw === 'string' &&
      value.notes && typeof value.notes === 'object' && !Array.isArray(value.notes));
  }

  function buildDryRunReport(components, shapeState, options = {}) {
    const { builder, conversion } = dependencies(options.dependencies);
    if (!builder || !conversion) {
      throw new Error('Template Builder/conversion modules are not loaded.');
    }
    const list = Array.isArray(components) ? components : [];
    const resolved = resolveShape(shapeState, builder);
    const guard = builder.saveGuard(resolved.state);
    const report = {
      kind: 'anansi-template-migration-dry-run',
      version: 1,
      generatedAt: options.generatedAt || new Date().toISOString(),
      dryRunOnly: true,
      writesPerformed: 0,
      shapeSource: resolved.source,
      shapeWarning: resolved.warning,
      missingDelphiApproved: guard.missingByType,
      templateIncomplete: guard.needsConfirmation,
      baselineNote: BASELINE_NOTE,
      total: list.length,
      totals: emptyCategory(),
      byCategory: {},
      unknownHeadings: [],
      rawPopulatedRecords: [],
      versionTags: [],
      accountingFailures: [],
      records: []
    };
    report.totals.total = list.length;
    const unknownCounts = new Map();

    list.forEach((component, index) => {
      const source = component && typeof component === 'object' ? component : {};
      const category = clean(source.category) || '(missing category)';
      const name = clean(source.name) || '(unnamed)';
      const bucket = report.byCategory[category] ||
        (report.byCategory[category] = emptyCategory());
      bucket.total += 1;
      const record = {
        index, id: source.id || null, name, category,
        classification: '', rawPopulated: false,
        unknownHeadings: [], versionTag: null, failures: []
      };

      const fail = message => {
        record.failures.push(message);
        report.accountingFailures.push({
          index, id: record.id, name, category, message
        });
      };
      const finish = classification => {
        record.classification = classification;
        bucket[classification] += 1;
        report.totals[classification] += 1;
        if (record.rawPopulated) {
          bucket.rawPopulated += 1;
          report.totals.rawPopulated += 1;
          // Frozen input order: names are appended exactly as read and
          // are never re-sorted under the reader.
          report.rawPopulatedRecords.push({ index, id: record.id, name, category });
        }
        if (record.versionTag) {
          bucket.versionTags += 1;
          report.totals.versionTags += 1;
          report.versionTags.push({
            index, id: record.id, name, category, versionTag: record.versionTag
          });
        }
        report.records.push(record);
      };

      if (source.templateData !== undefined && source.templateData !== null) {
        if (!validTemplateData(source.templateData)) {
          fail('Existing templateData is malformed; migration must not guess at it.');
          finish('accountingFailures');
          return;
        }
        record.rawPopulated = Boolean(source.templateData.rawPopulated ||
          clean(source.templateData.raw));
        record.versionTag = clean(source.templateData.versionTag) || null;
        finish('alreadyTemplateData');
        return;
      }

      const entryType = category === 'organization' || category === 'org'
        ? (source.orgKind === 'ensemble' ? 'ensemble' : 'institution')
        : category;
      const rawOnly = entryType === 'bio' || entryType === 'initial_message' ||
        entryType === 'initial-message';
      const template = rawOnly ? null : resolved.state.templates[entryType];
      if (!rawOnly && !template) {
        fail(`No template for category “${category}”; record cannot be accounted for.`);
        finish('accountingFailures');
        return;
      }

      let parsed;
      try {
        parsed = conversion.parseLegacyComponent(source, template);
      } catch (error) {
        fail(`Shadow conversion threw: ${error.message}`);
        finish('accountingFailures');
        return;
      }
      const diagnostics = parsed.diagnostics || {};
      const coverage = conversion.coverageDiagnostics(parsed, template);
      record.unknownHeadings = clone(diagnostics.unknownHeadings || []);
      record.unknownHeadings.forEach(heading => {
        unknownCounts.set(heading, (unknownCounts.get(heading) || 0) + 1);
      });
      record.rawPopulated = Boolean(parsed.rawPopulated);
      record.versionTag = clean(diagnostics.versionTag) || null;
      (diagnostics.failures || []).forEach(fail);
      if (diagnostics.accountedSections !== diagnostics.totalSections &&
          !(diagnostics.failures || []).length) {
        fail(`Accounted ${diagnostics.accountedSections}/${diagnostics.totalSections} sections.`);
      }
      if (!coverage.notesExcluded) {
        fail('Private Notes leaked into generated markdown during shadow conversion.');
      }
      if (record.failures.length) finish('accountingFailures');
      else if (rawOnly) finish('rawOnly');
      else if (diagnostics.noHeadings) finish('noHeadings');
      else if (record.unknownHeadings.length || diagnostics.preambleToRaw) finish('unknown');
      else finish('clean');
    });

    report.unknownHeadings = [...unknownCounts.entries()]
      .map(([heading, count]) => ({ heading, count }))
      .sort((a, b) => b.count - a.count || a.heading.localeCompare(b.heading));
    return report;
  }

  function reportMarkdown(report) {
    const lines = [
      '# Template Migration Dry Run',
      '',
      `Generated: ${report.generatedAt}`,
      `Shape source: ${report.shapeSource}`,
      'Dry run only. Writes performed: 0.',
      ''
    ];
    if (report.shapeWarning) lines.push(`> ⚠ ${report.shapeWarning}`, '');
    if (report.templateIncomplete) {
      lines.push('> ⚠ Template incomplete: missing Delphi Approved boxes: ' +
        report.missingDelphiApproved.map(entry =>
          `${entry.label}: ${entry.missing.map(box => box.label).join(', ')}`).join('; ') +
        '. Content in missing boxes would dump to Raw on migration.', '');
    }
    if (report.accountingFailures.length) {
      lines.push(`> ⛔ ACCOUNTING FAILURES: ${report.accountingFailures.length}. ` +
        'Do not migrate until every failure below is understood.', '');
      report.accountingFailures.forEach(failure => {
        lines.push(`- ${failure.name} (${failure.category}): ${failure.message}`);
      });
      lines.push('');
    } else {
      lines.push('✓ Accounting failures: 0.', '');
    }
    lines.push(
      `Total components: ${report.total}`,
      `Clean: ${report.totals.clean} · Unknown headings: ${report.totals.unknown} · ` +
        `No headings: ${report.totals.noHeadings} · Raw populated: ${report.totals.rawPopulated} · ` +
        `Already templateData: ${report.totals.alreadyTemplateData} · ` +
        `Raw-only (Bio/Initial): ${report.totals.rawOnly} · ` +
        `Version Tags extracted: ${report.totals.versionTags}`,
      '',
      '## By category',
      '',
      '| Category | Total | Clean | Unknown | No headings | Raw populated | Already templateData | Raw-only | Failures | Version Tags |',
      '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|'
    );
    Object.entries(report.byCategory).forEach(([category, c]) => {
      lines.push(`| ${category} | ${c.total} | ${c.clean} | ${c.unknown} | ${c.noHeadings} | ` +
        `${c.rawPopulated} | ${c.alreadyTemplateData} | ${c.rawOnly} | ` +
        `${c.accountingFailures} | ${c.versionTags} |`);
    });
    lines.push('', '## Unknown headings', '');
    if (report.unknownHeadings.length) {
      report.unknownHeadings.forEach(item => lines.push(`- ${item.heading} ×${item.count}`));
    } else lines.push('- None.');
    lines.push('', '## Raw-populated records (input order)', '');
    if (report.rawPopulatedRecords.length) {
      report.rawPopulatedRecords.forEach(item =>
        lines.push(`- ${item.name} (${item.category})`));
    } else lines.push('- None.');
    lines.push('', '## Baseline comparison note', '', report.baselineNote, '',
      '## Real migration gate', '', REAL_MIGRATION_GATE, '');
    return lines.join('\n');
  }

  function entryTypeFor(component) {
    const category = clean(component && component.category).toLowerCase();
    if (category === 'organization' || category === 'org') {
      return component.orgKind === 'ensemble' ? 'ensemble' : 'institution';
    }
    return category;
  }

  function isRawOnly(entryType) {
    return entryType === 'bio' || entryType === 'initial_message' ||
      entryType === 'initial-message';
  }

  // Mirror generation matching Forge buildSavePayload/generatedMirror:
  // Notes excluded, Version Tag metadata-only (never emitted), Raw
  // verbatim at the bottom, structured members/relationship boxes not
  // duplicated into the mirror (only their prose text, if any, shows).
  function generatedMirror(parsed, template, conversion) {
    if (!template || !Array.isArray(template.elements)) {
      return text(parsed.raw).trimEnd();
    }
    const parts = [];
    template.elements.forEach(element => {
      if (!element) return;
      if (element.kind === 'divider') {
        if (element.includeHeading || element.includeInOutput) {
          parts.push(`## ${element.label}`);
        }
        return;
      }
      if (element.kind !== 'field' || element.type === 'notes' ||
          element.type === 'raw') return;
      const value = parsed.fields ? parsed.fields[element.id] : undefined;
      const structured = Array.isArray(value) ||
        (value && typeof value === 'object' && value.structured !== undefined);
      const rendered = structured
        ? (value && typeof value === 'object' && !Array.isArray(value)
            ? clean(value.text) : '')
        : conversion.renderStructured(value);
      if (clean(rendered)) parts.push(`## ${element.label}\n\n${rendered.trim()}`);
    });
    if (clean(parsed.raw)) parts.push(text(parsed.raw).trimEnd());
    return parts.join('\n\n');
  }

  function templateDataFromParsed(parsed) {
    const fields = {};
    Object.entries(parsed.fields || {}).forEach(([id, value]) => {
      if (value !== undefined && value !== '') fields[id] = clone(value);
    });
    const notes = {};
    Object.entries(parsed.notes || {}).forEach(([id, value]) => {
      if (value !== undefined && value !== '') notes[id] = clone(value);
    });
    const data = {
      schemaVersion: parsed.schemaVersion || 1,
      templateVersion: parsed.templateVersion || 1,
      entryType: parsed.entryType,
      fields,
      raw: text(parsed.raw),
      notes,
      rawPopulated: Boolean(parsed.rawPopulated || clean(parsed.raw))
    };
    const versionTag = clean(parsed.metadata && parsed.metadata.versionTag) ||
      clean(parsed.diagnostics && parsed.diagnostics.versionTag);
    if (versionTag) data.versionTag = versionTag;
    return data;
  }

  // Pure migration plan: writes (records to update), skips (already
  // templateData, untouched), failures (from the dry-run accounting).
  // Planning never mutates the input components.
  function planMigration(components, shapeState, options = {}) {
    const { builder, conversion } = dependencies(options.dependencies);
    if (!builder || !conversion) {
      throw new Error('Template Builder/conversion modules are not loaded.');
    }
    const list = Array.isArray(components) ? components : [];
    const report = buildDryRunReport(list, shapeState, options);
    const resolved = resolveShape(shapeState, builder);
    const plan = {
      report,
      writes: [],
      skips: [],
      failures: clone(report.accountingFailures),
      counts: {
        total: report.total,
        toWrite: 0,
        alreadyTemplateData: report.totals.alreadyTemplateData,
        rawPopulated: report.totals.rawPopulated,
        unknown: report.totals.unknown,
        accountingFailures: report.totals.accountingFailures
      }
    };
    const seenIds = new Set();
    list.forEach((component, index) => {
      const source = component && typeof component === 'object' ? component : {};
      const record = report.records[index];
      if (record && record.classification === 'alreadyTemplateData') {
        plan.skips.push({ index, id: source.id || null, name: record.name });
        return;
      }
      if (record && record.classification === 'accountingFailures') return;
      if (!source.id) {
        plan.failures.push({
          index, id: null, name: record ? record.name : '(unnamed)',
          category: record ? record.category : '',
          message: 'Record has no id; migration cannot write it safely.'
        });
        return;
      }
      if (seenIds.has(source.id)) {
        plan.failures.push({
          index, id: source.id, name: record.name, category: record.category,
          message: 'Duplicate record id; migration must not guess which wins.'
        });
        return;
      }
      seenIds.add(source.id);
      const entryType = entryTypeFor(source);
      const template = isRawOnly(entryType)
        ? null : resolved.state.templates[entryType];
      const parsed = conversion.parseLegacyComponent(source, template);
      plan.writes.push({
        index,
        id: source.id,
        name: record.name,
        category: record.category,
        entryType: parsed.entryType,
        classification: record.classification,
        rawPopulated: Boolean(parsed.rawPopulated),
        originalContent: text(source.content),
        templateData: templateDataFromParsed(parsed),
        content: generatedMirror(parsed, template, conversion)
      });
    });
    plan.counts.toWrite = plan.writes.length;
    plan.counts.accountingFailures = plan.failures.length;
    return plan;
  }

  // Pure record application: complete original preserved (structured
  // members/boxes, Phase C fields, unknown fields all ride along);
  // only templateData and the generated content mirror change.
  function applyPlanToRecord(component, plannedWrite) {
    const next = clone(component || {});
    next.templateData = clone(plannedWrite.templateData);
    next.content = plannedWrite.content;
    return next;
  }

  // Gate state machine. Every gate must pass, in order, this session.
  function migrationGateState(input = {}) {
    const report = input.report || null;
    const backup = input.backup || null;
    const typed = input.typed === undefined ? '' : String(input.typed);
    const reasons = [];
    if (!report) reasons.push('Run the dry run first.');
    else {
      if (report.accountingFailures.length) {
        reasons.push(`Dry run has ${report.accountingFailures.length} ` +
          'accounting failure(s); migration is blocked.');
      }
      if (report.shapeWarning) {
        reasons.push('Saved template shape is missing or invalid; ' +
          'migration requires the valid saved shape, not defaults.');
      }
      if (report.templateIncomplete) {
        reasons.push('Template incomplete: missing Delphi Approved boxes; ' +
          'migration is blocked until the shape is whole.');
      }
    }
    const dryRunClean = Boolean(report) && reasons.length === 0;
    if (dryRunClean && !backup) {
      reasons.push('Export a fresh full backup from this panel first.');
    }
    if (dryRunClean && backup &&
        backup.componentCount !== report.total) {
      reasons.push(`Backup holds ${backup.componentCount} component(s) but ` +
        `the dry run examined ${report.total}; rerun dry run and backup.`);
    }
    const backupDone = dryRunClean && Boolean(backup) &&
      backup.componentCount === report.total;
    if (backupDone && typed !== TYPED_CONFIRMATION) {
      reasons.push(`Type ${TYPED_CONFIRMATION} exactly to unlock migration.`);
    }
    return {
      dryRunClean,
      backupDone,
      canBackup: dryRunClean,
      canMigrate: backupDone && typed === TYPED_CONFIRMATION,
      reasons,
      counts: report ? {
        total: report.total,
        toWrite: report.total - report.totals.alreadyTemplateData,
        alreadyTemplateData: report.totals.alreadyTemplateData,
        rawPopulated: report.totals.rawPopulated,
        unknown: report.totals.unknown,
        accountingFailures: report.totals.accountingFailures
      } : null
    };
  }

  function confirmMigrationMessage(counts, backup) {
    return `Run real template migration now?\n\n` +
      `Records to write: ${counts.toWrite} of ${counts.total} ` +
      `(${counts.alreadyTemplateData} already templateData, skipped unchanged).\n` +
      `Raw-populated records: ${counts.rawPopulated}. ` +
      `Unknown-heading records: ${counts.unknown} ` +
      '(unknown content is preserved verbatim in Raw).\n\n' +
      `Backup exported this session: ${backup.filename} ` +
      `(${backup.componentCount} components, ${backup.exportedAt}).\n` +
      'Rollback is restoring that backup in Forge. ' +
      'The write is a single transaction; any error aborts it whole.';
  }

  // Full backup bundle in Forge export shape (restore-compatible):
  // every readable store, uncapped, plus the templateShapes envelope.
  const BACKUP_STORE_KEYS = {
    vault_components: 'components',
    projects: 'projects',
    personas: 'personas',
    tracker_records: 'trackerRecords',
    bio_builder_records: 'bioBuilderRecords',
    bio_themes: 'bioThemes',
    component_versions: 'component_versions',
    activity_log: 'activity_log',
    covers: 'covers',
    cover_refs: 'coverReferences',
    project_receipts: 'projectReceipts',
    universes: 'universes',
    identities: 'identities'
  };

  function shapeEnvelopeHalf(value, builder) {
    if (value === null || value === undefined || value === '') {
      return { state: null, errors: [] };
    }
    let parsed = value;
    if (typeof value === 'string') {
      try { parsed = JSON.parse(value); }
      catch (error) { return { state: null, errors: [error.message] }; }
    }
    const validation = builder.validateState(parsed);
    return validation.errors.length
      ? { state: null, errors: validation.errors }
      : { state: clone(parsed), errors: [] };
  }

  function buildBackupBundle(input = {}, options = {}) {
    const { builder } = dependencies(options.dependencies);
    const stores = input.stores || {};
    const exportedAt = input.exportedAt || new Date().toISOString();
    const bundle = {
      _version: 3,
      _exportedAt: exportedAt,
      _exportOptions: { fullBackup: true, source: 'utilities-template-migration' },
      _manifest: {
        product: 'AnansiForge',
        slim: false,
        purpose: 'pre-template-migration rollback backup',
        sections: {}
      }
    };
    Object.entries(BACKUP_STORE_KEYS).forEach(([store, key]) => {
      bundle[key] = Array.isArray(stores[store]) ? clone(stores[store]) : [];
      bundle._manifest.sections[key] = bundle[key].length;
    });
    const saved = shapeEnvelopeHalf(input.savedShape, builder);
    const draft = shapeEnvelopeHalf(input.draftShape, builder);
    bundle.templateShapes = {
      schema: 'anansi-template-shapes-backup',
      version: 1,
      exportedAt,
      saved: saved.state,
      draft: draft.state,
      warnings: [
        ...saved.errors.map(e => `saved shape not exported: ${e}`),
        ...draft.errors.map(e => `draft shape not exported: ${e}`)
      ]
    };
    bundle._manifest.sections.templateShapes = saved.state ? 1 : 0;
    return bundle;
  }

  // Post-migration audit comparison against the pre-run report.
  function auditMigration(preReport, postReport) {
    const problems = [];
    if (postReport.total !== preReport.total) {
      problems.push(`Total changed: ${preReport.total} -> ${postReport.total}.`);
    }
    if (postReport.totals.alreadyTemplateData !== postReport.total) {
      problems.push(`Already-templateData is ` +
        `${postReport.totals.alreadyTemplateData}/${postReport.total}, expected all.`);
    }
    if (postReport.accountingFailures.length) {
      problems.push(`Post-migration accounting failures: ` +
        `${postReport.accountingFailures.length}.`);
    }
    const preRaw = preReport.rawPopulatedRecords.map(r => `${r.id}:${r.name}`);
    const postRaw = postReport.rawPopulatedRecords.map(r => `${r.id}:${r.name}`);
    if (JSON.stringify(preRaw) !== JSON.stringify(postRaw)) {
      problems.push('Raw-populated record list differs from the pre-run dry run.');
    }
    return { ok: problems.length === 0, problems };
  }


  const api = {
    SAVED_SHAPE_KEY, DRAFT_SHAPE_KEY, BASELINE_NOTE, REAL_MIGRATION_GATE,
    TYPED_CONFIRMATION, BACKUP_STORE_KEYS,
    buildDryRunReport, reportMarkdown, validTemplateData,
    planMigration, applyPlanToRecord, migrationGateState,
    confirmMigrationMessage, buildBackupBundle, auditMigration,
    generatedMirror, templateDataFromParsed
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof document === 'undefined') return;

  const mount = document.getElementById('dashboard-template-migration');
  if (!mount) return;
  const esc = value => text(value).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
  const request = req => new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  let report = null;
  let plan = null;
  let backup = null;
  let typed = '';
  let banner = '';
  let status = 'Not run yet. Dry run first; migration stays locked until every gate passes.';

  function download(filename, body, type) {
    const blob = new Blob([body], { type });
    const anchor = document.createElement('a');
    anchor.href = URL.createObjectURL(blob);
    anchor.download = filename;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(anchor.href), 1000);
  }

  function gate() {
    return migrationGateState({ report, backup, typed });
  }

  function render() {
    const g = gate();
    const rows = report ? Object.entries(report.byCategory).map(([category, c]) =>
      `<tr><td>${esc(category)}</td><td>${c.total}</td><td>${c.clean}</td>` +
      `<td>${c.unknown}</td><td>${c.noHeadings}</td><td>${c.rawPopulated}</td>` +
      `<td>${c.alreadyTemplateData}</td><td>${c.rawOnly}</td>` +
      `<td>${c.accountingFailures}</td><td>${c.versionTags}</td></tr>`).join('') : '';
    mount.innerHTML = `
      <div class="metrics-card" style="margin-top:12px">
        <h3>🧪 Template Migration</h3>
        <p class="muted">Dry run first (read-only). Real migration unlocks only after:
        clean dry run → fresh full backup from this panel → exact counts →
        typed ${TYPED_CONFIRMATION} + confirm dialog. One transaction;
        any error aborts it whole. Rollback: restore the backup in Forge.</p>
        <p data-migration-status>${esc(status)}</p>
        ${banner ? `<p data-migration-banner><strong>${esc(banner)}</strong></p>` : ''}
        ${report && report.shapeWarning
          ? `<p>⚠ ${esc(report.shapeWarning)}</p>` : ''}
        ${report && report.templateIncomplete
          ? `<p>⚠ <strong>Template incomplete:</strong> missing Delphi Approved boxes: ${esc(
              report.missingDelphiApproved.map(entry =>
                `${entry.label}: ${entry.missing.map(box => box.label).join(', ')}`).join('; '))}.
              Content in missing boxes would dump to Raw on migration. Migration is blocked.</p>` : ''}
        ${report && report.accountingFailures.length
          ? `<p>⛔ <strong>ACCOUNTING FAILURES: ${report.accountingFailures.length}.</strong>
              Do not migrate until every failure is understood.</p>
              <ul>${report.accountingFailures.map(failure =>
                `<li>${esc(failure.name)} (${esc(failure.category)}): ${esc(failure.message)}</li>`).join('')}</ul>`
          : report ? '<p>✓ Accounting failures: 0.</p>' : ''}
        <div class="metrics-actions">
          <button type="button" data-migration-run>1. Run dry run (read-only)</button>
          <button type="button" data-migration-json ${report ? '' : 'disabled'}>Export report (.json)</button>
          <button type="button" data-migration-md ${report ? '' : 'disabled'}>Export report (.md)</button>
          <button type="button" data-migration-backup ${g.canBackup ? '' : 'disabled'}>
            2. Export fresh full backup</button>
        </div>
        ${backup ? `<p>✓ Backup exported this session: ${esc(backup.filename)}
          (${backup.componentCount} components, ${esc(backup.exportedAt)}).</p>` : ''}
        ${g.counts ? `<p><strong>Exact counts:</strong> records to write
          ${g.counts.toWrite} of ${g.counts.total} ·
          already templateData ${g.counts.alreadyTemplateData} (skipped unchanged) ·
          Raw-populated ${g.counts.rawPopulated} · unknown-heading ${g.counts.unknown} ·
          accounting failures ${g.counts.accountingFailures}.</p>` : ''}
        <p>
          <label>3. Type ${TYPED_CONFIRMATION} exactly:
            <input type="text" data-migration-typed value="${esc(typed)}"
              autocomplete="off" ${g.backupDone ? '' : 'disabled'}>
          </label>
          <button type="button" data-migration-real ${g.canMigrate ? '' : 'disabled'}>
            4. Run real migration</button>
        </p>
        ${g.reasons.length
          ? `<p class="muted">Migration locked: ${esc(g.reasons.join(' '))}</p>` : ''}
        <p class="muted">${esc(REAL_MIGRATION_GATE)}</p>
        ${report ? `
          <p><strong>Total ${report.total}</strong> · Clean ${report.totals.clean} ·
          Unknown ${report.totals.unknown} · No headings ${report.totals.noHeadings} ·
          Raw populated ${report.totals.rawPopulated} ·
          Already templateData ${report.totals.alreadyTemplateData} ·
          Raw-only ${report.totals.rawOnly} ·
          Version Tags extracted ${report.totals.versionTags}</p>
          <div style="overflow-x:auto"><table>
            <thead><tr><th>Category</th><th>Total</th><th>Clean</th><th>Unknown</th>
            <th>No headings</th><th>Raw populated</th><th>Already templateData</th>
            <th>Raw-only</th><th>Failures</th><th>Version Tags</th></tr></thead>
            <tbody>${rows}</tbody>
          </table></div>
          <h4>Unknown headings (${report.unknownHeadings.length})</h4>
          ${report.unknownHeadings.length
            ? `<ul>${report.unknownHeadings.map(item =>
                `<li>${esc(item.heading)} ×${item.count}</li>`).join('')}</ul>`
            : '<p>✓ None.</p>'}
          <h4>Raw-populated records (${report.rawPopulatedRecords.length}, input order)</h4>
          ${report.rawPopulatedRecords.length
            ? `<ol>${report.rawPopulatedRecords.map(item =>
                `<li>${esc(item.name)} (${esc(item.category)})</li>`).join('')}</ol>`
            : '<p>✓ None.</p>'}
          <p class="muted">${esc(report.baselineNote)}</p>` : ''}
      </div>`;
    mount.querySelector('[data-migration-run]').onclick = runDryRun;
    const jsonButton = mount.querySelector('[data-migration-json]');
    const mdButton = mount.querySelector('[data-migration-md]');
    const backupButton = mount.querySelector('[data-migration-backup]');
    const realButton = mount.querySelector('[data-migration-real]');
    const typedInput = mount.querySelector('[data-migration-typed]');
    if (jsonButton) jsonButton.onclick = () => report &&
      download('anansi-template-migration-dry-run.json',
        JSON.stringify(report, null, 2), 'application/json');
    if (mdButton) mdButton.onclick = () => report &&
      download('anansi-template-migration-dry-run.md',
        reportMarkdown(report), 'text/markdown');
    if (backupButton) backupButton.onclick = exportBackup;
    if (realButton) realButton.onclick = runMigration;
    if (typedInput) typedInput.oninput = () => {
      typed = typedInput.value;
      // Update only the lock state; never re-render under the typist.
      const next = gate();
      realButton.disabled = !next.canMigrate;
    };
  }

  async function openForgeDb() {
    const databases = await indexedDB.databases();
    if (!databases.some(db => db.name === 'anansi-forge')) {
      throw new Error('Forge database not found on this origin.');
    }
    return request(indexedDB.open('anansi-forge'));
  }

  async function readComponents(db) {
    return db.objectStoreNames.contains('vault_components')
      ? request(db.transaction('vault_components', 'readonly')
          .objectStore('vault_components').getAll())
      : [];
  }

  function readShapeState() {
    try {
      return JSON.parse(localStorage.getItem(SAVED_SHAPE_KEY) || 'null');
    } catch (_) {
      return null;
    }
  }

  async function runDryRun() {
    status = 'Running read-only dry run…';
    banner = '';
    render();
    try {
      const db = await openForgeDb();
      let components;
      try {
        components = await readComponents(db);
      } finally {
        db.close();
      }
      plan = planMigration(components, readShapeState());
      report = plan.report;
      // A new dry run invalidates any earlier backup/typing this session:
      // gates must be satisfied against these exact counts, in order.
      backup = null;
      typed = '';
      const g = gate();
      status = `Dry run complete at ${report.generatedAt}. ` +
        `${report.total} component(s) examined; writes performed: 0. ` +
        (g.canBackup
          ? 'Gate 1 passed. Export the fresh full backup next.'
          : `Migration locked: ${g.reasons.join(' ')}`);
    } catch (error) {
      report = null;
      plan = null;
      backup = null;
      typed = '';
      status = `Dry run failed: ${error.message}. Nothing was written.`;
    }
    render();
  }

  async function exportBackup() {
    if (!gate().canBackup) return;
    status = 'Exporting fresh full backup…';
    render();
    try {
      const db = await openForgeDb();
      const stores = {};
      try {
        const names = Object.keys(BACKUP_STORE_KEYS)
          .filter(name => db.objectStoreNames.contains(name));
        if (!names.includes('vault_components')) {
          throw new Error('vault_components store missing; backup refused.');
        }
        const tx = db.transaction(names, 'readonly');
        await Promise.all(names.map(async name => {
          stores[name] = await request(tx.objectStore(name).getAll());
        }));
      } finally {
        db.close();
      }
      const exportedAt = new Date().toISOString();
      const bundle = buildBackupBundle({
        stores,
        savedShape: localStorage.getItem(SAVED_SHAPE_KEY),
        draftShape: localStorage.getItem(DRAFT_SHAPE_KEY),
        exportedAt
      });
      if (!bundle.templateShapes.saved) {
        throw new Error('Saved template shape could not be exported ' +
          `(${bundle.templateShapes.warnings.join(' ')}); backup refused.`);
      }
      const filename = 'anansi-forge-pre-migration-backup-' +
        exportedAt.replace(/[:.]/g, '-') + '.json';
      download(filename, JSON.stringify(bundle), 'application/json');
      backup = {
        filename,
        exportedAt,
        componentCount: bundle.components.length
      };
      typed = '';
      const g = gate();
      status = g.backupDone
        ? `Backup exported: ${filename} (${backup.componentCount} components). ` +
          `Gate 2 passed. Type ${TYPED_CONFIRMATION} to unlock migration.`
        : `Backup exported but gate not satisfied: ${g.reasons.join(' ')}`;
    } catch (error) {
      backup = null;
      typed = '';
      status = `Backup failed: ${error.message}. Migration stays locked; nothing was written.`;
    }
    render();
  }

  async function runMigration() {
    const g = gate();
    if (!g.canMigrate || !plan) return;
    if (!window.confirm(confirmMigrationMessage(g.counts, backup))) {
      status = 'Migration cancelled at confirm dialog. Nothing was written.';
      render();
      return;
    }
    const preReport = report;
    const writes = plan.writes;
    status = `Migrating ${writes.length} record(s) in one transaction…`;
    banner = '';
    render();
    try {
      const db = await openForgeDb();
      try {
        await new Promise((resolve, reject) => {
          const tx = db.transaction('vault_components', 'readwrite');
          const store = tx.objectStore('vault_components');
          let settled = false;
          const fail = error => {
            if (settled) return;
            settled = true;
            try { tx.abort(); } catch (_) { /* already aborting */ }
            reject(error);
          };
          tx.oncomplete = () => { if (!settled) { settled = true; resolve(); } };
          tx.onabort = () => fail(tx.error ||
            new Error('Migration transaction aborted; no records were changed.'));
          tx.onerror = () => fail(tx.error ||
            new Error('Migration transaction failed; no records were changed.'));
          const getAll = store.getAll();
          getAll.onerror = () => fail(getAll.error);
          getAll.onsuccess = () => {
            try {
              const current = getAll.result || [];
              if (current.length !== preReport.total) {
                throw new Error(`Component count changed since dry run ` +
                  `(${preReport.total} -> ${current.length}); aborting. ` +
                  'Rerun dry run and backup.');
              }
              const byId = new Map(current.map(record => [record.id, record]));
              // Verify every planned record is still exactly as planned
              // before the first put; mismatch aborts the whole transaction.
              writes.forEach(write => {
                const existing = byId.get(write.id);
                if (!existing) {
                  throw new Error(`Record ${write.name} vanished since dry run; aborting.`);
                }
                if (existing.templateData !== undefined &&
                    existing.templateData !== null) {
                  throw new Error(`Record ${write.name} gained templateData ` +
                    'since dry run; aborting. Rerun dry run and backup.');
                }
                if (text(existing.content) !== write.originalContent) {
                  throw new Error(`Record ${write.name} changed since dry run; ` +
                    'aborting. Rerun dry run and backup.');
                }
              });
              writes.forEach(write => {
                store.put(applyPlanToRecord(byId.get(write.id), write));
              });
            } catch (error) {
              fail(error);
            }
          };
        });
      } finally {
        db.close();
      }

      // Post-migration audit: fresh read, same report builder.
      const auditDb = await openForgeDb();
      let postComponents;
      try {
        postComponents = await readComponents(auditDb);
      } finally {
        auditDb.close();
      }
      const postPlan = planMigration(postComponents, readShapeState());
      const postReport = postPlan.report;
      const audit = auditMigration(preReport, postReport);
      report = postReport;
      plan = postPlan;
      const backupName = backup.filename;
      backup = null;
      typed = '';
      if (audit.ok) {
        banner = `✓ Migration complete: ${writes.length} record(s) written, ` +
          `${preReport.totals.alreadyTemplateData} skipped unchanged, ` +
          `total ${postReport.total}, already-templateData ` +
          `${postReport.totals.alreadyTemplateData}/${postReport.total}, ` +
          `accounting failures 0, Raw list matches dry run. ` +
          `Rollback backup: ${backupName} (restore in Forge if needed).`;
        status = 'Post-migration audit passed. Rerunning migration now writes 0.';
      } else {
        banner = `⛔ Migration wrote ${writes.length} record(s) but the ` +
          `post-migration audit found problems: ${audit.problems.join(' ')} ` +
          `Rollback: restore ${backupName} in Forge.`;
        status = 'Post-migration audit FAILED. Do not proceed; consider rollback.';
      }
    } catch (error) {
      banner = `⛔ Migration aborted: ${error.message} ` +
        'The transaction was rolled back; no partial state was kept. ' +
        `Rollback backup remains ${backup ? backup.filename : '(none)'}.`;
      status = 'Migration aborted. Rerun dry run and backup before trying again.';
      backup = null;
      typed = '';
    }
    render();
  }

  render();
})();
