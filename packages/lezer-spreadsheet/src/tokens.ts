import { ExternalTokenizer, type InputStream, type Stack } from "@lezer/lr";
import {
  Ch,
  MAX_WORD,
  isAsciiLetter,
  isDigit,
  isExtended,
  isLetterOf,
  isSpace,
  isWordChar,
  isWordStart,
  slice,
  wordEnd,
} from "./characters";
import { type Dialect, defaultDialect, dialectOf, newFunctionPrefix, type ParserConfig, startsLikeFormula } from "./dialect";
import * as terms from "./parser.terms.js";
import { parseCell, parseColumn, parseRow } from "./reference";

function r1c1Number(input: InputStream, offset: number, size: number): number {
  let end = offset;
  if (input.peek(end) === Ch.BracketL) {
    end++;
    if (input.peek(end) === Ch.Minus) end++;
    const digits = end;
    while (isDigit(input.peek(end))) end++;
    if (input.peek(end) < 0) return end;
    const inSheet = +slice(input, digits, end) < size;
    return end > digits && inSheet && input.peek(end) === Ch.BracketR ? end + 1 : offset;
  }
  while (isDigit(input.peek(end))) end++;
  const index = +slice(input, offset, end);
  return end === offset || (index >= 1 && index <= size) ? end : offset;
}

function r1c1(input: InputStream, offset: number, lex: Lexicon): { end: number; kind: "cell" | "row" | "column" } | null {
  let end = offset;
  let row = false;
  if (isLetterOf(input.peek(end), Ch.LowerR)) {
    row = true;
    end = r1c1Number(input, end + 1, lex.a1.rows);
  }
  let column = false;
  if (isLetterOf(input.peek(end), Ch.LowerC)) {
    column = true;
    end = r1c1Number(input, end + 1, lex.a1.columns);
  }
  if (!row && !column) return null;
  const after = input.peek(end);
  const endsAtDot = after === Ch.Dot && (rangeOperatorEnd(input, end, lex) > end || fieldFollows(input, end + 1));
  if ((isWordChar(after) && !endsAtDot) || after === Ch.ParenL || after === Ch.Bang || after === Ch.BracketL) return null;
  return { end, kind: row && column ? "cell" : row ? "row" : "column" };
}

function sheetRangeTail(input: InputStream, offset: number): boolean {
  if (input.peek(offset) !== Ch.Colon) return false;
  const end = wordEnd(input, offset + 1);
  return end > offset + 1 && input.peek(end) === Ch.Bang;
}

function rangeOperatorEnd(input: InputStream, offset: number, lex: Lexicon): number {
  let end = offset;
  const trims = lex.referenceOperators;
  if (trims && input.peek(end) === Ch.Dot) end++;
  if (input.peek(end) !== Ch.Colon) return offset;
  return trims && input.peek(end + 1) === Ch.Dot ? end + 2 : end + 1;
}

const MAX_BRACKET = 1024;

function operandEnd(input: InputStream, lex: Lexicon): number {
  let end = 1;
  for (
    let ch = input.peek(end);
    end < MAX_WORD && isWordChar(ch) && ch !== lex.colSep && ch !== lex.rowSep && ch !== lex.argSep;
    ch = input.peek(end)
  )
    end++;
  return end > 1 && input.peek(end - 1) === Ch.Dot && input.peek(end) === Ch.Colon ? end - 1 : end;
}

function isSpacedCall(text: string, name: string, lex: Lexicon): boolean {
  if (lex.referenceOperators && lex.builtIns) return isKnownFunction(name.replace(newFunctionPrefix, ""), lex);
  return lex.rc || !parseCell(text, lex.a1);
}

function followsCell(input: InputStream, lex: Lexicon): boolean {
  let start = -1;
  if (input.peek(start) === Ch.Dot) start--;
  if (input.peek(start) !== Ch.Colon) return false;
  if (input.peek(start - 1) === Ch.Dot) start--;
  const end = start;
  while (end - start < MAX_WORD && isWordChar(input.peek(start - 1))) start--;
  return !!parseCell(slice(input, start, end), lex.a1);
}

