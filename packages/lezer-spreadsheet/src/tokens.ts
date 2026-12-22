import {ContextTracker, ExternalTokenizer, InputStream, Stack} from "@lezer/lr"
import {columnLetters, parseCell, parseColumn, parseRow, writtenAlone} from "./cell"
import {Ch, foldName, isAsciiLetter, isDigit, isErrorNameChar, isNameChar, isNameStart, isSpace} from "./characters"
import {defaultDialect, Dialect, englishName, nameSeparators, ReferenceNotation, spellings, Translator,
        translator} from "./dialect"
import {ArgList, ArrayConstant, arrayColSep, arrayFormulaStart, arrayRowSep, Boolean as BooleanTerm, bang,
        braceL, bracketedFieldName, Cell, Column, ColumnName, colon, columnStart, DdeTopic,
        Error as ErrorTerm, FieldAccess, FieldName, File, fieldDot, Function as FunctionTerm, intersectionOp,
        LambdaArgList, lambdaFunction, Name, Number as NumberTerm, OptionalParameter, ParenthesizedExpression,
        ParenthesizedReference, parenL, prefixSheetName, prefixTableName, quote, quotedFile, quotedSheetName,
        RangeReference, rangeTail, RefError, RefFunction, ReservedName, Row, rowStart, SheetName, Separator,
        SpecialItem, StructuredReference, semicolonSeparator, space as spaceTerm, specifierOpen, spillOp,
        TableName, Text, TrimRangeOp, tableSeparator, thisRowShorthand, UnionReference, UserFunction} from "./parser.terms.js"

// A token that has started, as `#` starts an error value and a digit a number, runs over all the
// characters of its kind, even where they name nothing the dialect has, so that text being typed or
// from another dialect is never read as some other construct.

interface Lexicon {
  decimal: number
  argSep: number
  rowSep: number
  colSep: number
  separators: readonly number[]
  booleans: ReadonlySet<string>
  errors: ReadonlySet<string>
  refErrors: ReadonlySet<string>
  refFunctions: ReadonlySet<string>
  builtIns: ReadonlySet<string> | null
  lambdas: ReadonlySet<string>
  translate: Translator
  rc: boolean
  // The most letters a column of the sheet has, as 3 for `XFD`.
  columnLetters: number
  dialect: Dialect
}

// Lezer replaces tokenizers by identity. Keep the grammar's two entry points stable so
// parser.configure(parserConfig(a)).configure(parserConfig(b)) uses b throughout.
export function tokensFor(dialect: Dialect, rc: boolean) {
  let translate = translator(dialect), names = (list: readonly string[]) => spellings(list, translate)
  let formula: Lexicon = {
    decimal: dialect.decimalSeparator.charCodeAt(0),
    argSep: dialect.argumentSeparator.charCodeAt(0),
    rowSep: dialect.arrayRowSeparator.charCodeAt(0),
    colSep: dialect.arrayColumnSeparator.charCodeAt(0),
    separators: nameSeparators(dialect, false),
    booleans: names(dialect.booleans),
    errors: names(dialect.errors),
    refErrors: names(dialect.refErrors),
    refFunctions: names(dialect.refFunctions),
    builtIns: dialect.builtInFunctions && names(dialect.builtInFunctions),
    lambdas: names(["LAMBDA"]),
    translate,
    rc,
    columnLetters: dialect.maxColumns == Infinity ? Infinity : columnLetters(dialect.maxColumns - 1).length,
    dialect
  }
  let array = {...formula, separators: nameSeparators(dialect, true)}
  return {
    read(input: InputStream, stack: Stack) {
      let context: Context = stack.context
      readToken(input, stack, context, context.bracket?.kind == Kind.Array ? array : formula)
    },
    quotedSheet(input: InputStream, stack: Stack) {
      if (!stack.canShift(quotedSheetName)) return
      let fileEnd = dialect.externalReferences && stack.canShift(quotedFile) ? quotedFileEnd(input) : -1
      if (fileEnd >= 0) return input.acceptToken(quotedFile, fileEnd)
      let end = quotedEnd(input, 0, dialect.sheetRanges ? Ch.Colon : -1)
      if (end > 0) input.acceptToken(quotedSheetName, end)
    }
  }
}

