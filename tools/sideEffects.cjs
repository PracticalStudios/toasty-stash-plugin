// Does importing a module run anything besides defining things? Used by tools/chunkTies.cjs: a tie makes a module's top level run in entries that did not
// import it before, so only modules whose top level is "pure" may be tied. topLevelEffect(file) returns null when pure, else a short reason.
//
// THE RULE (syntactic, no reasoning about what code does). A module is pure only when EVERY top-level statement is one of:
//   - an import, a re-export (`export * from`, `export {a} from`), `export {a, b}`, or a type-only thing (type, interface, `declare ...`);
//   - a function declaration (any body, async or generator: bodies do not run at import);
//   - an enum / const enum whose members are literals (TypeScript emits a small generated function around them, nothing user-written);
//   - a class declaration (or class expression in an initializer) with no decorators, no static block, `extends` only a bare identifier, no computed member
//     name except a string/number literal, and static field initializers that are inert;
//   - const/let/var declarations (plain identifier names) whose initializers are INERT; `export default` of an inert expression.
// INERT = a literal (string, number, bigint, boolean, null, undefined, regex, template literal WITHOUT expressions), a constant of PRIMITIVE literals joined by
// operators (`5 * 60 * 1000`, `-1`, `(1n << 64n) - 1n`: every operand is a primitive, so nothing can be coerced through user code), an arrow or function
// expression, an object literal (no spread, keys not computed unless literal; values inert; methods and accessors are only defined), an array literal (no
// spread, inert elements), `as` / `satisfies` / `!` / parentheses around an inert expression, a bare identifier naming a module-level binding or import (no
// property access), `new Map()` / `new Set()` / `new WeakMap()` / `new WeakSet()` with no argument or one array literal of inert elements (Map: pairs), `Object.freeze(<object, array, arrow or function literal>)`
// (global Object; never an identifier, which would freeze shared state), and createContext / memo / forwardRef / lazy of inert arguments (functions count as inert) and `extends Component|PureComponent`, only when that name
// is imported from "react" (named, or a member of the default / namespace import).
// Trust assumption: the standard builtins are unpatched, and the pinned production react (17.0.2; Stash serves PluginApi.React as a production build, the development build of memo / forwardRef reads argument properties) createContext / memo / forwardRef / lazy / Component do not call their
// arguments at module evaluation.
// Everything else (any other call, property access, other `new`, spread, computed key, template expression, operator, await, assignment, expression statement,
// if / for / try, JSX, namespace, destructuring) is effectful.
//
// WHY IT IS SOUND. User-written code runs only through a call, a `new` with a user constructor, a getter/setter, a coercion (valueOf / toString /
// Symbol.toPrimitive), an iterator, a proxy trap, a static block / static initializer, a decorator or a computed key. The rule admits none of these: no call
// (but the builtin Object.freeze and the react APIs above, see the trust assumption) or property access, no operator that coerces, no spread or iteration (but the
// builtin Set / Map constructors reading a fresh array literal), `new` only of four builtin constructors, and function or
// method bodies are never entered (they run only when called, and a call is not admitted). Reading a bare identifier of a binding runs nothing (a getter
// cannot hang off a binding). `extends Id` only reads the identifier. So nothing user-written runs while a qualifying module evaluates; the only code
// that runs is the generated enum function. The modules it IMPORTS run before it; tools/chunkTies.cjs holds those to the same guard (every chunk in the
// closure of a tied chunk is checked, and a chunk the shell already loaded has already run).
const fs = require("fs");
const path = require("path");
const ts = require("typescript");

const SK = ts.SyntaxKind;
const NEW_OK = new Set(["Map", "Set", "WeakMap", "WeakSet"]);
const GLOBAL_VALUES = new Set(["undefined", "NaN", "Infinity"]);

