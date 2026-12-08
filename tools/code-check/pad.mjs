// Insert the blank lines the readability rules ask for (never touches anything else):
//   1. a statement that spans two or more lines gets a blank line before and after it
//      (functions, if / for / try blocks, multi-line declarations and calls, multi-line return ...);
//   2. the import block is followed by a blank line;
//   3. multi-line class members are separated by a blank line.
// A comment glued to the top of a statement stays glued: the blank line goes above the comment.
// Usage: node pad.mjs <projectRoot> <fileList> [--dry]
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const [root, fileListPath, flag] = process.argv.slice(2);
const dry = flag === '--dry';
const require = createRequire(path.join(root, 'admin', 'package.json'));
const babel = require('@babel/parser');

function parse(code, file) {
  const ext = path.extname(file);
  const plugins = ext === '.ts' ? ['typescript'] : ext === '.tsx' ? ['typescript', 'jsx'] : ['jsx'];

  return babel.parse(code, {
    sourceType: 'unambiguous',
    plugins,
    allowReturnOutsideFunction: true,
    allowAwaitOutsideFunction: true,
    attachComment: false,
  });
}

function padFile(file) {
  const full = path.join(root, file);
  const code = fs.readFileSync(full, 'utf8');
  const eol = code.includes('\r\n') ? '\r\n' : '\n';
  const lines = code.split(/\r?\n/);
  const ast = parse(code, file);
  const insertAfter = new Set();

  const isBlank = (line) => lines[line - 1].trim() === '';
  const span = (node) => node.loc.end.line - node.loc.start.line + 1;

  function checkList(list) {
    for (let i = 1; i < list.length; i += 1) {
      const prev = list[i - 1];
      const stmt = list[i];

      if (stmt.loc.start.line === prev.loc.end.line) {
        continue;
      }

      let blank = false;

      for (let line = prev.loc.end.line + 1; line < stmt.loc.start.line; line += 1) {
        if (isBlank(line)) {
          blank = true;
          break;
        }
      }

      if (blank) {
        continue;
      }

      const prevImport = prev.type === 'ImportDeclaration';
      const stmtImport = stmt.type === 'ImportDeclaration';

      if (prevImport && stmtImport) {
        continue;
      }

      if (span(prev) >= 2 || span(stmt) >= 2 || prevImport) {
        insertAfter.add(prev.loc.end.line);
      }
    }
  }

  function walk(node) {
    if (!node || typeof node.type !== 'string') {
      return;
    }

    if (node.type === 'Program' || node.type === 'BlockStatement' || node.type === 'StaticBlock' || node.type === 'ClassBody' || node.type === 'TSModuleBlock') {
      checkList(node.body);
    } else if (node.type === 'SwitchCase') {
      checkList(node.consequent);
    }

    for (const key of Object.keys(node)) {
      if (key === 'loc' || key === 'extra') {
        continue;
      }

      const value = node[key];

      if (Array.isArray(value)) {
        value.forEach(walk);
      } else if (value && typeof value.type === 'string') {
        walk(value);
      }
    }
  }

  walk(ast.program);

  if (insertAfter.size === 0) {
    return 0;
  }

  const sorted = [...insertAfter].sort((a, b) => b - a);

  for (const line of sorted) {
    lines.splice(line, 0, '');
  }

  if (!dry) {
    fs.writeFileSync(full, lines.join(eol));
  }

  return insertAfter.size;
}

const files = fs.readFileSync(fileListPath, 'utf8').split(/\r?\n/).filter((file) => /\.(js|jsx|ts|tsx|mjs|cjs)$/.test(file));
let total = 0;
let touched = 0;

for (const file of files) {
  const count = padFile(file);

  if (count > 0) {
    total += count;
    touched += 1;
  }
}

console.log(`${dry ? '[dry] ' : ''}blank lines inserted: ${total} in ${touched} files`);