const enum Before {
  Other,
  Start,
  Cell,
  Column,
  Row,
  CellRange,
  ColumnRange,
  RowRange,
  Count
}

const prefixTerms = [SheetName, quotedSheetName, File, quotedFile, bang, quote, colon, RefError,
                     prefixSheetName, prefixTableName, tableSeparator]

function afterTerm(before: Before, term: number): Before {
  if (term == Cell) return Before.Cell
  if (term == Column || term == columnStart) return Before.Column
  if (term == Row || term == rowStart) return Before.Row
  if (before >= Before.CellRange && prefixTerms.includes(term)) return before
  if (term != colon && term != TrimRangeOp) return Before.Other
  return before == Before.Cell ? Before.CellRange : before == Before.Column ? Before.ColumnRange
    : before == Before.Row ? Before.RowRange : Before.Other
}

const enum Kind { Array, Paren, Specifier }

class Bracket {
  constructor(readonly kind: Kind, readonly parent: Bracket | null, readonly depth: number) {}
}

const opens =
  new Map<number, Kind>([[braceL, Kind.Array], [parenL, Kind.Paren], [specifierOpen, Kind.Specifier]])

const closes = new Map<number, Kind>([
  [ArrayConstant, Kind.Array],
  [ArgList, Kind.Paren], [LambdaArgList, Kind.Paren], [ParenthesizedExpression, Kind.Paren],
  [ParenthesizedReference, Kind.Paren], [UnionReference, Kind.Paren],
  [StructuredReference, Kind.Specifier], [FieldAccess, Kind.Specifier]
])

type Tokenizers = ReturnType<typeof tokensFor>

// Bound the left spine before Lezer forces a reduction. Counting operators
// keeps the same shape when a translation changes the length of each cell.
const maxRangeDepth = 64

class Context {
  constructor(readonly tokens: Tokenizers, readonly before: Before, readonly bracket: Bracket | null,
              readonly depth = 0, readonly reduced = false) {}
}

export function trackerFor(tokens: Tokenizers): ContextTracker<Context> {
  return new ContextTracker<Context>({
    start: new Context(tokens, Before.Start, null),
    shift(context, term) {
      if (term == spaceTerm || term == rangeTail) return context
      let before = afterTerm(context.before, term), kind = opens.get(term)
      // After reducing a range, only another range operator continues it.
      let depth = context.reduced && term != colon && term != TrimRangeOp ? 0 : context.depth
      let bracket = kind == null ? context.bracket : new Bracket(kind, context.bracket, depth)
      return before == context.before && bracket == context.bracket && !context.reduced ? context
        : new Context(tokens, before, bracket, kind == null ? depth : 0)
    },
    reduce(context, term) {
      let {bracket, before, depth} = context
      if (term == RangeReference)
        return new Context(tokens, before, bracket, Math.min(maxRangeDepth, depth + 1), true)
      return bracket && bracket.kind == closes.get(term)
        ? new Context(tokens, before, bracket.parent, bracket.depth)
        : context
    },
    reuse(context, node) {
      if (node.type.id != RangeReference) return context
      // Reuse skips the reductions that counted the left operand.
      let depth = 1, first = node.topNode.firstChild
      while (first?.type.id == RangeReference && depth < maxRangeDepth) {
        depth++
        first = first.firstChild
      }
      return new Context(tokens, context.before, context.bracket, depth, true)
    },
    hash: ({before, bracket, depth}) => (depth * 2 + (bracket?.kind == Kind.Array ? 1 : 0)) * Before.Count + before
  })
}

export const trackTokens = trackerFor(tokensFor(defaultDialect, false))

export const tokens = new ExternalTokenizer((input, stack) => {
  let context: Context = stack.context
  context.tokens.read(input, stack)
}, {contextual: true})

export const quotedSheet = new ExternalTokenizer((input, stack) => {
  let context: Context = stack.context
  context.tokens.quotedSheet(input, stack)
}, {contextual: true})

type Parse = (text: string, notation: ReferenceNotation) => unknown

function spacesEnd(input: InputStream, offset: number): number {
  let end = offset
  while (isSpace(input.peek(end))) end++
  return end
}

function wordEnd(input: InputStream, offset: number, lex: Lexicon): number {
  let end = offset
  while (isNameChar(input.peek(end), lex.separators)) end++
  return end
}

