import {history, redo, undo} from "@codemirror/commands"
import {language} from "@codemirror/language"
import {Compartment, EditorSelection, EditorState, Extension, StateCommand} from "@codemirror/state"
import {EditorView, KeyBinding} from "@codemirror/view"
import ist from "ist"
import {signatureHelp} from "codemirror-parameter-hints"
import {CellRange, clickCell, currentPointer, excelKeymap, formulaContext, FormulaContext, formulaMode,
        formulaReferences, GoogleSheets, mirrorFormula, moveReference, pointerSheet, pointing, sharedHistory,
        spreadsheet, spreadsheetLinter, __test} from "codemirror-spreadsheet"
import {CellPosition, commaDecimalSeparators, excelDialect} from "lezer-spreadsheet"
import {dialectFor, excel, functions, googleSheets, numbers, TestApp, TestConfig, withOptions} from "./editor.js"
import {refusedOnCommit} from "./rules.js"
import {PointingConfig, press, TestView} from "./view.js"

const {contextConfig, pointingState} = __test

// Rules that hold after every step of any sequence of user and host actions. FUZZ_RUNS sets how many
// sequences run, and `pnpm fuzz` runs many more. FUZZ_SEED runs one.
const runs = Number(process.env.FUZZ_RUNS ?? (process.env.npm_lifecycle_event == "fuzz" ? 50_000 : 2000))

type Action = {do: "key", key: string, shift?: true, bar?: true} | {do: "type", text: string} | {do: "backspace"}
  | {do: "caret", anchor: number, head: number} | {do: "host", text: string, at: number}
  | {do: "click", cell: CellPosition, extend?: true, add?: true, sheet?: string, kind?: "columns" | "rows"}
  | {do: "move", index: number, range: CellRange} | {do: "undo"} | {do: "redo"} | {do: "settle", stored: boolean}
  | {do: "part", part: Part, index: number}

const workbook: TestConfig = {functions, sheets: ["Sheet1", "Q1 Sales"], sheet: "Sheet1", origin: {row: 5, column: 5}}
const configs: Record<string, Partial<TestApp> & {pointing?: PointingConfig}> = {
  excel, googleSheets, numbers: withOptions(numbers, {table: "Table 1"}),
  "default, ready mode, 30x12 grid": {pointing: {mode: "ready", maxRows: 30, maxColumns: 12}},
  "excel, comma decimal": withOptions(excel, {dialect: {...excelDialect, ...commaDecimalSeparators}}),
  "excel, unbounded grid with data": {pointing: {filled: (_, {row}) => row < 3},
    ...withOptions(excel, {dialect: {...excelDialect, maxRows: Infinity, maxColumns: Infinity}})}
}
// What a host reconfigures on its own: the context, as when a sheet is renamed, and the dialect.
const choices = {
  context: [{}, {sheets: ["SHEET1", "q1 sales"], sheet: "sheet1"},
            {sheets: [], sheet: null, origin: {row: 0, column: 0}},
            {table: "Totals", names: ["Rate", {name: "Sales", refersTo: "Sheet1!A1:A9"}]}] as FormulaContext[],
  dialect: [{}, {dialect: GoogleSheets}, {referenceStyle: "R1C1"}] as TestConfig[]
}
type Part = keyof typeof choices
// The host stores the entry, answers later when a "settle" action resolves it, keeps it open, or throws.
const answers = [true, "later", false, "throws"] as const

const docs = ["", "=", "=SUM(", "=A1+", "=sum(a1,sheet1!b2", "=Sheet1!A1:B2+'Q1 Sales'!$C$3",
              "=SUM(R1C1:R[1]C[-1];", "=1,5+", "=SUM(Totals::B2:C3)", "=SUM(#REF!A1:", "={1,"]
const chunks = ["=", "SUM(", "(", "A1", ":", ",", "+", ")", "1", '"x"', " ", "$", "{", "Sheet1!", "'Q1 Sales'!",
                "#REF!", "#", "b2", ";", "R[1]C", "Totals::"]
