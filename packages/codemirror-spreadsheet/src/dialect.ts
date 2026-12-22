import {ensureSyntaxTree, LRLanguage} from "@codemirror/language"
import {combineConfig, EditorState, Extension, Facet} from "@codemirror/state"
import {Tree} from "@lezer/common"
import {LRParser, ParserConfig} from "@lezer/lr"
import {CellPosition, Dialect, excelDialect, foldName, FormulaConfig, googleSheetsDialect, numbersDialect, parser,
        parserConfig, resolveDialect} from "lezer-spreadsheet"

/// A parameter of a function, as parameter hints show it.
export interface ParameterSpec {
  /// The name parameter hints show.
  name: string
  /// A type label, shown as `name: type`. Defaults to none.
  type?: string
  /// Shown in parameter hints while the caret is in this argument.
  description?: string
  /// Whether the argument may be left out. Parameter hints write it
  /// as `[name]`.
  optional?: boolean
  /// Whether the argument repeats. Consecutive repeating parameters
  /// repeat as a group, written `...name`.
  repeating?: boolean
  /// Values to complete for the argument, in order, as Excel writes
  /// them. Each may have a description.
  values?: readonly (string | {value: string, description?: string})[]
}

/// A function to complete and show parameter hints for.
export interface FunctionSpec {
  /// The function's name, in English. A dialect's `translations` give
  /// it in another language.
  name: string
  /// Shown in the completion list and in parameter hints.
  description?: string
  /// Where its "Learn more" link goes.
  helpUrl?: string
  /// Its rank in the completion list, as in
  /// [`Completion.boost`](#autocomplete.Completion.boost).
  boost?: number
  /// Whether your app defines the function, so that its calls parse
  /// as user functions.
  userDefined?: boolean
  /// Its parameters, or undefined when they are unknown.
  parameters?: readonly ParameterSpec[]
}

// The ASCII characters beyond `\w` that names hold where no dialect separates with them, so not
// `\`, which separates a comma-decimal array's items.
const wordChars = "$.?"

/// The formula language, parsing as
/// [`Excel`](#codemirror-spreadsheet.Excel) does. Language data given
/// to it applies to every dialect.
export const spreadsheetLanguage: LRLanguage = LRLanguage.define({
  name: "spreadsheet",
  parser: parser.configure(parserConfig(excelDialect)),
  languageData: {wordChars}
})

// What differs between the apps' shared logic, beyond the keys. What a key does is the keymap's to
// decide, through the command it binds.
interface Behavior {
  // Whether an arrow where no reference can go commits until the entry has pointed, or only text.
  arrowCommits: "untilPointed" | "textOnly"
  // An edit, or a caret move the user did not make, that leaves the caret where a reference can go
  // returns to enter mode.
  pointAfterEdit: boolean
  // An entry started in edit mode stays in it as it is typed, where the arrow keys point once it is.
  keepEditMode: boolean
  // Moving the pointer keeps its `$` signs.
  keepAbsolute: boolean
  // A reference on the formula's own sheet has no prefix, and the first arrow on another sheet moves.
  seamlessSheets: boolean
  // A click replaces a selected reference rather than committing.
  clickReplacesSelection: boolean
  // The pointing keys point in edit mode too.
  pointsInEditMode: boolean
  // A new reference follows the last one after `+`, or after a separator in an argument list.
  appends: boolean
  // Enter closes every bracket and string left open, not only a lone parenthesis.
  closesAll: boolean
  // Enter leaves open an entry that ends in an operator or `=`, or in a prefix with no reference.
  refusesIncomplete: "operator" | "prefix" | null
  // Accepting a function writes its parameters as placeholders, which a point replaces.
  writesParameters: boolean
  // Where pointing after a typed sheet prefix starts, or null where the prefix takes no reference.
  typedSheetStart: "origin" | "activeCell" | null
  // A reference can go after `%`, as after an infix operator.
  percentOpensOperand: boolean
  // An entry of only `=` stores nothing.
  emptyFormulaClears: boolean
  // An entry starts pointing at the reference before the caret, as at a finished one.
  pointsAtStart: boolean
  // The completion list offers only what starts with the typed text, the shorter first.
  completesPrefix: boolean
}

const excel: Behavior = {
  arrowCommits: "untilPointed",
  pointAfterEdit: false,
  keepEditMode: false,
  keepAbsolute: false,
  seamlessSheets: false,
  clickReplacesSelection: true,
  pointsInEditMode: false,
  appends: false,
  closesAll: false,
  refusesIncomplete: null,
  writesParameters: false,
  typedSheetStart: "origin",
  percentOpensOperand: false,
  emptyFormulaClears: false,
  pointsAtStart: false,
  completesPrefix: false
}