function operandEnd(input: InputStream, lex: Lexicon): number {
  let end = wordEnd(input, 0, lex)
  return end > 1 && input.peek(end - 1) == Ch.Dot && input.peek(end) == Ch.Colon ? end - 1 : end
}

function readText(input: InputStream, from: number, end: number): string {
  let text = ""
  for (let i = from; i < end; i++) text += String.fromCharCode(input.peek(i))
  return text
}

function startsAbsolute(input: InputStream, lex: Lexicon): boolean {
  let end = 0
  while (end < lex.columnLetters && isAsciiLetter(input.peek(end))) end++
  return input.peek(end) == Ch.Dollar
}

function rangeOperatorEnd(input: InputStream, offset: number, lex: Lexicon): number {
  let end = offset
  let trims = !lex.separators.includes(Ch.Dot)
  if (trims && input.peek(end) == Ch.Dot) end++
  if (input.peek(end) != Ch.Colon) return offset
  return trims && input.peek(end + 1) == Ch.Dot ? end + 2 : end + 1
}

function startsField(input: InputStream, offset: number, lex: Lexicon): boolean {
  let next = input.peek(offset + 1)
  return isNameStart(next, lex.separators) || !isNameChar(next, lex.separators)
}

function isArgumentSeparator(ch: number, lex: Lexicon): boolean {
  return ch == lex.argSep || ch == Ch.Semicolon
}

function startsReference(ch: number, lex: Lexicon): boolean {
  return isNameStart(ch, lex.separators) || isDigit(ch) || ch == Ch.Dollar
}

function startsOperand(ch: number, lex: Lexicon): boolean {
  return startsReference(ch, lex) || ch == Ch.Hash || ch == Ch.Quote || ch == Ch.ParenL || ch == Ch.BracketL
}

function secondEndFrom(input: InputStream, offset: number, lex: Lexicon): number {
  let from = spacesEnd(input, offset), end = rangeOperatorEnd(input, from, lex)
  return end > from ? spacesEnd(input, end) : -1
}

function operandMissing(ch: number, lex: Lexicon): boolean {
  return !startsOperand(ch, lex) && ch != Ch.Colon
}

function quotedEnd(input: InputStream, offset: number, stop = -1): number {
  let end = offset
  for (let ch = input.peek(end); ch >= 0 && ch != stop; ch = input.peek(end)) {
    if (ch == Ch.Quote && input.peek(end + 1) != Ch.Quote) break
    end += ch == Ch.Quote ? 2 : 1
  }
  return end
}

function errorNameEnd(input: InputStream, offset: number, lex: Lexicon): number {
  let end = offset + 1
  while (isErrorNameChar(input.peek(end), lex.separators)) end++
  return end
}

function sheetEnd(input: InputStream, offset: number, lex: Lexicon): number {
  return input.peek(offset) == Ch.Hash ? errorNameEnd(input, offset, lex) : wordEnd(input, offset, lex)
}

function prefixEnd(input: InputStream, offset: number, lex: Lexicon): number {
  let from = input.peek(offset) == Ch.BracketL ? closingBracket(input, offset) : offset
  if (from < 0) return offset
  if (input.peek(from) == Ch.Quote) {
    let end = quotedEnd(input, from + 1) + 1
    return input.peek(end) == Ch.Bang ? end + 1 : offset
  }
  let end = sheetEnd(input, from, lex)
  if (end == from || !startsSheet(input, end, false, lex)) return offset
  return (input.peek(end) == Ch.Bang ? end : wordEnd(input, end + 1, lex)) + 1
}

function isOffsetChar(ch: number, lex: Lexicon): boolean {
  return isNameChar(ch, lex.separators) || ch == Ch.Minus || ch == Ch.Plus
}

function r1c1IndexEnd(input: InputStream, offset: number, size: number, lex: Lexicon): number {
  let end = offset
  if (input.peek(end) == Ch.BracketL) {
    end++
    while (isOffsetChar(input.peek(end), lex)) end++
    return input.peek(end) == Ch.BracketR ? end + 1 : end
  }
  let index = 0
  while (isDigit(input.peek(end))) index = index * 10 + input.peek(end++) - Ch._0
  return index >= 1 && index <= size ? end : offset
}

