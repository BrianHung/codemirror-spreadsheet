import ist from "ist"
import {autocompletion, completionStatus, startCompletion} from "@codemirror/autocomplete"
import {Compartment, EditorState} from "@codemirror/state"
import {EditorView} from "@codemirror/view"
import {cancelFormula, clickCell, closedFormula, CommitStep, formulaContext, formulaMode, currentPointer,
        formulaReferences, moveReference,
        pointing} from "codemirror-spreadsheet"
import {entry, googleSheets, sheetSetup} from "./editor.js"
import {istJSON, press, TestView, testView, type} from "./view.js"

describe("host", () => {
  it("filters a point once and respects a rejected transaction", () => {
    let calls = 0, target = entry("=", {}, {}, EditorState.transactionFilter.of(tr => {
      calls++
      return calls == 1 ? tr : []
    }))
    ist(clickCell({row: 1, column: 1})(target.view))
    istJSON([calls, target.state.doc.toString()], [1, "=B2"])
    ist(!clickCell({row: 2, column: 1})(target.view))
    istJSON([calls, target.state.doc.toString()], [2, "=B2"])
  })

  it("leaves filtering a reference move to dispatch", () => {
    let calls = 0, target = entry("=A1", {}, {}, EditorState.transactionFilter.of(tr => {
      calls++
      return tr
    }))
    let spec = moveReference(target.state, formulaReferences(target.state)[0],
                             {startRow: 1, endRow: 1, startColumn: 1, endColumn: 1})
    ist(calls, 0)
    target.dispatch(spec!)
    istJSON([calls, target.state.doc.toString()], [1, "=B2"])
  })

  it("reads the closed formula without running a host transaction", () => {
    let target = entry("=SUM(A1", {}, {}, EditorState.transactionFilter.of(() => []))
    ist(closedFormula(target.state), "=SUM(A1)")
  })

  it("handles callbacks that throw", () => {
    let errors: Error[] = []
    let fail = (): never => { throw new Error("host failed") }
    let view = entry("=1+", {formatReference: fail}, {},
                     EditorView.exceptionSink.of(error => errors.push(error)))
    press(view, "ArrowDown")
    ist(view.state.doc.toString(), "=1+A2")
    ist(errors.length > 0 && errors.every(error => error.message == "host failed"))
    for (let host of [{move: fail}, {maxRows: fail}, {commit: fail}])
      ist.throws(() => press(entry("=1+", host), host.commit ? "Enter" : "ArrowDown"), /host failed/)
  })

  it("doesn't commit or close another entry when closing completion switches cells", () => {
    let stored: string[] = []
    for (let before of [true, false]) {
      let state = entry("=SU", {commit(view) {
        stored.push(view.state.doc.toString())
        if (!before) startCompletion(view)
        return true
      }}, {}, autocompletion()).state
      let next = entry("=2").state
      let editor = new TestView(state, (trs, view) => {
        view.update(trs)
        if (completionStatus(trs[0].startState) && !completionStatus(view.state)) view.setState(next)
      })
      if (before) startCompletion(editor.view)
      press(editor, "Enter")
      istJSON([editor.state.doc.toString(), formulaMode(editor.state)], ["=2", "enter"])
    }
    istJSON(stored, ["=SU"])
  })

  it("passes commit each key's step", () => {
    let steps: CommitStep[] = []
    let host = {commit: (_: EditorView, step: CommitStep) => steps.push(step) > 0,
                cancel: () => steps.push({rows: 0, columns: 0}) > 0}
    for (let key of ["ArrowRight", "Enter", "Shift-Tab", "Shift-ArrowDown", "Ctrl-Enter", "Shift-Ctrl-Enter",
                     "Mod-ArrowDown", "Home"])
      press(entry("=SU", host), key)
    for (let key of ["ArrowDown", "Ctrl-Enter"])
      for (let doc of ["=SU", "Tea"]) press(entry(doc, host, googleSheets), key)
    ist(press(entry("=1+", host, googleSheets), "Enter"))
    istJSON(steps, [{rows: 0, columns: 1}, {rows: 1, columns: 0, key: "Enter"},
                    {rows: 0, columns: -1, key: "Tab"}, {rows: 1, columns: 0, extend: true},
                    {rows: 0, columns: 0, fill: true}, {rows: 0, columns: 0, array: true},
                    {rows: 0, columns: 0, key: "Home"}, {rows: 1, columns: 0}])
    let locked = entry("=SUM(A1,", host, {}, EditorState.readOnly.of(true))
    for (let key of ["ArrowDown", "F4", "F2", "Enter", "Tab", "Escape", "Alt-Enter", "Ctrl-Enter", "Home"])
      press(locked, key)
    istJSON([locked.state.doc.toString(), locked.transactions, steps.length], ["=SUM(A1,", [], 8])
  })

  it("lets the host's answer take the key", () => {
    let steps: CommitStep[] = []
    let ready = entry("=1+", {navigate: (_, step) => steps.push(step) > 0,
                              cancel: () => steps.push({rows: 9, columns: 9}) > 0, mode: "ready"})
    for (let key of ["Escape", "Alt-Enter", "F4", "ArrowDown", "Shift-Enter", "Shift-ArrowDown",
                     "Mod-ArrowRight", "Home"])
      press(ready, key)
    istJSON([ready.state.doc.toString(), steps], ["=1+", [
      {rows: 1, columns: 0}, {rows: -1, columns: 0, key: "Enter"}, {rows: 1, columns: 0, extend: true},
      {rows: 0, columns: 1, jump: true}, {rows: 0, columns: 0, key: "Home"}]])
    ist(press(entry("=1+2", {navigate: () => false, mode: "ready"}), "Enter"), false)
    let kept = entry("=1+", {commit: () => false, cancel: () => true})
    istJSON([press(kept, "ArrowDown") && press(kept, "Enter"), kept.state.doc.toString(),
             formulaMode(kept.state)], [true, "=1+A2", "point"])
    cancelFormula(kept.view)
    ist(formulaMode(kept.state), "ready")
  })

  it("commits on an arrow until the entry points", () => {
    let steps: CommitStep[] = []
    let e = entry("=", {commit: (_, step) => steps.push(step) < 0})
    press(e, "ArrowDown")
    type(e, "+1")
    ist(press(e, "ArrowDown"), false)
    press(e, "F2")
    press(e, "F2")
    press(e, "ArrowDown")
    istJSON(steps, [{rows: 1, columns: 0}])
  })

  it("describes the pointer with the state's options", () => {
    let options = new Compartment()
    let context = options.of(formulaContext({sheet: "Sheet1"}))
    let view = testView("=", [sheetSetup(), context, pointing({mode: "enter"})])
    clickCell({row: 1, column: 0})(view.view)
    ist(currentPointer(view.state)?.sheet, "Sheet1")
    view.dispatch({effects: options.reconfigure(formulaContext({sheet: "Sheet2"}))})
    ist(currentPointer(view.state)?.sheet, "Sheet2")
  })
})
