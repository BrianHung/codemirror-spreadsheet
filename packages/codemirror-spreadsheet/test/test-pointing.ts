import {defaultKeymap, history, redo, undo} from "@codemirror/commands"
import {clearSnippet, hasNextSnippetField, snippet, snippetKeymap} from "@codemirror/autocomplete"
import {ChangeSpec, EditorSelection, Extension, StateEffect} from "@codemirror/state"
import {EditorView, keymap} from "@codemirror/view"
import ist from "ist"
import {clickCell, CommitStep, Excel, formulaMode, currentPointer, parseReference, pointerSheet, GoogleSheets,
        pointing, setFormulaModeEffect} from "codemirror-spreadsheet"
import {CellPosition, excelDialect, googleSheetsDialect, parser, parserConfig} from "lezer-spreadsheet"
import {completeAt, entry, excel, googleSheets, numbers, sheetSetup, TestConfig, TestApp,
        withOptions} from "./editor.js"
import {errorCount} from "./rules.js"
import {istJSON, press, TestView, testView, type} from "./view.js"

type FormulaMode = NonNullable<ReturnType<typeof formulaMode>>

function keys(view: TestView, ...names: string[]) {
  for (let name of names) press(view, name)
  return view.state.doc.toString()
}

describe("pointing", () => {
  it("starts a formula in an empty Sheets cell opened for editing", () => {
    for (let prefix of ["=", "+"]) {
      let e = entry("", {mode: "edit"}, googleSheets)
      type(e, prefix)
      ist(formulaMode(e.state), "enter")
      ist(keys(e, "ArrowDown"), `${prefix}A2`)
      type(e, "+")
      ist(formulaMode(e.state), "enter")
      ist(keys(e, "ArrowRight"), `${prefix}A2+B1`)
    }
  })

  it("keeps Excel's explicit edit mode when starting a formula", () => {
    let e = entry("", {mode: "edit"}, excel)
    type(e, "=")
    ist(formulaMode(e.state), "edit")
    ist(keys(e, "ArrowDown"), "=")
    ist(keys(e, "F2", "ArrowDown"), "=A2")
  })

  it("follows the mode table", () => {
    // A click at the end of the text, where a reference can go or the pointer ends, edits.
    let fire = {
      type: (e: TestView) => type(e, "2"),
      pointKey: (e: TestView) => press(e, "ArrowDown"),
      pointMouse: (e: TestView) => clickCell({row: 3, column: 3})(e.view),
      click: (e: TestView) => e.dispatch({selection: {anchor: e.state.doc.length},
                                          userEvent: "select.pointer"}),
      toggle: (e: TestView) => press(e, "F2"),
      hostEdit: (e: TestView) => e.dispatch({changes: {from: e.state.doc.length, insert: "9"}})
    }
    let table: [FormulaMode, TestApp, FormulaMode[]][] = [
      ["ready", excel, ["enter", "ready", "ready", "edit", "edit", "ready"]],
      ["enter", excel, ["enter", "point", "point", "edit", "edit", "enter"]],
      ["enter", googleSheets, ["edit", "point", "point", "edit", "edit", "enter"]],
      ["point", excel, ["enter", "point", "point", "edit", "edit", "enter"]],
      ["edit", googleSheets, ["edit", "edit", "point", "edit", "enter", "edit"]]
    ]
    let wrong: string[] = []
    for (let [mode, app, row] of table)
      Object.values(fire).forEach((event, i) => {
        let e = entry("=1+ ", {mode: mode == "point" ? "enter" : mode}, app)
        if (mode == "point") press(e, "ArrowDown")
        event(e)
        let name = `${mode} ${app == excel ? "excel" : "googleSheets"} + ${Object.keys(fire)[i]}`
        let got = `${formulaMode(e.state)}, pointer ${currentPointer(e.state) != null}`
        if (got != `${row[i]}, pointer ${row[i] == "point"}`) wrong.push(`${name} → ${got}`)
      })
    istJSON(wrong, [])
    let e = entry("=1+")
    press(e, "ArrowDown")
    ist(currentPointer(e.state.update({}).state), currentPointer(e.state))
    let edited = entry("=1", {mode: "ready"}, googleSheets)
    edited.dispatch({effects: setFormulaModeEffect.of("edit")})
    type(edited, "+")
    let typed = formulaMode(edited.state)
    clickCell({row: 3, column: 3})(edited.view)
    type(edited, "+")
    let clicked = formulaMode(edited.state)
    press(edited, "F2")
    type(edited, "+")
    istJSON([typed, clicked, formulaMode(edited.state)], ["edit", "enter", "enter"])
  })

  it("opens a pick list on Alt-ArrowDown", () => {
    let picked = entry("=")
    keys(picked, "ArrowDown", "Alt-ArrowDown")
    istJSON([press(picked, "ArrowLeft"), keys(picked, "ArrowDown")], [true, "=A2"])
    type(picked, "+")
    ist(keys(picked, "ArrowDown"), "=A2+A2")
    keys(picked, "Alt-ArrowDown")
    clickCell({row: 3, column: 3})(picked.view)
    istJSON([keys(picked, "ArrowDown", "Alt-ArrowDown", "F2"), press(picked, "ArrowLeft")], ["=A2+D5", false])
  })

  // As collaborative editing rebases a step over another's edit.
  it("keeps the pointer across a rebased edit", () => {
    let rebased = (concurrent: ChangeSpec) => {
      let e = entry("=1+")
      press(e, "ArrowDown")
      let {changes, effects, state, startState} = e.transactions[e.transactions.length - 1]
      let theirs = startState.changes(concurrent), after = theirs.map(changes, true)
      let result = startState.update({changes: theirs}).state.update({
        changes: changes.map(theirs),
        selection: EditorSelection.cursor(after.mapPos(state.selection.main.head)),
        effects: StateEffect.mapEffects(effects, after)
      }).state
      return [result.doc.toString(), currentPointer(result)?.from ?? null, formulaMode(result)]
    }
    istJSON(rebased({from: 0, insert: "  "}), ["  =1+A2", 5, "point"])
    istJSON(rebased({from: 3, insert: "9"}), ["=1+9A2", null, "enter"])
  })

  it("points only where an operand can start", () => {
    let can = (doc: string, config: TestConfig = {}) =>
      clickCell({row: 0, column: 0})(entry(doc, {}, config).view)
    istJSON(["=", "=1 + ", "=SUM(", "=SUM(A1, |)", "=SUM(|,A1)", "=A1:", "=-", "=A1>=", "=(", "=@",
             "{=", "=IF(A1>,", "=SUM(1,,", "=#REF!A1 ", "=T[Item] ", "=1 "].filter(doc => !can(doc)), [])
    istJSON(["", "abc", "=A1", "=SU", '="a+', "=1", "=SUM(|A1)", "=A1%", "=1+|2", "=1+2)+", "=A2.[",
             "=(#REF!A1):", "=SUM(#REF!A1:+", "=SUM(#REF!A1:{", "=SUM(.(", "=:.(", "=T[[Item],",
             "=[1]#REF! ", "=SUM({,"].filter(doc => can(doc)), [])
    istJSON(["=A1:", "=SUM(A1 "].filter(doc => can(doc, {dialect: googleSheetsDialect})), [])
    let selected = entry("=SUM(1, 2)", {commit: () => true}, excel)
    selected.dispatch({selection: {anchor: 5, head: 6}})
    ist(press(selected, "ArrowRight"), false)
  })

  it("moves within the grid's and the host's bounds", () => {
    let e = entry("=SUM(|)", {maxRows: 4, maxColumns: 3}, {origin: {row: 1, column: 1}},
                  keymap.of(defaultKeymap))
    ist(keys(e, "ArrowDown", "ArrowRight", "End", "ArrowRight", "ArrowDown", "ArrowDown"), "=SUM(C4)")
    let pointer = currentPointer(e.state)
    istJSON([pointer?.from, pointer?.to, pointer?.text, pointer?.head.row?.index, pointer?.head.column?.index,
             pointer?.colorIndex], [5, 7, "C4", 3, 2, 0])
    let range = entry("=", {}, {origin: {row: 2, column: 2}})
    ist(keys(range, "ArrowUp", "Shift-ArrowUp", "Shift-ArrowLeft"), "=B1:C2")
    ist(keys(range, "Shift-ArrowDown", "Shift-ArrowDown", "ArrowRight"), "=D2")
    let edges = entry("=", {maxRows: 20, maxColumns: 8}, {origin: {row: 2, column: 2}})
    ist(keys(edges, "Mod-ArrowDown", "Shift-Mod-ArrowRight"), "=C20:H20")
    ist(keys(edges, "Mod-ArrowUp", "ArrowDown", "Shift-Home"), "=A2:C2")
    ist(keys(edges, "Ctrl-Home", "F4", "Ctrl-Home"), "=A1")
    ist(keys(entry("=", {}, googleSheets), "Mod-ArrowRight"), "=ZZZ1")
    let appended = entry("=", {mode: "edit"}, numbers)
    keys(appended, "Alt-ArrowDown", "Shift-Alt-ArrowDown")
    clickCell({row: 3, column: 3})(appended.view)
    clickCell({row: 0, column: 0}, {table: "Q1-Sales"})(appended.view)
    ist(appended.state.doc.toString(), "=A2+A1:A2+D4")
    let spacedArgument = entry("=SUM(1 ", {}, numbers)
    clickCell({row: 1, column: 1})(spacedArgument.view)
    ist(spacedArgument.state.doc.toString(), "=SUM(1 ,B2")
    let spaced = entry("=", {}, withOptions(numbers, {sheets: ["Sheet 1 ", "Sheet 2"], sheet: "Sheet 2"}))
    clickCell({row: 1, column: 1}, {sheet: "Sheet 1 ", table: "T"})(spaced.view)
    clickCell({row: 1, column: 1}, {sheet: "Sheet 1 "})(spaced.view)
    ist(spaced.state.doc.toString(), "=")
    let tabled = entry("=", {}, withOptions(numbers, {sheets: ["Sheet 1", "Sheet 2"], sheet: "Sheet 1", table: "Table 1",
      tables: ["Table 2", "Table 1"].map(name => ({name, columns: [], sheet: "Sheet 2"}))}))
    clickCell({row: 1, column: 1}, {sheet: "Sheet 2"})(tabled.view)
    clickCell({row: 1, column: 1}, {sheet: "Sheet 2", table: "Table 1"})(tabled.view)
    ist(tabled.state.doc.toString(), "=Sheet 2::Table 2::B2+Sheet 2::Table 1::B2")
    let data = entry("=", {maxRows: 10, filled: (_, {row, column}, {sheet}) => sheet == "Sheet2" ? !column && row == 5
      : column == 1 ? [1, 2, 3, 6].includes(row) : column > 3 && row == 1},
      {origin: {row: 1, column: 4}, sheet: "Sheet1", sheets: ["Sheet1", "Sheet2"]})
    istJSON(["Mod-ArrowLeft", "Mod-ArrowRight", "Mod-ArrowLeft", "Mod-ArrowUp", "Mod-ArrowDown", "Mod-ArrowDown",
             "Shift-Mod-ArrowDown", "Shift-Mod-ArrowDown", "Ctrl-PageDown", "Mod-ArrowDown", "Mod-ArrowDown"]
      .map(key => keys(data, key)),
      ["=B2", "=E2", "=B2", "=B1", "=B2", "=B4", "=B4:B7", "=B4:B10", "=B4:B10", "=Sheet2!A1", "=Sheet2!A6"])
    let unbounded = entry("=", {maxRows: Infinity, filled: (_, {row, column}) => !column && row == 9}, {origin: {row: 19, column: 0}})
    ist(keys(unbounded, "Mod-ArrowUp"), "=A10")
    // A host's size or move that is no whole cell is clamped.
    ist(keys(entry("=", {move: () => ({row: Number.NaN, column: 1.4})}), "ArrowDown"), "=B1")
    let unsized = entry("=", {maxRows: () => Number.NaN, maxColumns: 2.5})
    clickCell({row: 5, column: 5})(unsized.view)
    ist(unsized.state.doc.toString(), "=B6")
  })

  it("moves from the last click even when a whole column or row reads the same", () => {
    let col = entry("="), row = entry("=")
    for (let e of [col, row]) clickCell({row: 6, column: 5})(e.view)
    ist(keys(col, "Ctrl-Space"), "=F:F")
    clickCell({row: 11, column: 5}, {kind: "columns"})(col.view)
    ist(col.state.doc.toString(), "=F:F")
    ist(keys(col, "ArrowDown"), "=F13")
    ist(keys(row, "Shift-Space"), "=7:7")
    clickCell({row: 6, column: 8}, {kind: "rows"})(row.view)
    ist(row.state.doc.toString(), "=7:7")
    ist(keys(row, "ArrowRight"), "=J7")
  })

  it("points at whole columns and rows", () => {
    let e = entry("=SUM(|)", {maxRows: 100, maxColumns: 26})
    ist(keys(e, "ArrowDown", "Ctrl-Space"), "=SUM(A:A)")
    let pointer = currentPointer(e.state)
    ist(`${pointer?.kind} ${pointer?.range.startRow}:${pointer?.range.endRow}`, "columns 0:Infinity")
    ist(keys(e, "ArrowRight", "Shift-ArrowRight", "F4"), "=SUM($B:$C)")
    ist(keys(e, "Shift-Space", "Shift-ArrowDown"), "=SUM(2:3)")
    ist(keys(e, "ArrowRight"), "=SUM(C2)")
    let header = entry("=SUM(|)")
    clickCell({row: 0, column: 0}, {kind: "columns"})(header.view)
    clickCell({row: 4, column: 2}, {extend: true})(header.view)
    ist(header.state.doc.toString(), "=SUM(A:C)")
  })

  // A formula moves between products, so a sheet named like a reference in any of them is quoted in all.
  it("quotes sheet names that read as references", () => {
    let names = ["Sheet1", "Q1 Sales", "It's", "A1", "XFE1", "ZZZ1", "R1C1", "R2", "C3", "TRUE", "2024"]
    let readsAsReference = (name: string) =>
      [excelDialect, googleSheetsDialect, {...excelDialect, referenceStyle: "R1C1" as const}].some(dialect => {
        let formula = parser.configure(parserConfig(dialect)).parse(`=${name}`).topNode.firstChild?.nextSibling
        return !!formula && formula.name != "Name" && formula.name != "Boolean"
      })
    let wrong: string[] = []
    for (let app of [excel, googleSheets])
      for (let name of names)
        for (let asked of [name, name.toLowerCase()]) {
          let e = entry("=", {}, withOptions(app, {sheets: names}))
          clickCell({row: 0, column: 0}, {sheet: asked})(e.view)
          let text = e.state.doc.toString()
          let mustQuote = readsAsReference(name) || /[ ']/.test(name)
          if (errorCount(e.state) || parseReference(text)?.sheet != name || text.startsWith("='") != mustQuote)
            wrong.push(`${asked} → ${text}`)
        }
    istJSON(wrong, [])
  })

  it("moves to other sheets", () => {
    let sheets = ["Sheet1", "Prices", "Q1 Sales"]
    let e = entry("=", {}, {sheet: "Sheet1", sheets, origin: {row: 4, column: 2},
                            activeCells: {prices: {row: 1, column: 1}}})
    istJSON([keys(e, "ArrowDown", "ArrowDown", "Ctrl-PageDown"), pointerSheet(e.state)], ["=C7", "Prices"])
    ist(keys(e, "ArrowDown", "ArrowDown"), "=Prices!B3")
    ist(keys(e, "Ctrl-PageUp", "ArrowDown"), "=Sheet1!C8")
    let typed = entry("=1+Prices!", {}, {sheet: "Sheet1", sheets})
    istJSON([pointerSheet(typed.state), keys(typed, "ArrowDown")], ["Prices", "=1+Prices!A2"])
    let through = entry("=SUM(|)", {}, {sheet: "Sheet1", sheets})
    istJSON([keys(through, "ArrowDown", ...Array(3).fill("Shift-Ctrl-PageDown")),
             press(through, "Ctrl-PageDown")],
            ["=SUM('Sheet1:Q1 Sales'!A2)", true])
    let toSheets = [sheetSetup({...googleSheets.spreadsheet, sheet: "Sheet1", sheets}, googleSheets.extensions)]
    ist(currentPointer(through.state.update({effects: StateEffect.reconfigure.of(toSheets)}).state), null)
    ist(keys(through, "Ctrl-PageUp", "Shift-Ctrl-PageUp"), "=SUM(Sheet1:Prices!A1)")
    let grids = entry("=SUM(|)", {}, {sheet: "Sheet1", sheets})
    clickCell({row: 0, column: 0}, {sheet: "Prices"})(grids.view)
    clickCell({row: 2, column: 1}, {sheet: "Prices", extend: true})(grids.view)
    ist(grids.state.doc.toString(), "=SUM(Prices!A1:B3)")
    clickCell({row: 4, column: 4}, {sheetTo: "Sheet1", extend: true})(grids.view)
    ist(grids.state.doc.toString(), "=SUM(Sheet1!E5)")
    // A range across sheets goes on from either end.
    let spanned = entry("=SUM(", {}, {sheet: "Sheet1", sheets})
    clickCell({row: 1, column: 1}, {sheet: "Prices", sheetTo: "Q1 Sales"})(spanned.view)
    ist(keys(spanned, "ArrowDown"), "=SUM('Prices:Q1 Sales'!B3")
    clickCell({row: 3, column: 3}, {sheet: "Q1 Sales", extend: true})(spanned.view)
    ist(spanned.state.doc.toString(), "=SUM('Prices:Q1 Sales'!B3:D4")
    let unlisted = entry("=", {}, {sheet: "Sheet1", sheets})
    clickCell({row: 1, column: 1}, {sheet: "Sheet1", sheetTo: "Sheet9"})(unlisted.view)
    ist(unlisted.state.doc.toString(), "=Sheet1:Sheet9!B2")
    let alt = entry("=", {}, withOptions(googleSheets, {sheet: "Sheet1", sheets}))
    let last = keys(alt, "ArrowDown", "Alt-ArrowDown") && alt.transactions[alt.transactions.length - 1]
    let announced = last && last.effects
      .filter(effect => effect.is(EditorView.announce)).map(effect => effect.value)
    istJSON([alt.state.doc.toString(), announced, keys(alt, "ArrowDown")], ["=A3", ["A3", "Prices"], "=Prices!A2"])
    clickCell({row: 2, column: 2}, {sheet: "Sheet1"})(alt.view)
    istJSON([alt.state.doc.toString(), keys(alt, "ArrowDown")], ["=C3", "=C4"])
  })

  it("handles clicks", () => {
    let commits: unknown[] = [], commit = (_: unknown, step: CommitStep) => commits.push(step.to) > 0
    let e = entry("=SUM(|)", {mode: "edit", commit}, {sheet: "Sheet1"})
    let click = (cell: CellPosition, options?: Parameters<typeof clickCell>[1]) =>
      (clickCell(cell, options)(e.view), e.state.doc.toString())
    ist(click({row: 1, column: 1}, {sheet: "sheet1", add: true}), "=SUM(B2)")
    ist(click({row: 4, column: 3}, {extend: true}), "=SUM(B2:D5)")
    ist(click({row: 0, column: 0}, {add: true}), "=SUM(B2:D5,A1)")
    ist(click({row: 0, column: 2}, {kind: "columns"}), "=SUM(B2:D5,C:C)")
    istJSON([click({row: 2, column: 0}, {kind: "rows"}),
             click({row: 3, column: 1}, {extend: true})],
            ["=SUM(B2:D5,3:3)", "=SUM(B2:D5,3:4)"])
    // Google Sheets commits rather than replace a selected reference.
    for (let app of [excel, googleSheets]) for (let [doc, text] of [["=(", "=(A1,C3"], ["=A1+", "=A1+A1,C3"]]) {
      let added = entry(doc, {}, app)
      clickCell({row: 0, column: 0})(added.view)
      clickCell({row: 2, column: 2}, {add: true})(added.view)
      ist(added.state.doc.toString(), text)
    }
    for (let [app, text] of [[excel, "=C3+1"], [googleSheets, "=Sheet2!A1+1"]] as const) {
      let selected = entry("=Sheet2!A1+1", {commit}, app)
      selected.dispatch({selection: {anchor: 8, head: 10}, userEvent: "select.pointer"})
      clickCell({row: 2, column: 2})(selected.view)
      ist(selected.state.doc.toString(), text)
    }
    // A click finishes a range from a qualified cell, and keeps a typed prefix naming Excel's own sheet.
    let tabled = withOptions(numbers, {sheets: ["Sheet 2"], sheet: "Sheet 1", table: "Table 1",
      tables: [{name: "Table 2", columns: [], sheet: "Sheet 2"}]})
    let colon = entry("=Table 2::B2:", {}, tabled)
    clickCell({row: 3, column: 2}, {sheet: "Sheet 2", table: "Table 2"})(colon.view)
    ist(colon.state.doc.toString(), "=Sheet 2::Table 2::B2:C4")
    istJSON(currentPointer(colon.state)?.range, {startRow: 1, startColumn: 1, endRow: 3, endColumn: 2})
    ist(keys(entry("=Table 2::B2:", {}, tabled), "Alt-ArrowDown"), "=Table 2::B2")
    let own = entry("=Sheet1!", {}, {sheet: "Sheet1", sheets: ["Sheet1"]})
    clickCell({row: 1, column: 1}, {sheet: "Sheet1"})(own.view)
    ist(own.state.doc.toString(), "=Sheet1!B2")
    let typed = entry("=SU", {commit})
    istJSON([clickCell({row: 1, column: 1})(typed.view), commits], [true, [{row: 2, column: 2}, {row: 1, column: 1}]])
    ist(clickCell({row: 0, column: 0})(entry("=", {commit, navigate: commit, mode: "ready"}).view), false)
  })

  it("lets the host place steps and write references", () => {
    let e = entry("=", {
      move: (_state, from, by) => by.jump ? {row: 5, column: from.column}
        : {row: from.row + 2 * by.rows, column: from.column},
      formatReference: (_state, ref) => ref.text == "A5" ? "Orders[Sales]" : null
    })
    ist(keys(e, "ArrowDown"), "=A3")
    ist(keys(e, "Shift-Mod-ArrowDown"), "=A3:A6")
    ist(keys(e, "ArrowDown"), "=Orders[Sales]")
    let pointer = currentPointer(e.state)
    istJSON([pointer?.text, pointer?.from, pointer?.to], ["Orders[Sales]", 1, 14])
    let sized = entry("=", {maxRows: (_state, sheet) => sheet == "Prices" ? 3 : 100}, {sheets: ["Prices"]})
    clickCell({row: 50, column: 0}, {sheet: "Prices"})(sized.view)
    ist(sized.state.doc.toString(), "=Prices!A3")
  })

  it("cycles $ signs with F4", () => {
    let cycled = (doc: string, config: TestConfig = {}, times = 1) =>
      keys(entry(doc, {}, config), ...Array(times).fill("F4"))
    ist(cycled("=SUM($A1:B$2|)"), "=SUM($A1:$B2)")
    ist(cycled("=SUM($A1:B$2|)", {dialect: googleSheetsDialect}), "=SUM(A1:$B2)")
    ist(cycled("=Sheet2!C3|+1", {}, 2), "=Sheet2!C$3+1")
    ist(cycled("=SUM(A:B|)", {}, 2), "=SUM(A:B)")
    ist(cycled("=SUM(A2:A|)", {dialect: googleSheetsDialect}), "=SUM($A$2:$A)")
    ist(cycled("=R[1]C[1]|+1", {referenceStyle: "R1C1", origin: {row: 1, column: 1}}), "=R3C3+1")
    ist(keys(entry("=SUM(B|)", {}, numbers), "Mod-k"), "=SUM($B)")
    let all = entry("=#REF!A1+$A1!B1+B2:C3", {mode: "edit"})
    all.dispatch({selection: {anchor: 0, head: 21}})
    ist(keys(all, "F4"), "=#REF!A1+$A1!B1+$B$2:$C$3")
    let r1c1 = entry("=", {}, withOptions(googleSheets, {referenceStyle: "R1C1", origin: {row: 4, column: 2}}))
    ist(keys(r1c1, "ArrowUp", "F4", "Shift-ArrowRight"), "=R4C3:R4C4")
    ist(keys(r1c1, "F4"), "=R4C:R4C[1]")
    let sheetsInExcel = withOptions(googleSheets, {dialect: {...GoogleSheets.spec, ...excelDialect}})
    let repointed = entry("=SUM(A1.:.B2", {}, sheetsInExcel)
    ist(keys(repointed, "F2", "Shift-ArrowDown"), "=SUM(A1.:.B3")
    ist(keys(testView("=A1", [Excel.language, pointing({mode: "enter"})]), "F4"), "=$A$1")
    let typed = entry("", {mode: "edit"}, {}, history())
    type(typed, "=A1")
    keys(typed, "F4")
    type(typed, "+")
    istJSON([1, 2].map(() => undo(typed.view) && typed.state.doc.toString()), ["=$A$1", "=A1"])
  })

  it("points at a function's parameters in Numbers", () => {
    let ended = 0
    let accepted = (extensions: Extension = [], app = numbers, name = "SUM") => {
      let e = entry(`=${name.slice(0, 2)}`, {commit: () => ++ended > 0, cancel: () => ++ended > 0}, app, extensions)
      let {from, options} = completeAt(e.state, 3)!, fn = options.find(option => option.label == name)!
      if (typeof fn.apply == "function") fn.apply(e.view, fn, from, 3)
      return e
    }
    let pointed = accepted([], numbers, "IF")
    clickCell({row: 1, column: 1})(pointed.view)
    ist(keys(pointed, "Tab", "Alt-ArrowDown"), "=IF(B2, A2, value_if_false)")
    istJSON([press(accepted(), "Escape"), ended], [true, 1])
    let sheets = entry("=SUM(", {}, googleSheets)
    snippet("#{a}, #{b}")(sheets.view, null, 5, 5)
    istJSON([press(sheets, "Escape"), hasNextSnippetField(sheets.state)], [true, false])
    let cleared = accepted(snippetKeymap.of([{key: "Tab", run: clearSnippet}]))
    press(cleared, "Tab")
    let {main} = cleared.state.selection
    istJSON([cleared.state.sliceDoc(main.from, main.to), ended], ["value1", 1])
    let braces = withOptions(numbers, {functions: [{name: "BRACE", parameters: [{name: "{x}"}]}]})
    ist(accepted([], braces, "BRACE").state.doc.toString(), "=BRACE(x)")
    let repeated = withOptions(numbers, {functions: [{name: "DUP", parameters: [{name: "n"}, {name: "n"}]}]})
    let dup = accepted([], repeated, "DUP")
    type(dup, "7")
    press(dup, "Tab")
    let field = dup.state.selection.main
    istJSON([dup.state.doc.toString(), dup.state.sliceDoc(field.from, field.to)], ["=DUP(7, n)", "n"])
  })

  it("undoes one decision at a time", () => {
    let undone = (e: TestView, times = 1) => Array.from({length: times}, () => undo(e.view) && e.state.doc.toString())
    let typed = (text: string, ...names: string[]) => {
      let e = entry("", {}, {}, history())
      type(e, text)
      keys(e, ...names)
      return e
    }
    let e = typed("=SUM(", "ArrowDown", "ArrowDown")
    type(e, "+")
    press(e, "ArrowDown")
    istJSON([undone(e), formulaMode(e.state)], [["=SUM(A3+"], "enter"])
    // Typing groups as history groups it, and a pick is one step however long it takes.
    let grouped = typed("=1")
    type(grouped, "+2")
    istJSON(undone(grouped), [""])
    istJSON(undone(typed("=SUM(", "ArrowDown", "Shift-ArrowDown", "ArrowRight")), ["=SUM("])
    // Typing ends a pick, so the next pick is a step of its own.
    let ended = typed("=", "ArrowDown")
    type(ended, "+")
    keys(ended, "ArrowDown")
    istJSON(undone(ended, 2), ["=A2+", "=A2"])
    // Consecutive cycles of one reference are one step, after the pick's.
    istJSON(undone(typed("=", "ArrowDown", "F4", "F4"), 2), ["=A2", "="])
    let completed = typed("=SU")
    let {from, options} = completeAt(completed.state, 3)!, sum = options.find(option => option.label == "SUM")!
    if (typeof sum.apply == "function") sum.apply(completed.view, sum, from, 3)
    istJSON(undone(completed), ["=SU"])
    // Redo restores the pointer, which the next arrow moves.
    let redone = typed("=", "ArrowDown", "ArrowDown")
    undo(redone.view)
    redo(redone.view)
    ist(keys(redone, "ArrowDown"), "=A4")
    // At the start of the entry, undo keeps the key from a grid around it.
    istJSON([press(entry(""), "Mod-z"), press(entry("", {mode: "ready"}), "Mod-z")], [true, false])
  })
})
