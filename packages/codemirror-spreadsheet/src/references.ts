import {combineConfig, EditorState, Extension, Facet, Range, StateField} from "@codemirror/state"
import {Decoration, EditorView} from "@codemirror/view"
import {SyntaxNode} from "@lezer/common"
import {AxisPosition, defaultDialect, excelDialect, foldName, FormulaConfig, googleSheetsDialect, numbersDialect,
        parseEnd, ReferenceEnd, ReferenceNotation, writtenAlone} from "lezer-spreadsheet"
import {pointingConfig} from "./config"
import {computedNotation, configuredParser, contextConfig, formulaTree, getSpreadsheetDialect, readNotation,
        TableSpec} from "./dialect"
import {prefixOf} from "./formula"
import {inDialect} from "./problems"
import {isLocalName} from "./scope"
import {callees, cellNodes, inDeadReference, isReference, lineRanges, referencePrefix} from "./syntax"

/// The cells a reference covers, counted from zero, ends included.
/// Whole columns and rows end at `Infinity`.
export interface CellRange {
  /// The first row.
  startRow: number
  /// The first column.
  startColumn: number
  /// The last row.
  endRow: number
  /// The last column.
  endColumn: number
}

/// A reference read from text: what its prefix names, without quotes
/// or brackets, and which cells it covers.
export interface ParsedReference {
  /// The workbook, such as `Book.xlsx` in `[Book.xlsx]Sheet1!A1`.
  file: string | null
  /// The sheet, or the first of a range of sheets, such as `Sheet1`
  /// in `Sheet1:Sheet3!A1`.
  sheet: string | null
  /// The last of a range of sheets, such as `Sheet3` in
  /// `Sheet1:Sheet3!A1`.
  sheetTo: string | null
  /// The table, in a table prefix, such as `Table 1` in
  /// `Table 1::B2`.
  table: string | null
  /// A single cell, a range of cells, or whole columns or rows. Kinds
  /// may be added in a minor version.
  kind: "cell" | "range" | "columns" | "rows"
  /// The cells it covers.
  range: CellRange
}

export type ReferencePrefix = Pick<ParsedReference, "file" | "sheet" | "sheetTo" | "table">

type ReferenceCells = Pick<ParsedReference, "kind" | "range">

interface ReferenceParts extends ParsedReference {
  // Where the cells start, after the prefix.
  cellsFrom: number
  ends: readonly [ReferenceEnd] | readonly [ReferenceEnd, ReferenceEnd]
  // The range operator between the ends, such as `:` or `.:.`, or null for one end.
  operator: string | null
}

const noPrefix: ReferencePrefix = {file: null, sheet: null, sheetTo: null, table: null}

function unqualified(node: SyntaxNode): SyntaxNode | null {
  return node.name == "QualifiedReference" ? node.lastChild : node
}

// Whether two sheet, table or file names, or nulls, are the same.
export function sameName(a: string | null, b: string | null): boolean {
  return a == null || b == null ? a == b : foldName(a) == foldName(b)
}

function samePrefix(a: ReferencePrefix, b: ReferencePrefix): boolean {
  return sameName(a.file, b.file) && sameName(a.sheet, b.sheet) && sameName(a.sheetTo, b.sheetTo) &&
    sameName(a.table, b.table)
}

// A reference with an error inside reads as its parts, which a rewrite of the whole would lose.
function hasError(node: SyntaxNode): boolean {
  let found = false
  node.cursor().iterate(inner => !(found ||= inner.type.isError))
  return found
}

// Reads a reference node, or returns null for a node that names no cells on one sheet.
function referenceParts(node: SyntaxNode, read: (from: number, to: number) => string,
                        notation: ReferenceNotation = {}): ReferenceParts | null {
  let range = node.name == "RangeReference" ? node : null
  let first = range ? range.firstChild : node
  if (!first) return null
  let prefix = first.name == "QualifiedReference" ? referencePrefix(first, read) : noPrefix
  if (!prefix) return null
  let start = unqualified(first), last = range?.lastChild
  if (start && !range && lineRanges.has(start.name)) {
    range = start
    last = start.lastChild
    start = start.firstChild
  } else if (last) {
    let lastPrefix = last.name == "QualifiedReference" ? referencePrefix(last, read) : prefix
    if (!lastPrefix || !samePrefix(prefix, lastPrefix)) return null
    last = unqualified(last)
  }
  if (!start) return null
  let readEnd = (node: SyntaxNode) => cellNodes.has(node.name) ? parseEnd(read(node.from, node.to), notation) : null
  let startEnd = readEnd(start), lastEnd = last && readEnd(last)
  if (!startEnd || last && !lastEnd) return null
  let ends: ReferenceParts["ends"] = lastEnd ? [startEnd, lastEnd] : [startEnd]
  let cells = cellsOfEnds(ends, notation)
  if (!cells || hasError(node)) return null
  let operator = range?.firstChild?.nextSibling
  return {...prefix, ...cells, cellsFrom: start.from, ends,
          operator: operator ? read(operator.from, operator.to) : null}
}

