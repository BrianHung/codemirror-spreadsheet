import {readFileSync} from "node:fs"
import ist from "ist"
import {FormulaConfig, commaDecimalSeparators, excelDialect, googleSheetsDialect, numbersDialect, parser,
        parserConfig} from "lezer-spreadsheet"
import {lintFormula, parseReference, translateFormula} from "codemirror-spreadsheet"
import {takes} from "./rules.js"
import {istJSON} from "./view.js"

function lint(text: string, config: FormulaConfig = {}, top: FormulaConfig["top"] = "CellContent") {
  return lintFormula(parser.configure(parserConfig({...config, top})).parse(text), text, config)
}

const kinds = (text: string, config?: FormulaConfig, top?: FormulaConfig["top"]) =>
  lint(text, config, top).map(p => p.kind).join(" ")

describe("lintFormula", () => {
  it("limits local function names to the arguments where they are in scope", () => {
    let unknown = (text: string) => lint(text, {builtInFunctions: ["LET", "LAMBDA"]}, "Formula")
      .filter(problem => problem.kind == "unknownFunction").map(p => p.from).join()
    let outside = "=LET(twice,LAMBDA(x,x*2),twice(3))+twice(4)"
    ist(unknown(outside), String(outside.lastIndexOf("twice")))
    ist(unknown("=LET(twice,twice(3),twice)"), "11")
    ist(unknown("=LAMBDA(fn,LET(x,fn(3),x))"), "")
    ist(unknown("=LAMBDA(fn,fn(1))+fn(2)"), "18")
  })

  it("reports a reference function the dialect doesn't list", () => {
    ist(lint("=SUM(XLOOKUP(1,A1,B1))", {builtInFunctions: ["SUM"]}, "Formula").map(p => p.from).join(), "5")
  })

  it("lints the tokens that read to the end of a word as their own readers would", () => {
    ist(kinds("=1.5.2+12abc+#FOO!"), "syntax syntax syntax")
    ist(kinds("=1.+.5+1.5E+3+#n/a"), "")
    ist(kinds("=SUM(#REF)", excelDialect), "syntax")
    ist(kinds("=+#REF!", excelDialect), "")
    ist(kinds("=+Ë‰", excelDialect), "")
    ist(kinds("=1,5,5", commaDecimalSeparators), "syntax")
    ist(kinds("=R[x]C+R[1]C[-1]+R[x]+C[y]+SUM(R[-1]:R[a])", {referenceStyle: "R1C1"}), "syntax syntax syntax syntax")
    ist(kinds("=$XFE$1+$A$2000000+$A:$XFE+XFD1048576"), "syntax syntax syntax")
  })

  it("gates each of Excel's syntaxes on its own flag", () => {
    let text = "=SUM(Sheet1:Sheet3!A1)+A1.Price+LAMBDA(x,[y],x)(1)"
    ist(kinds(text, {}, "Formula"), "")
    ist(kinds(text, {sheetRanges: false, fieldAccess: false, optionalParameters: false}, "Formula"),
        "unsupported unsupported unsupported")
    ist(kinds("=[@Sales]", {optionalParameters: false}, "Formula"), "")
  })

  it("names what is wrong in a phrase and its argument", () => {
    let [problem] = lint("=SUM(1")
    ist(`${problem.phrase} ${problem.argument}`, 'Missing "$" )')
  })
})

const portuguese = {...excelDialect, ...commaDecimalSeparators, translations: {
  SUM: "SOMA", IF: "SE", TRUE: "VERDADEIRO", "#N/A": "#N/D", "#Headers": "#Cabeçalhos"
}}

describe("translateFormula", () => {
  it("translates between locales", () => {
    let stored = '=IF(TRUE,SUM(1.5,{1,2;3,4},Sheet1!A1:B2,#REF!A1),"a,b")&T[[#Headers],[a]]&#N/A'
    let shown = '=SE(VERDADEIRO;SOMA(1,5;{1\\2;3\\4};Sheet1!A1:B2;#REF!A1);"a,b")&T[[#Cabeçalhos];[a]]&#N/D'
    ist(translateFormula(stored, portuguese), shown)
    ist(translateFormula(shown, portuguese, {toEnglish: true}), stored)
    ist(translateFormula("1.5", portuguese), "1.5")
    let listed = {...excelDialect, builtInFunctions: ["SUM"]}
    ist(translateFormula("=MYUDF(1)+SUM (1)+LAMBDA (x, x)(1)", listed, {toEnglish: true}),
        "=MYUDF(1)+SUM (1)+LAMBDA (x, x)(1)")
  })

  it("refuses what the target misreads", () => {
    ist.throws(() => translateFormula("=SUM(1)+SOMA(2)", portuguese), /can't be written/)
    ist.throws(() => translateFormula("={a\\b}", portuguese), /can't be written/)
    ist.throws(() => translateFormula("=$J$3-0.02", portuguese, {toEnglish: true}), /can't be written/)
  })
})

describe("parseReference", () => {
  it("reads prefixed references", () => {
    // A reference reads only where its ends name one sheet, and one not deleted.
    for (let text of ["'It''s'!$A1:Sheet1!B", "[Book.xlsx]Sheet1:Sheet3!A1:sheet1!B2", "[1]#REF!A1",
                      "A1:#REF!B2", "$1"])
      ist(parseReference(text), null)
    istJSON(parseReference("Sheet1!A:'SHEET1'!B"), {
      file: null, sheet: "Sheet1", sheetTo: null, table: null, kind: "columns",
      range: {startRow: 0, startColumn: 0, endRow: Infinity, endColumn: 1}
    })
    istJSON(parseReference("'[Book.xlsx]It''s:S 3'!2:.3"), {
      file: "Book.xlsx", sheet: "It's", sheetTo: "S 3", table: null, kind: "rows",
      range: {startRow: 1, startColumn: 0, endRow: 2, endColumn: Infinity}
    })
    ist(parseReference("'C:\\a]'!A1")!.file, "C:\\a]")
    let {sheet, table} = parseReference("Sheet 2::Totals::$A1:C3", numbersDialect)!
    ist(`${sheet}::${table}`, "Sheet 2::Totals")
    ist(parseReference("$B", numbersDialect)!.kind, "columns")
    let {kind, range} = parseReference(" = A2:A")!
    ist(`${kind} ${range.startRow}:${range.endRow}`, "range 1:Infinity")
  })
})

describe("dialectLacks", () => {
  it("matches parity.txt", () => {
    let lines = readFileSync(new URL("parity.txt", import.meta.url), "utf8")
    let expected = lines.split("\n").filter(line => /^[+-] [+-] [+-] /.test(line))
    let found = expected.map(line => line.slice(6)).map(formula => {
      let marks = [excelDialect, googleSheetsDialect, numbersDialect].map(d => takes(formula, d) ? "+" : "-")
      return `${marks.join(" ")} ${formula}`
    })
    ist(found.join("\n"), expected.join("\n"))
  })
})