export type Editing = NonNullable<SpreadsheetDialectSpec["editing"]>

const behaviors: Readonly<Record<Editing, Behavior>> = {
  excel,
  googleSheets: {...excel, arrowCommits: "textOnly", pointAfterEdit: true, keepEditMode: true, keepAbsolute: true,
                 seamlessSheets: true, clickReplacesSelection: false, closesAll: true, refusesIncomplete: "operator",
                 typedSheetStart: null, percentOpensOperand: true, completesPrefix: true},
  numbers: {...excel, pointsInEditMode: true, appends: true, closesAll: true, writesParameters: true,
            typedSheetStart: "activeCell", refusesIncomplete: "prefix", emptyFormulaClears: true, pointsAtStart: true}
}

/// The spec for a
/// [`SpreadsheetDialect`](#codemirror-spreadsheet.SpreadsheetDialect),
/// whose fields default to Excel's, as
/// [`resolveDialect`](#lezer-spreadsheet.resolveDialect) reads them.
/// Spread a predefined dialect's spec, as in
/// `{...GoogleSheets.spec, functions}`, to keep that app's syntax and
/// editing.
export interface SpreadsheetDialectSpec extends Omit<FormulaConfig, "top"> {
  /// Functions to complete and show parameter hints for, by their
  /// English names. Where `builtInFunctions` is null or left out,
  /// those not `userDefined`, if any, are the built-in ones. The linter
  /// takes each as known. Defaults to none.
  functions?: readonly FunctionSpec[]
  /// The app whose editing the dialect follows: what Enter, the arrow
  /// keys and clicks do to an entry, and how completion writes a
  /// call. Defaults to `"excel"`.
  editing?: "excel" | "googleSheets" | "numbers"
}

/// A spreadsheet's formula dialect, with its functions, keys and
/// language. Define each one once and keep it.
export class SpreadsheetDialect {
  private constructor(
    /// The spec read over Excel's dialect, as the config that
    /// [`translateFormula`](#codemirror-spreadsheet.translateFormula) and
    /// [`parseReference`](#codemirror-spreadsheet.parseReference) take.
    readonly config: Readonly<Dialect> & {readonly referenceStyle: "A1" | "R1C1"},
    /// The language for this dialect.
    readonly language: LRLanguage,
    /// The spec used to define this dialect.
    readonly spec: SpreadsheetDialectSpec,
    /// @internal
    readonly functions: readonly FunctionSpec[],
    /// @internal
    readonly functionsByName: ReadonlyMap<string, FunctionSpec>,
    /// @internal
    readonly behavior: Behavior
  ) {}

  /// The language for this dialect as an extension, which tells the
  /// editor's commands the dialect. Use
  /// [`spreadsheet`](#codemirror-spreadsheet.spreadsheet) for
  /// completion and signature help.
  get extension(): Extension { return [this.language.extension, spreadsheetDialect.of(this)] }

  /// Reconfigure the parser used by this dialect with [parser
  /// options](#lr.ParserConfig), such as `props`. Dialect fields come
  /// from the spec. Returns a new dialect object.
  configureLanguage(options: ParserConfig, name?: string): SpreadsheetDialect {
    return new SpreadsheetDialect(this.config, this.language.configure(options, name), this.spec,
                                  this.functions, this.functionsByName, this.behavior)
  }

  /// Defines a dialect. `define({})` is `Excel`.
  static define(spec: SpreadsheetDialectSpec = {}): SpreadsheetDialect {
    let {functions = [], referenceStyle = "A1", editing = "excel"} = spec
    if (!Object.prototype.hasOwnProperty.call(behaviors, editing)) throw new RangeError(`Unknown editing '${editing}'`)
    let config = {...resolveDialect(spec, excelDialect), referenceStyle}
    let language = spreadsheetLanguage.configure(parserConfig(config))
    let byName = new Map(functions.map(fn => [foldName(fn.name), fn]))
    return new SpreadsheetDialect(config, language, spec, functions, byName, behaviors[editing])
  }
}

/// The dialect of Excel formulas, keys and editing, with no functions
/// to complete. [`spreadsheet`](#codemirror-spreadsheet.spreadsheet)
/// uses it unless given another. Define a dialect with `functions` to
/// complete them.
export const Excel: SpreadsheetDialect = SpreadsheetDialect.define({})

/// The dialect of Google Sheets formulas, keys and editing, with no
/// functions to complete.
export const GoogleSheets: SpreadsheetDialect = SpreadsheetDialect.define({...googleSheetsDialect, editing: "googleSheets"})

