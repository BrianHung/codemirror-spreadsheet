import {autocompletion, closeBrackets, closeBracketsKeymap, completionStatus, currentCompletions,
        selectedCompletion} from "@codemirror/autocomplete"
import {defaultKeymap, history, historyKeymap} from "@codemirror/commands"
import {Compartment, EditorState, Extension, Transaction} from "@codemirror/state"
import {EditorView, EditorViewConfig, keymap} from "@codemirror/view"
import ist from "ist"
import {currentSignatureHelp, signatureHelp} from "codemirror-parameter-hints"
import {closedFormula, Excel, formulaContext, needsFormulaRefresh, formulaMode, formulaReferences,
        GoogleSheets, mirrorFormula, Numbers, pointing, referenceColor, referenceHighlighting,
        setFormulaModeEffect, sharedHistory, SpreadsheetDialect, spreadsheet, spreadsheetLinter} from "codemirror-spreadsheet"
import {appSetup, istJSON, PointingConfig, stateOf} from "./view.js"

type FormulaMode = NonNullable<ReturnType<typeof formulaMode>>

const workspace = document.querySelector("#workspace") as HTMLElement
// Room above the editors, for a hint to show there.
workspace.style.paddingTop = "200px"

const functions = [{name: "SUM", parameters: [{name: "number", repeating: true}]}, {name: "LOG10"}]
const dialects = {excel: SpreadsheetDialect.define({...Excel.spec, functions}),
                  googleSheets: SpreadsheetDialect.define({...GoogleSheets.spec, functions}),
                  numbers: SpreadsheetDialect.define({...Numbers.spec,
                                                      functions: [...functions, {name: "SUBSTITUTE"}, {name: "SUBTOTAL"}]})}
const settledList = ".cm-tooltip-autocomplete:not(.cm-tooltip-autocomplete-disabled)"
const mac = /Mac/.test(navigator.platform)
const undoKey = "Mod-z", redoKey = mac ? "Mod-Shift-z" : "Ctrl-y"
const editMode = "Edit mode: arrow keys move the caret"

// What the host was asked: each commit's step, and "cancel".
const calls: unknown[] = []
const host: PointingConfig = {mode: "enter", commit: (_, step) => calls.push(step) > 0,
                              cancel: () => calls.push("cancel") > 0}
const refreshing = {delay: 0, needsRefresh: needsFormulaRefresh}
const hints = signatureHelp(refreshing)
const parts = [spreadsheet({dialect: dialects.excel}), hints, pointing(host)]

let views: EditorView[] = []

function mount(state: EditorState, config: Omit<EditorViewConfig, "state" | "parent"> = {}) {
  let view = new EditorView({...config, state, parent: workspace})
  views.push(view)
  view.focus()
  return view
}

// An app's editor, as the demo sets it up.
function appView(name: keyof typeof dialects, doc = "=", options: PointingConfig = {},
                config: Omit<EditorViewConfig, "state" | "parent"> = {}) {
  let extensions = [spreadsheet({dialect: dialects[name]}), appSetup({...host, ...options}),
                    formulaContext({names: ["Sales"]})]
  return mount(stateOf(doc, extensions), config)
}

