// Readability audit for the whole project.
// Usage: node audit.mjs <projectRoot> <fileList> <outJson>
// For every JS / JSX / TS / MJS / CJS file it reports:
//   noHeader        file does not start with a module comment
//   fnNoComment     function-like statement without a comment right above it
//   noBlankAfter    multi-line function-like statement followed by code with no blank line
//   noBlankBlock    other multi-line statement (if / for / try / multi-line const ...) with no blank line after or before
//   wall            run of statements with no blank line that spans more than WALL lines
//   deepNest        function whose control-flow nesting reaches DEPTH levels
//   multiStmt       two statements on one line
//   longLine        line longer than LONG characters
//   parens          parenthesised expression (classified, for review)
// Solidity and CSS are checked line by line (see auditSolidity / auditCss).
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const [root, fileListPath, outJson] = process.argv.slice(2);
const require = createRequire(path.join(root, 'admin', 'package.json'));
const babel = require('@babel/parser');

const WALL = 12;
const DEPTH = 4;
const LONG = 120;

const HOOK_NAMES = new Set(['useEffect', 'useLayoutEffect', 'useFrame', 'useImperativeHandle', 'useInsertionEffect']);
const WRAPPER_NAMES = new Set(['useCallback', 'forwardRef', 'memo', 'lazy']);
const TEST_NAMES = new Set(['test', 'it', 'describe', 'before', 'after', 'beforeEach', 'afterEach']);
const LOOP_NAMES = new Set(['forEach', 'map', 'filter', 'reduce', 'some', 'every', 'find', 'findIndex', 'sort', 'flatMap', 'traverse']);
const FN_TYPES = new Set(['ArrowFunctionExpression', 'FunctionExpression']);
const ALL_FN_TYPES = new Set([
  'ArrowFunctionExpression', 'FunctionExpression', 'FunctionDeclaration',
  'ObjectMethod', 'ClassMethod', 'ClassPrivateMethod',
]);
const NEST_TYPES = new Set([
  'IfStatement', 'ForStatement', 'ForInStatement', 'ForOfStatement',
  'WhileStatement', 'DoWhileStatement', 'SwitchStatement', 'TryStatement',
]);

// ---------- helpers ----------

function parse(code, file) {
  const ext = path.extname(file);
  const plugins = [];

  if (ext === '.ts') {
    plugins.push('typescript');
  } else if (ext === '.tsx') {
    plugins.push('typescript', 'jsx');
  } else {
    plugins.push('jsx');
  }

  return babel.parse(code, {
    sourceType: 'unambiguous',
    plugins,
    allowReturnOutsideFunction: true,
    allowAwaitOutsideFunction: true,
    attachComment: false,
  });
}

function calleeName(call) {
  const callee = call.callee;

  if (callee.type === 'Identifier') {
    return callee.name;
  }

  if (callee.type === 'MemberExpression' && callee.property.type === 'Identifier') {
    return callee.property.name;
  }

  return '';
}

function rootCalleeName(call) {
  let callee = call.callee;

  while (callee.type === 'MemberExpression' || callee.type === 'CallExpression') {
    callee = callee.type === 'MemberExpression' ? callee.object : callee.callee;
  }

  return callee.type === 'Identifier' ? callee.name : '';
}

function unwrap(expr) {
  let e = expr;

  while (e && (e.type === 'TSAsExpression' || e.type === 'TSNonNullExpression' || e.type === 'TSSatisfiesExpression' || e.type === 'AwaitExpression')) {
    e = e.type === 'AwaitExpression' ? e.argument : e.expression;
  }

  return e;
}

function isFnInit(init) {
  const e = unwrap(init);

  if (!e) {
    return false;
  }

  if (FN_TYPES.has(e.type)) {
    return true;
  }

  return e.type === 'CallExpression'
    && WRAPPER_NAMES.has(calleeName(e))
    && e.arguments.some((arg) => FN_TYPES.has(arg.type));
}

function lineSpan(node) {
  return node.loc.end.line - node.loc.start.line + 1;
}