const keys = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Mod-ArrowRight", "Mod-ArrowDown", "Home", "F2", "F4",
              "Ctrl-Space", "Shift-Space", "Ctrl-PageDown", "Alt-ArrowDown", "Enter", "Tab", "Escape", "Ctrl-Enter",
              "Backspace"]

function random(seed: number) {
  let next = () => {
    seed = seed + 0x6d2b79f5 | 0
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed)
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t
    return ((t ^ t >>> 14) >>> 0) / 4294967296
  }
  let int = (n: number) => Math.floor(next() * n)
  let pick = <T>(items: readonly T[]): T => items[int(items.length)]
  let maybe = <const T>(p: number, value: T): Partial<T> => next() < p ? value : {}
  return {next, int, pick, maybe, chance: (p: number) => next() < p}
}

function randomAction(r: ReturnType<typeof random>): Action {
  let roll = r.next()
  if (roll < 0.4) return {do: "key", key: r.pick(keys), ...r.maybe(0.3, {shift: true}), ...r.maybe(0.3, {bar: true})}
  if (roll < 0.55) return {do: "type", text: r.pick(chunks)}
  if (roll < 0.6) return {do: "settle", stored: r.chance(0.7)}
  if (roll < 0.64) return {do: "backspace"}
  if (roll < 0.7) return {do: "caret", anchor: r.next(), head: r.next()}
  if (roll < 0.82)
    return {do: "click", cell: {row: r.int(12), column: r.int(12)}, ...r.maybe(0.3, {extend: true}),
            ...r.maybe(0.15, {add: true}), ...r.maybe(0.2, {sheet: "Q1 Sales"}),
            ...r.maybe(0.15, {kind: r.pick(["columns", "rows"] as const)})}
  if (roll < 0.86) return {do: "host", text: r.pick(chunks), at: r.next()}
  if (roll < 0.9) {
    let startRow = r.int(8), startColumn = r.int(8)
    let endRow = r.chance(0.2) ? Infinity : startRow + r.int(3), endColumn = startColumn + r.int(3)
    return {do: "move", index: r.int(3), range: {startRow, startColumn, endRow, endColumn}}
  }
  if (roll < 0.95) return {do: "undo"}
  if (roll < 0.97) return {do: "redo"}
  let part = r.pick(Object.keys(choices) as Part[])
  return {do: "part", part, index: r.int(choices[part].length)}
}

function show(state: EditorState): string {
  let text = state.doc.toString(), {from, to} = state.selection.main
  return `${JSON.stringify(`${text.slice(0, from)}[${text.slice(from, to)}]${text.slice(to)}`)} ${formulaMode(state)}`
}

// The mode and the pointer agree, and the pointer is written in the dialect and reads back as what
// it points at.
function stateRule(state: EditorState): string | null {
  let mode = formulaMode(state), pointer = currentPointer(state)
  if ((mode == "point") != !!pointer) return "the mode is point exactly when there is a pointer"
  if (mode == "ready" && pointerSheet(state) != state.facet(contextConfig).sheet)
    return "in ready mode, the pointer is on the formula's sheet"
  if (!pointer) return null
  if (!state.selection.main.empty || state.selection.main.head != pointer.to) return "the caret is at the pointer's end"
  if (refusedOnCommit(state, pointer.from)) return null
  let lints = spreadsheetLinter()({state} as EditorView) as readonly {from: number, to: number}[]
  if (lints.some(d => d.from >= pointer.from && d.to <= pointer.to)) return "the pointer is written in the dialect"
  // After a range operator the parser may read the pointer as the end of a longer reference.
  let read = formulaReferences(state).find(({to}) => to == pointer.to)
  if (!read) return "the pointer reads back as a reference"
  let described = (r: typeof pointer | typeof read) =>
    JSON.stringify([r.kind, r.range, r.sheet?.toUpperCase(), r.sheetTo?.toUpperCase(), r.table?.toUpperCase(), r.text])
  return read.from < pointer.from || described(read) == described(pointer) ? null
    : "the pointer reads back as it is described"
}