function r1c1(input: InputStream, offset: number, sheets: boolean,
              lex: Lexicon): {end: number, term: number} | null {
  let end = offset, bracketed = false
  let row = (input.peek(end) | 32) == Ch.r
  if (row) {
    bracketed = input.peek(end + 1) == Ch.BracketL
    end = r1c1IndexEnd(input, end + 1, lex.dialect.maxRows, lex)
  }
  let column = (input.peek(end) | 32) == Ch.c
  if (column) {
    if (input.peek(end + 1) == Ch.BracketL) bracketed = true
    end = r1c1IndexEnd(input, end + 1, lex.dialect.maxColumns, lex)
  }
  if (!row && !column) return null
  let after = input.peek(end)
  let field = after == Ch.Dot && startsField(input, end, lex)
  if (isNameChar(after, lex.separators) && !field) {
    if (!bracketed) return null
    end = wordEnd(input, end, lex)
  } else if (!bracketed && (after == Ch.ParenL || sheets && startsSheet(input, end, row && column, lex))) {
    return null
  }
  return {end, term: row && column ? Cell : row ? Row : Column}
}

function r1c1Reference(input: InputStream, sheets: boolean, lex: Lexicon): boolean {
  let first = r1c1(input, 0, sheets, lex)
  if (!first) return false
  let {term, end} = first
  let from = term == Cell ? -1 : secondEndFrom(input, end, lex)
  if (from >= 0) {
    let secondFrom = prefixEnd(input, from, lex), second = r1c1(input, secondFrom, true, lex)
    let ranged = second ? second.term == term && secondFrom == from : operandMissing(input.peek(from), lex)
    if (ranged) term = term == Row ? rowStart : columnStart
  }
  input.acceptToken(term, end)
  return true
}

function readNumber(input: InputStream, lex: Lexicon): void {
  let end = 0
  while (isDigit(input.peek(end))) end++
  if (input.peek(end) == lex.decimal) {
    end++
    while (isDigit(input.peek(end))) end++
  }
  if ((input.peek(end) | 32) == Ch.e) {
    let sign = input.peek(++end)
    if (sign == Ch.Plus || sign == Ch.Minus) end++
  }
  while (isNameChar(input.peek(end), lex.separators) || input.peek(end) == lex.decimal) end++
  input.acceptToken(NumberTerm, end)
}

interface Axis {
  parse: Parse
  term: number
  start: number
  range: Before
}

const columnAxis: Axis = {parse: parseColumn, term: Column, start: columnStart, range: Before.ColumnRange}
const rowAxis: Axis = {parse: parseRow, term: Row, start: rowStart, range: Before.RowRange}

function axisTerm(input: InputStream, before: Before, lex: Lexicon, word: string, axis: Axis): number {
  if (before == axis.range || lex.dialect.openRanges && before == Before.CellRange) return axis.term
  // A function's name read as a whole column would color as a reference while its call is typed.
  let alone = writtenAlone(axis.term == Column ? "column" : "row", lex.dialect) &&
    !isFunctionName(englishName(word, lex.translate), lex) ? axis.term : -1
  let from = secondEndFrom(input, word.length, lex)
  if (from < 0) return alone
  if (operandMissing(input.peek(from), lex)) return axis.start
  let secondFrom = prefixEnd(input, from, lex)
  let secondEnd = wordEnd(input, secondFrom, lex), next = input.peek(secondEnd)
  if (next == Ch.ParenL || next == Ch.Bang) return alone
  let second = readText(input, secondFrom, secondEnd)
  if (axis.parse(second, lex.dialect)) return secondFrom > from ? axis.term : axis.start
  return lex.dialect.openRanges && parseCell(second, lex.dialect) ? axis.term : alone
}

function readDigits(input: InputStream, stack: Stack, before: Before, lex: Lexicon): void {
  let end = operandEnd(input, lex)
  if (startsSheet(input, end, false, lex) && stack.canShift(SheetName))
    return input.acceptToken(SheetName, end)
  let word = readText(input, 0, end)
  let term = !lex.rc && parseRow(word, lex.dialect) ? axisTerm(input, before, lex, word, rowAxis) : -1
  if (term < 0) readNumber(input, lex)
  else input.acceptToken(term, end)
}

