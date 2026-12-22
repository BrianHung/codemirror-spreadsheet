import {TreeFragment} from "@lezer/common"
import ist from "ist"
import {commaDecimalSeparators} from "../dist/index.js"
import {formulas} from "./parsers.js"

// Edits a formula long enough that the parser reuses its nodes, and checks that each reparse gives
// the tree a fresh parse gives, wherever that tree has no errors.
function editor(p, text) {
  let tree = p.parse(text), fragments = TreeFragment.addTree(tree)
  return {
    get tree() { return tree },
    edit(from, to, insert) {
      text = text.slice(0, from) + insert + text.slice(to)
      fragments = TreeFragment.applyChanges(fragments,
                                            [{fromA: from, toA: to, fromB: from, toB: from + insert.length}])
      tree = p.parse(text, fragments)
      let fresh = p.parse(text).toString()
      fragments = TreeFragment.addTree(tree, fragments)
      if (!fresh.includes("⚠")) ist(tree.toString(), fresh)
    }
  }
}

describe("incremental parsing", () => {
  // Lezer reuses a node only where the context is the one after its last token, so a reused range
  // that ends in a cell still makes what follows its operator an open end.
  it("rereads a range's end after a reused start", () => {
    let text = `=INDEX(${Array(3000).fill(1)}):B2 :${" ".repeat(30)}`
    let formula = editor(formulas({}), text), call = () => {
      let cursor = formula.tree.cursor()
      while (cursor.name != "RefFunctionCall") ist(cursor.next())
      return cursor.tree
    }
    let before = call()
    formula.edit(text.length, text.length, "C")
    ist(call(), before)
  })

  // A reused range carries how deeply it nests, which decides where a long chain goes flat. A small
  // buffer makes the nodes of a short formula reusable.
  it("continues a long range chain after a reused range", () => {
    let text = `=${Array(70).fill("INDEX(A1,1)").join(":")}`
    editor(formulas({}).configure({bufferLength: 16}), text).edit(text.length, text.length, ":A1")
  })

  // `\` separates array items in braces, and is part of a name in parentheses.
  it("rereads a bracket's contents when its kind changes", () => {
    let text = `=SUM(${"1;".repeat(20)}(${"1;".repeat(20)}${Array(2000).fill("a\\b").join("+")}))`
    let formula = editor(formulas(commaDecimalSeparators), text), open = text.lastIndexOf("(")
    formula.edit(open, open + 1, "{")
    formula.edit(text.length - 2, text.length - 1, "}")
  })
})