function after(state: EditorState, command: StateCommand): EditorState | null {
  let next: EditorState | null = null
  return command({state, dispatch: tr => (next = tr.state)}) ? next : null
}

// Checked on a copy, so the sequence goes on unchanged. While the host answers, undo is refused.
function historyRule(state: EditorState, startDoc: string): string | null {
  for (let i = 0, next = after(state, undo); i < 100 && next; i++, next = after(state, undo)) {
    state = next
    let broken = stateRule(state)
    if (broken) return `${broken}, while undoing everything`
  }
  return state.readOnly || state.doc.toString() == startDoc ? null : "undoing everything gives back the starting text"
}

// A query the host answers later, and the text it was asked about.
interface Query {
  call: "commit" | "cancel"
  text: string
  answer: (stored: boolean) => void
}

function stepRule(action: Action, before: EditorState, after: EditorState, calls: readonly string[],
                  settled: Query | undefined): string | null {
  let changed = !before.doc.eq(after.doc)
  if (before.readOnly && changed && action.do != "host" && action.do != "settle")
    return "while the host answers, only the host changes the text"
  let ended = formulaMode(before) != "ready" && formulaMode(after) == "ready"
  if (settled?.call == "commit" && ended && after.doc.toString() != settled.text)
    return "an entry ends on the text the host was asked to store"
  if (action.do == "key" && changed && (formulaMode(before) == "ready" || /^(Enter|Tab|Escape)$/.test(action.key)))
    return "keys in ready mode, and Enter, Tab and Escape, leave the text alone"
  if (calls.some(call => call.endsWith(":true")) && formulaMode(after) != "ready")
    return "a stored entry is in ready mode"
  let moved = action.do == "move" && changed ? formulaReferences(before)[action.index] : null
  let range = action.do == "move" && JSON.stringify(action.range), now = formulaReferences(after)
  if (moved && (now.length != formulaReferences(before).length ||
                !now.some(r => r.from == moved.from && JSON.stringify(r.range) == range)))
    return "a moved reference covers the cells it was moved to"
  return null
}

const parts: Record<Part, Compartment> = {context: new Compartment(), dialect: new Compartment()}

const hostFailure = new Error("host failed")

async function perform(view: EditorView, bar: EditorView | null, action: Action, bindings: readonly KeyBinding[],
                       pending: Query[], choose: (part: Part, index: number) => void) {
  let {state} = view, {from, to, empty} = state.selection.main
  let at = (fraction: number) => Math.round(fraction * state.doc.length)
  switch (action.do) {
    case "key": return press(action.bar && bar || view, action.shift ? `Shift-${action.key}` : action.key, bindings)
    // The browser types nothing into a read-only editor.
    case "type": return state.readOnly || view.dispatch(state.replaceSelection(action.text), {userEvent: "input.type"})
    case "backspace":
      return state.readOnly || to == 0 ||
        view.dispatch({changes: {from: empty ? from - 1 : from, to}, userEvent: "delete.backward"})
    case "caret": return view.dispatch({selection: EditorSelection.range(at(action.anchor), at(action.head))})
    case "click": return clickCell(action.cell, action)(view)
    case "host": return view.dispatch({changes: {from: at(action.at), insert: action.text}})
    case "move": {
      let reference = formulaReferences(state)[action.index]
      let spec = reference && moveReference(state, reference, action.range)
      return spec && view.dispatch(spec)
    }
    case "undo": return undo(view)
    case "redo": return redo(view)
    case "settle":
      pending.shift()?.answer(action.stored)
      for (let i = 0; i < 5; i++) await Promise.resolve()
      return
    case "part": return choose(action.part, action.index)
  }
}