const separators = ["decimalSeparator", "argumentSeparator", "arrayRowSeparator", "arrayColumnSeparator"] as const;
const nameLists = ["booleans", "errors", "refErrors", "refFunctions"] as const;
const switches = [
  "openRanges",
  "referenceOperators",
  "externalReferences",
  "tableShorthand",
  "arrayExpressions",
  "semicolonArguments",
  "repeatedPercent",
  "symbolNames",
] as const;
type Switch = (typeof switches)[number];

interface Lexicon extends Pick<Dialect, Switch> {
  decimal: number;
  argSep: number;
  rowSep: number;
  colSep: number;
  booleans: ReadonlySet<string>;
  errors: ReadonlySet<string>;
  errorStarts: ReadonlySet<string>;
  refErrors: ReadonlySet<string>;
  refFunctions: ReadonlySet<string>;
  builtIns: ReadonlySet<string> | null;
  isFormula: ((text: string) => boolean) | null;
  rc: boolean;
  a1: { rows: number; columns: number };
  tableItems: ReadonlyMap<string, number>;
}

const isStringList = (value: unknown) => Array.isArray(value) && value.every((item) => typeof item === "string");

function checkConfig(dialect: Dialect, formula: unknown, referenceStyle: unknown): void {
  const fail = (option: string, expected: string, got: unknown) => {
    throw new RangeError(`${option} must be ${expected}, not ${typeof got === "function" ? "a function" : JSON.stringify(got)}`);
  };
  for (const name of separators)
    if (typeof dialect[name] !== "string" || dialect[name].length !== 1) fail(name, "one character", dialect[name]);
  if (dialect.decimalSeparator !== "." && dialect.decimalSeparator !== ",")
    fail("decimalSeparator", '"." or ","', dialect.decimalSeparator);
  for (const name of nameLists) if (!isStringList(dialect[name])) fail(name, "a list of names", dialect[name]);
  if (dialect.builtInFunctions !== null && !isStringList(dialect.builtInFunctions))
    fail("builtInFunctions", "a list of names or null", dialect.builtInFunctions);
  for (const name of switches) if (typeof dialect[name] !== "boolean") fail(name, "true or false", dialect[name]);
  for (const name of ["maxRows", "maxColumns"] as const)
    if (!Number.isInteger(dialect[name]) || dialect[name] < 1) fail(name, "a count", dialect[name]);
  if (dialect.decimalSeparator === dialect.argumentSeparator)
    fail("argumentSeparator", "another character than decimalSeparator", dialect.argumentSeparator);
  if (dialect.arrayRowSeparator === dialect.arrayColumnSeparator)
    fail("arrayColumnSeparator", "another character than arrayRowSeparator", dialect.arrayColumnSeparator);
  if (formula !== "always" && formula !== "auto" && typeof formula !== "function")
    fail("formula", '"always", "auto" or a function', formula);
  if (referenceStyle !== "A1" && referenceStyle !== "R1C1") fail("referenceStyle", '"A1" or "R1C1"', referenceStyle);
}

const parserOptions = new Set([...Object.keys(defaultDialect), "formula", "referenceStyle"]);

function lexiconFor(config: ParserConfig): Lexicon {
  for (const key of Object.keys(config)) if (!parserOptions.has(key)) throw new RangeError(`${key} is not an option`);
  const dialect = dialectOf(config);
  const { formula = "always", referenceStyle = "A1" } = config;
  checkConfig(dialect, formula, referenceStyle);
  const upper = (list: readonly string[]) => new Set(list.map((s) => s.toUpperCase()));
  const local = new Map(Object.entries(dialect.translations).map(([english, name]) => [english.toUpperCase(), name]));
  const spellings = (item: string) => [item, local.get(item) ?? item];
  return {
    decimal: dialect.decimalSeparator.charCodeAt(0),
    argSep: dialect.argumentSeparator.charCodeAt(0),
    rowSep: dialect.arrayRowSeparator.charCodeAt(0),
    colSep: dialect.arrayColumnSeparator.charCodeAt(0),
    booleans: upper(dialect.booleans),
    errors: upper(dialect.errors),
    errorStarts: new Set(
      [...dialect.errors, ...dialect.refErrors].flatMap((name) => Array.from(name, (_, i) => name.slice(0, i + 1).toUpperCase())),
    ),
    refErrors: upper(dialect.refErrors),
    refFunctions: upper(dialect.refFunctions),
    builtIns: dialect.builtInFunctions && upper(dialect.builtInFunctions),
    isFormula: formula === "always" ? null : formula === "auto" ? startsLikeFormula : formula,
    rc: referenceStyle === "R1C1",
    ...(Object.fromEntries(switches.map((name) => [name, dialect[name]])) as Pick<Dialect, Switch>),
    openRanges: dialect.openRanges && referenceStyle === "A1",
    a1: { rows: dialect.maxRows, columns: dialect.maxColumns },
    tableItems: new Map(
      Object.entries(tableItems)
        .filter(([, term]) => term !== terms.thisRowItem || dialect.tableShorthand)
        .flatMap(([item, term]) => spellings(item).map((name) => [name.toUpperCase(), term])),
    ),
  };
}

