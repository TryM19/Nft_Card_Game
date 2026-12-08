// Summarise an ESLint JSON report.
// Usage: node eslint-summary.mjs <json> [rule]   (with a rule name: list every hit of that rule)
import fs from 'node:fs';

const [jsonPath, rule, limitArg] = process.argv.slice(2);
const report = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
const rel = (filePath) => filePath.replace(/\\/g, '/').replace(/.*nft_card_game\//, '');

if (rule) {
  const limit = Number(limitArg || 200);
  let shown = 0;

  for (const file of report) {
    for (const message of file.messages) {
      if (message.ruleId === rule && shown < limit) {
        console.log(`${rel(file.filePath)}:${message.line}:${message.column}  ${message.message}`);
        shown += 1;
      }
    }
  }
} else {
  const byRule = {};
  const byModule = {};
  const fatal = [];
  let total = 0;

  for (const file of report) {
    const moduleName = rel(file.filePath).split('/')[0];
    byModule[moduleName] = (byModule[moduleName] || 0) + file.messages.length;

    for (const message of file.messages) {
      total += 1;
      byRule[message.ruleId] = (byRule[message.ruleId] || 0) + 1;

      if (message.fatal) {
        fatal.push(`${rel(file.filePath)}:${message.line}  ${message.message}`);
      }
    }
  }

  console.log(`files ${report.length}, messages ${total}`);
  console.log(Object.entries(byRule).sort((a, b) => b[1] - a[1]).map(([name, count]) => `${count}\t${name}`).join('\n'));
  console.log('--- fatal (parse errors)');
  console.log(fatal.join('\n') || 'none');
  console.log('--- by module');
  console.log(byModule);
}
