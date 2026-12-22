import {deepStrictEqual as same} from "node:assert"
import {spawn, spawnSync} from "node:child_process"
import {mkdtempSync, writeFileSync} from "node:fs"
import {tmpdir} from "node:os"
import {join} from "node:path"
import {fileURLToPath} from "node:url"
import {strToU8, zipSync} from "fflate"
import ist from "ist"
import {commaDecimalSeparators, googleSheetsDialect} from "lezer-spreadsheet"
import {analyzeFormula, checkFormula, checkWorkbook} from "../dist/index.js"

const bin = fileURLToPath(new URL("../bin/spreadsheet-formula-check.js", import.meta.url))

const kinds = (formula, options) => checkFormula(formula, options).map(p => p.kind).join(" ")

function book(cells) {
  let rows = cells.map(([cell, xml]) => `<row><c r="${cell}">${xml}</c></row>`).join("")
  return zipSync({
    "xl/workbook.xml": strToU8('<workbook><sheets><sheet name="Q&amp;A" sheetId="1" r:id="rId1"/></sheets>' +
                               '<definedNames><definedName name="DOUBLE">_xlfn.LAMBDA(_xlpm.x,_xlpm.x*2)</definedName></definedNames></workbook>'),
    "xl/_rels/workbook.xml.rels": strToU8('<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'),
    "xl/worksheets/sheet1.xml": strToU8(`<worksheet><sheetData>${rows}</sheetData></worksheet>`)
  })
}

describe("checkFormula", () => {
  it("finds each kind of problem in each app", () => {
    for (let app of ["excel", "googleSheets", "numbers"]) {
      ist(kinds("=SUM(A1:B2, 3)", {app}), "")
      ist(kinds("=SUM(1))", {app}), "syntax")
      ist(kinds("=SUM(A1", {app}), "unfinished")
      ist(kinds("=SUMM(A1)", {app}), "unknownFunction")
    }
    ist(kinds("=A1#", {app: "googleSheets"}), "unsupported")
    ist(kinds("=Sheet1!A1", {app: "numbers"}), "unsupported")
    ist(kinds("={A1}", {app: "excel"}), "unsupported")
    ist(kinds("=QUERY(A1:B2)", {app: "excel"}), "unknownFunction")
    ist(kinds("hello world", {app: "googleSheets"}), "")
  })

  it("reads .xlsx formulas, locales and dialects", () => {
    ist(kinds("_xlfn.XLOOKUP(1,A:A,B:B)+_xlfn.SINGLE(A1:A2)+_xll.ADDIN(1)", {format: "xlsx"}), "")
    ist(kinds("=SUM(1,5;2)", {dialect: commaDecimalSeparators}), "")
    let german = {...commaDecimalSeparators, translations: {SUM: "SUMME"},
                  functions: [{name: "SUM"}, {name: "TAXRATE", userDefined: true}]}
    ist(kinds("=SUMME(1,5;TAXRATE(A1))", {dialect: german}), "")
    ist(kinds("SUM(1.5,2)", {format: "xlsx", dialect: german}), "")
    ist(kinds("R1C1[x]", {format: "xlsx", dialect: {referenceStyle: "R1C1"}}), "")
    ist(JSON.stringify(checkFormula("=1+", {app: "numbers"})),
        '[{"from":2,"to":3,"kind":"unfinished","message":"Missing a value after \\"+\\""}]')
  })

  it("reads a dialect as SpreadsheetDialect.define does", () => {
    let functions = [{name: "SUM"}]
    ist(kinds("=FOO(1)", {app: "googleSheets", dialect: {...googleSheetsDialect, functions}}), "unknownFunction")
    ist(kinds("=A1#", {app: "googleSheets", dialect: {referenceOperators: undefined}}), "unsupported")
    ist(kinds("=SUM(1)+MYFN(2)", {dialect: {functions: [{name: "MYFN", userDefined: true}]}}), "")
  })

})

describe("checkWorkbook", () => {
  it("keeps defined names local to the workbook", () => {
    let check = () => kinds("DOUBLE(2)", {format: "xlsx"})
    ist(check(), "unknownFunction")
    ist(checkWorkbook(book([["A1", "<f>DOUBLE(2)</f>"]])).length, 0)
    ist(check(), "unknownFunction")
  })

  it("lists the cells with problems", () => {
    let found = checkWorkbook(book([["A1", "<f>SUM(1,2)</f>"], ["A2", "<f>DOUBLE(2)&amp;\"</f>"],
                                    ["A3", '<f t="shared" si="0"/>'], ["A4", '<f t="array" ref="A4">NOPE(1)</f>']]))
    ist(JSON.stringify(found.map(({sheet, cell, formula, problems}) => [sheet, cell, formula, problems.map(p => p.kind)])),
        JSON.stringify([["Q&A", "A2", 'DOUBLE(2)&"', ["unfinished"]], ["Q&A", "A4", "NOPE(1)", ["unknownFunction"]]]))
    ist(checkWorkbook(book([["A1", "<f>WEBSERVICE(A2)</f>"]]), {app: "numbers"}).length, 1)
    // XML may quote attributes either way, and a reference past Unicode is left as written.
    let quoted = zipSync({
      "xl/workbook.xml": strToU8("<workbook><sheets><sheet name='S' r:id='rId1'/></sheets></workbook>"),
      "xl/_rels/workbook.xml.rels": strToU8("<Relationships><Relationship Id='rId1' Target='worksheets/sheet1.xml'/></Relationships>"),
      "xl/worksheets/sheet1.xml": strToU8("<worksheet><sheetData><row><c r='A1'><f>SUM(&#xFFFFFFF;</f></c></row></sheetData></worksheet>")
    })
    ist(JSON.stringify(checkWorkbook(quoted).map(({sheet, cell}) => [sheet, cell])), '[["S","A1"]]')
  })
})