// What kind of "function-like" statement is this? null when it is ordinary code.
function fnKind(stmt) {
  let n = stmt;

  if (n.type === 'ExportNamedDeclaration' || n.type === 'ExportDefaultDeclaration') {
    n = n.declaration;
  }

  if (!n) {
    return null;
  }

  switch (n.type) {
    case 'FunctionDeclaration':
    case 'TSDeclareFunction':
      return 'function';

    case 'ClassDeclaration':
      return 'class';

    case 'ArrowFunctionExpression':
    case 'FunctionExpression':
      return 'function';

    case 'VariableDeclaration':
      return n.declarations.some((d) => isFnInit(d.init)) ? 'function' : null;

    case 'ClassMethod':
    case 'ClassPrivateMethod':
      return 'method';

    case 'ClassProperty':
    case 'ClassPrivateProperty':
      return isFnInit(n.value) ? 'method' : null;

    case 'ExpressionStatement': {
      const e = unwrap(n.expression);

      if (e.type === 'AssignmentExpression' && isFnInit(e.right)) {
        return 'function';
      }

      if (e.type !== 'CallExpression') {
        return null;
      }

      const name = calleeName(e);

      if (HOOK_NAMES.has(name)) {
        return 'hook';
      }

      const bigFnArg = e.arguments.some((arg) => FN_TYPES.has(arg.type) && lineSpan(arg) >= 4);

      if (!bigFnArg) {
        return null;
      }

      if (LOOP_NAMES.has(name)) {
        return 'loop';
      }

      return TEST_NAMES.has(name) || TEST_NAMES.has(rootCalleeName(e)) ? 'test' : 'callback';
    }

    default:
      return null;
  }
}

function describeStmt(stmt) {
  let n = stmt;

  if (n.type === 'ExportNamedDeclaration' || n.type === 'ExportDefaultDeclaration') {
    n = n.declaration || n;
  }

  if (n.id && n.id.name) {
    return n.id.name;
  }

  if (n.type === 'VariableDeclaration') {
    return n.declarations.map((d) => (d.id.name ? d.id.name : '{…}')).join(', ');
  }

  if (n.key) {
    return n.key.name || n.key.value || (n.key.id && n.key.id.name) || '[computed]';
  }

  if (n.type === 'ExpressionStatement') {
    const e = unwrap(n.expression);

    if (e.type === 'CallExpression') {
      return `${calleeName(e)}(…)`;
    }

    if (e.type === 'AssignmentExpression') {
      return 'assignment';
    }
  }

  return n.type;
}

// ---------- JS / TS audit ----------