function startsSheet(input: InputStream, end: number, cell: boolean, lex: Lexicon): boolean {
  if (input.peek(end) == Ch.Bang) return true
  if (cell || input.peek(end) != Ch.Colon) return false
  let lastEnd = wordEnd(input, end + 1, lex)
  return lastEnd > end + 1 && input.peek(lastEnd) == Ch.Bang
}

function isFunctionName(name: string, lex: Lexicon): boolean {
  return lex.refFunctions.has(name) || lex.lambdas.has(name) || !!lex.builtIns?.has(name)
}

function spacedCall(input: InputStream, word: string, cell: boolean, lex: Lexicon): boolean {
  let parenAt = spacesEnd(input, word.length)
  if (parenAt == word.length || input.peek(parenAt) != Ch.ParenL) return false
  if (isFunctionName(englishName(word, lex.translate), lex)) return true
  return !cell && !(lex.builtIns && lex.dialect.referenceOperators)
}

function functionToken(name: string, lex: Lexicon): number {
  if (lex.refFunctions.has(name)) return RefFunction
  if (lex.lambdas.has(name)) return lambdaFunction
  return lex.builtIns && !lex.builtIns.has(name) ? UserFunction : FunctionTerm
}

function fieldNameEnd(input: InputStream, lex: Lexicon): number {
  let end = 0
  for (let ch = input.peek(end); isNameChar(ch, lex.separators); ch = input.peek(++end))
    if (ch == Ch.Dot && startsField(input, end, lex)) break
  return end
}

function absoluteTerm(before: Before, word: string, lex: Lexicon): number {
  if (before == Before.ColumnRange) return Column
  return before == Before.RowRange || parseRow(word, lex.dialect) ? Row : Cell
}

function readName(input: InputStream, stack: Stack, before: Before, lex: Lexicon): void {
  if (stack.canShift(FieldName)) return input.acceptToken(FieldName, fieldNameEnd(input, lex))
  let sheets = stack.canShift(SheetName)
  if (lex.rc && r1c1Reference(input, sheets, lex)) return
  let end = operandEnd(input, lex), word = readText(input, 0, end)
  let a1 = !lex.rc, after = input.peek(end), dotAt = word.indexOf(".")
  let absolute = a1 && startsAbsolute(input, lex), cell = a1 && !!parseCell(word, lex.dialect)
  let sheet = sheets && !absolute && startsSheet(input, end, cell, lex)
  if (a1 && dotAt > 0 && !sheet && parseCell(word.slice(0, dotAt), lex.dialect) && startsField(input, dotAt, lex))
    return input.acceptToken(Cell, dotAt)
  if (sheet) return input.acceptToken(SheetName, end)
  if (!absolute) {
    if (after == Ch.ParenL || spacedCall(input, word, cell, lex))
      return input.acceptToken(functionToken(englishName(word, lex.translate), lex), end)
    if (after == Ch.BracketL) return input.acceptToken(TableName, end)
  }
  if (cell) return input.acceptToken(Cell, end)
  if (a1) for (let axis of [columnAxis, rowAxis]) {
    let term = axis.parse(word, lex.dialect) ? axisTerm(input, before, lex, word, axis) : -1
    if (term >= 0) return input.acceptToken(term, end)
  }
  if (absolute) return input.acceptToken(absoluteTerm(before, word, lex), end)
  let name = foldName(word)
  if (lex.booleans.has(name)) return input.acceptToken(BooleanTerm, end)
  input.acceptToken(name.startsWith("_XLNM.") ? ReservedName : Name, end)
}

export const ddeTopic = new ExternalTokenizer((input, stack) => {
  if (input.next != Ch.Quote || !stack.canShift(DdeTopic)) return
  let close = quotedEnd(input, 1)
  if (input.peek(close) < 0) input.acceptToken(DdeTopic, close)
  else if (close > 1) input.acceptToken(DdeTopic, close + 1)
}, {contextual: true})

function quotedFileEnd(input: InputStream): number {
  let close = quotedEnd(input, 0), open = false, path = false
  for (let end = 0; end < close; end++) {
    let ch = input.peek(end)
    if (ch == Ch.BracketL) open = true
    else if (ch == Ch.BracketR && open) return end + 1
    else if (ch == Ch.Backslash || ch == Ch.Slash) path = true
  }
  return path && input.peek(close) >= 0 ? close : -1
}

