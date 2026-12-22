import {Completion, CompletionContext, CompletionResult} from "@codemirror/autocomplete"
import {history, undo} from "@codemirror/commands"
import {Language, language, LanguageSupport, matchBrackets, MatchResult, syntaxTree} from "@codemirror/language"
import {Compartment, EditorState, Extension, StateEffect, Transaction} from "@codemirror/state"
import {Command, EditorView, keymap, ViewUpdate} from "@codemirror/view"
import ist from "ist"
import {SignatureContext, signatureHelp, SignatureResult} from "codemirror-parameter-hints"
import {clickCell, closedFormula, commitFormula, cursorFormulaStart, entryHistoryKeymap, Excel, excelKeymap,
        formulaContext, currentPointer, formulaReferences, GoogleSheets, googleSheetsKeymap, ifOperand, moveReference,
        needsFormulaRefresh, numbersKeymap, pointing, referenceHighlighting, renderBracketMatch, SpreadsheetDialect, spreadsheet,
        spreadsheetLanguage, spreadsheetLinter, toggleFormulaMode, toggleFormulaModeAndPoint, type CellRange,
        __test} from "codemirror-spreadsheet"
import {commaDecimalSeparators, googleSheetsDialect, numbersDialect} from "lezer-spreadsheet"
import {applyCompletion, completeAt, completionResults, excel as excelApp, functions, sheetSetup,
        TestConfig} from "./editor.js"
import {istJSON, stateOf, TestView, testView} from "./view.js"

const {formulaSignature} = __test

function stateFor(doc: string, config: TestConfig = {}, extensions: Extension = signatureHelp()) {
  return stateOf(doc, [sheetSetup({functions, ...config}), extensions])
}

// The label, active parameter and start of the call at the caret.
function hint(doc: string, config: TestConfig = {}) {
  let state = stateFor(doc, config)
  let result = formulaSignature(new SignatureContext(state, state.selection.main.head, false)) as SignatureResult | null
  return result && [result.signatures[0].label, result.signatures[0].activeParameter, result.from]
}

function complete(doc: string, config: TestConfig = {}, explicit = false) {
  let state = stateFor(doc, config)
  return completeAt(state, state.selection.main.head, explicit)
}

function labels(result: CompletionResult | null, type?: string) {
  return (result?.options ?? []).filter((o: Completion) => !type || o.type == type).map(o => o.label)
}