// Lezer marks every node as depending on all the text the tokenizer looked at, so a formula's tree can be reused only if
// telling it from plain text reads no further than the start that decides it.
function plainText(input: InputStream, isFormula: (text: string) => boolean): boolean {
  let end = 0;
  if (isFormula === startsLikeFormula) {
    if (input.peek(end) === Ch.BraceL) while (isSpace(input.peek(++end)));
    if (input.peek(end) >= 0) end++;
  } else {
    while (input.peek(end) >= 0) end++;
  }
  if (isFormula(slice(input, 0, end))) return false;
  while (input.peek(end) >= 0) end++;
  input.acceptToken(terms.Text, end);
  return true;
}

function r1c1Reference(input: InputStream, lex: Lexicon): boolean {
  const first = r1c1(input, 0, lex);
  if (!first) return false;
  if (first.kind === "cell") {
    input.acceptToken(terms.Cell, first.end);
    return true;
  }
  let end = first.end;
  if (input.peek(end) === Ch.Colon) {
    const second = r1c1(input, end + 1, lex);
    if (second && second.kind === first.kind) end = second.end;
  }
  input.acceptToken(first.kind === "row" ? terms.RowRange : terms.ColumnRange, end);
  return true;
}

function number(input: InputStream, lex: Lexicon): boolean {
  let end = 0;
  while (isDigit(input.peek(end))) end++;
  const intDigits = end;
  if (input.peek(end) === lex.decimal && (intDigits > 0 || isDigit(input.peek(end + 1)))) {
    end++;
    while (isDigit(input.peek(end))) end++;
  }
  if (end === 0) return false;
  if (isLetterOf(input.peek(end), Ch.LowerE)) {
    let exp = end + 1;
    const sign = input.peek(exp);
    if (sign === Ch.Plus || sign === Ch.Minus) exp++;
    if (isDigit(input.peek(exp))) {
      while (isDigit(input.peek(exp))) exp++;
      end = exp;
    } else if (input.peek(exp) < 0) {
      end = exp;
    }
  }
  input.acceptToken(terms.Number, end);
  return true;
}

type ParseAxis = typeof parseRow;

function axisRangeEnd(input: InputStream, lex: Lexicon, end: number, parseAxis: ParseAxis): number {
  const operatorEnd = rangeOperatorEnd(input, end, lex);
  const end2 = wordEnd(input, operatorEnd);
  const next = input.peek(end2);
  const second = operatorEnd > end && next !== Ch.ParenL && next !== Ch.Bang ? slice(input, operatorEnd, end2) : "";
  if (parseAxis(second, lex.a1)) return end2;
  return lex.openRanges && (parseCell(second, lex.a1) || (operatorEnd === end && followsCell(input, lex))) ? end : -1;
}

function rowRange(input: InputStream, lex: Lexicon): boolean {
  const end = operandEnd(input, lex);
  const rangeEnd = parseRow(slice(input, 0, end), lex.a1) ? axisRangeEnd(input, lex, end, parseRow) : -1;
  if (rangeEnd < 0) return false;
  input.acceptToken(terms.RowRange, rangeEnd);
  return true;
}