function auditJs(file, code) {
  const lines = code.split(/\r?\n/);
  const issues = [];
  const add = (kind, line, text) => issues.push({ kind, line, text });

  let ast;
  try {
    ast = parse(code, file);
  } catch (error) {
    add('parseError', error.loc ? error.loc.line : 0, error.message);
    return { issues, stats: { lines: lines.length } };
  }

  const isBlank = (line) => line >= 1 && line <= lines.length && lines[line - 1].trim() === '';

  // comments that sit on their own line(s), indexed by their last line
  const ownLineCommentEnd = new Map();
  for (const comment of ast.comments) {
    const before = lines[comment.loc.start.line - 1].slice(0, comment.loc.start.column);

    if (before.trim() === '') {
      ownLineCommentEnd.set(comment.loc.end.line, comment);
    }
  }

  // first line of the comment block glued to the top of a statement (or the statement's own line)
  function visualStart(node) {
    let line = node.loc.start.line;

    while (ownLineCommentEnd.has(line - 1)) {
      line = ownLineCommentEnd.get(line - 1).loc.start.line;
    }

    return line;
  }

  function hasComment(node) {
    return ownLineCommentEnd.has(node.loc.start.line - 1);
  }

  // --- module header ---
  const firstCodeLine = ast.program.body.length ? ast.program.body[0].loc.start.line : lines.length + 1;
  const firstComment = ast.comments[0];
  const directiveLine = ast.program.directives.length ? ast.program.directives[0].loc.start.line : Infinity;
  const headerOk = firstComment && firstComment.loc.start.line < Math.min(firstCodeLine, directiveLine);

  if (!headerOk) {
    add('noHeader', 1, 'file has no leading comment');
  } else {
    // a comment glued to a first function / const is that item's comment, not a module header
    const first = ast.program.body[0];
    const gluedToFirst = first && visualStart(first) === firstComment.loc.start.line;
    const firstIsImport = first && (first.type === 'ImportDeclaration');
    const moreComments = ast.comments.some((c) => c !== firstComment
      && c.loc.start.line < firstCodeLine
      && c.loc.start.line > firstComment.loc.end.line + 1);

    if (gluedToFirst && !firstIsImport && !moreComments && first.type !== 'ExpressionStatement') {
      add('headerMaybe', 1, `first comment is glued to ${describeStmt(first)} (may be its own comment, not a module header)`);
    }
  }

  // --- statement lists ---
  function checkList(list, isClassBody) {
    if (!list || list.length === 0) {
      return;
    }

    let runStart = 0;

    const flushRun = (endIndex) => {
      const first = list[runStart];
      const last = list[endIndex];
      const from = visualStart(first);
      const to = last.loc.end.line;
      const count = endIndex - runStart + 1;

      if (count >= 2 && to - from + 1 > WALL) {
        add('wall', from, `${count} statements, lines ${from}-${to} (${to - from + 1} lines) with no blank line`);
      }
    };

    for (let i = 0; i < list.length; i += 1) {
      const stmt = list[i];
      const kind = fnKind(stmt);
      const multi = lineSpan(stmt) >= 2;

      // comment required
      if (kind && kind !== 'test' && kind !== 'loop' && !hasComment(stmt)) {
        const small = lineSpan(stmt) <= 1;

        if (!(small && kind === 'callback')) {
          add('fnNoComment', stmt.loc.start.line, `${kind} ${describeStmt(stmt)}`);
        }
      }

      if (i === 0) {
        continue;
      }

      const prev = list[i - 1];
      const prevKind = fnKind(prev);
      const prevMulti = lineSpan(prev) >= 2;

      if (stmt.loc.start.line === prev.loc.end.line) {
        add('multiStmt', stmt.loc.start.line, lines[stmt.loc.start.line - 1].trim().slice(0, 100));
      }

      let blank = false;
      for (let line = prev.loc.end.line + 1; line < stmt.loc.start.line; line += 1) {
        if (isBlank(line)) {
          blank = true;
          break;
        }
      }

      if (blank) {
        flushRun(i - 1);
        runStart = i;
        continue;
      }

      if ((prevKind && prevMulti) || (kind && multi)) {
        add('noBlankAfter', prev.loc.end.line, `between ${describeStmt(prev)} and ${describeStmt(stmt)}`);
      } else if (!isClassBody && (prevMulti || multi)) {
        const importPair = prev.type === 'ImportDeclaration' && stmt.type === 'ImportDeclaration';

        if (!importPair) {
          add('noBlankBlock', prev.loc.end.line, `between ${prev.type} and ${stmt.type}`);
        }
      }
    }

    flushRun(list.length - 1);
  }

  // --- walk ---
  const fnStack = [];
  const parenStats = [];

  function walk(node, parent, key, depth) {
    if (!node || typeof node.type !== 'string') {
      return;
    }

    let nextDepth = depth;

    if (ALL_FN_TYPES.has(node.type)) {
      fnStack.push({ node, maxDepth: 0 });
      nextDepth = 0;
    } else if (NEST_TYPES.has(node.type)) {
      const elseIf = node.type === 'IfStatement' && parent && parent.type === 'IfStatement' && key === 'alternate';

      if (!elseIf) {
        nextDepth = depth + 1;
      }

      const top = fnStack[fnStack.length - 1];
      if (top && nextDepth > top.maxDepth) {
        top.maxDepth = nextDepth;
        top.deepLine = node.loc.start.line;
      }
    }

    if (node.type === 'Program' || node.type === 'BlockStatement' || node.type === 'StaticBlock') {
      checkList(node.body, false);
    } else if (node.type === 'ClassBody') {
      checkList(node.body, true);
    } else if (node.type === 'SwitchCase') {
      checkList(node.consequent, false);
    }

    // object members that are functions spanning 3+ lines need a comment too
    if ((node.type === 'ObjectMethod' || (node.type === 'ObjectProperty' && isFnInit(node.value)))
      && lineSpan(node) >= 3 && !hasComment(node)) {
      add('fnNoComment', node.loc.start.line, `object member ${describeStmt(node)}`);
    }

    if (node.extra && node.extra.parenthesized) {
      parenStats.push({ node, parent, key });
    }

    for (const childKey of Object.keys(node)) {
      if (childKey === 'loc' || childKey === 'extra' || childKey === 'leadingComments' || childKey === 'trailingComments' || childKey === 'innerComments') {
        continue;
      }

      const value = node[childKey];

      if (Array.isArray(value)) {
        for (const item of value) {
          if (item && typeof item.type === 'string') {
            walk(item, node, childKey, nextDepth);
          }
        }
      } else if (value && typeof value.type === 'string') {
        walk(value, node, childKey, nextDepth);
      }
    }

    if (ALL_FN_TYPES.has(node.type)) {
      const info = fnStack.pop();
      const span = lineSpan(node);

      if (info.maxDepth >= DEPTH) {
        add('deepNest', info.deepLine, `depth ${info.maxDepth} in function starting at line ${node.loc.start.line}`);
      }

      if (span > 80) {
        add('longFn', node.loc.start.line, `${span} lines`);
      }
    }
  }

  walk(ast.program, null, null, 0);

  // --- parentheses, classified ---
  for (const { node, parent, key } of parenStats) {
    const parenStartLine = code.slice(0, node.extra.parenStart).split('\n').length;
    const sameLine = parenStartLine === node.loc.start.line;
    const multiLine = lineSpan(node) > 1;
    const isJsx = node.type === 'JSXElement' || node.type === 'JSXFragment';
    const where = `${parent ? parent.type : '?'}.${key}`;
    let verdict = 'review';

    if (isJsx && multiLine) {
      verdict = 'keep-jsx';
    } else if (!sameLine) {
      verdict = 'keep-wrap';
    } else if (node.type === 'ObjectExpression' && where === 'ArrowFunctionExpression.body') {
      verdict = 'keep-needed';
    } else if (node.type === 'SequenceExpression' || node.type === 'AssignmentExpression' || node.type === 'YieldExpression') {
      verdict = 'keep-needed';
    } else if ((node.type === 'ArrowFunctionExpression' || node.type === 'FunctionExpression') && where === 'CallExpression.callee') {
      verdict = 'keep-needed';
    } else if ((node.type === 'AwaitExpression' || node.type === 'LogicalExpression' || node.type === 'BinaryExpression'
      || node.type === 'ConditionalExpression' || node.type === 'NewExpression' || node.type === 'UnaryExpression'
      || node.type === 'TSAsExpression' || node.type === 'ArrowFunctionExpression' || node.type === 'FunctionExpression'
      || node.type === 'NumericLiteral' || node.type === 'ObjectExpression' || node.type === 'OptionalMemberExpression'
      || node.type === 'OptionalCallExpression' || node.type === 'TSTypeAssertion')
      && (where === 'MemberExpression.object' || where === 'CallExpression.callee' || where === 'OptionalMemberExpression.object'
        || where === 'TaggedTemplateExpression.tag' || where === 'NewExpression.callee')) {
      verdict = 'keep-needed';
    } else if ((node.type === 'LogicalExpression' || node.type === 'BinaryExpression' || node.type === 'ConditionalExpression'
      || node.type === 'ArrowFunctionExpression' || node.type === 'AwaitExpression' || node.type === 'UnaryExpression'
      || node.type === 'TSAsExpression')
      && (parent.type === 'LogicalExpression' || parent.type === 'BinaryExpression' || parent.type === 'UnaryExpression'
        || parent.type === 'AwaitExpression' || parent.type === 'SpreadElement' || parent.type === 'TSAsExpression'
        || (parent.type === 'ConditionalExpression' && node.type !== 'BinaryExpression' && node.type !== 'LogicalExpression' && node.type !== 'UnaryExpression' && node.type !== 'AwaitExpression')
        || where === 'ConditionalExpression.test' && node.type === 'ConditionalExpression')) {
      verdict = 'keep-clarity';
    } else if (node.type === 'ConditionalExpression' && where === 'ArrowFunctionExpression.body') {
      verdict = 'keep-clarity';
    } else if (node.type === 'TSFunctionType' || node.type === 'TSUnionType' || node.type === 'TSConditionalType' || node.type === 'TSTypeOperator' || node.type === 'TSInferType' || node.type === 'TSIntersectionType' || node.type === 'TSConstructorType') {
      verdict = 'keep-needed';
    } else {
      verdict = 'redundant';
    }

    if (verdict === 'redundant' || verdict === 'review') {
      add('parens', node.loc.start.line, `${verdict}: (${node.type}) in ${where}: ${lines[node.loc.start.line - 1].trim().slice(0, 110)}`);
    }
  }

  // --- line level ---
  lines.forEach((text, index) => {
    if (text.length > LONG) {
      const codePart = text.replace(/\s*(\/\/|\/\*|\{\/\*).*$/, '');
      const commentOnly = /^\s*(\/\/|\/\*|\*|\{\/\*)/.test(text);

      add(commentOnly || codePart.length <= LONG ? 'longComment' : 'longLine', index + 1, `${text.length} chars`);
    }

    if (/[ \t]+$/.test(text)) {
      add('trailingSpace', index + 1, '');
    }

    if (/\t/.test(text)) {
      add('tab', index + 1, '');
    }

    if (index >= 2 && text.trim() === '' && lines[index - 1].trim() === '' && index < lines.length - 1) {
      add('multiBlank', index + 1, '');
    }
  });

  for (const comment of ast.comments) {
    if (comment.type !== 'CommentLine') {
      continue;
    }

    const body = comment.value.trim();

    if (/^(const|let|var|import|export|return|if \(|for \(|while \(|await |console\.|<\/?[A-Za-z][\w.]*[\s>/]|\}\)?;?$)/.test(body) && /[;{}()=<>]/.test(body)) {
      add('commentedCode', comment.loc.start.line, body.slice(0, 90));
    }
  }

  return { issues, stats: { lines: lines.length } };
}

// ---------- Solidity audit (line based) ----------

function auditSolidity(file, code) {
  const lines = code.split(/\r?\n/);
  const issues = [];
  const add = (kind, line, text) => issues.push({ kind, line, text });
  const isComment = (text) => /^\s*(\/\/|\/\*|\*)/.test(text);
  const prevNonBlank = (index) => {
    let i = index - 1;

    while (i >= 0 && lines[i].trim() === '') {
      i -= 1;
    }

    return i;
  };

  if (!/^\s*\/\//.test(lines[0] || '')) {
    add('noHeader', 1, 'file does not start with a comment');
  }

  let depth = 0;
  let fnDepth = -1;
  let fnStart = 0;
  let fnMaxDepth = 0;
  let fnDeepLine = 0;
  let runStart = -1;
  let inBlockComment = false;

  lines.forEach((raw, index) => {
    const lineNo = index + 1;
    let text = raw;

    if (inBlockComment) {
      if (text.includes('*/')) {
        inBlockComment = false;
      }

      return;
    }

    if (/^\s*\/\*/.test(text) && !text.includes('*/')) {
      inBlockComment = true;
      return;
    }

    const codeOnly = text.replace(/\/\/.*$/, '').replace(/"(?:[^"\\]|\\.)*"/g, '""').replace(/'(?:[^'\\]|\\.)*'/g, "''");
    const trimmed = codeOnly.trim();

    // declarations that need a doc comment
    const decl = /^\s*(function|modifier|constructor|event|error|struct|enum|receive|fallback|contract|interface|library|abstract contract)\b/.exec(codeOnly);

    if (decl) {
      const p = prevNonBlank(index);
      const adjacent = p === index - 1 && isComment(lines[p]);

      if (!adjacent) {
        const soft = /^(event|error|struct|enum)$/.test(decl[1]);

        add(soft ? 'declNoComment' : 'fnNoComment', lineNo, `${decl[1]} ${trimmed.slice(decl[1].length).trim().split(/[\s(]/)[0]}`);
      }
    }

    // state variables / constants at contract level (depth 1) without a comment
    if (depth === 1 && fnDepth === -1 && !decl && /^\s*(mapping|u?int\d*|address|bool|bytes\d*|string|[A-Z]\w*)\b.*;\s*$/.test(codeOnly) && !/^\s*(using|import|pragma|emit|return)\b/.test(codeOnly)) {
      const p = prevNonBlank(index);
      const adjacent = p === index - 1 && isComment(lines[p]);
      const trailing = /\/\/.*$/.test(text);

      if (!adjacent && !trailing) {
        add('varNoComment', lineNo, trimmed.slice(0, 80));
      }
    }

    if (/^\s*(function|modifier|constructor|receive|fallback)\b/.test(codeOnly) && fnDepth === -1) {
      fnDepth = depth;
      fnStart = lineNo;
      fnMaxDepth = 0;
    }

    const opens = (codeOnly.match(/\{/g) || []).length;
    const closes = (codeOnly.match(/\}/g) || []).length;
    const before = depth;
    depth += opens - closes;

    if (fnDepth !== -1) {
      const inner = Math.max(before, depth) - fnDepth - 1;

      if (inner > fnMaxDepth) {
        fnMaxDepth = inner;
        fnDeepLine = lineNo;
      }

      const endsFn = depth === fnDepth && (closes > 0 || (/;\s*$/.test(trimmed) && before === fnDepth));

      if (endsFn) {
        if (fnMaxDepth >= DEPTH) {
          add('deepNest', fnDeepLine, `depth ${fnMaxDepth} in function starting at line ${fnStart}`);
        }

        if (lineNo - fnStart + 1 > 80) {
          add('longFn', fnStart, `${lineNo - fnStart + 1} lines`);
        }

        const next = lines[index + 1];

        if (next !== undefined && next.trim() !== '' && !/^\s*\}/.test(next)) {
          add('noBlankAfter', lineNo, `function starting at line ${fnStart} is followed by code`);
        }

        fnDepth = -1;
      }
    }

    // walls: runs of non-blank lines inside function bodies
    if (raw.trim() === '' || fnDepth === -1) {
      if (runStart !== -1 && index - runStart > WALL + 4) {
        add('wall', runStart + 1, `lines ${runStart + 1}-${index} (${index - runStart} lines) with no blank line`);
      }

      runStart = -1;
    } else if (runStart === -1) {
      runStart = index;
    }

    if (raw.length > LONG) {
      add(isComment(raw) || codeOnly.trimEnd().length <= LONG ? 'longComment' : 'longLine', lineNo, `${raw.length} chars`);
    }

    if (/[ \t]+$/.test(raw)) {
      add('trailingSpace', lineNo, '');
    }

    if (/\t/.test(raw)) {
      add('tab', lineNo, '');
    }

    if (/\breturn\s*\([^(),]*\)\s*;/.test(codeOnly) || /\(\s*\(/.test(codeOnly.replace(/\b(if|while|require|assert|for)\s*\(/g, '$1 [')) && /^\s*(if|while|return)\b/.test(codeOnly)) {
      add('parens', lineNo, `review: ${trimmed.slice(0, 110)}`);
    }
  });

  return { issues, stats: { lines: lines.length } };
}

// ---------- CSS audit (line based) ----------

function auditCss(file, code) {
  const lines = code.split(/\r?\n/);
  const issues = [];
  const add = (kind, line, text) => issues.push({ kind, line, text });

  if (!/^\s*\/\*/.test(lines[0] || '')) {
    add('noHeader', 1, 'file does not start with a comment');
  }

  let depth = 0;
  let runStart = -1;

  lines.forEach((raw, index) => {
    const lineNo = index + 1;
    const text = raw.replace(/\/\*.*?\*\//g, '');
    const before = depth;
    depth += (text.match(/\{/g) || []).length - (text.match(/\}/g) || []).length;

    if (before === 1 && depth === 0 || (before === 0 && depth === 0 && /\}\s*$/.test(text))) {
      const next = lines[index + 1];

      if (next !== undefined && next.trim() !== '' && !/^\s*\}/.test(next)) {
        add('noBlankAfter', lineNo, 'rule is followed by code with no blank line');
      }
    }

    if ((text.match(/;/g) || []).length > 1 && !/url\(|data:/.test(text) && depth > 0) {
      add('multiStmt', lineNo, raw.trim().slice(0, 100));
    }

    if (raw.length > LONG) {
      add('longLine', lineNo, `${raw.length} chars`);
    }

    if (/[ \t]+$/.test(raw)) {
      add('trailingSpace', lineNo, '');
    }

    if (raw.trim() === '') {
      if (runStart !== -1 && index - runStart > 60) {
        add('wall', runStart + 1, `lines ${runStart + 1}-${index} with no blank line`);
      }

      runStart = -1;
    } else if (runStart === -1) {
      runStart = index;
    }
  });

  return { issues, stats: { lines: lines.length } };
}

// ---------- main ----------

const files = fs.readFileSync(fileListPath, 'utf8').split(/\r?\n/).filter(Boolean);
const report = {};

for (const file of files) {
  const ext = path.extname(file);
  const full = path.join(root, file);

  if (!fs.existsSync(full)) {
    continue;
  }

  const code = fs.readFileSync(full, 'utf8');

  if (['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs'].includes(ext)) {
    report[file] = auditJs(file, code);
  } else if (ext === '.sol') {
    report[file] = auditSolidity(file, code);
  } else if (ext === '.css') {
    report[file] = auditCss(file, code);
  }
}

fs.writeFileSync(outJson, JSON.stringify(report, null, 1));

// ---------- summary ----------

const KINDS = ['noHeader', 'headerMaybe', 'fnNoComment', 'declNoComment', 'varNoComment', 'noBlankAfter', 'noBlankBlock', 'wall', 'deepNest', 'longFn', 'multiStmt', 'longLine', 'longComment', 'parens', 'commentedCode', 'trailingSpace', 'tab', 'multiBlank', 'parseError'];
const totals = {};
const byModule = {};

for (const [file, { issues, stats }] of Object.entries(report)) {
  const moduleName = file.includes('/') ? file.split('/')[0] : '(root)';
  byModule[moduleName] = byModule[moduleName] || { files: 0, lines: 0 };
  byModule[moduleName].files += 1;
  byModule[moduleName].lines += stats.lines;

  for (const issue of issues) {
    totals[issue.kind] = (totals[issue.kind] || 0) + 1;
    byModule[moduleName][issue.kind] = (byModule[moduleName][issue.kind] || 0) + 1;
  }
}

console.log('== totals ==');
for (const kind of KINDS) {
  console.log(`${kind.padEnd(14)} ${totals[kind] || 0}`);
}

console.log('\n== by module ==');
console.log(['module'.padEnd(16), 'files', 'lines', ...KINDS.map((k) => k.slice(0, 9))].join('\t'));
for (const [name, data] of Object.entries(byModule)) {
  console.log([name.padEnd(16), data.files, data.lines, ...KINDS.map((k) => data[k] || 0)].join('\t'));
}
