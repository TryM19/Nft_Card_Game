// Shared helpers: parse a JS / JSX / TS file with Babel and compare two syntax trees.
// The comparison ignores comments, positions, redundant parentheses and quote style,
// treats `if (a) b;` and `if (a) { b; }` as the same, and compares JSX text the way React sees it.
import path from 'node:path';
import { createRequire } from 'node:module';

const SKIP_KEYS = new Set([
  'loc', 'start', 'end', 'range', 'extra',
  'leadingComments', 'trailingComments', 'innerComments', 'comments', 'tokens', 'errors',
]);

// statements whose body may be written with or without braces
const BODY_KEYS = {
  IfStatement: ['consequent', 'alternate'],
  ForStatement: ['body'],
  ForInStatement: ['body'],
  ForOfStatement: ['body'],
  WhileStatement: ['body'],
  DoWhileStatement: ['body'],
};

export function createParse(root) {
  const require = createRequire(path.join(root, 'admin', 'package.json'));
  const babel = require('@babel/parser');

  return (code, file, options = {}) => {
    const ext = path.extname(file);
    const plugins = ext === '.ts' ? ['typescript'] : ext === '.tsx' ? ['typescript', 'jsx'] : ['jsx'];

    return babel.parse(code, {
      sourceType: 'unambiguous',
      plugins,
      allowReturnOutsideFunction: true,
      allowAwaitOutsideFunction: true,
      attachComment: false,
      ...options,
    });
  };
}

// Same algorithm as Babel's cleanJSXElementLiteralChild: lines are trimmed, empty lines dropped,
// the rest joined with one space. Two JSX texts that clean to the same string render the same.
export function cleanJsxText(value) {
  const lines = value.split(/\r\n|\n|\r/);
  let lastNonEmpty = 0;

  for (let i = 0; i < lines.length; i += 1) {
    if (/[^ \t]/.test(lines[i])) {
      lastNonEmpty = i;
    }
  }

  let out = '';

  for (let i = 0; i < lines.length; i += 1) {
    const isFirst = i === 0;
    const isLast = i === lines.length - 1;
    const isLastNonEmpty = i === lastNonEmpty;
    let line = lines[i].replace(/\t/g, ' ');

    if (!isFirst) {
      line = line.replace(/^[ ]+/, '');
    }

    if (!isLast) {
      line = line.replace(/[ ]+$/, '');
    }

    if (line) {
      if (!isLastNonEmpty) {
        line += ' ';
      }

      out += line;
    }
  }

  return out;
}

// Whitespace-only JSX text that contains a line break renders nothing: drop it from child lists.
function jsxChildren(children) {
  return children.filter((child) => !(child.type === 'JSXText' && cleanJsxText(child.value) === ''));
}

// `if (a) b;` is compared as `if (a) { b; }` (an `else if` stays as it is)
function asBlock(value, key) {
  if (!value || typeof value.type !== 'string' || value.type === 'BlockStatement') {
    return value;
  }

  if (key === 'alternate' && value.type === 'IfStatement') {
    return value;
  }

  return { type: 'BlockStatement', body: [value], directives: [] };
}

// Returns null when the two trees are the same, otherwise a description of the first difference.
export function diff(a, b, trail = 'program') {
  if (a === b) {
    return null;
  }

  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') {
    return `${trail}: ${JSON.stringify(a)} !== ${JSON.stringify(b)}`;
  }

  if (Array.isArray(a) !== Array.isArray(b)) {
    return `${trail}: array vs non-array`;
  }

  if (Array.isArray(a)) {
    if (a.length !== b.length) {
      return `${trail}: length ${a.length} !== ${b.length}`;
    }

    for (let i = 0; i < a.length; i += 1) {
      const found = diff(a[i], b[i], `${trail}[${i}]`);

      if (found) {
        return found;
      }
    }

    return null;
  }

  if (a.type !== b.type) {
    return `${trail}: node ${a.type} !== ${b.type} (line ${a.loc ? a.loc.start.line : '?'} / ${b.loc ? b.loc.start.line : '?'})`;
  }

  if (a.type === 'JSXText') {
    const left = cleanJsxText(a.value);
    const right = cleanJsxText(b.value);

    return left === right ? null : `${trail}: JSX text ${JSON.stringify(left)} !== ${JSON.stringify(right)} (line ${a.loc.start.line} / ${b.loc.start.line})`;
  }

  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  const bodyKeys = BODY_KEYS[a.type] || [];

  for (const key of keys) {
    if (SKIP_KEYS.has(key)) {
      continue;
    }

    let left = a[key];
    let right = b[key];

    if (key === 'children' && (a.type === 'JSXElement' || a.type === 'JSXFragment')) {
      left = jsxChildren(left);
      right = jsxChildren(right);
    }

    if (bodyKeys.includes(key)) {
      left = asBlock(left, key);
      right = asBlock(right, key);
    }

    const where = a.loc ? `${trail}.${key}@${a.loc.start.line}/${b.loc ? b.loc.start.line : '?'}` : `${trail}.${key}`;
    const found = diff(left, right, where);

    if (found) {
      return found;
    }
  }

  return null;
}