function fieldFollows(input: InputStream, offset: number): boolean {
  const next = input.peek(offset);
  return isWordStart(next) || next === Ch.BracketL || next < 0;
}

const isKnownFunction = (name: string, lex: Lexicon) => lex.refFunctions.has(name) || !!lex.builtIns?.has(name);

function spacedParen(input: InputStream, offset: number): boolean {
  let end = offset;
  while (isSpace(input.peek(end))) end++;
  return end > offset && input.peek(end) === Ch.ParenL;
}

const startsReference = (ch: number) => isWordStart(ch) || isDigit(ch) || ch === Ch.Dollar || ch === Ch.Hash;

function endsInput(input: InputStream, offset: number, isColumn: boolean): boolean {
  let end = offset;
  if (isColumn && input.peek(end) === Ch.Colon) end += input.peek(end + 1) === Ch.Dollar ? 2 : 1;
  return input.peek(end) < 0;
}

const halfTypedCell = /^\$(?:[A-Za-z]{1,3}\$?)?$|^[A-Za-z]{1,3}\$$/;
const isPlainWord = (text: string, lex: Lexicon) => text.indexOf("$") < 0 && !parseCell(text, lex.a1);
const isReservedName = /^_xlnm\./i;
const hasSymbol = /[^\0-\x7f\p{L}]/u;

function word(input: InputStream, stack: Stack, lex: Lexicon): void {
  if (input.peek(-1) === Ch.Dot && stack.canShift(terms.FieldName)) {
    let end = 0;
    while (isWordChar(input.peek(end)) && input.peek(end) !== Ch.Dot) end++;
    return input.acceptToken(terms.FieldName, end);
  }
  if (lex.rc && r1c1Reference(input, lex)) return;
  const end = operandEnd(input, lex);
  const text = slice(input, 0, end);
  if (!lex.symbolNames && hasSymbol.test(text)) return;
  const after = input.peek(end);
  const dot = text.indexOf(".");
  if (!lex.rc && dot > 0 && after !== Ch.Bang && parseCell(text.slice(0, dot), lex.a1) && fieldFollows(input, dot + 1))
    return input.acceptToken(terms.Cell, dot);

  if (
    after === Ch.Bang ||
    (lex.referenceOperators && isPlainWord(text, lex) && sheetRangeTail(input, end) && stack.canShift(terms.SheetName))
  ) {
    return input.acceptToken(terms.SheetName, end);
  }
  const typingSheetAfterFile = after < 0 && stack.canShift(terms.SheetName) && !stack.canShift(terms.Name);
  if (typingSheetAfterFile) return input.acceptToken(terms.SheetName, end);
  const name = text.toUpperCase();
  if (text.indexOf("$") < 0 && (after === Ch.ParenL || (spacedParen(input, end) && isSpacedCall(text, name, lex)))) {
    const fn = name.replace(newFunctionPrefix, "");
    if (lex.refFunctions.has(fn)) return input.acceptToken(terms.RefFunction, end);
    if (fn === "LAMBDA") return input.acceptToken(terms.lambdaFunction, end);
    return input.acceptToken(lex.builtIns && !lex.builtIns.has(fn) ? terms.UserFunction : terms.Function, end);
  }
  if (after === Ch.BracketL && text.indexOf("$") < 0) return input.acceptToken(terms.TableName, end);
  if (lex.booleans.has(name)) return input.acceptToken(terms.Boolean, end);
  if (!lex.rc && parseCell(text, lex.a1)) return input.acceptToken(terms.Cell, end);
  if (!lex.rc && parseColumn(text, lex.a1)) {
    const rangeEnd = axisRangeEnd(input, lex, end, parseColumn);
    if (rangeEnd >= 0) return input.acceptToken(terms.ColumnRange, rangeEnd);
  }
  if (text.indexOf("$") >= 0)
    return endsInput(input, end, !!parseColumn(text, lex.a1)) && halfTypedCell.test(text) ? input.acceptToken(terms.Cell, end) : undefined;
  if (isReservedName.test(text)) return input.acceptToken(terms.ReservedName, end);
  input.acceptToken(terms.Name, end);
}