const hasMod = (n, kind) => !!(n.modifiers && n.modifiers.some((m) => m.kind === kind));
const isStatic = (m) => hasMod(m, SK.StaticKeyword);
const unwrap = (e) => { while (e && (ts.isParenthesizedExpression(e) || ts.isNonNullExpression(e) || ts.isAsExpression(e) || ts.isSatisfiesExpression(e) || ts.isTypeAssertionExpression(e))) e = e.expression; return e; };
const isLiteralKey = (n) => ts.isIdentifier(n) || ts.isStringLiteral(n) || ts.isNumericLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isPrivateIdentifier(n) || ts.isBigIntLiteral(n);
// A member name that evaluates nothing: a plain name, or `["literal"]`.
function keyOk(name) {
  if (!name) return true;
  if (ts.isComputedPropertyName(name)) { const x = unwrap(name.expression); return !!x && (ts.isStringLiteral(x) || ts.isNumericLiteral(x) || ts.isNoSubstitutionTemplateLiteral(x)); }
  return isLiteralKey(name);
}

// Names bound at module level: declarations, imports. A bare identifier is inert only when it is one of these (or undefined / NaN / Infinity).
function boundNames(sf) {
  const names = new Set();
  names.react = new Map(); // local name -> { ns: true } (default or namespace import of "react") or { api } (named import of "react")
  for (const st of sf.statements) {
    if ((ts.isFunctionDeclaration(st) || ts.isClassDeclaration(st) || ts.isEnumDeclaration(st)) && st.name) names.add(st.name.text);
    else if (ts.isVariableStatement(st)) { for (const d of st.declarationList.declarations) if (ts.isIdentifier(d.name)) names.add(d.name.text); }
    else if (ts.isImportDeclaration(st) && st.importClause) {
      const c = st.importClause;
      const fromReact = !c.isTypeOnly && ts.isStringLiteral(st.moduleSpecifier) && st.moduleSpecifier.text === "react";
      if (c.name) { names.add(c.name.text); if (fromReact) names.react.set(c.name.text, { ns: true }); }
      if (c.namedBindings) {
        if (ts.isNamespaceImport(c.namedBindings)) { names.add(c.namedBindings.name.text); if (fromReact) names.react.set(c.namedBindings.name.text, { ns: true }); }
        else for (const el of c.namedBindings.elements) { names.add(el.name.text); if (fromReact && !el.isTypeOnly) names.react.set(el.name.text, { api: (el.propertyName || el.name).text }); }
      }
    } else if (ts.isImportEqualsDeclaration(st)) names.add(st.name.text);
  }
  return names;
}

// A PRIMITIVE constant expression: literals combined only by unary - + ~ ! and binary arithmetic / bitwise / comparison / logical operators. Every operand is a
// primitive, so no operator can reach valueOf / toString / Symbol.toPrimitive of an object (primitives have no user code to run; a mixed bigint / number only throws).
const PRIM_BINARY = new Set([SK.PlusToken, SK.MinusToken, SK.AsteriskToken, SK.AsteriskAsteriskToken, SK.SlashToken, SK.PercentToken, SK.LessThanLessThanToken,
  SK.GreaterThanGreaterThanToken, SK.GreaterThanGreaterThanGreaterThanToken, SK.AmpersandToken, SK.BarToken, SK.CaretToken, SK.LessThanToken, SK.GreaterThanToken,
  SK.LessThanEqualsToken, SK.GreaterThanEqualsToken, SK.EqualsEqualsEqualsToken, SK.ExclamationEqualsEqualsToken, SK.AmpersandAmpersandToken, SK.BarBarToken, SK.QuestionQuestionToken]);
function prim(e) {
  e = unwrap(e);
  if (!e) return false;
  switch (e.kind) {
    case SK.StringLiteral: case SK.NumericLiteral: case SK.BigIntLiteral: case SK.TrueKeyword: case SK.FalseKeyword: case SK.NullKeyword: case SK.NoSubstitutionTemplateLiteral:
      return true;
    case SK.PrefixUnaryExpression: return (e.operator === SK.MinusToken || e.operator === SK.PlusToken || e.operator === SK.TildeToken || e.operator === SK.ExclamationToken) && prim(e.operand);
    case SK.BinaryExpression: return PRIM_BINARY.has(e.operatorToken.kind) && prim(e.left) && prim(e.right);
    default: return false;
  }
}

