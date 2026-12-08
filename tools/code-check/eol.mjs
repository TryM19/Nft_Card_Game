// Line-ending check / repair. Each file keeps the line ending it already uses;
// a file that mixes CRLF and LF is rewritten with the one it uses most.
// Usage: node eol.mjs <projectRoot> <fileList> [--fix]
import fs from 'node:fs';
import path from 'node:path';

const [root, fileListPath, flag] = process.argv.slice(2);
const fix = flag === '--fix';
const files = fs.readFileSync(fileListPath, 'utf8').split(/\r?\n/).filter(Boolean);
const counts = { lf: 0, crlf: 0, mixed: 0 };

for (const file of files) {
  const full = path.join(root, file);

  if (!fs.existsSync(full)) {
    continue;
  }

  const text = fs.readFileSync(full, 'utf8');
  const crlf = (text.match(/\r\n/g) || []).length;
  const lf = (text.match(/\n/g) || []).length - crlf;

  if (crlf === 0) {
    counts.lf += 1;
  } else if (lf === 0) {
    counts.crlf += 1;
  } else {
    counts.mixed += 1;
    const target = crlf >= lf ? '\r\n' : '\n';
    console.log(`mixed: ${file} (crlf ${crlf}, lf ${lf})${fix ? ` -> ${target === '\n' ? 'LF' : 'CRLF'}` : ''}`);

    if (fix) {
      fs.writeFileSync(full, text.replace(/\r?\n/g, target));
    }
  }
}

console.log(counts);
