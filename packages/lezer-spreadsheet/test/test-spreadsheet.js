import {TreeFragment} from "@lezer/common"
import {parser, parserConfig} from "../dist/index.js"
import {fileTests} from "@lezer/generator/dist/test"
import ist from "ist"
import * as fs from "node:fs"
import * as path from "node:path"
import {fileURLToPath} from "node:url"
import {fileDialects, formulas} from "./parsers.js"

let caseDir = path.dirname(fileURLToPath(import.meta.url))

function run(file, config = {}) {
  let p = formulas(config)
  describe(/^[^.]*/.exec(file)[0], () => {
    for (let {name, run} of fileTests(fs.readFileSync(path.join(caseDir, file), "utf8"), file))
      it(name, () => run(p))
  })
}

for (let file of fs.readdirSync(caseDir)) if (/\.txt$/.test(file)) run(file)
for (let name in fileDialects) run(`dialects/${name}.txt`, fileDialects[name])

describe("parsing", () => {
  // A test file trims its cases, so none can start with a space.
  it("reads a leading space or lone sign as text", () => {
    for (let text of [" =A1", "-"]) ist(parser.parse(text).toString(), "CellContent(Text)")
  })

  it("reads formulas of Excel's maximum length", () => {
    let formula = `=${Array(682).fill("'a'!C3.b(1)").join("+")}`
    ist(formula.length, 8192, "<=")
    ist(!parser.parse(formula).toString().includes("⚠"))
  })

  it("parses long range chains and still requires the last operand", () => {
    let chain = "A1:".repeat(2700), text = `=SUM(${chain}B2)`
    let tree = parser.parse(text)
    ist(!tree.toString().includes("⚠"))
    let from = text.length - 3, broken = `${text.slice(0, from)})`
    let fragments = TreeFragment.applyChanges(TreeFragment.addTree(tree),
      [{fromA: from, toA: from + 2, fromB: from, toB: from}])
    let edited = parser.parse(broken, fragments)
    ist(edited.toString().includes("⚠"))
    ist(edited.toString(), parser.parse(broken).toString())
  })

  it("refuses clashing translations", () => {
    ist.throws(() => parserConfig({translations: {SUM: "IF"}}), /another English name/)
  })
})