function ddeTopic(input: InputStream): void {
  let end = 1;
  for (let ch = input.peek(end); ch >= 0; ch = input.peek(end)) {
    end++;
    if (ch === Ch.Quote && input.peek(end) !== Ch.Quote) break;
    if (ch === Ch.Quote) end++;
  }
  if (end > 2 || input.peek(1) !== Ch.Quote) input.acceptToken(terms.DdeTopic, end);
}

function quotedFileEnd(input: InputStream): number {
  let open = false;
  let path = false;
  for (let end = 0; ; end++) {
    const ch = input.peek(end);
    if (ch < 0) return open || path ? end : 0;
    if (ch === Ch.Quote && input.peek(end + 1) !== Ch.Quote) return path ? end : 0;
    if (ch === Ch.Quote) end++;
    else if (ch === Ch.BracketL) open = true;
    else if (ch === Ch.BracketR && open) return end + 1;
    else if (ch === Ch.Backslash || ch === Ch.Slash) path = true;
  }
}

function quotedSheet(input: InputStream, stack: Stack, lex: Lexicon): void {
  const fileEnd = lex.externalReferences && stack.canShift(terms.File) ? quotedFileEnd(input) : 0;
  if (fileEnd) return input.acceptToken(terms.File, fileEnd);
  let end = 0;
  for (let ch = input.peek(end); ch >= 0 && !(ch === Ch.Colon && lex.referenceOperators); ch = input.peek(end)) {
    if (ch === Ch.Quote && input.peek(end + 1) !== Ch.Quote) break;
    end += ch === Ch.Quote ? 2 : 1;
  }
  if (end > 0) input.acceptToken(terms.quotedSheetName, end);
}

function isOptionalParameter(input: InputStream, stack: Stack, lex: Lexicon, end: number): boolean {
  if (!isWordStart(input.peek(1)) || wordEnd(input, 1) !== end - 1 || !stack.canShift(terms.OptionalParameter)) return false;
  let after = end;
  while (isSpace(input.peek(after))) after++;
  const next = input.peek(after);
  return next === lex.argSep || next < 0;
}

const tableItems: Record<string, number> = {
  "#ALL": terms.allItem,
  "#DATA": terms.dataItem,
  "#HEADERS": terms.headersItem,
  "#TOTALS": terms.totalsItem,
  "#THIS ROW": terms.thisRowItem,
};

function specialItem(input: InputStream, stack: Stack, lex: Lexicon): void {
  let end = 1;
  while (end < MAX_WORD && (isWordStart(input.peek(end)) || isSpace(input.peek(end)))) end++;
  const item = slice(input, 0, end).trimEnd().toUpperCase();
  const term = lex.tableItems.get(item);
  if (term) return input.acceptToken(term, item.length);
  if (input.peek(end) === Ch.BracketR) return;
  for (const [name, typing] of lex.tableItems)
    if (name.startsWith(item) && stack.canShift(typing)) return input.acceptToken(typing, item.length);
}

// Lezer does not track how far back a tokenizer looked, so a reused tree stays right only for a short look behind.
function charBeforeSpace(input: InputStream): number {
  let before = -1;
  while (before > -25 && isSpace(input.peek(before))) before--;
  return input.peek(before);
}

function opensBracketItem(input: InputStream): boolean {
  if (isSpace(input.next)) return false;
  const before = charBeforeSpace(input);
  return before === Ch.BracketL || before === Ch.At;
}

function bracketed(input: InputStream, stack: Stack, lex: Lexicon): void {
  const ch = input.next;
  if (ch === Ch.Hash) return specialItem(input, stack, lex);
  if (ch === Ch.At)
    return lex.tableShorthand && stack.canShift(terms.thisRowShorthand) ? input.acceptToken(terms.thisRowShorthand, 1) : undefined;
  let end = 0;
  let nameEnd = 0;
  for (let next = ch; next >= 0 && next !== Ch.BracketL && next !== Ch.BracketR && next !== Ch.Hash; next = input.peek(end)) {
    end += next === Ch.Quote && input.peek(end + 1) >= 0 ? 2 : 1;
    if (!isSpace(next)) nameEnd = end;
    if (end > MAX_BRACKET) return;
  }
  if (nameEnd) input.acceptToken(stack.canShift(terms.ColumnName) ? terms.ColumnName : terms.bracketedFieldName, nameEnd);
}