// Object.freeze with the global Object; a call of an API of the react package that is imported from "react" (named, or a member of the default / namespace import).
const REACT_CALLS = new Set(["createContext", "memo", "forwardRef", "lazy"]);
const REACT_BASES = new Set(["Component", "PureComponent"]);
function isObjectFreeze(c, names) {
  return ts.isPropertyAccessExpression(c) && !c.questionDotToken && ts.isIdentifier(c.expression) && c.expression.text === "Object" && !names.has("Object") && c.name.text === "freeze";
}
function reactApi(c, names, apis) {
  if (ts.isIdentifier(c)) { const r = names.react.get(c.text); return !!r && !!r.api && apis.has(r.api); }
  if (ts.isPropertyAccessExpression(c) && !c.questionDotToken && ts.isIdentifier(c.expression)) { const r = names.react.get(c.expression.text); return !!r && !!r.ns && apis.has(c.name.text); }
  return false;
}

function inert(e, names) {
  if (!e) return true;
  e = unwrap(e);
  if (prim(e)) return true;
  switch (e.kind) {
    case SK.StringLiteral: case SK.NumericLiteral: case SK.BigIntLiteral: case SK.TrueKeyword: case SK.FalseKeyword: case SK.NullKeyword:
    case SK.RegularExpressionLiteral: case SK.NoSubstitutionTemplateLiteral: case SK.ArrowFunction: case SK.FunctionExpression:
      return true;
    case SK.Identifier: return names.has(e.text) || GLOBAL_VALUES.has(e.text);
    case SK.ArrayLiteralExpression: return e.elements.every((x) => ts.isOmittedExpression(x) || inert(x, names));
    case SK.ObjectLiteralExpression:
      return e.properties.every((p) => {
        if (ts.isSpreadAssignment(p)) return false;
        if (!keyOk(p.name)) return false;
        if (ts.isPropertyAssignment(p)) return inert(p.initializer, names);
        if (ts.isShorthandPropertyAssignment(p)) return !p.objectAssignmentInitializer && inert(p.name, names);
        return ts.isMethodDeclaration(p) || ts.isGetAccessor(p) || ts.isSetAccessor(p); // defined, not run
      });
    case SK.ClassExpression: return classOk(e, names);
    case SK.NewExpression: {
      if (!ts.isIdentifier(e.expression) || !NEW_OK.has(e.expression.text) || names.has(e.expression.text)) return false;
      if (!e.arguments || e.arguments.length === 0) return true;
      const a = e.arguments.length === 1 ? unwrap(e.arguments[0]) : null; // one array literal of inert elements (Map: of 2-element array literals)
      if (!a || !ts.isArrayLiteralExpression(a)) return false;
      const pairs = e.expression.text === "Map" || e.expression.text === "WeakMap";
      return a.elements.every((x) => { x = unwrap(x); return pairs ? ts.isArrayLiteralExpression(x) && x.elements.length === 2 && x.elements.every((y) => inert(y, names)) : inert(x, names); });
    }
    case SK.CallExpression:
      if (isObjectFreeze(e.expression, names)) { // freeze only a fresh literal; freezing an identifier would change shared state
        if (e.arguments.length !== 1) return false;
        const a = unwrap(e.arguments[0]);
        return (ts.isObjectLiteralExpression(a) || ts.isArrayLiteralExpression(a) || ts.isArrowFunction(a) || ts.isFunctionExpression(a)) && inert(a, names);
      }
      return reactApi(e.expression, names, REACT_CALLS) && e.arguments.every((x) => inert(x, names));
    default: return false;
  }
}

function hasDecorator(n) {
  let found = false;
  (function walk(x) { if (found) return; if (ts.isDecorator(x)) { found = true; return; } ts.forEachChild(x, walk); })(n);
  return found;
}