describe("spreadsheet", () => {
  it("shows host-provided parameter type labels", () => {
    let functions = [{name: "SUM", parameters: [{name: "value1", type: "number"},
                                               {name: "value2", type: "number", repeating: true}]}]
    istJSON(hint("=SUM(1,", {functions}), ["SUM(value1: number, ...value2: number)", 1, 1])
  })

  it("keeps a dialect's functions and language data when configuring its parser", () => {
    let base = SpreadsheetDialect.define({...GoogleSheets.spec, functions: [{name: "MYFUNC"}]})
    let dialect = base.configureLanguage({}, "custom")
    ist(EditorState.create({extensions: dialect}).facet(language)?.name, "custom")
    ist(base.language.name, "spreadsheet")
    let state = stateOf("=MY", spreadsheet({dialect}))
    istJSON(labels(completeAt(state, 3)), ["MYFUNC"])
  })

  it("parses the base language as Excel does", () => {
    let tree = (language: Language) => language.parser.parse("=A1:B").toString()
    ist(tree(spreadsheetLanguage), tree(Excel.language))
  })

  it("takes the dialect from its extension rather than its language", () => {
    let configured = new LanguageSupport(GoogleSheets.language.configure({}))
    ist(closedFormula(stateOf("=SUM((1", [configured, GoogleSheets.extension])), "=SUM((1))")
  })

  it("binds the keys of the app whose editing a dialect follows", () => {
    let dialect = SpreadsheetDialect.define({editing: "numbers"})
    let state = EditorState.create({extensions: [spreadsheet({dialect}), pointing()]})
    ist(state.facet(keymap).includes(numbersKeymap))
    let unbound = EditorState.create({extensions: [spreadsheet({dialect}), pointing({defaultKeymap: false})]})
    ist(unbound.facet(keymap).length, 0)
    let either = EditorState.create({extensions: [spreadsheet({dialect}), pointing({defaultKeymap: true}),
                                                   pointing({defaultKeymap: false})]})
    ist(either.facet(keymap).length, 0)
    ist.throws(() => SpreadsheetDialect.define({editing: "lotus" as "excel"}), /Unknown editing/)
  })

  it("binds each key once", () => {
    let parts = [spreadsheet(), pointing(), signatureHelp()]
    let bound = (extensions: Extension) => EditorState.create({extensions}).facet(keymap).flat().length
    ist(bound([parts, parts]), bound(parts))
  })

  it("leaves the key to the next binding where a command doesn't apply", () => {
    let toggles: Command[] = [toggleFormulaMode, toggleFormulaModeAndPoint]
    let commands = [excelKeymap, googleSheetsKeymap, numbersKeymap, entryHistoryKeymap].flat()
      .flatMap(binding => [binding.run, binding.shift]).filter(run => run != null)
      .concat(commitFormula, cursorFormulaStart, clickCell({row: 1, column: 1}))
    // Commands taking the key and transactions they dispatch, other than F2's outside read-only, in
    // entries where each applies, as after `Sheet1!` or on a pointer.
    let outcome = (extensions: Extension, readOnly = false) => {
      let taken = 0, dispatched = 0
      for (let doc of ["=SUM(A1,1+", "=A1", "=A1+Sheet1!", "=1+"]) for (let run of commands) {
        if (toggles.includes(run) && !readOnly) continue
        let view = testView(doc, [extensions, formulaContext({sheets: ["Sheet1", "Sheet2"]})])
        if (doc == "=1+") clickCell({row: 1, column: 1})(view.view)
        let state = view.state.update({effects: StateEffect.appendConfig.of(EditorState.readOnly.of(readOnly))}).state
        let dispatch = (tr: Transaction) => { if (tr.docChanged || tr.effects.length) dispatched++ }
        if (run({state, dispatch} as EditorView)) taken++
      }
      return [taken, dispatched]
    }
    let host = {mode: "enter" as const, commit: () => true, navigate: () => true, cancel: () => true}
    istJSON([outcome([]), outcome([spreadsheet(), pointing()]), outcome([spreadsheet(), pointing(host)], true)[1]],
            [[0, 0], [0, 0], 0])
  })

  it("marks unmatched closing brackets", () => {
    let marks = (doc: string, match?: MatchResult) => {
      let state = EditorState.create({doc, extensions: spreadsheet()})
      return renderBracketMatch(match ?? matchBrackets(state, doc.length, -1)!, state)
        .map(mark => [mark.from, mark.value.spec.class])
    }
    istJSON(marks("=SUM(1", {start: {from: 4, to: 5}, matched: false}), [])
    istJSON(marks("=SUM(1)"), [[6, "cm-matchingBracket"], [4, "cm-matchingBracket"]])
    istJSON(marks("=SUM(1))"), [[7, "cm-nonmatchingBracket"]])
  })

  it("completes where an operand can go", () => {
    let sum = complete("=SU")?.options.find(o => o.label == "SUM")
    ist(`${sum?.type} ${sum?.detail}`, "function (value1, ...value2)")
    ist(complete("=SUM(A1, MA|)")?.from, 9)
    let few = {functions: [{name: "SUMX2MY2"}, {name: "SQRT"}, {name: "ABS"}, {name: "COLUMN"}],
               sheets: ["Sheet1", "My Sheet"], tables: [{name: "T", columns: ["Sales"]}]}
    istJSON(["=1e", "=SUM(", "=S22", "=1su", "=A1#", "Su", " =Su", "='C:\\Reports\\Book.xlsx|'!Total",
             "='C:\\Reports]|'!Total"]
      .filter(doc => complete(doc, few) != null), [])
    istJSON(labels(complete("=LOG1")), ["LOG10"])
    istJSON(labels(complete("=", {functions: []}, true), "constant"), ["TRUE", "FALSE"])
    istJSON(labels(complete("=#", {dialect: {errors: ["#N/D"]}})), ["#N/D", "#REF!"])
    let workbook = {sheets: ["Sheet1", "My Sheet"], names: ["TaxRate", "Rate"]}
    istJSON([labels(complete("=", workbook, true), "namespace"), labels(complete("=Sheet1!T", workbook))],
            [["Sheet1", "My Sheet"], ["TaxRate"]])
    istJSON(["='My", "='My|'", "='My|'!A1", "=SUM('My|')"]
      .map(doc => labels(complete(doc, workbook))), Array(4).fill(["My Sheet"]))
    istJSON(labels(complete("=ผลิ", {names: ["ผลิต"]}, true), "variable"), ["ผลิต"])
    istJSON(labels(complete("=LET(rate,TaxRate,", workbook, true), "variable"), ["rate", "TaxRate"])
    istJSON(labels(complete("=LAMBDA(x,[y],x+SUM(", {}, true), "variable"), ["x", "y"])
    let tables = [{name: "Orders", columns: ["Item", "Sales"]}]
    let orders = complete("=SUM(Orders[", {tables}), columns = labels(orders)
    ist(orders?.from, 12)
    ist(columns.includes("Sales") && columns.includes("#This Row"))
    istJSON(labels(complete("=Orders[a'#", {tables: [{name: "Orders", columns: ["a#b"]}]})), ["a'#b"])
    ist(!labels(complete("=SUM(Orders[", {tables, dialect: GoogleSheets})).includes("#This Row"))
    ist(complete("=[@Sa", {tables, table: "Orders"})?.from, 3)
    let sorted = {name: "sorted", values: ["TRUE", {value: "FALSE", description: "Exact match"}, "0.5"]}
    let find = {functions: [{name: "FIND", parameters: [{name: "key"}, sorted]}]}
    istJSON(complete("=FIND(A1,", find)?.options.map(o => [o.label, o.detail]),
            [["TRUE", undefined], ["FALSE", "Exact match"], ["0.5", undefined]])
    istJSON(labels(complete("=FIND(A1;", {...find, dialect: commaDecimalSeparators})), ["TRUE", "FALSE", "0,5"])
    let server = spreadsheetLanguage.data.of({autocomplete: () => ({from: 1, options: [{label: "Supplier"}]})})
    ist(labels(completeAt(stateFor("=S", {dialect: GoogleSheets}, server), 2)).includes("Supplier"))
  })

  it("limits a host source to operands", async () => {
    let source = ifOperand(() => ({from: 1, options: [{label: "Sales2"}, {label: "S2Total"}]}))
    let offered = (doc: string, explicit = false) =>
      source(new CompletionContext(stateFor(doc), doc.length, explicit)) as CompletionResult | null
    istJSON([offered("=\"S"), offered("=1")], [null, null])
    istJSON([labels(offered("=S")), labels(offered("=S2"))], [["Sales2", "S2Total"], ["S2Total"]])
    let later = ifOperand(async () => ({from: 1, options: [{label: "Sales2"}]}))
    ist(await later(new CompletionContext(stateFor("=S2"), 3, false)), null)
  })

  it("keeps a host source's commit characters and asks it again as the word changes", async () => {
    let state = stateFor("=Sa", {dialect: GoogleSheets})
    let source = ifOperand(() => ({
      from: 1, options: [{label: "Sales"}, {label: "Cost"}], commitCharacters: ["."], validFor: /\w*/
    }))
    let result = (await source(new CompletionContext(state, 3, false)))!
    istJSON([labels(result), result.commitCharacters, result.validFor ?? result.update ?? null],
            [["Sales"], ["."], null])
  })

  it("applies a completion in place", () => {
    let accepted = (doc: string, label: string, config: TestConfig = {}) => {
      let state = stateFor(doc, config)
      let result = completionResults(state, state.selection.main.head, true)
        .find(r => r?.options.some(o => o.label == label))
      let option = result?.options.find(o => o.label == label)
      return result && option ? applyCompletion(state, result, option).apply(state.doc).toString()
        : `no ${label}`
    }
    let sheet = (sheets: string[]) => ({sheets})
    let tables = {tables: [{name: "T", columns: ["Item", "Net Sales", "Tax #1", "It's", "@x"]}]}
    let comma = {...googleSheetsDialect, ...commaDecimalSeparators}
    let numbersSheets = {dialect: numbersDialect, sheets: ["Sheet 2"]}
    let cases: [string, string, TestConfig, string][] = [
      ["=", "Sheet1", sheet(["Sheet1"]), "=Sheet1!"],
      ["='Bob''", "Bob''s", sheet(["Bob's"]), "='Bob''s'!"],
      ["='[1]She", "Sheet1", sheet(["Sheet1"]), "='[1]Sheet1'!"],
      ["='Sheet 1:Sh", "Sheet 3", sheet(["Sheet 1", "Sheet 3"]), "='Sheet 1:Sheet 3'!"],
      ["=She|!A1", "Sheet1", sheet(["Sheet1"]), "=Sheet1!A1"],
      ["='Sh|'!A1", "Sheet 1", sheet(["Sheet 1"]), "='Sheet 1'!A1"],
      ["=T[", "Tax '#1", tables, "=T[[Tax '#1]]"],
      ["=T[It", "It''s", tables, "=T[[It''s]]"],
      ["=T[@", "Net Sales", tables, "=T[@[Net Sales]]"],
      ["=T[[Item]:[", "Net Sales", tables, "=T[[Item]:[Net Sales]"],
      ["=T[", "'@x", tables, "=T['@x]"],
      ["=Or", "Orders", {dialect: numbersDialect, tables: [{name: "Orders", columns: []}]}, "=Orders::"],
      ["=She", "Sheet 2", {...numbersSheets, tables: [{name: "Table 1", columns: [], sheet: "Sheet 2"}]},
       "=Sheet 2::Table 1::"],
      ["=She", "Sheet 2", numbersSheets, "no Sheet 2"],
      ["=SU| (A1)", "SUM", {}, "=SUM (A1)"],
      ["={TaxR|\\1}", "TaxRate", {dialect: comma, names: ["TaxRate"]}, "={TaxRate\\1}"],
      ["={1;a", "a\\b", {dialect: comma, names: ["a\\b"]}, "no a\\b"],
      ["=SUM(1.NO", "NORM.DIST", {dialect: {...commaDecimalSeparators, argumentSeparator: "."},
                                functions: [{name: "NORM.DIST"}]}, "no NORM.DIST"],
    ]
    istJSON(cases.map(([doc, label, config]) => accepted(doc, label, config)), cases.map(c => c[3]))
  })

  it("closes open brackets and strings", () => {
    let closed = (doc: string) => closedFormula(stateOf(doc, spreadsheet({dialect: GoogleSheets})))
    ist(closed('=IF(A1,"(a",SUM(1'), '=IF(A1,"(a",SUM(1))')
    ist(closed("{=SUM((A1,B1"), "{=SUM((A1,B1))}")
    ist(closed("=SUM(Orders[[#This Row],[Sales"), "=SUM(Orders[[#This Row],[Sales]])")
    for (let doc of ["=SUM(A1)", "tea (", "=SUM({1,2)", "={1,2"]) ist(closed(doc), doc)
    let long = `=${"1+".repeat(2000)}NOW(`
    ist(closedFormula(stateFor(long)), `${long})`)
  })

  it("keys references by the cells they cover", () => {
    let refs = (doc: string, config?: TestConfig) => formulaReferences(stateFor(doc, config, referenceHighlighting()))
    istJSON(refs("=A1:B2+$B$2:a1+Sheet1!A1+'SHEET1'!A1+C3").map(r => r.colorIndex), [0, 0, 1, 1, 2])
    // An exclamation mark inside a workbook, sheet or column name ends no prefix.
    istJSON(["='[A!B]C'!A1+'[A]B!C'!A1+'[a!b]c'!$A$1", "=Table1[Net!USD]+Table2[Net!USD]+Table1[Net!USD]"]
      .map(doc => refs(doc).map(r => r.colorIndex)), [[0, 1, 0], [0, 1, 0]])
    istJSON(refs("=A1+sheet1!A1", {sheet: "Sheet1", sheets: ["Sheet1"]}).map(r => [r.sheet, r.colorIndex]),
            [["Sheet1", 0], ["Sheet1", 0]])
    istJSON(refs("=Rate+Missing+Rate", {names: ["Rate"]}).map(r => r.text), ["Rate", "Rate"])
    let names = [{name: "TaxRate", refersTo: "=Sheet1!$H$1"}]
    let dead = "=SUM(B:C)+SUM(A1:OFFSET(B2,1,0))+#REF!A1:OFFSET(C3,1,0)+[1]#REF!TaxRate+(#REF!A1):B2"
    istJSON(refs(dead, {names}).map(r => [r.text, r.kind]),
            [["B:C", "columns"], ["A1", "cell"], ["B2", "cell"], ["C3", "cell"]])
    istJSON(refs("=LET(TaxRate,2,TaxRate)+TaxRate+Table1[Amount]", {names})
      .map(r => [r.from, r.kind, r.range?.startColumn]), [[24, "name", 7], [32, "structured", undefined]])
    istJSON(refs("=SUM(R1C1:R[1]C3)", {referenceStyle: "R1C1", origin: {row: 4, column: 2}})[0].range,
            {startRow: 0, startColumn: 0, endRow: 5, endColumn: 2})
    istJSON(refs("=SUM(A2:A)", excelApp.spreadsheet).map(r => r.text), ["A2"])
    istJSON(refs("=SUM(R[-1])+C2", {referenceStyle: "R1C1", origin: {row: 4, column: 2}}).map(r => r.kind),
            ["rows", "columns"])
    // Each Numbers sheet has its own Table 1, and a table named alone is on the sheet the host gives it.
    let tables = [{name: "Table 1", sheet: "Sheet 2"}, {name: "Table 1", sheet: "Sheet 1"}, {name: "Table 2", sheet: "Sheet 2"}]
      .map(table => ({...table, columns: []}))
    let tabled = refs("=B2+Table 1::B2+Table 2::B2+Sheet 2::Table 1::B2",
                      {dialect: numbersDialect, sheet: "Sheet 1", sheets: ["Sheet 1", "Sheet 2"], table: "Table 1", tables})
    istJSON(tabled.filter(r => !tables.some(t => t.name == r.table && t.sheet == r.sheet)), [])
    istJSON(tabled.map(r => r.sheet), ["Sheet 1", "Sheet 1", "Sheet 2", "Sheet 2"])
    let state = stateFor("=A1+", {}, referenceHighlighting())
    ist(formulaReferences(state.update({changes: {from: 4, insert: "1"}}).state), formulaReferences(state))
    let doc = `=SUM(${Array.from({length: 2040}, (_, i) => `A${i + 1}+`).join("")}B1)`
    let references = formulaReferences(EditorState.create({doc, extensions: [spreadsheet(), referenceHighlighting()]}))
    ist(references[references.length - 1].text, "B1")
    ist(refs(`=${"(".repeat(1000)}A1${")".repeat(1000)}`)[0].text, "A1")
  })

  it("moves a reference", () => {
    let doc = "=SUM(Sheet1!$B2:A$1", state = stateFor(doc, {}, [pointing({mode: "enter"}), history()])
    let move = (state: EditorState, range: CellRange) =>
      state.update(moveReference(state, formulaReferences(state)[0], range)!).state
    let range = {startRow: 2, startColumn: 1, endRow: 4, endColumn: 3}
    let dragged = (state: EditorState) => {
      undo({state: move(move(state, range), {startRow: 0, startColumn: 0, endRow: 1, endColumn: 1}),
            dispatch: tr => state = tr.state})
      return state.doc.toString()
    }
    let moved = move(state, range)
    istJSON([moved.doc.toString(), currentPointer(moved)?.text, dragged(state)],
            ["=SUM(Sheet1!B$3:$D5", "Sheet1!B$3:$D5", doc])
    let clicked = new TestView(stateFor(`${doc},`, {}, [pointing({mode: "enter"}), history()]))
    clickCell({row: 5, column: 5})(clicked.view)
    let pointed = clicked.state
    istJSON([currentPointer(move(pointed, range))?.text, dragged(pointed)], ["F6", `${doc},F6`])
    let entry = pointing({mode: "enter"}), reference = formulaReferences(state)[0]
    let rereads = stateFor("=]{A1", {}, entry)
    istJSON([moveReference(stateFor(doc, {}, [entry, EditorState.readOnly.of(true)]), reference, reference.range!),
             moveReference(stateFor(doc), reference, reference.range!),
             moveReference(rereads, formulaReferences(rereads)[1], range)], [null, null, null])
  })

  it("finds the call and argument at the caret", () => {
    ist(hint("=ROUND(")?.[0], "ROUND(number, [count])")
    istJSON(["=ROUND(", "=IF(A1>0, SUM(B1,B2),|", "=SUMIFS(A:A,B:B,1,C:C,2,|", "=LET(a,1,|", "=ROUND(A1,2)",
             "=ROUND|(A1,2)"].map(doc => hint(doc)?.slice(1)), [[0, 1], [2, 1], [3, 1], [[2, 4], 1], null, null])
    ist(hint("=_xlfn._xlws.SUM(|")?.[0], "SUM(value1, ...value2)")
  })

  it("follows the dialect's locale", () => {
    let portuguese = {dialect: {...commaDecimalSeparators, translations: {SUM: "SOMA", TRUE: "VERDADEIRO", FALSE: "FALSO"}},
                      functions}
    ist(hint("=SOMA(1,5;", portuguese)?.[0], "SOMA(value1; ...value2)")
    let turkish = {dialect: {translations: {DATE: "TARİH"}}}
    istJSON(["=tarih(", "=DATE("].map(doc => String(hint(doc, turkish)?.[0]).slice(0, 6)), ["TARİH(", "TARİH("])
    let local = {dialect: {translations: {LAMBDA: "FUNK", LET: "LASS"}}, names: ["abc", "x"]}
    istJSON(["=LASS(abc,1,abc)", "=FUNK(x,x+1)(2)"]
      .map(doc => formulaReferences(stateFor(doc, local, referenceHighlighting()))), [[], []])
    ist(labels(complete("=SO", portuguese)).includes("SOMA"))
    istJSON(labels(complete("=VLOOKUP(1;2;3;", portuguese), "enum"), ["VERDADEIRO", "FALSO"])
    let mine = {name: "MYFN", userDefined: true}
    let callee = (doc: string, config: TestConfig = {}) =>
      syntaxTree(stateFor(doc, config)).resolveInner(2, -1).name
    istJSON([callee("=SUM(1)"), callee("=MYFN(1)", {functions: [...functions, mine]}), callee("=SUMM(1)")],
            ["Function", "UserFunction", "UserFunction"])
    let cell = new Compartment(), dialect = SpreadsheetDialect.define({functions, referenceStyle: "R1C1"})
    let at = (row: number) => formulaContext({origin: {row, column: 0}})
    let state = EditorState.create({doc: "=R[-1]C", extensions: [spreadsheet({dialect}), referenceHighlighting(),
                                                                 cell.of(at(3))]})
    let moved = state.update({effects: cell.reconfigure(at(9))}).state
    istJSON([syntaxTree(moved) == syntaxTree(state), formulaReferences(moved)[0].range?.startRow], [true, 8])
  })

  it("lints what the dialect lacks", () => {
    let lint = (doc: string, dialect: SpreadsheetDialect) =>
      (spreadsheetLinter()(testView(doc, spreadsheet({dialect})).view) as readonly {from: number, to: number}[])
        .map(({from, to}) => doc.slice(from, to))
    istJSON(lint("=A1#+{A1}", GoogleSheets), ["A1#"])
    istJSON(lint("=A1#+{A1}", Excel), ["{A1}"])
    istJSON(lint("=[1]Sheet1!A1+T[@a]", SpreadsheetDialect.define(numbersDialect)), ["[1]", "!", "T[@a]"])
    let german = EditorState.phrases.of({'Unknown function "$"': 'Funktion "$" unbekannt'})
    let view = testView("=FOO(1)", [spreadsheet({dialect: SpreadsheetDialect.define({functions})}), german]).view
    istJSON((spreadsheetLinter()(view) as readonly {message: string}[]).map(d => d.message), ['Funktion "FOO" unbekannt'])
  })

  it("asks for a refresh when the dialect changes", () => {
    let dialects = new Compartment(), startState = EditorState.create({extensions: dialects.of(spreadsheet())})
    let {state} = startState.update({effects: dialects.reconfigure(spreadsheet({dialect: GoogleSheets}))})
    ist(needsFormulaRefresh({startState, state} as ViewUpdate))
  })
})
