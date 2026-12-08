// Break code lines that are longer than LIMIT characters.
// Only the over-long line is touched, one construct at a time (outermost first):
//   - `if (x) statement;` gets braces
//   - call arguments / parameters / array / object / import lists go one item per line
//   - a ternary breaks before `?` and `:`; an `&&` / `||` chain breaks before each operator
//   - a method chain breaks before each `.call()`
//   - JSX: children move to their own lines, props go one per line, JSX after `&&` / `=>` / `?:` is wrapped in ( )
// After every single change the file is parsed again and compared with the tree before the change;
// a change that alters the tree is dropped. Lines made of one long string are left alone.
// Usage: node wrap.mjs <projectRoot> <fileList> [--dry] [--verbose]
import fs from 'node:fs';
import path from 'node:path';
import { createParse, diff } from './astlib.mjs';

const [root, fileListPath, ...flags] = process.argv.slice(2);
const LIMIT = 120;
const dry = flags.includes('--dry');
const verbose = flags.includes('--verbose');
const parse = createParse(root);

const TAIL = /^[)\],;]*\s*(\/\/.*)?$/;
const FUNCTION_TYPES = new Set([
  'FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression',
  'ObjectMethod', 'ClassMethod', 'ClassPrivateMethod', 'TSDeclareFunction',
]);
const LIST_PARENTS = new Set(['Program', 'BlockStatement', 'SwitchCase', 'StaticBlock']);
const PRIORITY = {
  brace: 9, jsxWrap: 8, jsxChildren: 7, jsxSiblings: 6, jsxAttrs: 5, attrValue: 5,
  testParen: 4, arrowBody: 4, chain: 3, list: 2, ternary: 1, logical: 1,
};