/// The dialect of Numbers formulas, keys and editing, with no
/// functions to complete.
export const Numbers: SpreadsheetDialect = SpreadsheetDialect.define({...numbersDialect, editing: "numbers"})

export const spreadsheetDialect = Facet.define<SpreadsheetDialect, SpreadsheetDialect>({
  combine: values => values.length ? values[0] : Excel
})

export function getSpreadsheetDialect(state: EditorState): SpreadsheetDialect {
  return state.facet(spreadsheetDialect)
}

export function behavior(state: EditorState): Behavior {
  return getSpreadsheetDialect(state).behavior
}

/// A named range or constant your app defines.
export interface NameSpec {
  /// The name, as formulas write it.
  name: string
  /// What the name stands for, as the dialect writes it, such as
  /// `Sheet1!$A$1:$A$9`. A reference colors the name as one.
  refersTo?: string
  /// Shown beside the name in the completion list.
  detail?: string
  /// Shown beside the completion list when the name is selected.
  description?: string
}

/// A table whose name and columns complete in structured references.
export interface TableSpec {
  /// The table's name.
  name: string
  /// Its column names, in order.
  columns: readonly string[]
  /// Shown beside the completion list when the table is selected.
  description?: string
  /// The sheet it is on, where references have table prefixes, as in
  /// Numbers.
  sheet?: string
}

/// Where the formula is and what in the workbook it can name, as
/// [`formulaContext`](#codemirror-spreadsheet.formulaContext) takes
/// it.
export interface FormulaContext {
  /// The cell the formula is in, which pointing and R1C1 references
  /// start from. Defaults to A1.
  origin?: CellPosition
  /// The sheet the formula is in. A reference without a prefix is on
  /// it. Defaults to null.
  sheet?: string | null
  /// The table the formula's cell is in, so that `[@Sales]` completes
  /// its columns. Defaults to null.
  table?: string | null
  /// Sheets to complete and point at, in tab order. Defaults to none.
  sheets?: readonly string[]
  /// Each sheet's active cell, by name, where pointing on it starts.
  /// Defaults to A1.
  activeCells?: Readonly<Record<string, CellPosition>>
  /// Names to complete and color. Defaults to none.
  names?: readonly (string | NameSpec)[]
  /// Tables to complete in structured references. Defaults to none.
  tables?: readonly TableSpec[]
}

interface ResolvedContext extends Required<Omit<FormulaContext, "names">> {
  names: readonly NameSpec[]
  namesByName: ReadonlyMap<string, NameSpec>
}

function resolve(context: Required<FormulaContext>): ResolvedContext {
  let names = context.names.map(name => typeof name == "string" ? {name} : name)
  return {...context, names, namesByName: new Map(names.map(spec => [foldName(spec.name), spec]))}
}

function concat<T>(a: readonly T[], b: readonly T[]): readonly T[] {
  return a.concat(b)
}

// Two configs may give the same cell as separate objects.
function sameOrigin(a: CellPosition, b: CellPosition): CellPosition {
  if (a.row != b.row || a.column != b.column)
    throw new Error(`Config merge conflict for field origin: ${a.row},${a.column} and ${b.row},${b.column}`)
  return a
}

export const contextConfig = Facet.define<FormulaContext, ResolvedContext>({
  combine: contexts => resolve(combineConfig<Required<FormulaContext>>(contexts, {
    origin: {row: 0, column: 0},
    sheet: null,
    table: null,
    sheets: [],
    activeCells: {},
    names: [],
    tables: []
  }, {
    origin: sameOrigin,
    sheets: concat,
    activeCells: (a, b) => ({...a, ...b}),
    names: concat,
    tables: concat
  }))
})

type Notation = SpreadsheetDialect["config"] & {readonly origin: CellPosition}

// Computed once per context and dialect, so that `parseReference` reuses its parser. Every
// extension that reads references installs it.
const notation = Facet.define<Notation, Notation>({combine: values => values[0]})

export const computedNotation = notation.compute([spreadsheetDialect, contextConfig], state =>
  ({...getSpreadsheetDialect(state).config, origin: state.facet(contextConfig).origin}))

export function readNotation(state: EditorState): Notation {
  return state.facet(notation)
}

// A new state is parsed only to 3000 characters, and the fields that read the tree would miss the
// rest. A formula is at most 8192 characters.
export function formulaTree(state: EditorState): Tree {
  return ensureSyntaxTree(state, state.doc.length, Infinity) || Tree.empty
}

const configured = new WeakMap<FormulaConfig, LRParser>()

// Configs are treated as immutable, so one parser is kept for each.
export function configuredParser(config: FormulaConfig): LRParser {
  let found = configured.get(config)
  if (!found) configured.set(config, found = parser.configure(parserConfig(config)))
  return found
}