function isOptionalParameter(input: InputStream, stack: Stack, lex: Lexicon, end: number): boolean {
  return isNameStart(input.peek(1), lex.separators) && wordEnd(input, 1, lex) == end - 1 &&
    stack.canShift(OptionalParameter) && isArgumentSeparator(input.peek(spacesEnd(input, end)), lex)
}

function specialItem(input: InputStream): void {
  let end = 1
  while (input.peek(end) >= 0 && input.peek(end) != Ch.BracketR && input.peek(end) != Ch.BracketL) end++
  if (input.peek(end) >= 0) while (isSpace(input.peek(end - 1))) end--
  input.acceptToken(SpecialItem, end)
}

export const specifierContent = new ExternalTokenizer((input, stack) => {
  let ch = input.next
  if (ch < 0 || isSpace(ch) || !stack.canShift(ColumnName) && !stack.canShift(bracketedFieldName)) return
  if (ch == Ch.Hash) return specialItem(input)
  if (ch == Ch.At) {
    if (stack.canShift(thisRowShorthand)) input.acceptToken(thisRowShorthand, 1)
    return
  }
  let end = 0, nameEnd = 0
  for (let next = ch; next >= 0 && next != Ch.BracketL && next != Ch.BracketR; next = input.peek(end)) {
    end += next == Ch.Quote && input.peek(end + 1) >= 0 ? 2 : 1
    if (!isSpace(next)) nameEnd = end
  }
  if (input.peek(end) < 0) nameEnd = end
  if (nameEnd > 0) input.acceptToken(stack.canShift(ColumnName) ? ColumnName : bracketedFieldName, nameEnd)
}, {contextual: true})

function closingBracket(input: InputStream, offset: number): number {
  for (let end = offset + 1;; end++) {
    let ch = input.peek(end)
    if (ch == Ch.BracketR) return end + 1
    if (ch < 0 || ch == Ch.BracketL) return -1
    if (ch == Ch.Quote) end++
  }
}

// A `[` opens a workbook, as in `[1]Sheet1!A1`, a lambda's optional parameter, as `[y]` in
// `LAMBDA(x, [y], x)`, or a specifier. Telling them apart reads past the `]` only a sheet's name up
// to its `!`, or spaces up to a separator, so that an edit further on never changes what it opens.
function specifier(input: InputStream, stack: Stack, lex: Lexicon): void {
  let end = closingBracket(input, 0)
  if (end > 0 && startsSheet(input, sheetEnd(input, end, lex), false, lex) && stack.canShift(File))
    input.acceptToken(File, end)
  else if (end > 0 && isOptionalParameter(input, stack, lex, end)) input.acceptToken(OptionalParameter, end)
  else input.acceptToken(specifierOpen, 1)
}

// After a reference, `#` spills it, unless a name follows, which starts an error value, as in
// `A1#N/A`. An error value is the longest name of the dialect's that its characters start with,
// cut at a `/` that may divide it, as `#N/A` is in `#N/A/2`, or else all of them, to the `!` or
// `?` that ends one.
function readError(input: InputStream, stack: Stack, lex: Lexicon): void {
  if (stack.canShift(spillOp) && !isNameStart(input.peek(1), lex.separators))
    return input.acceptToken(spillOp, 1)
  let end = errorNameEnd(input, 0, lex)
  if (input.peek(end) == Ch.Bang || input.peek(end) == Ch.Question) end++
  let text = foldName(readText(input, 0, end))
  for (let cut = text.length; cut > 1; cut = text.lastIndexOf("/", cut - 1)) {
    let name = text.slice(0, cut)
    if (lex.errors.has(name) || lex.refErrors.has(name)) {
      text = name
      break
    }
  }
  end = text.length
  let deleted = lex.refErrors.has(text) ||
    !lex.errors.has(text) && stack.canShift(RefError) && !stack.canShift(ErrorTerm)
  input.acceptToken(deleted ? RefError : ErrorTerm, end)
}

// Each parse's last run of words and spaces that no `::` follows, kept so that recovery, which may
// try a table's name at each of its words, reads it once.
const runs = new WeakMap<InputStream, {lexicon: Lexicon, from: number, to: number}>()