describe("command line", function() {
  this.timeout(20_000)
  let run = (...args) => spawnSync(process.execPath, [bin, ...args], {encoding: "utf8"})

  it("places carets by display width and keeps JSON offsets in UTF-16", () => {
    let text = '="👩‍💻"+'
    ist(run("--formula", text).stdout.split("\n")[1].indexOf("^"), 7)
    ist(JSON.parse(run("--json", "--formula", text).stdout)[0].from, text.length - 1)
  })

  it("shows analysis on request and keeps the checker's exit codes", () => {
    let formula = "=SUM(A1;1,5", options = ["--formula", formula, "--decimal-separator", ",", "--app", "numbers"]
    let result = run("--analyze", "--json", ...options)
    ist(result.status, 1)
    same(JSON.parse(result.stdout), analyzeFormula(formula, {app: "numbers", dialect: commaDecimalSeparators}))
    let clean = run("--analyze", "--formula", "=SUM(A1)")
    ist(clean.status, 0)
    ist(clean.stdout.includes("References: A1"))
    ist(run("--analyze", "book.xlsx").stderr.startsWith("Usage:"))
    ist(run("--analyze").status, 2)
    ist(run("--analyze", "--formula", "=1", "--mcp").status, 2)
  })

  it("exits by what it finds", () => {
    let dir = mkdtempSync(join(tmpdir(), "formula-check-")), file = join(dir, "book.xlsx")
    writeFileSync(file, book([["B2", "<f>SUM(A1:</f>"]]))
    let missing = run(join(dir, "missing.xlsx"))
    ist(missing.status, 2)
    ist(missing.stdout, "")
    let broken = run("--json", file)
    ist(broken.status, 1)
    ist(JSON.parse(broken.stdout)[0].cell, "B2")
    ist(run("--formula", "=SUM(1)", "--app", "numbers").status, 0)
    ist(run("--formula", "=SUM(1)", "--app", "lotus").status, 2)
    ist(run("--formula", "=SUM(1,5;2)", "--decimal-separator", ",").status, 0)
  })

  it("continues after an invalid MCP request", () => {
    let result = spawnSync(process.execPath, [bin, "--mcp"], {
      encoding: "utf8", input: 'null\n{"jsonrpc":"2.0","id":1,"method":"ping"}\n'
    })
    ist(result.status, 0)
    let [error, pong] = result.stdout.trim().split("\n").map(line => JSON.parse(line))
    ist(error.error.code, -32600)
    ist(pong.id, 1)
  })

  it("serves MCP over stdio", async () => {
    let server = spawn(process.execPath, [bin, "--mcp"]), out = ""
    let call = (name, args) => ({method: "tools/call", params: {name, arguments: args}})
    let requests = [
      {method: "initialize", params: {protocolVersion: "2025-06-18", capabilities: {}, clientInfo: {name: "test", version: "0"}}},
      {method: "tools/list"},
      call("check_formula", {formula: "=A1#", app: "googleSheets"}),
      call("analyze_formula", {formula: "=SUM(A1#;1,5)", app: "googleSheets", decimalSeparator: ","}),
      call("analyze_formula", {}),
      call("analyze_formula", {formula: "=A1", app: ["excel"]}),
      call("check_formula", {formula: "=1", decimalSeparator: ["."]})
    ]
    let responses = await new Promise(resolve => {
      server.stdout.on("data", data => {
        out += data
        let lines = out.split("\n").filter(Boolean)
        if (lines.length == requests.length) resolve(lines.map(line => JSON.parse(line)))
      })
      for (let [id, request] of requests.entries()) server.stdin.write(`${JSON.stringify({jsonrpc: "2.0", id, ...request})}\n`)
    })
    server.kill()
    ist(responses[0].result.protocolVersion, "2025-06-18")
    ist(responses[1].result.tools.map(t => t.name).join(), "check_formula,check_workbook,analyze_formula")
    ist(JSON.parse(responses[2].result.content[0].text)[0].message, "Not in Google Sheets")
    let analysis = analyzeFormula("=SUM(A1#;1,5)", {app: "googleSheets", dialect: commaDecimalSeparators})
    same(responses[3].result.structuredContent, analysis)
    same(JSON.parse(responses[3].result.content[0].text), analysis)
    for (let response of responses.slice(4)) ist(response.result.isError)
  })
})
