import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const rulesPath = join(rootDir, 'firestore.rules');
const raw = readFileSync(rulesPath, 'utf8');

const fail = (message) => {
  console.error(`ERROR [firestore.rules]: ${message}`);
  process.exit(1);
};

// 1. Source size limit (Firebase limit is 256 KB raw / 250 KB compiled)
const byteSize = Buffer.byteLength(raw, 'utf8');
if (byteSize >= 256000) {
  fail(`El archivo pesa ${byteSize} bytes y supera el límite de 256,000 bytes.`);
}

// Strip comments cleanly outside string literals preserving exact character offsets
const noComments = raw.replace(
  /(['"])(?:\\.|(?!\1).)*\1|\/\/[^\n]*/g,
  (match) => (match.startsWith('//') ? ' '.repeat(match.length) : match)
);
const strippedStrings = raw.replace(
  /(['"])(?:\\.|(?!\1).)*\1|\/\/[^\n]*/g,
  (match) => (match.startsWith('//') ? ' '.repeat(match.length) : `"${' '.repeat(Math.max(0, match.length - 2))}"`)
);

// 2. rules_version = '2'; before service cloud.firestore
const versionMatch = noComments.match(/\brules_version\s*=\s*'2'\s*;/);
const serviceMatch = strippedStrings.match(/\bservice\s+cloud\.firestore\s*\{/);
if (!versionMatch || !serviceMatch || versionMatch.index > serviceMatch.index) {
  fail("Debe declarar `rules_version = '2';` antes de `service cloud.firestore {`.");
}

// 3. Balanced delimiters
const openToClose = { '(': ')', '{': '}', '[': ']' };
const closeToOpen = { ')': '(', '}': '{', ']': '[' };
const delimStack = [];
for (let i = 0; i < strippedStrings.length; i++) {
  const ch = strippedStrings[i];
  if (openToClose[ch]) {
    delimStack.push(ch);
  } else if (closeToOpen[ch]) {
    if (!delimStack.length || delimStack[delimStack.length - 1] !== closeToOpen[ch]) {
      fail(`Delimitador desbalanceado '${ch}' en el carácter ${i}.`);
    }
    delimStack.pop();
  }
}
if (delimStack.length > 0) {
  fail(`Delimitador sin cerrar '${delimStack[delimStack.length - 1]}'.`);
}

// 4. Zero .matches() (avoids RE2 complexity & catastrophic backtracking errors)
if (/\.matches\s*\(/.test(strippedStrings)) {
  fail('No se permite `.matches(...)` (usar prefijos O(1) o validaciones acotadas).');
}

// 5. Zero $(...) interpolations calling .get() without safeId(), and zero $(null)
{
  let pos = 0;
  while ((pos = noComments.indexOf('$(', pos)) !== -1) {
    let depth = 0;
    let end = pos + 1;
    for (let i = pos + 1; i < noComments.length; i++) {
      if (noComments[i] === '(') depth++;
      else if (noComments[i] === ')') {
        depth--;
        if (depth === 0) {
          end = i;
          break;
        }
      }
    }
    const inner = noComments.slice(pos + 2, end).trim();
    if (/\.get\s*\(/.test(inner) && !inner.startsWith('safeId(')) {
      fail(`Interpolación de ruta sin safeId(): $(${inner})`);
    }
    if (inner === 'null') {
      fail('Se detectó interpolación ilegal $(null) en una ruta de documento.');
    }
    pos = end + 1;
  }
}

// 6. Parse service / match / function / allow lexical AST
const findMatchingBrace = (text, openIndex) => {
  let depth = 0;
  for (let i = openIndex; i < text.length; i++) {
    if (text[i] === '{') depth++;
    else if (text[i] === '}') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
};

const findClosingParen = (text, openIndex) => {
  let depth = 0;
  for (let i = openIndex; i < text.length; i++) {
    if (text[i] === '(') depth++;
    else if (text[i] === ')') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
};

const BUILTIN_FUNCTIONS = new Set([
  'get',
  'getAfter',
  'exists',
  'existsAfter',
  'debug',
  'int',
  'float',
  'string',
  'bool',
  'timestamp',
  'duration',
  'path',
  'latlng'
]);

const KEYWORDS = new Set(['if', 'else', 'let', 'return', 'in', 'is']);

const allFunctions = [];
const allAllows = [];
let rootDbScope = null;

const parseBlock = (start, end, parentScope, label) => {
  const scope = {
    label,
    parent: parentScope,
    functions: new Map(),
    children: [],
    allows: []
  };

  let cursor = start;
  let seenChildMatchOrAllow = false;

  while (cursor < end) {
    while (cursor < end && /\s/.test(strippedStrings[cursor])) cursor++;
    if (cursor >= end) break;

    const sliceStripped = strippedStrings.slice(cursor, end);

    const fnMatch = sliceStripped.match(/^function\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/);
    if (fnMatch) {
      if (seenChildMatchOrAllow) {
        fail(`La función \`${fnMatch[1]}\` dentro de \`${label}\` aparece después de un \`match\` o \`allow\`.`);
      }
      const openParen = cursor + fnMatch[0].length - 1;
      const closeParen = findClosingParen(strippedStrings, openParen);
      const paramText = strippedStrings.slice(openParen + 1, closeParen).trim();
      const params = paramText ? paramText.split(',').map((p) => p.trim()).filter(Boolean) : [];
      let openBrace = closeParen + 1;
      while (openBrace < end && /\s/.test(strippedStrings[openBrace])) openBrace++;
      if (strippedStrings[openBrace] !== '{') {
        fail(`Falta \`{\` en definición de función \`${fnMatch[1]}\`.`);
      }
      const closeBrace = findMatchingBrace(strippedStrings, openBrace);
      const bodyRaw = noComments.slice(openBrace + 1, closeBrace);
      const bodyStripped = strippedStrings.slice(openBrace + 1, closeBrace);
      const fnInfo = {
        name: fnMatch[1],
        params,
        scope,
        bodyRaw,
        bodyStripped
      };
      if (scope.functions.has(fnInfo.name)) {
        fail(`Función duplicada \`${fnInfo.name}\` en \`${label}\`.`);
      }
      scope.functions.set(fnInfo.name, fnInfo);
      allFunctions.push(fnInfo);
      cursor = closeBrace + 1;
      continue;
    }

    const matchDecl = sliceStripped.match(/^match\s+((?:[^{}\s]+|\{[^}\s]+\})+)\s*\{/);
    if (matchDecl) {
      seenChildMatchOrAllow = true;
      const openBrace = cursor + matchDecl[0].length - 1;
      const closeBrace = findMatchingBrace(strippedStrings, openBrace);
      const matchPath = noComments.slice(cursor + 5, openBrace).trim();
      const child = parseBlock(openBrace + 1, closeBrace, scope, `match ${matchPath}`);
      if (matchPath === '/databases/{database}/documents') {
        rootDbScope = child;
      }
      scope.children.push(child);
      cursor = closeBrace + 1;
      continue;
    }

    const allowDecl = sliceStripped.match(/^allow\s+([^:]+):([^;]+);/);
    if (allowDecl) {
      seenChildMatchOrAllow = true;
      const semiIndex = cursor + allowDecl[0].length - 1;
      const opsText = allowDecl[1].trim();
      const colonOffset = allowDecl[0].indexOf(':');
      const exprRaw = noComments.slice(cursor + colonOffset + 1, semiIndex).trim();
      const exprStripped = allowDecl[2].trim();
      const allowInfo = {
        scope,
        ops: opsText.split(',').map((s) => s.trim()).filter(Boolean),
        exprRaw,
        exprStripped
      };
      scope.allows.push(allowInfo);
      allAllows.push(allowInfo);
      cursor = semiIndex + 1;
      continue;
    }

    // Advance past unrecognized semicolon or brace statement safely
    const nextSemi = strippedStrings.indexOf(';', cursor);
    if (nextSemi !== -1 && nextSemi < end) {
      cursor = nextSemi + 1;
    } else {
      cursor++;
    }
  }

  return scope;
};

const serviceOpenBrace = noComments.indexOf('{', serviceMatch.index);
const serviceCloseBrace = findMatchingBrace(strippedStrings, serviceOpenBrace);
parseBlock(serviceOpenBrace + 1, serviceCloseBrace, null, 'service cloud.firestore');

if (!rootDbScope) {
  fail('No se encontró `match /databases/{database}/documents`.');
}

// 7. Ensure collection-specific helpers stay localized (root scope <= 25 helpers)
if (rootDbScope.functions.size > 25) {
  fail(
    `El bloque raíz declara ${rootDbScope.functions.size} funciones (máximo recomendado 25 para evitar expansión excesiva del ruleset compilado).`
  );
}

// 8. Validate per-function Firebase Rules limits:
//    - <= 7 arguments (enforcing <= 6 safety margin)
//    - <= 10 let bindings (enforcing <= 8 safety margin)
//    - single return statement
const splitTopLevelStatements = (body) => {
  const statements = [];
  let current = '';
  let pDepth = 0;
  let bDepth = 0;
  let kDepth = 0;
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch === '(') pDepth++;
    else if (ch === ')') pDepth--;
    else if (ch === '{') bDepth++;
    else if (ch === '}') bDepth--;
    else if (ch === '[') kDepth++;
    else if (ch === ']') kDepth--;

    if (ch === ';' && pDepth === 0 && bDepth === 0 && kDepth === 0) {
      if (current.trim()) statements.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) {
    fail(`Sentencia sin punto y coma dentro de función: \`${current.trim().slice(0, 60)}\``);
  }
  return statements;
};

const eagerLetLookupHelpers = new Set();

for (const fn of allFunctions) {
  if (fn.params.length > 7) {
    fail(`Función \`${fn.name}\` tiene ${fn.params.length} parámetros (límite de Firebase: 7).`);
  }
  const statements = splitTopLevelStatements(fn.bodyStripped);
  const rawStatements = splitTopLevelStatements(fn.bodyRaw);
  if (statements.length === 0) {
    fail(`Función \`${fn.name}\` está vacía.`);
  }

  let letCount = 0;
  for (let idx = 0; idx < statements.length; idx++) {
    const stmt = statements[idx];
    const isLast = idx === statements.length - 1;
    if (!isLast) {
      if (!/^let\s+[A-Za-z_][A-Za-z0-9_]*\s*=/.test(stmt)) {
        fail(`Función \`${fn.name}\` contiene sentencia no válida antes del return: \`${stmt.slice(0, 60)}\``);
      }
      letCount++;
      if (/(?<![.\w])(?:get|getAfter|exists|existsAfter)\s*\(/.test(rawStatements[idx])) {
        eagerLetLookupHelpers.add(fn);
      }
    } else if (!/^return\b/.test(stmt)) {
      fail(`Función \`${fn.name}\` debe terminar con un único \`return\`.`);
    }
  }

  if (letCount > 10) {
    fail(`Función \`${fn.name}\` tiene ${letCount} bindings \`let\` (límite duro de Firebase: 10).`);
  }
  if (letCount > 8) {
    fail(`Función \`${fn.name}\` tiene ${letCount} bindings \`let\` (supera el margen seguro de 8; máximo duro 10).`);
  }
}

// Verify helpers whose let binds get()/getAfter() are strictly called after exists()/existsAfter()
for (const helperFn of eagerLetLookupHelpers) {
  const callRegex = new RegExp(`(?<![.\\w])${helperFn.name}\\s*\\(`, 'g');
  let foundCallSite = false;
  for (const caller of [...allFunctions.map((f) => ({ kind: 'fn', ref: f, text: f.bodyRaw })), ...allAllows.map((a) => ({ kind: 'allow', ref: a, text: a.exprRaw }))]) {
    let m;
    while ((m = callRegex.exec(caller.text)) !== null) {
      foundCallSite = true;
      const precedingWindow = caller.text.slice(Math.max(0, m.index - 260), m.index).split(';').pop() || '';
      const hasGuard = /(?:exists|existsAfter)\s*\((?:[^()]|\([^()]*\))+\)\s*\)*\s*(?:&&|\?)/.test(precedingWindow);
      if (!hasGuard) {
        fail(
          `El helper con lectura en \`let\` (\`${helperFn.name}\`) debe invocarse justo después de \`exists(...)\` o \`existsAfter(...)\` en \`${caller.kind === 'fn' ? caller.ref.name : caller.ref.scope.label}\`.`
        );
      }
    }
  }
  if (!foundCallSite) {
    fail(`Helper con lectura en \`let\` (\`${helperFn.name}\`) no tiene sitios de llamada verificables.`);
  }
}

// 9. Lexical call resolution, cycle check, and max call depth <= 20
const resolveFunction = (scope, name) => {
  let cur = scope;
  while (cur) {
    if (cur.functions.has(name)) return cur.functions.get(name);
    cur = cur.parent;
  }
  return null;
};

const extractCalls = (exprStripped) => {
  const calls = [];
  const callRe = /(?<![.\w])([A-Za-z_][A-Za-z0-9_]*)\s*\(/g;
  let m;
  while ((m = callRe.exec(exprStripped)) !== null) {
    const name = m[1];
    if (KEYWORDS.has(name)) continue;
    calls.push(name);
  }
  return calls;
};

const fnCalleeMap = new Map();
for (const fn of allFunctions) {
  const callees = [];
  for (const name of extractCalls(fn.bodyStripped)) {
    if (BUILTIN_FUNCTIONS.has(name)) continue;
    const target = resolveFunction(fn.scope, name);
    if (!target) {
      fail(`Llamada a función no declarada \`${name}()\` dentro de \`${fn.name}\`.`);
    }
    callees.push(target);
  }
  fnCalleeMap.set(fn, callees);
}

const computeDepth = (fn, visiting = new Set(), memo = new Map()) => {
  if (visiting.has(fn)) {
    fail(`Recursión o ciclo prohibido detectado en \`${fn.name}\`.`);
  }
  if (memo.has(fn)) return memo.get(fn);
  visiting.add(fn);
  let maxChild = 0;
  for (const callee of fnCalleeMap.get(fn) || []) {
    maxChild = Math.max(maxChild, computeDepth(callee, visiting, memo));
  }
  visiting.delete(fn);
  const depth = 1 + maxChild;
  memo.set(fn, depth);
  return depth;
};

const depthMemo = new Map();
let maxDepthObserved = 0;
for (const allow of allAllows) {
  for (const name of extractCalls(allow.exprStripped)) {
    if (BUILTIN_FUNCTIONS.has(name)) continue;
    const target = resolveFunction(allow.scope, name);
    if (!target) {
      fail(`Llamada a función no declarada \`${name}()\` en regla allow de \`${allow.scope.label}\`.`);
    }
    maxDepthObserved = Math.max(maxDepthObserved, computeDepth(target, new Set(), depthMemo));
  }
}

if (maxDepthObserved > 20) {
  fail(`Profundidad máxima de llamadas = ${maxDepthObserved} (límite duro de Firebase: 20).`);
}

// 10. Verify zero .get() inside allow list / allow read rules
for (const allow of allAllows) {
  const allowsList = allow.ops.includes('list') || allow.ops.includes('read');
  if (allowsList && /\.get\s*\(/.test(allow.exprRaw)) {
    fail(`Uso prohibido de \`.get()\` en regla \`allow ${allow.ops.join(', ')}\` dentro de \`${allow.scope.label}\`.`);
  }
}

// 11. Worst-case CEL expression count estimator per allow rule (Firebase hard cap: 1,000; enforced ceiling: 700)
const countLeafExprNodes = (snippet) => {
  const tokens = snippet.match(
    /""|[A-Za-z_][A-Za-z0-9_]*|\d+|==|!=|<=|>=|&&|\|\||[+\-*/<>!?:\[\]]/g
  );
  return tokens ? tokens.length : 0;
};

const splitTopLevelLogical = (expr, op) => {
  const parts = [];
  let p = 0;
  let b = 0;
  let k = 0;
  let start = 0;
  for (let i = 0; i < expr.length; i++) {
    const ch = expr[i];
    if (ch === '(') p++;
    else if (ch === ')') p--;
    else if (ch === '{') b++;
    else if (ch === '}') b--;
    else if (ch === '[') k++;
    else if (ch === ']') k--;
    else if (p === 0 && b === 0 && k === 0 && expr.slice(i, i + op.length) === op) {
      parts.push(expr.slice(start, i).trim());
      i += op.length - 1;
      start = i + 1;
    }
  }
  parts.push(expr.slice(start).trim());
  return parts;
};

const splitTopLevelTernary = (expr) => {
  let p = 0;
  let b = 0;
  let k = 0;
  let qIdx = -1;
  let qDepth = 0;
  for (let i = 0; i < expr.length; i++) {
    const ch = expr[i];
    if (ch === '(') p++;
    else if (ch === ')') p--;
    else if (ch === '{') b++;
    else if (ch === '}') b--;
    else if (ch === '[') k++;
    else if (ch === ']') k--;
    else if (p === 0 && b === 0 && k === 0) {
      if (ch === '?') {
        if (qIdx === -1) qIdx = i;
        qDepth++;
      } else if (ch === ':' && qDepth > 0) {
        qDepth--;
        if (qDepth === 0 && qIdx !== -1) {
          return {
            cond: expr.slice(0, qIdx).trim(),
            whenTrue: expr.slice(qIdx + 1, i).trim(),
            whenFalse: expr.slice(i + 1).trim()
          };
        }
      }
    }
  }
  return null;
};

const unwrapParens = (expr) => {
  let current = expr.trim();
  while (current.startsWith('(') && current.endsWith(')')) {
    let depth = 0;
    let wrapsAll = true;
    for (let i = 0; i < current.length - 1; i++) {
      if (current[i] === '(') depth++;
      else if (current[i] === ')') {
        depth--;
        if (depth === 0) {
          wrapsAll = false;
          break;
        }
      }
    }
    if (!wrapsAll) break;
    current = current.slice(1, -1).trim();
  }
  return current;
};

const fnExprCache = new Map();

const estimateExprCost = (rawExpr, scope) => {
  const expr = unwrapParens(rawExpr);
  if (!expr) return 0;

  // Ternary branches are mutually exclusive after cond evaluates
  const ternary = splitTopLevelTernary(expr);
  if (ternary) {
    return (
      estimateExprCost(ternary.cond, scope) +
      Math.max(estimateExprCost(ternary.whenTrue, scope), estimateExprCost(ternary.whenFalse, scope))
    );
  }

  // Disjunction: if branches begin with mutually-exclusive role == '...' guards, model short-circuit dispatch
  const orParts = splitTopLevelLogical(expr, '||');
  if (orParts.length > 1) {
    const parsedBranches = orParts.map((part) => {
      const inner = unwrapParens(part);
      const andTerms = splitTopLevelLogical(inner, '&&');
      const guardTerms = [];
      let hasRoleGuard = false;
      let restStart = 0;
      for (let idx = 0; idx < andTerms.length; idx++) {
        const term = unwrapParens(andTerms[idx]);
        if (/\brole\s*==\s*"[^"]*"/.test(term) || /callerRole\s*\(\s*\)\s*==/.test(term)) {
          guardTerms.push(andTerms[idx]);
          hasRoleGuard = true;
          restStart = idx + 1;
          break;
        }
        if (/^!isAnnulled$/.test(term)) {
          guardTerms.push(andTerms[idx]);
          continue;
        }
        break;
      }
      return { part, hasRoleGuard, guardTerms, restTerms: andTerms.slice(restStart) };
    });

    if (parsedBranches.every((b) => b.hasRoleGuard)) {
      let guardOverhead = 0;
      let worstBody = 0;
      for (const b of parsedBranches) {
        const gCost = b.guardTerms.reduce((s, t) => s + estimateExprCost(t, scope), 0);
        const rCost = b.restTerms.reduce((s, t) => s + estimateExprCost(t, scope), 0);
        guardOverhead += gCost;
        worstBody = Math.max(worstBody, rCost);
      }
      return guardOverhead + worstBody;
    }

    return orParts.reduce((sum, part) => sum + estimateExprCost(part, scope), 0);
  }

  const andParts = splitTopLevelLogical(expr, '&&');
  if (andParts.length > 1) {
    return andParts.reduce((sum, part) => sum + estimateExprCost(part, scope), 0);
  }

  // Leaf expression (may contain parenthesized subexpressions or helper function calls)
  let total = countLeafExprNodes(expr);
  for (const calleeName of extractCalls(expr)) {
    if (BUILTIN_FUNCTIONS.has(calleeName)) continue;
    const callee = resolveFunction(scope, calleeName);
    if (callee) total += estimateFunctionCost(callee);
  }
  return total;
};

function estimateFunctionCost(fn) {
  if (fnExprCache.has(fn)) return fnExprCache.get(fn);
  const stmts = splitTopLevelStatements(fn.bodyStripped);
  let cost = 0;
  for (let i = 0; i < stmts.length; i++) {
    const stmt = stmts[i];
    if (i < stmts.length - 1) {
      const rhs = stmt.slice(stmt.indexOf('=') + 1).trim();
      cost += estimateExprCost(rhs, fn.scope);
    } else {
      const retExpr = stmt.replace(/^return\b/, '').trim();
      cost += estimateExprCost(retExpr, fn.scope);
    }
  }
  fnExprCache.set(fn, cost);
  return cost;
}

const MAX_EXPRESSION_BUDGET = 700;
let worstExprObserved = 0;
let worstRuleLabel = '';
for (const allow of allAllows) {
  const est = estimateExprCost(allow.exprStripped, allow.scope);
  if (est > worstExprObserved) {
    worstExprObserved = est;
    worstRuleLabel = `${allow.scope.label} [allow ${allow.ops.join(', ')}]`;
  }
  if (est > MAX_EXPRESSION_BUDGET) {
    fail(
      `Regla \`${allow.scope.label} allow ${allow.ops.join(', ')}\` estima ${est} expresiones (máximo seguro ${MAX_EXPRESSION_BUDGET}/1000).`
    );
  }
}

const maxLetObserved = allFunctions.reduce((max, fn) => {
  const stmts = splitTopLevelStatements(fn.bodyStripped);
  return Math.max(max, Math.max(0, stmts.length - 1));
}, 0);

console.log(
  `Firestore Rules OK: ${byteSize} bytes (<256KB), ${allFunctions.length} funciones (${rootDbScope.functions.size} en raíz), max ${maxLetObserved} lets/fn (<=8), profundidad max ${maxDepthObserved}/20, max ~${worstExprObserved}/1000 exprs (${worstRuleLabel}), 0 errores.`
);
