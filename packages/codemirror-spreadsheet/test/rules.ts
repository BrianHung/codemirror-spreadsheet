import {EditorState} from "@codemirror/state"
import {SyntaxNode} from "@lezer/common"
import {__test, dialectLacks} from "codemirror-spreadsheet"
import {FormulaConfig, parser, parserConfig} from "lezer-spreadsheet"
import {dialectOf} from "./editor.js"

const tree = __test.formulaTree

export function errorCount(state: EditorState): number {
  let errors = 0
  tree(state).iterate({enter: node => void (node.type.isError && errors++)})
  return errors
}

// Excel points inside an array constant too, closed or not, and refuses the reference when the
// entry commits.
export function refusedOnCommit(state: EditorState, pos: number): boolean {
  if (dialectOf(state).arrayExpressions) return false
  for (let node: SyntaxNode | null = tree(state).resolveInner(pos, -1); node; node = node.parent)
    if (node.name == "ArrayConstant") return true
  let unclosed = false
  tree(state).iterate({
    enter: node => {
      if (node.from >= pos) return false
      if (node.name == "ArrayConstant" && node.node.lastChild?.type.isError) unclosed = true
      return true
    }
  })
  return unclosed
}

// Whether a spreadsheet takes a formula, as far as the grammar tells: no error node, and no node
// the dialect lacks.
export function takes(formula: string, config: FormulaConfig): boolean {
  let valid = true, read = (from: number, to: number) => formula.slice(from, to)
  parser.configure(parserConfig({...config, top: "Formula"})).parse(formula).iterate({
    enter: node => valid &&= !node.type.isError && !dialectLacks(node, read, config)
  })
  return valid
}
