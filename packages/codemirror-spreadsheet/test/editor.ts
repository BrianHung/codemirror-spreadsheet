import {Completion, CompletionContext, CompletionResult, CompletionSource,
        insertCompletionText} from "@codemirror/autocomplete"
import {Language, language} from "@codemirror/language"
import {ChangeSet, EditorState, Extension} from "@codemirror/state"
import {KeyBinding} from "@codemirror/view"
import {Excel, excelKeymap, formulaContext, FormulaContext, FunctionSpec, GoogleSheets, googleSheetsKeymap,
        Numbers, numbersKeymap, pointing, SpreadsheetDialect, SpreadsheetDialectSpec,
        spreadsheet} from "codemirror-spreadsheet"
import {Dialect, foldName} from "lezer-spreadsheet"
import {readFileSync} from "node:fs"
import {appSetup, PointingConfig, TestView, testView} from "./view.js"

export const functions: readonly FunctionSpec[] =
  JSON.parse(readFileSync(new URL("functions.json", import.meta.url), "utf8"))

// The formula's context and the dialect's parts in one object, as the tests write them.
export interface TestConfig extends FormulaContext, Omit<SpreadsheetDialectSpec, keyof Dialect> {
  dialect?: SpreadsheetDialectSpec | SpreadsheetDialect
}

// A host defines its dialect once and keeps it. Tests build theirs from parts, so the same parts
// give the same dialect, which lets an extension be given twice. The function list is keyed by
// identity rather than written out.
const noFunctions: readonly FunctionSpec[] = []
const defined = new WeakMap<readonly FunctionSpec[], Map<string, SpreadsheetDialect>>()
const byLanguage = new Map<Language, SpreadsheetDialect>()

export function dialectFor(config: TestConfig): SpreadsheetDialect {
  let {dialect, functions: given, referenceStyle} = config
  let own: SpreadsheetDialectSpec = dialect instanceof SpreadsheetDialect ? dialect.spec : {...dialect}
  let functions = given ?? own.functions ?? noFunctions
  let spec: SpreadsheetDialectSpec = {...own, functions: undefined}
  if (referenceStyle != null) spec.referenceStyle = referenceStyle
  let forFunctions = defined.get(functions) ?? new Map<string, SpreadsheetDialect>()
  defined.set(functions, forFunctions)
  let key = JSON.stringify(spec)
  let found = forFunctions.get(key)
  if (!found) {
    forFunctions.set(key, (found = SpreadsheetDialect.define({...spec, functions})))
    byLanguage.set(found.language, found)
  }
  return found
}

// The formula's context and the dialect's language, with what the given setup adds.
export function sheetSetup(config: TestConfig = {}, setup?: TestApp["extensions"],
                           options: PointingConfig = {}): Extension {
  let {origin, sheet, table, sheets, activeCells, names, tables} = config
  return [spreadsheet({dialect: dialectFor(config)}), setup ? setup(options) : [],
          formulaContext({origin, sheet, table, sheets, activeCells, names, tables})]
}

export function dialectOf(state: EditorState): Dialect {
  return byLanguage.get(state.facet(language)!)!.config
}

// An app's dialect, written as the tests write it, with the app's setup and the keys it binds.
export interface TestApp {
  readonly spreadsheet: TestConfig
  readonly extensions: (config: PointingConfig) => Extension
  readonly keymap: readonly KeyBinding[]
}

export const excel: TestApp = {spreadsheet: {dialect: Excel}, extensions: appSetup, keymap: excelKeymap}
export const googleSheets: TestApp =
  {spreadsheet: {dialect: GoogleSheets}, extensions: appSetup, keymap: googleSheetsKeymap}
export const numbers: TestApp = {spreadsheet: {dialect: Numbers}, extensions: appSetup, keymap: numbersKeymap}

export function withOptions(app: TestApp, config: TestConfig): TestApp {
  return {...app, spreadsheet: {...app.spreadsheet, ...config}}
}

// An entry typing has started, with the caret at `|` or at the end.
export function entry(doc: string, host: PointingConfig = {}, config: TestConfig | TestApp = {},
                      extensions: Extension = []): TestView {
  let {spreadsheet: given, extensions: setup} =
    "extensions" in config ? config : {spreadsheet: config, extensions: pointing}
  return testView(doc, [sheetSetup({functions, ...given}, setup, {mode: "enter", ...host}), extensions])
}

export function completionResults(state: EditorState, pos: number,
                                  explicit = false): (CompletionResult | null)[] {
  return state.languageDataAt<CompletionSource>("autocomplete", pos)
    .map(source => source(new CompletionContext(state, pos, explicit)) as CompletionResult | null)
}

// What the list shows: the options that start with the text their result covers, gathered.
export function completeAt(state: EditorState, pos: number, explicit = false): CompletionResult | null {
  let results = completionResults(state, pos, explicit).filter(result => result != null)
  if (!results.length) return null
  return {from: Math.min(...results.map(result => result.from)),
          to: Math.max(...results.map(result => result.to ?? pos)),
          options: results.flatMap(result => result.options.filter(option =>
            foldName(option.label).startsWith(foldName(state.sliceDoc(result.from, result.to ?? pos)))))}
}

export function applyCompletion(state: EditorState, result: CompletionResult, option: Completion): ChangeSet {
  let to = result.to ?? state.selection.main.head
  if (typeof option.apply != "function")
    return state.update(insertCompletionText(state, option.apply ?? option.label, result.from, to)).changes
  let view = new TestView(state)
  option.apply(view.view, option, result.from, to)
  return view.transactions.reduce((changes, tr) => changes.compose(tr.changes), state.changes())
}