// Two indices, or rows or columns, the lower first.
export function ascending<T extends number | AxisPosition>(a: T, b: T): [T, T] {
  let index = (value: T) => typeof value == "number" ? value : value.index
  return index(a) <= index(b) ? [a, b] : [b, a]
}

function extent(a: AxisPosition | null, b: AxisPosition | null): [number, number] {
  return a && b ? ascending(a.index, b.index) : [(a ?? b)?.index ?? 0, Infinity]
}

function isCell(end: ReferenceEnd): boolean {
  return end.row != null && end.column != null
}

function cellsOfEnds(ends: ReferenceParts["ends"], notation: ReferenceNotation): ReferenceCells | null {
  let [start, last = start] = ends
  let isRange = ends.length == 2
  let cells = isCell(start) || isCell(last)
  if (!cells) {
    if ((start.row == null) != (last.row == null)) return null
    if (!isRange && !writtenAlone(start.row ? "row" : "column", notation)) return null
  }
  let [startRow, endRow] = extent(start.row, last.row)
  let [startColumn, endColumn] = extent(start.column, last.column)
  let kind: ReferenceCells["kind"] = cells ? (isRange ? "range" : "cell") : start.row ? "rows" : "columns"
  return {kind, range: {startRow, startColumn, endRow, endColumn}}
}

/// Reads a reference, such as `Sheet1!$A$1:B2`, as `config` writes
/// it, or returns null. The config's dialect is read once, so pass a
/// new object to change it.
export function parseReference(text: string,
                               config: FormulaConfig & ReferenceNotation = defaultDialect): ParsedReference | null {
  let formula = `=${text.trim().replace(/^=\s*/, "")}`
  let node = configuredParser(config).parse(formula).topNode.lastChild
  if (node?.from != 1 || node.to != formula.length) return null
  let parts = referenceParts(node, (from, to) => formula.slice(from, to), config)
  if (!parts) return null
  let {file, sheet, sheetTo, table, kind, range} = parts
  return {file, sheet, sheetTo, table, kind, range}
}

export type Span = "cells" | "columns" | "rows"

// Each Numbers sheet can have its own `Table 1`, so the formula's sheet comes first.
export function findTable(state: EditorState, name: string | null): TableSpec | null {
  let {tables, table} = state.facet(contextConfig)
  let wanted = name ?? table
  if (wanted == null) return null
  let matching = tables.filter(spec => sameName(spec.name, wanted))
  return matching.find(spec => sameSheetIn(state, spec.sheet ?? null, null)) ??
    (matching.length == 1 ? matching[0] : null)
}

// Numbers writes another sheet before one of its tables, the first the host lists by default.
export function sheetTable(state: EditorState, sheet: string): string | null {
  return state.facet(contextConfig).tables.find(table => sameName(table.sheet ?? null, sheet))?.name ?? null
}

export function formulaTable(state: EditorState): string | null {
  return getSpreadsheetDialect(state).config.tablePrefixes ? state.facet(contextConfig).table : null
}

// Numbers writes a table's prefix as `Table 1::`, after its sheet's as `Sheet 2::Table 1::`.
export function tablePrefix(sheet: string | null, table: string): string {
  return `${sheet ? `${sheet}::` : ""}${table}::`
}

export function sameSheetIn(state: EditorState, a: string | null, b: string | null): boolean {
  let own = state.facet(contextConfig).sheet
  return sameName(a ?? own, b ?? own)
}

export function sheetNamed(state: EditorState, name: string | null): string | null {
  return (name && state.facet(contextConfig).sheets.find(sheet => sameName(sheet, name))) ?? name
}

export function parseInDialect(state: EditorState, text: string): ParsedReference | null {
  return parseReference(text, readNotation(state))
}

