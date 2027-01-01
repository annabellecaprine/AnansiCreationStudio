(() => {
  'use strict';

  // Template Migration dry run only. This module reads component records
  // and the saved template shape, runs shadow conversion in memory, and
  // renders/downloads a report. It deliberately has no migration path:
  // the real-run control below is disabled until a later, separately
  // approved slice implements the backup-first typed-confirm gate.

  const SAVED_SHAPE_KEY = 'anansi-template-shapes-draft-v1';
  const BASELINE_NOTE = 'Dec 31, 2026 backup shadow baseline: 647 components; ' +
    'Character 361 clean / 6 unknown / 0 no-headings, Companion 6 clean, ' +
    'Scenario 53 clean / 13 unknown / 26 no-headings, Institution and ' +
    'Ensemble Raw-flagged as expected, Bio + Initial Message Raw-only, ' +
    '0 accounting failures. Live counts below are reported as found; ' +
    'the live database may differ and is not forced to match.';
  const REAL_MIGRATION_GATE = 'Real migration is disabled in this slice. ' +
    'It unlocks only in a later approved slice after: a fresh full backup ' +
    'exported in the same session, the exact record count shown, a typed ' +
    'confirmation, and Bradley approving these dry-run counts.';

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

  const api = {
    SAVED_SHAPE_KEY, BASELINE_NOTE, REAL_MIGRATION_GATE,
    buildDryRunReport, reportMarkdown, validTemplateData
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
  let status = 'Not run yet. This panel only reads; it cannot migrate records.';

  function download(filename, body, type) {
    const blob = new Blob([body], { type });
    const anchor = document.createElement('a');
    anchor.href = URL.createObjectURL(blob);
    anchor.download = filename;
    anchor.click();
    URL.revokeObjectURL(anchor.href);
  }

  function render() {
    const rows = report ? Object.entries(report.byCategory).map(([category, c]) =>
      `<tr><td>${esc(category)}</td><td>${c.total}</td><td>${c.clean}</td>` +
      `<td>${c.unknown}</td><td>${c.noHeadings}</td><td>${c.rawPopulated}</td>` +
      `<td>${c.alreadyTemplateData}</td><td>${c.rawOnly}</td>` +
      `<td>${c.accountingFailures}</td><td>${c.versionTags}</td></tr>`).join('') : '';
    mount.innerHTML = `
      <div class="metrics-card" style="margin-top:12px">
        <h3>🧪 Template Migration (Dry Run)</h3>
        <p class="muted">Reads Forge components and the saved template shape, runs shadow
        conversion in memory, and reports what a migration would do.
        <strong>Writes performed: 0.</strong> Nothing here can change a record.</p>
        <p data-migration-status>${esc(status)}</p>
        ${report && report.shapeWarning
          ? `<p>⚠ ${esc(report.shapeWarning)}</p>` : ''}
        ${report && report.templateIncomplete
          ? `<p>⚠ <strong>Template incomplete:</strong> missing Delphi Approved boxes: ${esc(
              report.missingDelphiApproved.map(entry =>
                `${entry.label}: ${entry.missing.map(box => box.label).join(', ')}`).join('; '))}.
              Content in missing boxes would dump to Raw on migration.</p>` : ''}
        ${report && report.accountingFailures.length
          ? `<p>⛔ <strong>ACCOUNTING FAILURES: ${report.accountingFailures.length}.</strong>
              Do not migrate until every failure is understood.</p>
              <ul>${report.accountingFailures.map(failure =>
                `<li>${esc(failure.name)} (${esc(failure.category)}): ${esc(failure.message)}</li>`).join('')}</ul>`
          : report ? '<p>✓ Accounting failures: 0.</p>' : ''}
        <div class="metrics-actions">
          <button type="button" data-migration-run>Run dry run (read-only)</button>
          <button type="button" data-migration-json ${report ? '' : 'disabled'}>Export report (.json)</button>
          <button type="button" data-migration-md ${report ? '' : 'disabled'}>Export report (.md)</button>
          <button type="button" data-migration-real disabled
            title="${esc(REAL_MIGRATION_GATE)}">Run real migration (disabled)</button>
        </div>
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
    if (jsonButton) jsonButton.onclick = () => report &&
      download('anansi-template-migration-dry-run.json',
        JSON.stringify(report, null, 2), 'application/json');
    if (mdButton) mdButton.onclick = () => report &&
      download('anansi-template-migration-dry-run.md',
        reportMarkdown(report), 'text/markdown');
  }

  async function runDryRun() {
    status = 'Running read-only dry run…';
    render();
    try {
      const databases = await indexedDB.databases();
      if (!databases.some(db => db.name === 'anansi-forge')) {
        report = null;
        status = 'Forge database not found on this origin. Nothing was written.';
        render();
        return;
      }
      const db = await request(indexedDB.open('anansi-forge'));
      let components;
      try {
        components = db.objectStoreNames.contains('vault_components')
          ? await request(db.transaction('vault_components', 'readonly')
              .objectStore('vault_components').getAll())
          : [];
      } finally {
        db.close();
      }
      let shapeState = null;
      try {
        shapeState = JSON.parse(localStorage.getItem(SAVED_SHAPE_KEY) || 'null');
      } catch (_) {
        shapeState = null;
      }
      report = buildDryRunReport(components, shapeState);
      status = `Dry run complete at ${report.generatedAt}. ` +
        `${report.total} component(s) examined; writes performed: 0.`;
    } catch (error) {
      report = null;
      status = `Dry run failed: ${error.message}. Nothing was written.`;
    }
    render();
  }

  render();
})();