function classOk(c, names) {
  if (hasDecorator(c)) return false;
  for (const h of c.heritageClauses || []) {
    if (h.token === SK.ExtendsKeyword && !h.types.every((t) => ts.isIdentifier(t.expression) || reactApi(t.expression, names, REACT_BASES))) return false;
  }
  return c.members.every((m) => {
    if (ts.isClassStaticBlockDeclaration(m)) return false;
    if (!keyOk(m.name)) return false;
    if (ts.isPropertyDeclaration(m) && isStatic(m) && !hasMod(m, SK.DeclareKeyword)) return inert(m.initializer, names);
    return true; // methods, accessors, constructor, instance fields: run only when called / constructed
  });
}

function enumOk(st) {
  if (hasMod(st, SK.DeclareKeyword)) return true;
  return st.members.every((m) => {
    if (!m.initializer) return true;
    const x = unwrap(m.initializer);
    return ts.isStringLiteral(x) || ts.isNumericLiteral(x) || ts.isNoSubstitutionTemplateLiteral(x) ||
      (ts.isPrefixUnaryExpression(x) && x.operator === SK.MinusToken && ts.isNumericLiteral(x.operand));
  });
}

function reasonOf(st, sf, names) {
  const where = () => " (line " + (sf.getLineAndCharacterOfPosition(st.getStart(sf)).line + 1) + ")";
  switch (st.kind) {
    case SK.ImportDeclaration: case SK.TypeAliasDeclaration: case SK.InterfaceDeclaration: case SK.FunctionDeclaration: case SK.EmptyStatement:
    case SK.ExportDeclaration: case SK.NamespaceExportDeclaration:
      return null;
    case SK.ImportEqualsDeclaration: return ts.isExternalModuleReference(st.moduleReference) ? null : "import = of a name" + where();
    case SK.ClassDeclaration: return classOk(st, names) ? null : "class with a decorator, static block, computed name, static initializer or extends that is not inert" + where();
    case SK.EnumDeclaration: return enumOk(st) ? null : "enum with a computed member" + where();
    case SK.ModuleDeclaration: return hasMod(st, SK.DeclareKeyword) ? null : "namespace" + where();
    case SK.VariableStatement: {
      if (hasMod(st, SK.DeclareKeyword)) return null;
      const kindFlag = st.declarationList.flags & ts.NodeFlags.BlockScoped; // Let 1, Const 2, Using 4, AwaitUsing 6
      if (kindFlag === ts.NodeFlags.Using || kindFlag === ts.NodeFlags.AwaitUsing) return "using declaration" + where();
      return st.declarationList.declarations.every((d) => ts.isIdentifier(d.name) && inert(d.initializer, names)) ? null : "top-level initializer that is not inert" + where();
    }
    case SK.ExportAssignment: return inert(st.expression, names) ? null : "export default of an expression that is not inert" + where();
    case SK.ExpressionStatement: return ts.isStringLiteral(st.expression) ? null : "top-level expression statement" + where();
    default: return "top-level " + SK[st.kind] + where();
  }
}

const cache = new Map();
function topLevelEffect(file) {
  if (cache.has(file)) return cache.get(file);
  let r;
  try {
    if (/node_modules/.test(file.replace(/\\/g, "/"))) r = "library code (not parsed)";
    else if (!/\.(tsx?|jsx?|mjs|cjs)$/.test(file)) r = "not source";
    else {
      const text = fs.readFileSync(file, "utf8");
      const kind = /\.tsx$/.test(file) ? ts.ScriptKind.TSX : /\.jsx$/.test(file) ? ts.ScriptKind.JSX : /\.[cm]?js$/.test(file) ? ts.ScriptKind.JS : ts.ScriptKind.TS;
      const sf = ts.createSourceFile(path.basename(file), text, ts.ScriptTarget.ES2020, true, kind);
      const names = boundNames(sf);
      r = null;
      for (const st of sf.statements) { const x = reasonOf(st, sf, names); if (x) { r = x; break; } }
    }
  } catch (e) { r = "unreadable: " + e.message; }
  cache.set(file, r);
  return r;
}

module.exports = { topLevelEffect };