function isLongCode(text) {
  if (text.length <= LIMIT) {
    return false;
  }

  if (/^\s*(\/\/|\/\*|\*|\{\/\*)/.test(text)) {
    return false;
  }

  return text.replace(/\s+\/\/.*$/, '').length > LIMIT;
}

const label = (token) => (token ? token.type.label : '');
const isParen = (node) => Boolean(node && node.extra && node.extra.parenthesized);
const isJsx = (node) => Boolean(node) && (node.type === 'JSXElement' || node.type === 'JSXFragment');

function isSimple(node) {
  if (!node || node.end - node.start > 24) {
    return false;
  }

  switch (node.type) {
    case 'Identifier':
    case 'StringLiteral':
    case 'NumericLiteral':
    case 'BooleanLiteral':
    case 'NullLiteral':
    case 'ThisExpression':
      return true;

    case 'TemplateLiteral':
      return node.expressions.length === 0;

    case 'MemberExpression':
      return !node.computed && isSimple(node.object);

    default:
      return false;
  }
}

// Pick the edit for one over-long line; null when nothing safe applies.
function chooseEdit(ast, code, lineNo) {
  const tokens = ast.tokens.filter((token) => typeof token.type === 'object');
  const starts = tokens.map((token) => token.start);

  const lowerBound = (pos) => {
    let lo = 0;
    let hi = starts.length;

    while (lo < hi) {
      const mid = (lo + hi) >> 1;

      if (starts[mid] < pos) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }

    return lo;
  };

  const tokenAt = (pos) => {
    const token = tokens[lowerBound(pos)];

    return token && token.start === pos ? token : null;
  };

  const tokenBefore = (pos) => tokens[lowerBound(pos) - 1] || null;
  const tokenAfter = (pos) => tokens[lowerBound(pos)] || null;

  // closing bracket right after the last list item (an existing trailing comma is skipped)
  const closeAfter = (pos, want) => {
    let i = lowerBound(pos);

    if (label(tokens[i]) === ',') {
      i += 1;
    }

    return label(tokens[i]) === want ? tokens[i] : null;
  };

  const lineStart = lineNo === 1 ? 0 : code.split('\n').slice(0, lineNo - 1).join('\n').length + 1;
  const nextBreak = code.indexOf('\n', lineStart);
  const lineEnd = nextBreak === -1 ? code.length : nextBreak;
  const base = /^\s*/.exec(code.slice(lineStart, lineEnd))[0];
  const inner = `${base}  `;

  const within = (start, end) => start >= lineStart && end <= lineEnd;
  const commentIn = (start, end) => ast.comments.some((comment) => comment.start >= start && comment.end <= end);
  const startsLine = (pos) => code.slice(lineStart, pos).trim() === '';
  const reachesTail = (pos) => TAIL.test(code.slice(pos, lineEnd));
  const onLine = (node) => node.loc.start.line === lineNo && node.loc.end.line === lineNo;
  const text = (start, end) => code.slice(start, end);

  const candidates = [];
  const add = (kind, start, end, replacement) => {
    if (replacement !== null && replacement !== text(start, end)) {
      candidates.push({ kind, start, end, text: replacement });
    }
  };

  // split the text between two brackets at top-level commas
  function splitTopLevel(openToken, closeToken) {
    const parts = [];
    let depth = 0;
    let from = openToken.end;

    for (let i = lowerBound(openToken.end); tokens[i] && tokens[i].start < closeToken.start; i += 1) {
      const name = label(tokens[i]);

      if (name === '(' || name === '[' || name === '{' || name === '${') {
        depth += 1;
      } else if (name === ')' || name === ']' || name === '}') {
        depth -= 1;
      } else if (name === ',' && depth === 0) {
        parts.push({ start: from, end: tokens[i].start });
        from = tokens[i].end;
      }
    }

    parts.push({ start: from, end: closeToken.start });

    if (text(parts[parts.length - 1].start, parts[parts.length - 1].end).trim() === '') {
      parts.pop();
    }

    return parts;
  }

  // one item per line between openToken and closeToken
  function listEdit(elements, openToken, closeToken, withComma = true) {
    if (!openToken || !closeToken || elements.some(isParen)) {
      return;
    }

    if (!within(openToken.start, closeToken.end) || commentIn(openToken.start, closeToken.end)) {
      return;
    }

    const parts = splitTopLevel(openToken, closeToken);

    if (parts.length !== elements.length) {
      return;
    }

    for (let i = 0; i < parts.length; i += 1) {
      if (parts[i].start > elements[i].start || parts[i].end < elements[i].end) {
        return;
      }
    }

    const last = elements[elements.length - 1];
    const noComma = !withComma || last.type === 'RestElement';
    const body = parts
      .map((part, i) => `${inner}${text(part.start, part.end).trim()}${i === parts.length - 1 && noComma ? '' : ','}`)
      .join('\n');

    add('list', openToken.start, closeToken.end, `${text(openToken.start, openToken.end)}\n${body}\n${base}${text(closeToken.start, closeToken.end)}`);
  }

  // `foo(a, { ... })`, `foo([ ... ])`, `foo((x) => ({ ... }))`: expand the inner literal instead of the call
  function hugTarget(elements) {
    const count = elements.length;
    const last = elements[count - 1];

    if (count - 1 > 2 || !elements.slice(0, -1).every(isSimple)) {
      return null;
    }

    const big = (node) => (node.type === 'ObjectExpression' || node.type === 'ObjectPattern' ? node.properties.length : node.elements.length) >= (count === 1 ? 1 : 2);

    if ((last.type === 'ObjectExpression' || last.type === 'ArrayExpression') && big(last)) {
      return last;
    }

    if (count === 1 && last.type === 'ObjectPattern' && big(last)) {
      return last;
    }

    if (count === 1 && last.type === 'ArrowFunctionExpression'
      && (last.body.type === 'ObjectExpression' || last.body.type === 'ArrayExpression') && big(last.body)) {
      return last.body;
    }

    return null;
  }

  // a ? b : c  ->  three lines
  function ternaryEdit(node) {
    if (isParen(node) || isParen(node.consequent) || isParen(node.alternate)) {
      return;
    }

    const question = tokenBefore(node.consequent.start);
    const colon = tokenBefore(node.alternate.start);

    if (label(question) !== '?' || label(colon) !== ':') {
      return;
    }

    const head = text(node.start, question.start).trimEnd();
    const yes = text(question.end, colon.start).trim();
    const no = text(colon.end, node.end).trim();

    if (isJsx(node.consequent) || isJsx(node.alternate)) {
      const wrapJsx = (branch, source) => (isJsx(branch) ? `(\n${inner}${source}\n${base})` : source);

      add('jsxWrap', node.start, node.end, `${head} ? ${wrapJsx(node.consequent, yes)} : ${wrapJsx(node.alternate, no)}`);
      return;
    }

    if (!reachesTail(node.end)) {
      return;
    }

    add('ternary', node.start, node.end, `${head}\n${inner}? ${yes}\n${inner}: ${no}`);
  }

  // a && b && c  ->  one operand per line, operator first
  function logicalEdit(node, parent) {
    const sameChain = (other) => other && other.type === node.type && other.operator === node.operator;

    if (isParen(node) || (sameChain(parent) && parent.left === node)) {
      return;
    }

    const isConcat = node.type === 'BinaryExpression';

    if (isConcat && node.operator !== '+') {
      return;
    }

    const operands = [];
    let current = node;

    while (sameChain(current) && !isParen(current.left)) {
      operands.unshift(current.right);
      current = current.left;
    }

    if (sameChain(current)) {
      operands.unshift(current.right);
      current = current.left;
    }

    operands.unshift(current);

    if (isConcat && !operands.some((operand) => operand.type === 'StringLiteral' || operand.type === 'TemplateLiteral')) {
      return;
    }

    if (operands.length < 2 || !reachesTail(node.end) || operands.some(isParen)) {
      return;
    }

    const indent = startsLine(node.start) ? base : inner;
    let out = text(node.start, operands[0].end);

    for (let i = 1; i < operands.length; i += 1) {
      const operator = tokenBefore(operands[i].start);

      if (!operator || operator.start < operands[i - 1].end) {
        return;
      }

      out += `\n${indent}${text(operator.start, operator.end)} ${text(operands[i].start, operands[i].end)}`;
    }

    add('logical', node.start, node.end, out);
  }

  // a.b().c().d()  ->  one call per line
  function chainEdit(node, parent) {
    if (isParen(node) || !reachesTail(node.end)) {
      return;
    }

    if (parent && (parent.type === 'MemberExpression' || parent.type === 'OptionalMemberExpression') && parent.object === node) {
      return;
    }

    const dots = [];
    let calls = 0;
    let current = node;

    for (;;) {
      const isCall = current.type === 'CallExpression' || current.type === 'OptionalCallExpression';
      const isMember = current.type === 'MemberExpression' || current.type === 'OptionalMemberExpression';

      if (isParen(current) && current !== node) {
        break;
      }

      if (isCall) {
        calls += 1;
        const callee = current.callee;
        const memberCallee = (callee.type === 'MemberExpression' || callee.type === 'OptionalMemberExpression') && !callee.computed;

        if (!memberCallee) {
          break;
        }

        const dot = tokenBefore(callee.property.start);

        if (label(dot) !== '.' && label(dot) !== '?.') {
          return;
        }

        dots.unshift(dot.start);
        current = callee.object;
      } else if (isMember && !current.computed) {
        current = current.object;
      } else {
        break;
      }
    }

    if (calls < 2 || dots.length === 0) {
      return;
    }

    let out = '';
    let from = node.start;

    for (const dot of dots) {
      out += `${text(from, dot).trimEnd()}\n${inner}`;
      from = dot;
    }

    out += text(from, node.end);
    add('chain', node.start, node.end, out);
  }

  // `if (x) y;` -> braces
  function braceEdit(node, bodyNode) {
    const rest = text(node.end, lineEnd);

    if (!/^\s*(\/\/.*)?$/.test(rest)) {
      return;
    }

    const head = text(node.start, bodyNode.start).trimEnd();
    const comment = rest.trim() ? ` ${rest.trim()}` : '';

    add('brace', node.start, lineEnd, `${head} {\n${inner}${text(bodyNode.start, bodyNode.end)}${comment}\n${base}}`);
  }

  function visit(node, parent, key, inTemplate) {
    if (!node || typeof node.type !== 'string') {
      return;
    }

    if (node.loc.start.line > lineNo || node.loc.end.line < lineNo) {
      return;
    }

    const whole = onLine(node);

    if (!inTemplate) {
      switch (node.type) {
        case 'CallExpression':
        case 'OptionalCallExpression':
        case 'NewExpression': {
          const args = node.arguments;

          if (args.length > 0 && !args.some(isParen) && !hugTarget(args)) {
            const open = tokenBefore(args[0].start);

            if (label(open) === '(') {
              listEdit(args, open, closeAfter(args[args.length - 1].end, ')'));
            }
          }

          if (whole && node.type !== 'NewExpression') {
            chainEdit(node, parent);
          }

          break;
        }

        case 'ArrayExpression':
        case 'ArrayPattern': {
          const items = node.elements;

          if (items.length > 0 && items.every(Boolean)) {
            const open = tokenAt(node.start);

            if (label(open) === '[') {
              listEdit(items, open, closeAfter(items[items.length - 1].end, ']'));
            }
          }

          break;
        }

        case 'ObjectExpression':
        case 'ObjectPattern': {
          const items = node.properties;

          if (items.length > 0) {
            const open = tokenAt(node.start);

            if (label(open) === '{') {
              listEdit(items, open, closeAfter(items[items.length - 1].end, '}'));
            }
          }

          break;
        }

        case 'ImportDeclaration': {
          const named = node.specifiers.filter((item) => item.type === 'ImportSpecifier');

          if (named.length > 0) {
            const open = tokenBefore(named[0].start);

            if (label(open) === '{') {
              listEdit(named, open, closeAfter(named[named.length - 1].end, '}'));
            }
          }

          break;
        }

        case 'ExportNamedDeclaration': {
          const named = node.specifiers;

          if (named.length > 0 && !node.declaration) {
            const open = tokenBefore(named[0].start);

            if (label(open) === '{') {
              listEdit(named, open, closeAfter(named[named.length - 1].end, '}'));
            }
          }

          break;
        }

        case 'IfStatement':
        case 'WhileStatement': {
          const bodyNode = node.type === 'IfStatement' ? node.consequent : node.body;

          if (whole && bodyNode.type !== 'BlockStatement' && !node.alternate && LIST_PARENTS.has(parent.type)) {
            braceEdit(node, bodyNode);
          }

          const test = node.test;
          const chained = test.type === 'LogicalExpression' || test.type === 'BinaryExpression';

          if (chained && !isParen(test)) {
            const open = tokenBefore(test.start);
            const close = tokenAfter(test.end);

            if (label(open) === '(' && label(close) === ')' && within(open.start, close.end) && !commentIn(open.start, close.end)) {
              add('testParen', open.start, close.end, `(\n${inner}${text(test.start, test.end)}\n${base})`);
            }
          }

          break;
        }

        case 'ForStatement':
        case 'ForInStatement':
        case 'ForOfStatement':
          if (whole && node.body.type !== 'BlockStatement' && LIST_PARENTS.has(parent.type)) {
            braceEdit(node, node.body);
          }

          break;

        case 'ConditionalExpression':
          if (whole) {
            ternaryEdit(node);
          }

          break;

        case 'LogicalExpression':
        case 'BinaryExpression':
          if (whole) {
            logicalEdit(node, parent);
          }

          break;

        case 'JSXElement':
        case 'JSXFragment': {
          const children = node.children;
          const wrapParents = {
            LogicalExpression: 'right',
            ArrowFunctionExpression: 'body',
            ReturnStatement: 'argument',
            VariableDeclarator: 'init',
            AssignmentExpression: 'right',
          };

          if (whole && !isParen(node) && parent && wrapParents[parent.type] === key) {
            add('jsxWrap', node.start, node.end, `(\n${inner}${text(node.start, node.end)}\n${base})`);
          }

          if (whole && children.length > 0 && startsLine(node.start)) {
            const first = children[0];
            const last = children[children.length - 1];
            const safeHead = !(first.type === 'JSXText' && /^\s/.test(first.value));
            const safeTail = !(last.type === 'JSXText' && /\s$/.test(last.value));
            const openEnd = first.start;
            const closeStart = last.end;

            if (safeHead && safeTail && !commentIn(node.start, node.end)) {
              add('jsxChildren', node.start, node.end, `${text(node.start, openEnd)}\n${inner}${text(openEnd, closeStart)}\n${base}${text(closeStart, node.end)}`);
            }
          }

          // children that sit side by side on this line (inside an element that already spans lines)
          if (!whole) {
            const row = children.filter((child) => onLine(child) && child.type !== 'JSXText');
            const adjacent = row.length >= 2 && row.every((child, i) => i === 0 || row[i - 1].end === child.start);

            if (adjacent && startsLine(row[0].start)) {
              add('jsxSiblings', row[0].start, row[row.length - 1].end, row.map((child) => text(child.start, child.end)).join(`\n${base}`));
            }
          }

          break;
        }

        case 'JSXOpeningElement': {
          const attrs = node.attributes;
          const single = parent.loc.start.line === parent.loc.end.line;
          const hasChildren = parent.children && parent.children.length > 0;

          if (whole && attrs.length > 0 && startsLine(node.start) && !commentIn(node.start, node.end) && !(single && hasChildren)) {
            const name = text(node.start, attrs[0].start).trimEnd();
            const props = attrs.map((attr) => `${inner}${text(attr.start, attr.end)}`).join('\n');

            add('jsxAttrs', node.start, node.end, `${name}\n${props}\n${base}${node.selfClosing ? '/>' : '>'}`);
          }

          break;
        }

        case 'JSXAttribute': {
          const value = node.value;
          const expression = value && value.type === 'JSXExpressionContainer' ? value.expression : null;
          const breakable = expression && (expression.type === 'ConditionalExpression' || expression.type === 'LogicalExpression');

          if (whole && breakable && startsLine(node.start) && !commentIn(node.start, node.end)) {
            add('attrValue', value.start, value.end, `{\n${inner}${text(value.start + 1, value.end - 1).trim()}\n${base}}`);
          }

          break;
        }

        default:
          break;
      }

      if (FUNCTION_TYPES.has(node.type)) {
        const params = node.params;

        if (params.length > 0 && !hugTarget(params)) {
          const open = tokenBefore(params[0].start);

          if (label(open) === '(') {
            listEdit(params, open, closeAfter(params[params.length - 1].end, ')'));
          }
        }

        const body = node.body;
        const arrowParents = {
          VariableDeclarator: 'init',
          AssignmentExpression: 'right',
          ExportDefaultDeclaration: 'declaration',
          ObjectProperty: 'value',
          ClassProperty: 'value',
        };
        const expressionBody = node.type === 'ArrowFunctionExpression' && body.type !== 'BlockStatement';
        const plainBody = expressionBody && !isJsx(body) && !isParen(body) && body.type !== 'ConditionalExpression';

        if (plainBody && onLine(body) && parent && arrowParents[parent.type] === key && /^[;,]?\s*(\/\/.*)?$/.test(text(body.end, lineEnd))) {
          const arrow = tokenBefore(body.start);

          if (label(arrow) === '=>' && arrow.start >= lineStart) {
            add('arrowBody', body.start, body.end, `(\n${inner}${text(body.start, body.end)}\n${base})`);
          }
        }
      }
    }

    for (const childKey of Object.keys(node)) {
      if (childKey === 'loc' || childKey === 'extra') {
        continue;
      }

      const value = node[childKey];
      const nested = inTemplate || node.type === 'TemplateLiteral';

      if (Array.isArray(value)) {
        for (const item of value) {
          visit(item, node, childKey, nested);
        }
      } else if (value && typeof value.type === 'string') {
        visit(value, node, childKey, nested);
      }
    }
  }

  visit(ast.program, null, null, false);

  // outermost first; same range -> higher priority; then the widest
  const width = (candidate) => candidate.end - candidate.start;
  const outer = candidates.filter((candidate) => !candidates.some((other) => other !== candidate
    && other.start <= candidate.start && other.end >= candidate.end
    && (width(other) > width(candidate) || (width(other) === width(candidate) && PRIORITY[other.kind] > PRIORITY[candidate.kind]))));

  outer.sort((a, b) => width(b) - width(a) || a.start - b.start);

  return outer[0] || null;
}

function wrapFile(file) {
  const full = path.join(root, file);
  const original = fs.readFileSync(full, 'utf8');
  const eol = original.includes('\r\n') ? '\r\n' : '\n';
  let code = original.replace(/\r\n/g, '\n');
  const kinds = {};
  let edits = 0;

  // Fix one over-long line, then the lines that fix produced (recursively).
  // A step is kept when everything under it ends up short enough, or when the step itself
  // shortened the line by at least HELP characters; otherwise the step and all below it are undone.
  const HELP = 16;

  function fixLine(source, lineNo, depth) {
    const lines = source.split('\n');
    const lineText = lines[lineNo - 1];

    if (!isLongCode(lineText)) {
      return { code: source, added: 0, ok: true, steps: [] };
    }

    if (depth > 12) {
      return { code: source, added: 0, ok: false, steps: [] };
    }

    const ast = parse(source, file, { tokens: true });
    const edit = chooseEdit(ast, source, lineNo);

    if (!edit) {
      return { code: source, added: 0, ok: false, steps: [] };
    }

    const next = source.slice(0, edit.start) + edit.text + source.slice(edit.end);
    let problem;

    try {
      problem = diff(ast.program, parse(next, file).program);
    } catch (error) {
      problem = `parse error: ${error.message}`;
    }

    if (problem) {
      if (verbose) {
        console.log(`  dropped (${edit.kind}) ${file}:${lineNo}  ${problem}`);
      }

      return { code: source, added: 0, ok: false, steps: [] };
    }

    const produced = edit.text.split('\n').length;
    const producedLines = next.split('\n').slice(lineNo - 1, lineNo - 1 + produced);
    const longest = Math.max(...producedLines.map((line) => line.length));
    let current = next;
    let added = produced - 1;
    let allOk = true;
    let steps = [edit.kind];

    for (let i = produced - 1; i >= 0; i -= 1) {
      const result = fixLine(current, lineNo + i, depth + 1);

      current = result.code;
      added += result.added;
      allOk = allOk && result.ok;
      steps = steps.concat(result.steps);
    }

    if (allOk) {
      return { code: current, added, ok: true, steps };
    }

    if (lineText.length - longest >= HELP) {
      return { code: current, added, ok: false, steps };
    }

    return { code: source, added: 0, ok: false, steps: [] };
  }

  for (let lineNo = code.split('\n').length; lineNo >= 1; lineNo -= 1) {
    const result = fixLine(code, lineNo, 0);

    code = result.code;
    edits += result.steps.length;

    for (const kind of result.steps) {
      kinds[kind] = (kinds[kind] || 0) + 1;
    }
  }

  const left = code.split('\n').filter(isLongCode).length;

  if (edits > 0 && !dry) {
    fs.writeFileSync(full, code.replace(/\n/g, eol));
  }

  return { edits, left, kinds };
}

const files = fs.readFileSync(fileListPath, 'utf8').split(/\r?\n/).filter((file) => /\.(js|jsx|ts|tsx|mjs|cjs)$/.test(file));
const totals = { edits: 0, left: 0, kinds: {} };

for (const file of files) {
  const result = wrapFile(file);

  totals.edits += result.edits;
  totals.left += result.left;

  for (const [kind, count] of Object.entries(result.kinds)) {
    totals.kinds[kind] = (totals.kinds[kind] || 0) + count;
  }

  if (verbose && (result.edits > 0 || result.left > 0)) {
    console.log(`${file}: ${result.edits} edits, ${result.left} long lines left`);
  }
}

console.log(`${dry ? '[dry] ' : ''}edits: ${totals.edits}, long code lines left: ${totals.left}`);
console.log(totals.kinds);
