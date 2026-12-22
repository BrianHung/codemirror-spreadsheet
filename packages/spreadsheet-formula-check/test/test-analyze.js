import {deepStrictEqual as same} from "node:assert"
import {commaDecimalSeparators} from "lezer-spreadsheet"
import {analyzeFormula, checkFormula} from "../dist/index.js"

describe("analyzeFormula", () => {
  it("reports each occurrence in order and counts nested calls, not siblings", () => {
    same(analyzeFormula("=IF(A1>0,SUM(B1:B10),SUM(A1,-2))"), {
      functions: ["IF", "SUM", "SUM"], references: ["A1", "B1:B10", "A1"],
      constants: ["0", "-2"], functionDepth: 2, problems: []
    })
  })

  it("keeps explicit references together and looks inside computed ranges", () => {
    let result = analyzeFormula(`=SUM('Q1 Sales'!$A$1:B3,Orders[[#Data],[Sales]:[Tax]],A1#,A:A,2:4,A1:INDEX(C1:C9,3))`)
    same(result.references, ["'Q1 Sales'!$A$1:B3", "Orders[[#Data],[Sales]:[Tax]]", "A1#", "A:A", "2:4", "A1", "C1:C9"])
    same(result.functions, ["SUM", "INDEX"])
    same(result.constants, ["3"])
  })

  it("does not treat names, strings or a deleted sheet as cells", () => {
    let result = analyzeFormula('=LET(x,B2,x+Rate+INDIRECT("A1")+#REF!C3:D4)')
    same(result.references, ["B2"])
    same(result.constants, ['"A1"'])
    same(analyzeFormula("SUM(A1)").functions, [])
  })

  it("excludes a deleted range, including a chain or spill, but keeps a call's arguments", () => {
    let result = analyzeFormula("=#REF!A1:B2:C3+D4:#REF!E5+F6#:#REF!G7+#REF!H8:INDEX(I:I,2)")
    same(result.references, ["I:I"])
    same(result.functions, ["INDEX"])
    same(analyzeFormula("=#REF!A1:LAMBDA(x,x)(B2)+C3").references, ["B2", "C3"])
  })

  it("reads relative references without an origin and keeps workbook and table prefixes", () => {
    same(analyzeFormula("=R[-2]C:RC[3]", {dialect: {referenceStyle: "R1C1"}}).references, ["R[-2]C:RC[3]"])
    same(analyzeFormula("=[Book.xlsx]Sheet1!A1+Sheet1:Sheet3!B2").references, ["[Book.xlsx]Sheet1!A1", "Sheet1:Sheet3!B2"])
    same(analyzeFormula("=Table 2::B2", {app: "numbers"}).references, ["Table 2::B2"])
  })

  it("uses the checker's dialect and reports partial input", () => {
    let dialect = {...commaDecimalSeparators, translations: {SUM: "SUMME"}}
    let text = "=summe(1,5;A1"
    let result = analyzeFormula(text, {dialect})
    same(result.functions, ["SUM"])
    same(result.constants, ["1,5"])
    same(result.problems, checkFormula(text, {dialect}))
    same(result.problems.map(p => p.kind), ["unfinished"])
    same(analyzeFormula("_xlfn.XLOOKUP(A1,B:B,C:C)", {format: "xlsx", dialect}).functions, ["XLOOKUP"])
  })
})