// A host's size beyond the dialect's would point at references the parser reads as names.
export function gridSize(state: EditorState, sheet: string | null): {rows: number, columns: number} {
  let {maxRows, maxColumns} = state.facet(pointingConfig)
  let dialect = getSpreadsheetDialect(state)
  let onSheet = sheet ?? state.facet(contextConfig).sheet
  let count = (size: typeof maxRows, most: number) => {
    let given = size(state, onSheet)
    return given >= 1 ? Math.min(Math.floor(given), most) : most
  }
  return {rows: count(maxRows, dialect.config.maxRows), columns: count(maxColumns, dialect.config.maxColumns)}
}

// A name that reads as a reference in any app's grid is quoted: Google Sheets has more columns than
// Excel, and more rows.
const apps = [excelDialect, googleSheetsDialect, numbersDialect]
const anyGrid: ReferenceNotation = {maxRows: Math.max(...apps.map(app => app.maxRows)),
                                    maxColumns: Math.max(...apps.map(app => app.maxColumns))}
const r1c1: ReferenceNotation = {...anyGrid, referenceStyle: "R1C1"}

function looksLikeReference(name: string) {
  let a1 = parseEnd(name, anyGrid)
  return !!(a1?.row && a1.column || parseEnd(name, r1c1))
}

// Each kind of word is checked written between these, where it must read as one of `types`.
const wordContexts = {
  name: {before: "", after: "", types: ["Name"]},
  sheet: {before: "", after: "!A1", types: ["SheetName"]},
  table: {before: "", after: "[x]", types: ["TableName"]},
  tablePrefix: {before: "", after: "::A1", types: ["TableName"]},
  sheetPrefix: {before: "", after: "::T::A1", types: ["SheetName"]},
  column: {before: "T[[", after: "]]", types: ["ColumnName"]},
  function: {before: "", after: "(", types: callees}
}

// Whether the grammar reads `text`, written as a `kind` in a formula or, with `array`, between an
// array's braces, back as one word.
export function readsAs(state: EditorState, kind: keyof typeof wordContexts, text: string, array: boolean): boolean {
  let {before, after, types} = wordContexts[kind]
  let open = (array ? "={" : "=") + before
  let tree = getSpreadsheetDialect(state).language.parser.parse(open + text + after + (array ? "}" : ""))
  let node = tree.resolveInner(open.length, 1)
  return types.includes(node.name) && node.from == open.length && node.to == open.length + text.length
}

// A sheet name is bare only where it reads back, in an array too, and starts with no digit, unlike `2024`.
export function quoteSheetName(state: EditorState, name: string): string {
  let plain = !/^\d/.test(name) && readsAs(state, "sheet", name, true) && !looksLikeReference(name)
  return plain ? name : `'${name.replace(/'/g, "''")}'`
}

/// A reference in the formula.
export interface FormulaReference {
  /// What it refers to: cells, columns or rows, a spilled range such
  /// as `A1#`, a defined name, or a table. Kinds may be added in a
  /// minor version.
  kind: ParsedReference["kind"] | "spill" | "name" | "structured"
  /// Its sheet. A reference without a prefix is on the formula's
  /// sheet.
  sheet: string | null
  /// The last sheet of a range across sheets, or null.
  sheetTo: string | null
  /// The workbook its prefix names, or null.
  file: string | null
  /// Its table, as in `Table 1::B2`, or the formula's table when the
  /// reference has no prefix.
  table: string | null
  /// The cells it covers, or null when they are not known.
  range: CellRange | null
  /// Where it starts in the text.
  from: number
  /// Where it ends in the text.
  to: number
  /// The reference as written.
  text: string
  /// An opaque key, the same for references to the same cells, which
  /// share a color.
  key: string
  /// Its color, counting up for each new key.
  /// [`referenceColor`](#codemirror-spreadsheet.referenceColor) gives
  /// the color it stands for.
  colorIndex: number
}

function nodeSpanning(state: EditorState, from: number, to: number): SyntaxNode | null {
  let node: SyntaxNode | null = formulaTree(state).resolveInner(from, 1)
  while (node && !(node.from == from && node.to == to)) node = node.parent
  return node
}

export function partsOf(state: EditorState, node: SyntaxNode): ReferenceParts | null {
  return referenceParts(node, (from, to) => state.sliceDoc(from, to), readNotation(state))
}

export function cellsNode(state: EditorState, {from, to, kind}: FormulaReference): SyntaxNode | null {
  let node = nodeSpanning(state, from, to)
  return node && kind == "spill" ? node.firstChild : node
}

type FoundReference = Pick<FormulaReference, "kind" | "sheet" | "sheetTo" | "file" | "table" | "range">

