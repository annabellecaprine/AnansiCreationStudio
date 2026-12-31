'use strict';
// Aggregate-only shadow conversion report. Reads a Forge backup copy and
// writes counts/headings only — never component bodies.
// Usage: node scripts/template-shadow-report.js <backup.json> <report.md>
const fs = require('fs');
const builder = require('../utilities/template-builder.js');
const { parseLegacyComponent, generateMarkdown } = require('../utilities/template-conversion.js');

const [backupPath, reportPath] = process.argv.slice(2);
if (!backupPath || !reportPath) {
  console.error('Usage: node scripts/template-shadow-report.js <backup.json> <report.md>');
  process.exit(2);
}
const backup = JSON.parse(fs.readFileSync(backupPath, 'utf8'));
const components = backup.components || [];
const prior = {
  character: '323 clean / 44 unknown',
  scenario: '48 clean / 18 unknown / 26 no-headings',
  institution: '4 clean / 2 unknown / 19 no-headings',
  ensemble: '0 clean / 5 unknown / 13 no-headings',
  companion: '5 clean / 1 unknown',
  bio: 'Raw-only (with Initial Message: 139)',
  initial_message: 'Raw-only (with Bio: 139)'
};
const byCategory = new Map();
const unknownHeadings = new Map();
const aliasCounts = new Map();
let failures = 0;

components.forEach(component => {
  const category = component.category || 'unknown';
  const template = builder.ENTRY_TYPES.includes(category)
    ? builder.defaultTemplate(category) : null;
  const record = parseLegacyComponent(component, template);
  generateMarkdown(record, template); // exercise generator; output discarded
  if (!byCategory.has(category)) {
    byCategory.set(category, { total: 0, clean: 0, unknown: 0, noHeadings: 0, rawPopulated: 0, versionTags: 0, nameHeadings: 0 });
  }
  const bucket = byCategory.get(category);
  bucket.total += 1;
  if (record.diagnostics.clean) bucket.clean += 1;
  if (record.diagnostics.unknownHeadings.length) bucket.unknown += 1;
  if (record.diagnostics.noHeadings) bucket.noHeadings += 1;
  if (record.rawPopulated) bucket.rawPopulated += 1;
  if (record.diagnostics.versionTag) bucket.versionTags += 1;
  if (record.diagnostics.nameHeadings.length) bucket.nameHeadings += 1;
  failures += record.diagnostics.failures.length;
  record.diagnostics.unknownHeadings.forEach(heading => {
    const key = `${category}: ${heading}`;
    unknownHeadings.set(key, (unknownHeadings.get(key) || 0) + 1);
  });
  record.diagnostics.aliasesUsed.forEach(alias => {
    const key = `${category}: ${alias.heading} → ${alias.label}`;
    aliasCounts.set(key, (aliasCounts.get(key) || 0) + 1);
  });
});

const order = ['character', 'scenario', 'institution', 'ensemble', 'companion', 'bio', 'initial_message'];
const lines = [
  '# Phase E — Parser/Generator Shadow Conversion Report',
  '',
  `Shadow conversion over ${components.length} backup components. Aggregate counts and headings only; no component bodies, no live records touched, no migration.`,
  '',
  '## Results by category',
  '',
  '| Category | Total | Clean | With unknown headings | No headings | Raw populated | Version Tags | Name headings | Prior dry run |',
  '|---|---:|---:|---:|---:|---:|---:|---:|---|'
];
order.filter(category => byCategory.has(category)).forEach(category => {
  const b = byCategory.get(category);
  lines.push(`| ${category} | ${b.total} | ${b.clean} | ${b.unknown} | ${b.noHeadings} | ${b.rawPopulated} | ${b.versionTags} | ${b.nameHeadings} | ${prior[category] || '—'} |`);
});
lines.push('', `Accounting failures: ${failures}`, '', '## Alias usage', '');
[...aliasCounts.entries()].sort((a, b) => b[1] - a[1])
  .forEach(([alias, count]) => lines.push(`- ${alias} ×${count}`));
lines.push('', '## Top unknown headings (preserved verbatim in Raw)', '');
[...unknownHeadings.entries()].sort((a, b) => b[1] - a[1]).slice(0, 40)
  .forEach(([heading, count]) => lines.push(`- ${heading} ×${count}`));
lines.push(
  '', '## Notes', '',
  '- Clean means: headings present, no unknown headings, no preamble dumped to Raw. Bio and Initial Message are Raw-only by design and count as clean conversions.',
  '- Differences from the prior dry run come from the alias table (Portrayal Guardrails, Group Dynamic, {{User}} Role, Relationship Progression, Companion long-form headings, People Here), numbering/bold stripping, Version Tag → metadata, and character name-heading merging into Identity.',
  '- Unknown headings and no-heading bodies are preserved verbatim in Raw with the Raw-populated flag set; Notes never enter generated markdown.',
  ''
);
fs.writeFileSync(reportPath, lines.join('\n'));
console.log(`shadow report: ${components.length} components, ${failures} accounting failures`);