// Recovery tries a bracket at every character of a long unclosed run: remember how far each parse found no `]`.
const closeScans = new WeakMap<InputStream, { from: number; to: number; found: boolean }>();

function closesInReach(input: InputStream): boolean {
  const { pos } = input;
  const reach = pos + MAX_BRACKET;
  let scan = closeScans.get(input);
  if (!scan || pos < scan.from || pos > scan.to) closeScans.set(input, (scan = { from: pos, to: pos, found: false }));
  while (!scan.found && scan.to <= reach) {
    const ch = input.peek(scan.to - pos);
    if (ch < 0) break;
    if (ch === Ch.BracketR) scan.found = true;
    else scan.to++;
  }
  return scan.found && scan.to <= reach;
}

function bracket(input: InputStream, stack: Stack, lex: Lexicon): void {
  if (!closesInReach(input) && input.peek(MAX_BRACKET + 1) >= 0) return;
  let end = 1;
  let depth = 1;
  while (depth > 0) {
    const ch = input.peek(end);
    if (ch < 0 || end > MAX_BRACKET) break;
    end++;
    if (ch === Ch.Quote && input.peek(end) >= 0) end++;
    else if (ch === Ch.BracketL) depth++;
    else if (ch === Ch.BracketR) depth--;
  }
  if (depth > 0 && input.peek(end) >= 0) return;
  if (depth === 0) {
    const sheetEnd = wordEnd(input, end);
    const after = input.peek(sheetEnd);
    const typing = sheetEnd > end && after < 0 && input.peek(end) !== Ch.Dot;
    const isFile = after === Ch.Bang || typing || (sheetEnd > end && sheetRangeTail(input, sheetEnd));
    if (isFile) return lex.externalReferences ? input.acceptToken(terms.File, end) : undefined;
  }
  const bracketWithoutTable = !isWordChar(input.peek(-1));
  if (bracketWithoutTable && !lex.tableShorthand) return;
  if (depth === 0 && isOptionalParameter(input, stack, lex, end)) input.acceptToken(terms.OptionalParameter, end);
  else input.acceptToken(terms.specifierOpen, 1);
}

function error(input: InputStream, stack: Stack, lex: Lexicon): void {
  if (lex.referenceOperators && stack.canShift(terms.spillOp))
    return input.peek(-1) === Ch.Hash ? undefined : input.acceptToken(terms.spillOp, 1);
  let end = 1;
  for (;;) {
    const ch = input.peek(end);
    if (end < MAX_WORD && (isAsciiLetter(ch) || isDigit(ch) || ch === Ch.Slash || ch === Ch.Underscore || isExtended(ch))) end++;
    else break;
  }
  const last = input.peek(end);
  if (last === Ch.Bang || last === Ch.Question) end++;
  let text = slice(input, 0, end).toUpperCase();
  const isName = (name: string) => lex.errors.has(name) || lex.refErrors.has(name);
  for (let slash = text.lastIndexOf("/"); slash > 0 && !isName(text); slash = text.lastIndexOf("/", slash - 1)) {
    if (!isName(text.slice(0, slash))) continue;
    end = slash;
    text = text.slice(0, slash);
  }
  if (lex.refErrors.has(text)) {
    const next = input.peek(end);
    const deletedSheet = last === Ch.Bang && stack.canShift(terms.SheetName) && startsReference(next);
    input.acceptToken(deletedSheet ? terms.SheetName : terms.RefError, deletedSheet ? end - 1 : end);
  } else if (lex.errors.has(text) || (input.peek(end) < 0 && lex.errorStarts.has(text))) input.acceptToken(terms.Error, end);
}

function intersection(input: InputStream, stack: Stack): void {
  if (!stack.canShift(terms.intersectionOp)) return;
  let end = 1;
  while (isSpace(input.peek(end))) end++;
  const next = input.peek(end);
  if (startsReference(next) || next === Ch.Quote || next === Ch.ParenL || next === Ch.BracketL) {
    input.acceptToken(terms.intersectionOp, end);
  }
}