function tableNameEnd(input: InputStream, offset: number, lex: Lexicon): number {
  let at = input.pos + offset, run = runs.get(input)
  if (run && run.lexicon == lex && run.from <= at && at < run.to) {
    input.peek(run.to + 1 - input.pos)
    return -1
  }
  let end = offset, nameEnd = offset
  for (let ch = input.peek(end); isNameChar(ch, lex.separators) || isSpace(ch); ch = input.peek(++end))
    if (!isSpace(ch)) nameEnd = end + 1
  if (nameEnd > offset && input.peek(end) == Ch.Colon && input.peek(end + 1) == Ch.Colon) return nameEnd
  runs.set(input, {lexicon: lex, from: at, to: input.pos + end})
  return -1
}

function readTablePrefix(input: InputStream, stack: Stack, lex: Lexicon): boolean {
  if (input.next == Ch.Colon) {
    if (input.peek(1) != Ch.Colon || !stack.canShift(tableSeparator)) return false
    input.acceptToken(tableSeparator, 2)
    return true
  }
  if (!stack.canShift(prefixTableName)) return false
  let end = tableNameEnd(input, 0, lex)
  if (end < 0) return false
  let sheet = tableNameEnd(input, spacesEnd(input, end) + 2, lex) >= 0 && stack.canShift(prefixSheetName)
  input.acceptToken(sheet ? prefixSheetName : prefixTableName, end)
  return true
}

// Lezer marks every node as depending on all the text the tokenizer looked at, so a formula's tree
// can be reused only if telling it from plain text reads no further than the start that decides
// it: `=`, `+` or `-` with more after it, `{=`, or `@` where that is an operator.
function startsLikeFormula(input: InputStream, lex: Lexicon): boolean {
  let ch = input.next
  if (ch == Ch.At) return lex.dialect.referenceOperators
  if (ch == Ch.BraceL) return input.peek(spacesEnd(input, 1)) == Ch.Equals
  return ch == Ch.Equals || (ch == Ch.Plus || ch == Ch.Minus) && input.peek(1) >= 0
}

function readToken(input: InputStream, stack: Stack, context: Context, lex: Lexicon): void {
  let ch = input.next, {before} = context
  if (ch >= 0 && before == Before.Start && stack.canShift(Text) && !startsLikeFormula(input, lex)) {
    while (input.next >= 0) input.advance()
    return input.acceptToken(Text)
  }
  if (ch == Ch.BraceL && stack.canShift(arrayFormulaStart) && input.peek(spacesEnd(input, 1)) == Ch.Equals)
    return input.acceptToken(arrayFormulaStart, 1)
  if ((isNameStart(ch, lex.separators) || ch == Ch.Colon) && readTablePrefix(input, stack, lex)) return
  if (isSpace(ch)) {
    let end = spacesEnd(input, 1)
    let intersects = startsOperand(input.peek(end), lex) && stack.canShift(intersectionOp)
    return input.acceptToken(intersects ? intersectionOp : spaceTerm, end)
  }
  if (ch == lex.colSep && stack.canShift(arrayColSep)) return input.acceptToken(arrayColSep, 1)
  if (ch == lex.rowSep && stack.canShift(arrayRowSep)) return input.acceptToken(arrayRowSep, 1)
  if (isArgumentSeparator(ch, lex))
    return input.acceptToken(ch == lex.argSep ? Separator : semicolonSeparator, 1)
  if (ch == Ch.Colon || ch == Ch.Dot) {
    if (context.depth == maxRangeDepth && stack.canShift(rangeTail) && rangeOperatorEnd(input, 0, lex) > 0)
      return input.acceptToken(rangeTail)
    let end = stack.canShift(TrimRangeOp) ? rangeOperatorEnd(input, 0, lex) : 0
    if (end > 1) return input.acceptToken(TrimRangeOp, end)
    if (ch == Ch.Dot && stack.canShift(fieldDot) && startsField(input, 0, lex))
      return input.acceptToken(fieldDot, 1)
  }
  if (isDigit(ch)) return readDigits(input, stack, before, lex)
  if (ch == lex.decimal && isDigit(input.peek(1))) return readNumber(input, lex)
  if (isNameStart(ch, lex.separators) || ch == Ch.Dollar) return readName(input, stack, before, lex)
  if (ch == Ch.BracketL && stack.canShift(specifierOpen)) return specifier(input, stack, lex)
  if (ch == Ch.Hash) readError(input, stack, lex)
}