function withoutRange(kind: "name" | "structured", prefix = noPrefix): FoundReference {
  return {kind, ...prefix, range: null}
}

// A table named without its sheet, as in `Table 2::B2`, is on the sheet the host gives it.
function located(state: EditorState, found: FoundReference): FoundReference {
  let onOwnSheet = found.range && !found.file && !found.sheet
  let table = found.table ?? (onOwnSheet ? formulaTable(state) : null)
  let sheet = onOwnSheet ? (found.table && findTable(state, found.table)?.sheet) || state.facet(contextConfig).sheet
    : found.sheet
  return {...found, sheet: sheetNamed(state, sheet), sheetTo: sheetNamed(state, found.sheetTo), table}
}

function nameReference(state: EditorState, name: string, prefix?: ReferencePrefix): FoundReference | null {
  let spec = state.facet(contextConfig).namesByName.get(foldName(name))
  if (!spec && !prefix) return null
  let refersTo = spec?.refersTo && parseInDialect(state, spec.refersTo)
  return refersTo ? {...refersTo, table: null, kind: "name"} : withoutRange("name", prefix)
}

function cellsOf(state: EditorState, node: SyntaxNode, spill: boolean): FoundReference | null {
  let parts = partsOf(state, node)
  if (!parts || spill && parts.kind != "cell") return null
  let {file, sheet, sheetTo, table, range, kind} = parts
  return {file, sheet, sheetTo, table, range, kind: spill ? "spill" : kind}
}

function readReference(state: EditorState, node: SyntaxNode, text: string): FoundReference | null {
  if (node.name == "SpillReference") return node.firstChild && cellsOf(state, node.firstChild, true)
  if (node.name == "Name") {
    if (isLocalName(state, node)) return null
    return nameReference(state, text)
  }
  let found = cellsOf(state, node, false)
  if (found) return found
  if (node.name == "StructuredReference") return withoutRange("structured")
  let item = node.name == "QualifiedReference" ? node.lastChild : null
  if (item?.name != "Name") return null
  let prefix = prefixOf(state, node)
  return prefix && nameReference(state, state.sliceDoc(item.from, item.to), prefix)
}

// Names may contain any separator, so include their lengths in the key.
function keyPart(name: string | null) {
  return name == null ? "-" : `${name.length}:${name}`
}

function findReferences(state: EditorState): readonly FormulaReference[] {
  let references: FormulaReference[] = []
  let colorIndexOf = new Map<string, number>()
  formulaTree(state).iterate({
    enter: node => {
      if (!isReference(node.type)) return
      let text = state.sliceDoc(node.from, node.to)
      let found = readReference(state, node.node, text)
      // Asked last, since it searches the tree around the node.
      if (!found || inDeadReference(node.node)) return
      let parsed = located(state, found)
      let {range, sheet, file, sheetTo, table} = parsed
      let cells = range ? `${range.startRow},${range.startColumn},${range.endRow},${range.endColumn}`
        : node.name == "QualifiedReference" ? text.slice(node.node.lastChild!.from - node.from) : text
      let key = foldName(keyPart(file) + keyPart(sheet) + keyPart(sheetTo) + keyPart(table) + cells)
      let colorIndex = colorIndexOf.get(key) ?? colorIndexOf.size
      colorIndexOf.set(key, colorIndex)
      references.push({...parsed, from: node.from, to: node.to, text, key, colorIndex})
      return false
    }
  })
  return references
}

// The key covers the cells, so the range need not be compared.
function sameReference(a: FormulaReference, b: FormulaReference): boolean {
  return a.from == b.from && a.text == b.text && a.key == b.key && a.kind == b.kind && a.sheet == b.sheet &&
    a.sheetTo == b.sheetTo && a.file == b.file && a.table == b.table
}

const none: readonly FormulaReference[] = []

export const referenceState = StateField.define<readonly FormulaReference[]>({
  create: findReferences,
  update(value, tr) {
    if (!tr.docChanged && !tr.reconfigured) return value
    let next = findReferences(tr.state)
    let same = value.length == next.length && value.every((reference, i) => sameReference(reference, next[i]))
    return same ? value : next
  },
  provide: () => computedNotation
})

function getActiveReference(state: EditorState): FormulaReference | null {
  let caret = state.selection.main
  if (!caret.empty) return null
  let {head} = caret
  return formulaReferences(state).find(reference => reference.from <= head && head <= reference.to) ?? null
}