// A grid's formula bar and in-cell editor, showing one entry, the bar keeping the history. A commit
// stores the closed formula and moves to the next cell. The cell has the focus.
function grid(config: PointingConfig = {}, extensions: Extension = [], sharing: Parameters<typeof mirrorFormula>[1] = {}) {
  let cells: Record<string, string> = {"0,0": "=1"}, row = 0, column = 0
  let show = () => {
    renew(bar, cells[`${row},${column}`] ?? "")
    renew(cell, bar.state.doc.toString())
  }
  let entry = [spreadsheet({dialect: dialects.excel}), formulaContext({sheets: ["Sheet1", "Sheet2"]}),
               hints, referenceHighlighting(),
               autocompletion({activateOnTypingDelay: 0, interactionDelay: 0, filterStrict: true}),
               pointing({
                 commit(view, step) {
                   cells[`${row},${column}`] = closedFormula(view.state)
                   row += step.rows
                   column += step.columns
                   show()
                   return true
                 },
                 cancel() {
                   show()
                   return true
                 },
                 ...config
               }), extensions]
  let viewExtensions = (view: EditorView) => view == bar
    ? [history(), keymap.of([...defaultKeymap, ...historyKeymap]), entry]
    : [sharedHistory(() => bar), keymap.of(defaultKeymap), entry]
  let renew = (view: EditorView, doc = view.state.doc.toString()) =>
    view.setState(stateOf(doc, viewExtensions(view)))
  let cell: EditorView
  let bar: EditorView = mount(stateOf("=1", []), {dispatchTransactions: mirrorFormula(() => cell, sharing)})
  cell = mount(stateOf("=1", []), {dispatchTransactions: mirrorFormula(() => bar, sharing)})
  show()
  let start = (typed?: string) => {
    let end = typed?.length ?? cell.state.doc.length
    cell.dispatch({changes: typed == null ? [] : {from: 0, to: cell.state.doc.length, insert: typed},
                  selection: {anchor: end}, effects: setFormulaModeEffect.of(typed == null ? "edit" : "enter")})
    cell.focus()
  }
  return {bar, cell, cells, renew, start}
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

// Presses a key, written as a key binding, in the focused element. The browser's own action for a
// key the page leaves alone is to type its character.
async function press(...names: string[]) {
  for (let name of names) {
    let mods = name.split(/-(?!$)/), key = mods.pop()!, mod = mods.includes("Mod"), shift = mods.includes("Shift")
    if (key == "Space") key = " "
    let letter = /^[a-z]$/i.test(key) ? key.toUpperCase() : null
    let event = new KeyboardEvent("keydown", {key: shift && letter || key, keyCode: letter?.charCodeAt(0), bubbles: true,
                                              cancelable: true, shiftKey: shift, altKey: mods.includes("Alt"),
                                              metaKey: mod && mac, ctrlKey: mods.includes("Ctrl") || mod && !mac})
    document.activeElement!.dispatchEvent(event)
    if (!event.defaultPrevented && key.length == 1) document.execCommand("insertText", false, key)
    await sleep(0)
  }
}
const type = (text: string) => press(...text)
// A view hears of a change of focus 10ms after it.
const focusSettled = () => sleep(20)
async function until(check: () => boolean) {
  while (!check()) await sleep(1)
}

function click(view: EditorView) {
  let {left, right, top, bottom} = view.contentDOM.getBoundingClientRect()
  for (let type of ["mousedown", "mouseup"]) view.contentDOM.dispatchEvent(new MouseEvent(type, {
    bubbles: true, detail: 1, clientX: (left + right) / 2, clientY: (top + bottom) / 2}))
}

const text = (view: EditorView) => view.state.doc.toString()
const hint = (view: EditorView) => view.dom.querySelector<HTMLElement>(".cm-signature-tooltip")
const shown = (view: EditorView) => {
  let dom = hint(view)
  return !!dom && getComputedStyle(dom).visibility == "visible"
}
const spoken = (view: EditorView) => view.dom.querySelector(".cm-announced")?.textContent ?? ""
const modes = (...views: EditorView[]) => views.map(view => view.contentDOM.getAttribute("data-cell-mode"))

describe("spreadsheet", () => {
  afterEach(() => {
    for (let view of views) view.destroy()
    views = []
    calls.length = 0
    workspace.textContent = ""
  })

  it("marks formula documents on the editor for styling", () => {
    let view = mount(stateOf("", spreadsheet()))
    let seen = [view.dom.getAttribute("data-formula")]
    for (let text of ["hello", "=SUM(", "=SUM()", "'=SUM()", ""]) {
      view.dispatch({changes: {from: 0, to: view.state.doc.length, insert: text}})
      seen.push(view.dom.getAttribute("data-formula"))
    }
    istJSON(seen, ["false", "false", "true", "true", "false", "false"])
  })

  it("shows the signature help while editing", async () => {
    let config = new Compartment(), elsewhere = workspace.appendChild(document.createElement("input"))
    let extensions = [spreadsheet({dialect: dialects.excel}), config.of(hints), pointing(host)]
    let view = mount(stateOf("=SUM(A1,", extensions))
    await focusSettled()
    let seen = [shown(view)]
    ist(hint(view)?.textContent?.includes("SUM(...number)"))
    await press("Escape")
    await type("1")
    seen.push(shown(view))
    await press("Shift-F1")
    await until(() => shown(view))
    seen.push(shown(view))
    elsewhere.focus()
    await focusSettled()
    seen.push(shown(view))
    view.focus()
    await focusSettled()
    view.setState(stateOf("=SUM(2,", extensions))
    await sleep(0)
    seen.push(shown(view))
    istJSON(seen, [true, false, true, false, true])
    let render = () => Object.assign(document.createElement("div"), {textContent: "custom"})
    view.dispatch({effects: config.reconfigure(signatureHelp({...refreshing, render}))})
    await until(() => !!hint(view)?.classList.contains("cm-tooltip-above"))
    ist(hint(view)?.textContent, "custom")
    view.dispatch({effects: setFormulaModeEffect.of("ready")})
    await sleep(0)
    ist(currentSignatureHelp(view.state), null)
  })

  it("binds the hint's Escape per dialect", async () => {
    let found = []
    for (let name of ["excel", "googleSheets"] as const) {
      let view = appView(name, "=SUM(1,")
      await focusSettled()
      let before = shown(view)
      await press("Escape")
      found.push([name, before, calls.splice(0)])
    }
    istJSON(found, [["excel", true, []], ["googleSheets", true, ["cancel"]]])
  })

  it("colors each reference once", () => {
    let colors = {light: ["red"], dark: ["pink", "blue"]}
    let highlighting = referenceHighlighting({colors})
    let view = mount(stateOf("=A1+B1+A1", [parts, highlighting, highlighting, EditorView.darkTheme.of(true)]))
    let marks = Array.from(view.contentDOM.querySelectorAll<HTMLElement>(".cm-formulaReference"))
    istJSON(marks.map(mark => [mark.textContent, mark.style.getPropertyValue("--cm-formulaReference")]),
            [["A1", "pink"], ["B1", "blue"], ["A1", "pink"]])
    ist(view.contentDOM.querySelectorAll(".cm-formulaReference-active").length, 1)
    istJSON([0, 1].map(i => referenceColor(view.state, i)), ["pink", "blue"])
  })

  it("updates the whole range chain when its last sheet is deleted and restored", async () => {
    let prefix = `=SUM(${"A1:".repeat(1200)}`
    let view = mount(stateOf(`${prefix}B2)`, [spreadsheet({dialect: dialects.excel}), referenceHighlighting()]))
    ist((await spreadsheetLinter()(view)).length, 0)
    view.dispatch({changes: {from: prefix.length, insert: "#REF!"}})
    ist(formulaReferences(view.state).length, 0)
    view.dispatch({changes: {from: prefix.length, to: prefix.length + 5}})
    let refs = formulaReferences(view.state)
    ist(refs[refs.length - 1].text, "B2")
  })

  it("refreshes an open list when the workbook or dialect changes", async () => {
    let book = new Compartment(), lang = new Compartment()
    let view = mount(stateOf("=", [lang.of(spreadsheet({dialect: dialects.excel})),
      book.of(formulaContext({names: ["Supply"]})), autocompletion({activateOnTypingDelay: 0})]))
    let labels = () => currentCompletions(view.state).map(c => c.label).sort()
    await type("SU")
    await until(() => !!view.dom.querySelector(settledList))
    istJSON(labels(), ["SUM", "Supply"])
    view.dispatch({effects: book.reconfigure(formulaContext({names: ["Surplus"]}))})
    await until(() => !!view.dom.querySelector(settledList))
    istJSON(labels(), ["SUM", "Surplus"])
    view.dispatch({effects: lang.reconfigure(spreadsheet({dialect: GoogleSheets}))})
    await until(() => !!view.dom.querySelector(settledList))
    istJSON(labels(), ["Surplus"])
  })

  it("gives the default completion keys priority while a list is open", async () => {
    for (let name of ["excel", "googleSheets"] as const) {
      let view = appView(name, "=S")
      for (let key of ["Ctrl-Space", ...(mac ? ["Alt-`", "Alt-i"] : [])]) {
        await press(key)
        istJSON([name, key, text(view), completionStatus(view.state) != null], [name, key, "=S", true])
        await until(() => !!view.dom.querySelector(settledList))
        let first = selectedCompletion(view.state), last = currentCompletions(view.state).slice(-1)[0]
        ist(currentCompletions(view.state).length > 1)
        await press("ArrowDown")
        ist(selectedCompletion(view.state) != first)
        await press("ArrowUp")
        ist(selectedCompletion(view.state), first)
        await press("PageDown")
        ist(selectedCompletion(view.state), last)
        await press("PageUp")
        ist(selectedCompletion(view.state), first)
        await press("Escape")
        istJSON([view.dom.querySelector(".cm-tooltip-autocomplete"), text(view), formulaMode(view.state), calls],
                [null, "=S", "enter", []])
      }
      await press("Escape")
      istJSON(calls.splice(0), ["cancel"])
    }
    let pending = autocompletion({override: [() => new Promise(() => {})], activateOnTypingDelay: 0})
    mount(stateOf("=1+", [parts, pending]))
    await type("S")
    await press("Escape")
    istJSON(calls, ["cancel"])
  })

  it("closes hints and completion before cancelling according to the dialect", async () => {
    for (let name of ["excel", "googleSheets"] as const) {
      let view = appView(name, "=SUM(")
      await type("S")
      await until(() => shown(view) && !!view.dom.querySelector(settledList))
      await press("Escape")
      istJSON([!!view.dom.querySelector(settledList), shown(view), calls],
              [false, true, []])
      if (name == "excel") {
        await press("Escape")
        istJSON([shown(view), formulaMode(view.state), calls], [false, "enter", []])
      }
      await press("Escape")
      istJSON(calls.splice(0), ["cancel"])
    }
  })

  it("accepts a completion on Enter without committing the cell", async () => {
    // The parameter hints' own transactions aside, which change only the hints.
    let watched = (state: EditorState) =>
      [state.doc, state.selection, state.readOnly, formulaMode(state), completionStatus(state)]
    let counted = (tr: Transaction) => watched(tr.state).some((value, i) => value != watched(tr.startState)[i])
    let found = [], expected = []
    for (let [name, typed, after] of [
      ["googleSheets", "Sale", "=Sales"],
      ["googleSheets", "sales", "=Sales"],
      ["googleSheets", "LOG1", "=LOG10("],
      ["googleSheets", "SU", "=SUM("],
      ["googleSheets", "SUM", "=SUM("],
      ["excel", "SU", "=SUM("],
      ["excel", "SUM", "=SUM("],
      ["excel", "Sale", "=Sales"]
    ] as const) {
      let transactions = 0
      calls.length = 0
      let view = appView(name, "=", {}, {dispatchTransactions(trs, view) {
        transactions += trs.filter(counted).length
        view.update(trs)
      }})
      await type(typed)
      await until(() => !!view.dom.querySelector(settledList))
      let before = transactions
      await press("Enter")
      let list = view.dom.querySelector(".cm-tooltip-autocomplete")
      found.push([typed, text(view), [...calls], transactions - before, list])
      // A picked function types its bracket after it, as the user would.
      expected.push([typed, after, [], after.endsWith("(") ? 3 : 1, null])
    }
    istJSON(found, expected)
    let strict = appView("googleSheets")
    await type("ales")
    await sleep(60)
    istJSON(currentCompletions(strict.state), [])
  })

  it("uses Sheets' shifted completion keys before committing", async () => {
    let view = appView("googleSheets")
    await type("S")
    await until(() => !!view.dom.querySelector(settledList))
    ist(selectedCompletion(view.state)!.label, "SUM")
    await press("ArrowDown")
    ist(selectedCompletion(view.state)!.label, "Sales")
    await press("Shift-Tab")
    istJSON([text(view), selectedCompletion(view.state)?.label, calls], ["=S", "SUM", []])
    await press("Shift-Tab")
    istJSON([selectedCompletion(view.state)?.label, calls], ["SUM", []])
    await press("Shift-Enter")
    istJSON([text(view), calls], ["=SUM(", []])
  })

  it("points and commits inside calls with optional bracket closing", async () => {
    for (let name of ["excel", "googleSheets"] as const) for (let close of [false, true]) {
      calls.length = 0
      let view = mount(stateOf("=SUM", [spreadsheet({dialect: dialects[name]}), appSetup(host),
        close ? [closeBrackets(), keymap.of(closeBracketsKeymap)] : []]))
      await type("(")
      ist(text(view), close ? "=SUM()" : "=SUM(")
      await press("ArrowDown", "Shift-ArrowDown")
      ist(text(view), close ? "=SUM(A2:A3)" : "=SUM(A2:A3")
      istJSON(formulaReferences(view.state).map(ref => ref.text), ["A2:A3"])
      await type(")")
      ist(text(view), "=SUM(A2:A3)")
      await press("Enter")
      istJSON(calls, [{rows: 1, columns: 0, key: "Enter"}])
    }
  })

  it("shares automatic bracket closing between views when configured", async () => {
    let {bar, cell, start} = grid({}, closeBrackets(), {
      sharedEffects: tr => tr.isUserEvent("input.type") ? tr.effects : []
    })
    start("=SUM")
    await type("(")
    bar.focus()
    await type(")")
    istJSON([text(bar), text(cell)], ["=SUM()", "=SUM()"])
    await type("+")
    await type("(")
    cell.focus()
    await type(")")
    istJSON([text(bar), text(cell)], ["=SUM()+()", "=SUM()+()"])
  })

  it("moves through the completion list with Numbers' keys", async () => {
    calls.length = 0
    let view = appView("numbers")
    await type("SU")
    await until(() => !!view.dom.querySelector(settledList))
    let selected = []
    for (let key of ["Tab", "ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp"]) {
      await press(key)
      selected.push(selectedCompletion(view.state)?.label)
    }
    await press("Enter")
    istJSON([selected, text(view), calls], [["SUBTOTAL", "SUM", "SUBTOTAL", "SUM", "SUBSTITUTE"], "=SUBSTITUTE(", []])
  })

  // Before the list shows, a key acts as it would without one; each dialect shows it within a frame or two
  // of typing.
  it("handles Tab and Enter right after typing", async () => {
    let differ: string[] = []
    for (let name of ["excel", "googleSheets"] as const)
      for (let key of ["Tab", "Enter"]) {
        let results: string[] = []
        for (let settled of [true, false]) {
          calls.length = 0
          let view = appView(name)
          await type("Sal")
          await (settled ? until(() => !!view.dom.querySelector(settledList)) : sleep(60))
          await press(key)
          results.push(JSON.stringify([text(view), calls.length]))
        }
        if (results[0] != results[1]) differ.push(`${name} ${key}: ${results.join(" then ")}`)
      }
    istJSON(differ, [])
  })

  it("treats a tap as a click", async () => {
    let view = appView("googleSheets", "=SUM()", {mode: "edit"})
    for (let type of ["touchstart", "touchend"]) view.contentDOM.dispatchEvent(new TouchEvent(type, {bubbles: true}))
    let {node, offset} = view.domAtPos(5)
    getSelection()!.collapse(node, offset)
    await until(() => formulaMode(view.state) == "enter")
    let slow = (...moves: [number, boolean][]) => {
      let view = mount(stateOf("=1+ ", parts))
      return moves.map(([pos, touched]) => {
        if (touched) view.contentDOM.dispatchEvent(new Event("touchend", {bubbles: true}))
        view.dispatch({selection: {anchor: pos}, userEvent: "select"})
        return formulaMode(view.state)
      })
    }
    istJSON([slow([3, true], [4, false]), slow([3, false])], [["enter", "edit"], ["edit"]])
  })

  it("shows one entry in both views", async () => {
    let {bar, cell, cells} = grid()
    click(bar)
    await press("End")
    await type("+SU")
    await until(() => !!bar.dom.querySelector(".cm-tooltip-autocomplete"))
    ist(cell.dom.querySelector(".cm-tooltip-autocomplete"), null)
    await press("Escape", "Backspace", "Backspace")
    await type("2")
    istJSON([text(cell), bar.hasFocus], ["=1+2", true])
    await press("Enter")
    istJSON([cells, text(cell)], [{"0,0": "=1+2"}, ""])
    await type("=SUM(")
    await until(() => shown(bar))
  })

  it("undoes from either view", async () => {
    let {bar, cell, start} = grid()
    start("9")
    await press("Enter")
    start("=1+")
    await press("ArrowDown")
    await type("+")
    bar.focus()
    await press(undoKey)
    ist(text(cell), "=1+A2")
    cell.focus()
    await press(undoKey, undoKey, undoKey)
    ist(text(bar), "")
    await type("=0")
    await press(undoKey, redoKey, redoKey)
    istJSON([text(bar), text(cell)], ["=0", "=0"])
  })

  it("routes the browser's undo to the bar's history", async () => {
    let {cell, start} = grid()
    start()
    await type("+22")
    await press("ArrowLeft", "ArrowLeft")
    await type("9")
    let event = new InputEvent("beforeinput", {inputType: "historyUndo", bubbles: true, cancelable: true})
    cell.contentDOM.dispatchEvent(event)
    await type("8")
    istJSON([event.defaultPrevented, text(cell)], [true, "=1+822"])
  })

  it("starts nothing in the other view, and keeps a paste its own undo step", async () => {
    let {bar, cell, start} = grid()
    start("=SUM(1")
    await type(",")
    await until(() => shown(cell))
    cell.dispatch({changes: {from: 6, to: 7}, userEvent: "delete.backward"})
    cell.dispatch({changes: {from: 6, insert: "+2"}, selection: {anchor: 8}, userEvent: "input.paste"})
    await sleep(20)
    ist(hint(bar), null)
    await press(undoKey)
    ist(text(cell), "=SUM(1")
  })

  it("keeps both views in one mode", async () => {
    let clicked = grid()
    istJSON(modes(clicked.bar, clicked.cell), ["ready", "ready"])
    for (let view of [clicked.bar, clicked.cell]) ist(view.contentDOM.hasAttribute("data-formula-mode"), false)
    click(clicked.bar)
    istJSON(modes(clicked.bar, clicked.cell), ["edit", "edit"])
    let {bar, cell, start} = grid()
    start("=1+")
    istJSON(modes(bar, cell), ["enter", "enter"])
    await press("ArrowDown")
    istJSON(modes(bar, cell), ["point", "point"])
    await press("F2")
    istJSON([modes(bar, cell), spoken(cell), spoken(bar)], [["edit", "edit"], editMode, ""])
  })

  it("ends the entry only on a live answer", async () => {
    let edit = {changes: {from: 0, insert: "3"}}, ready = {effects: setFormulaModeEffect.of("ready")}
    type Grid = ReturnType<typeof grid>
    let cases: Record<string, [(grid: Grid) => unknown, boolean, FormulaMode[],
                               ((view: EditorView, grid: Grid) => unknown)?]> = {
      "an edit": [({cell}) => cell.dispatch(edit), true, ["enter", "enter"]],
      "an edit in the other view": [({bar}) => bar.dispatch(edit), true, ["enter", "enter"]],
      "an edit inside the call": [() => {}, true, ["enter", "enter"], view => view.dispatch(edit)],
      "ready mode": [({bar}) => bar.dispatch(ready), true, ["ready", "ready"]],
      "ready mode inside the call": [() => {}, true, ["ready", "ready"], view => view.dispatch(ready)],
      "asking again": [() => press("Enter"), true, ["ready", "ready"]],
      "typing": [() => type("2"), false, ["ready", "ready"]],
      "a new state": [({cell, renew}) => renew(cell), false, ["enter", "enter"]],
      "a new state inside the call": [() => {}, false, ["enter", "enter"], (view, {renew}) => renew(view)],
      "a new state in the other view": [({bar, renew}) => renew(bar), false, ["enter", "ready"]],
      "a new state that keeps it": [({cell}) => cell.setState(cell.state), false, ["ready", "ready"]],
      "the view's end": [({cell}) => cell.destroy(), false, ["ready", "ready"]],
      "a transaction inside the call": [() => {}, false, ["ready", "ready"], view => view.dispatch({})],
      "a direct false": [() => {}, false, ["enter", "enter"], () => false],
      "the answer": [() => {}, false, ["ready", "ready"]]
    }
    let found = [], expected = []
    for (let [name, [act, aborts, mode, inCall]] of Object.entries(cases)) {
      let signals: AbortSignal[] = [], answers: ((stored: boolean) => void)[] = []
      let entry: Grid = grid({mode: "enter", commit: (view, _, signal) => {
        signals.push(signal)
        return inCall?.(view, entry) == false ? false : new Promise<boolean>(resolve => answers.push(resolve))
      }})
      await press("Enter")
      await act(entry)
      for (let answer of answers) answer(true)
      await sleep(10)
      let {bar, cell} = entry
      found.push([name, signals[0].aborted, [bar, cell].map(view => formulaMode(view.state)),
                  bar.state.readOnly || cell.state.readOnly])
      expected.push([name, aborts, mode, false])
    }
    istJSON(found, expected)
  })
})