function followsPercent(input: InputStream): boolean {
  return charBeforeSpace(input) === Ch.Percent;
}

function opensArrayFormula(input: InputStream): boolean {
  if (input.pos !== 0) return false;
  let end = 1;
  while (isSpace(input.peek(end))) end++;
  return input.peek(end) === Ch.Equals;
}

function scan(input: InputStream, stack: Stack, lex: Lexicon): void {
  const ch = input.next;
  if (ch < 0) return;
  const before = input.peek(-1);
  if ((before === Ch.Quote || before === Ch.Colon || before === Ch.BracketR) && stack.canShift(terms.quotedSheetName))
    return quotedSheet(input, stack, lex);
  if (opensBracketItem(input) && (stack.canShift(terms.ColumnName) || stack.canShift(terms.bracketedFieldName)))
    return bracketed(input, stack, lex);
  if (lex.isFormula && input.pos === 0 && stack.canShift(terms.Text) && plainText(input, lex.isFormula)) return;
  if (isSpace(ch)) return lex.referenceOperators ? intersection(input, stack) : undefined;
  if (ch === lex.colSep && stack.canShift(terms.arrayColSep)) return input.acceptToken(terms.arrayColSep, 1);
  if (ch === lex.rowSep && stack.canShift(terms.arrayRowSep)) return input.acceptToken(terms.arrayRowSep, 1);
  if (ch === Ch.BraceL && !lex.arrayExpressions && stack.canShift(terms.constantArrayStart) && !opensArrayFormula(input))
    return input.acceptToken(terms.constantArrayStart, 1);
  if (ch === Ch.Semicolon && lex.semicolonArguments && stack.canShift(terms.Separator)) return input.acceptToken(terms.Separator, 1);
  if (ch === lex.argSep) {
    const unites = lex.referenceOperators && !stack.canShift(terms.Separator) && stack.canShift(terms.unionSeparator);
    return input.acceptToken(unites ? terms.unionSeparator : terms.Separator, 1);
  }
  if (ch === Ch.Percent) return lex.repeatedPercent || !followsPercent(input) ? input.acceptToken(terms.percentOp, 1) : undefined;
  if (ch === Ch.At && lex.referenceOperators) return input.acceptToken(terms.implicitIntersectionOp, 1);
  if ((ch === Ch.Colon || ch === Ch.Dot) && lex.referenceOperators && stack.canShift(terms.TrimRangeOp)) {
    const end = rangeOperatorEnd(input, 0, lex);
    if (end > 1) return input.acceptToken(terms.TrimRangeOp, end);
  }
  if (ch === Ch.Dot && stack.canShift(terms.fieldDot) && fieldFollows(input, 1)) return input.acceptToken(terms.fieldDot, 1);
  if (isDigit(ch)) {
    const end = wordEnd(input, 0);
    if (input.peek(end) === Ch.Bang && stack.canShift(terms.SheetName)) return input.acceptToken(terms.SheetName, end);
    if (lex.rc || !rowRange(input, lex)) number(input, lex);
    return;
  }
  if (ch === lex.decimal && isDigit(input.peek(1))) {
    number(input, lex);
    return;
  }
  if (ch === lex.decimal && input.peek(1) < 0 && stack.canShift(terms.Number)) return input.acceptToken(terms.Number, 1);
  if (!lex.rc && ch === Ch.Dollar && isDigit(input.peek(1)) && rowRange(input, lex)) return;
  if (isWordStart(ch) || ch === Ch.Dollar) return word(input, stack, lex);
  if (ch === Ch.Quote) return stack.canShift(terms.DdeTopic) ? ddeTopic(input) : undefined;
  if (ch === Ch.BracketL) return stack.canShift(terms.specifierOpen) ? bracket(input, stack, lex) : undefined;
  if (ch === Ch.Hash) return error(input, stack, lex);
}

export function formulaTokensFor(config: ParserConfig = {}): ExternalTokenizer {
  const lexicon = lexiconFor(config);
  return new ExternalTokenizer((input, stack) => scan(input, stack, lexicon), { contextual: true });
}

export const formulaTokens = /* @__PURE__ */ formulaTokensFor();