function sameRange(a: CellRange, b: CellRange) {
  return a.startRow == b.startRow && a.startColumn == b.startColumn && a.endRow == b.endRow &&
    a.endColumn == b.endColumn
}

// Whether a reference written from `from` to `to` reads back as the target, with its sheets, table
// and cells, in syntax the dialect has. After a range operator it ends a longer reference, whose
// cells are not the target's, and a host may write one without cells, as `Orders[Sales]`.
export function readsBack(state: EditorState, from: number, to: number,
                          target: Pick<FormulaReference, "sheet" | "sheetTo" | "table" | "range">): boolean {
  return inDialect(state, from, to) && formulaReferences(state).some(read => read.to == to && read.from <= from &&
    sameSheetIn(state, read.sheet, target.sheet) && sameName(read.sheetTo, target.sheetTo) &&
    sameName(read.table, target.table) &&
    (read.from < from || !read.range || !target.range || sameRange(read.range, target.range)))
}

/// The references in the formula, in order, as
/// [`pointing`](#codemirror-spreadsheet.pointing) and
/// [`referenceHighlighting`](#codemirror-spreadsheet.referenceHighlighting)
/// keep them. Without either, none.
export function formulaReferences(state: EditorState): readonly FormulaReference[] {
  return state.field(referenceState, false) ?? none
}

interface ReferenceHighlightConfig {
  /// The colors references take in turn, under a light and under a
  /// dark [theme](#view.EditorView^darkTheme). Defaults to seven of
  /// each, starting with blue and red.
  colors?: {readonly light: readonly string[], readonly dark: readonly string[]}
}

const referenceColors = {
  light: ["#3b82f6", "#ef4444", "#a855f7", "#16a34a", "#db2777", "#ea580c", "#0d9488"],
  dark: ["#60a5fa", "#f87171", "#c084fc", "#4ade80", "#f472b6", "#fb923c", "#2dd4bf"]
}

const referenceHighlightConfig = Facet.define<ReferenceHighlightConfig, Required<ReferenceHighlightConfig>>({
  combine: configs => {
    let {colors} = combineConfig(configs, {colors: referenceColors})
    if (!colors.light.length || !colors.dark.length) throw new RangeError("Reference colors can't be empty")
    return {colors}
  }
})

/// The color a reference with this
/// [`colorIndex`](#codemirror-spreadsheet.FormulaReference.colorIndex)
/// takes, for a grid to outline its cells in.
export function referenceColor(state: EditorState, colorIndex: number): string {
  let {light, dark} = state.facet(referenceHighlightConfig).colors
  let colors = state.facet(EditorView.darkTheme) ? dark : light
  let index = Math.floor(colorIndex) % colors.length || 0
  return colors[index < 0 ? index + colors.length : index]
}

function referenceMarks(state: EditorState, active: boolean): Range<Decoration>[] {
  let marks = new Map<number, Decoration>()
  let references = formulaReferences(state)
  if (active) {
    let reference = getActiveReference(state)
    references = reference ? [reference] : []
  }
  return references.map(reference => {
    let {colorIndex} = reference
    let mark = marks.get(colorIndex)
    if (!mark) marks.set(colorIndex, mark = Decoration.mark({
      class: active ? "cm-formulaReference-active" : "cm-formulaReference",
      attributes: {style: `--cm-formulaReference: ${referenceColor(state, colorIndex)}`}
    }))
    return mark.range(reference.from, reference.to)
  })
}

const colorSources = [referenceState, referenceHighlightConfig, EditorView.darkTheme] as const

const referenceHighlighter = [
  referenceState,
  EditorView.decorations.compute(colorSources, state => Decoration.set(referenceMarks(state, false))),
  EditorView.decorations.compute([...colorSources, "selection"],
                                 state => Decoration.set(referenceMarks(state, true))),
  EditorView.baseTheme({
    ".cm-formulaReference, .cm-formulaReference span": {
      color: "var(--cm-formulaReference)"
    },
    ".cm-formulaReference-active": {
      backgroundColor: "color-mix(in srgb, var(--cm-formulaReference) 16%, transparent)",
      borderRadius: "2px"
    }
  })
]

/// Colors each reference, and marks the one the caret touches. Each
/// reference's color is the `--cm-formulaReference` property of its
/// `cm-formulaReference` element, and the one at the caret is also in
/// a `cm-formulaReference-active` element. Only one `colors` object
/// may be given.
export function referenceHighlighting(config: ReferenceHighlightConfig = {}): Extension {
  return [referenceHighlightConfig.of(config), referenceHighlighter]
}