async function run(seed: number): Promise<string | null> {
  let r = random(seed), name = r.pick(Object.keys(configs)), setup = configs[name], doc = r.pick(docs)
  let actions = Array.from({length: 1 + r.int(12)}, () => randomAction(r))
  let calls: string[] = [], pending: Query[] = [], asked = seed
  let answer = (call: Query["call"], view: EditorView) => {
    let way = answers[asked++ % answers.length]
    calls.push(`${call}:${way}`)
    if (way == "throws") throw hostFailure
    let text = view.state.doc.toString()
    return way == "later" ? new Promise<boolean>(answer => pending.push({call, text, answer})) : way
  }
  let choice = {context: 0, dialect: 0}
  let part = (name: Part): Extension => name == "context"
    ? formulaContext({...workbook, ...setup.spreadsheet, ...choices.context[choice.context]})
    : spreadsheet({dialect: dialectFor({...workbook, ...setup.spreadsheet, ...choices.dialect[choice.dialect]})})
  let options: PointingConfig = {mode: "enter", ...setup.pointing, commit: view => answer("commit", view),
                                 cancel: view => answer("cancel", view)}
  let extension = () => [parts.dialect.of(part("dialect")), parts.context.of(part("context")),
                         setup.extensions ? setup.extensions(options) : pointing(options), signatureHelp()]
  let caret = r.int(doc.length + 1)
  let create = (own: Extension) => EditorState.create({doc, selection: {anchor: caret}, extensions: [extension(), own]})
  let bar: TestView | null = null
  let {view} = new TestView(create(history()), mirrorFormula(() => bar && bar.view))
  if (r.chance(0.3)) bar = new TestView(create(sharedHistory(() => view)), mirrorFormula(() => view))
  let views = bar ? [view, bar.view] : [view], bindings = setup.keymap ?? excelKeymap
  let choose = (name: Part, index: number) => {
    choice = {...choice, [name]: index}
    for (let target of views) target.dispatch({effects: parts[name].reconfigure(part(name))})
  }
  let trace = [`seed ${seed}, ${name}${bar ? ", mirrored" : ""}: ${show(view.state)}`]
  for (let action of actions) {
    let before = view.state, settled = action.do == "settle" ? pending[0] : undefined
    calls.length = 0
    try {
      await perform(view, bar && bar.view, action, bindings, pending, choose)
    } catch (error) {
      if (error != hostFailure) return `${error}\n  ${trace.join("\n  ")}`
    }
    trace.push(`${JSON.stringify(action)} → ${show(view.state)} ${calls.join(", ")}`)
    let fresh = EditorState.create({doc: view.state.doc, selection: view.state.selection,
                                    extensions: [extension(), EditorState.readOnly.of(view.state.readOnly)]})
    let entry = (state: EditorState) => show(state) + JSON.stringify(state.field(pointingState))
    let derived = (state: EditorState) => JSON.stringify(formulaReferences(state))
    let broken = stateRule(view.state) ?? (bar && stateRule(bar.state)) ??
      (views.some(other => entry(other.state) != entry(view.state)) ? "mirrored views are equal" : null) ??
      (derived(fresh) != derived(view.state) || fresh.facet(language) != view.state.facet(language)
        ? "what the editor derives step by step is what a fresh editor derives" : null) ??
      stepRule(action, before, view.state, calls, settled) ?? historyRule(view.state, doc)
    if (broken) return `${broken}\n  ${trace.join("\n  ")}`
  }
  return null
}

describe("fuzz", () => {
  it("keeps every rule", async function() {
    this.timeout(60_000 + runs * 10)
    let seeds = process.env.FUZZ_SEED ? [Number(process.env.FUZZ_SEED)] : Array.from({length: runs}, (_, i) => i + 1)
    // The shortest failing sequence of each rule.
    let failures = new Map<string, string>()
    for (let seed of seeds) {
      let failure = await run(seed)
      if (!failure) continue
      let rule = failure.split("\n")[0], known = failures.get(rule)
      if (!known || failure.length < known.length) failures.set(rule, failure)
    }
    ist([...failures.values()].join("\n\n"), "")
  })
})
