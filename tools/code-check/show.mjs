// Print parts of an audit JSON.
// Usage: node show.mjs <auditJson> table            -> one row per file
//        node show.mjs <auditJson> kind <kind> [filePrefix] [limit]
//        node show.mjs <auditJson> file <file>
import fs from 'node:fs';

const [jsonPath, mode, a, b, c] = process.argv.slice(2);
const report = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
const KINDS = ['noHeader', 'fnNoComment', 'declNoComment', 'varNoComment', 'noBlankAfter', 'noBlankBlock', 'wall', 'deepNest', 'longFn', 'longLine', 'longComment', 'parens', 'trailingSpace', 'multiBlank'];

if (mode === 'table') {
  console.log(['file'.padEnd(62), 'lines', ...KINDS.map((k) => k.slice(0, 6))].join(' '));

  for (const [file, { issues, stats }] of Object.entries(report)) {
    const counts = KINDS.map((kind) => issues.filter((i) => i.kind === kind).length);

    if (a === 'nonzero' && counts.every((n) => n === 0)) {
      continue;
    }

    console.log([file.padEnd(62), String(stats.lines).padStart(5), ...counts.map((n) => String(n || '.').padStart(6))].join(' '));
  }
} else if (mode === 'kind') {
  const limit = Number(c || 400);
  let shown = 0;

  for (const [file, { issues }] of Object.entries(report)) {
    if (b && b !== '-' && !file.startsWith(b)) {
      continue;
    }

    for (const issue of issues) {
      if (issue.kind === a && shown < limit) {
        console.log(`${file}:${issue.line}  ${issue.text}`);
        shown += 1;
      }
    }
  }
} else if (mode === 'file') {
  for (const issue of report[a].issues) {
    console.log(`${issue.kind.padEnd(14)} ${String(issue.line).padStart(5)}  ${issue.text}`);
  }
}
