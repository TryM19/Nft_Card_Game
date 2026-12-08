// Prove that a readability edit did not change the program:
// parse the "before" and "after" versions of every file and compare the syntax trees (see astlib.mjs).
// Usage: node astcmp.mjs <projectRoot> <beforeDir> <fileList>
// Exit code 1 when any file's tree differs.
import fs from 'node:fs';
import path from 'node:path';
import { createParse, diff } from './astlib.mjs';

const [root, beforeDir, fileListPath] = process.argv.slice(2);
const parse = createParse(root);
const files = fs.readFileSync(fileListPath, 'utf8').split(/\r?\n/).filter(Boolean);
let same = 0;
let changedText = 0;
let different = 0;

for (const file of files) {
  if (!/\.(js|jsx|ts|tsx|mjs|cjs)$/.test(file)) {
    continue;
  }

  const beforePath = path.join(beforeDir, file);
  const afterPath = path.join(root, file);

  if (!fs.existsSync(beforePath) || !fs.existsSync(afterPath)) {
    console.log(`MISSING  ${file}`);
    different += 1;
    continue;
  }

  const before = fs.readFileSync(beforePath, 'utf8');
  const after = fs.readFileSync(afterPath, 'utf8');

  if (before === after) {
    same += 1;
    continue;
  }

  changedText += 1;

  let found;
  try {
    found = diff(parse(before, file).program, parse(after, file).program);
  } catch (error) {
    found = `parse error: ${error.message}`;
  }

  if (found) {
    different += 1;
    console.log(`DIFFERENT  ${file}\n    ${found}`);
  }
}

console.log(`unchanged text: ${same}, text changed with identical syntax tree: ${changedText - different}, syntax tree differs: ${different}`);
process.exit(different ? 1 : 0);
