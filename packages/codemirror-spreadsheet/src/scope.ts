import {EditorState} from "@codemirror/state"
import {NodeWeakMap, SyntaxNode} from "@lezer/common"
import {englishName, foldName, translator, Translator} from "lezer-spreadsheet"
import {formulaTree, getSpreadsheetDialect} from "./dialect"

// A name a `LET` or `LAMBDA` call defines.
interface LocalName {
  name: string
  node: SyntaxNode
  // The index of the first argument that sees it: the one after a `LAMBDA` parameter, or after a
  // `LET` binding's value.
  visibleFrom: number
}

const defined = new NodeWeakMap<readonly LocalName[]>()

type Read = (from: number, to: number) => string

// The English name of the function an argument list calls, or "" for another node.
function calleeOf(args: SyntaxNode, read: Read, translate: Translator): string {
  let callee = args.name == "ArgList" ? args.prevSibling : null
  return callee ? englishName(read(callee.from, callee.to), translate) : ""
}

// The names an argument list defines when it is a `LET` or `LAMBDA` call's.
function boundNames(args: SyntaxNode, read: Read, translate: Translator): readonly LocalName[] {
  let cached = defined.get(args)
  if (cached) return cached
  let fn = calleeOf(args, read, translate)
  let names: LocalName[] = []
  if (fn == "LET" || fn == "LAMBDA") {
    let last = args.getChildren("Separator").length, argument = 0
    for (let child = args.firstChild; child; child = child.nextSibling) {
      if (child.name == "Separator") argument++
      else if ((child.name == "Name" || child.name == "OptionalParameter") && argument < last &&
               (fn == "LAMBDA" || argument % 2 == 0))
        names.push({name: child.name == "Name" ? read(child.from, child.to) : read(child.from + 1, child.to - 1),
                    node: child, visibleFrom: argument + (fn == "LET" ? 2 : 1)})
    }
  }
  defined.set(args, names)
  return names
}

// The names that the `LET` and `LAMBDA` calls holding `node` make visible at `pos`, innermost first.
function localNames(node: SyntaxNode | null, pos: number, read: Read, translate: Translator): string[] {
  let names: string[] = []
  for (; node; node = node.parent) {
    if (node.name != "ArgList") continue
    let at = node.getChildren("Separator").filter(separator => separator.to <= pos).length
    for (let local of boundNames(node, read, translate)) if (local.visibleFrom <= at) names.push(local.name)
  }
  return names
}

// Whether a `LET` or `LAMBDA` call holding `node` makes its name visible there.
export function isInScope(node: SyntaxNode, read: Read, translate: Translator): boolean {
  let name = foldName(read(node.from, node.to))
  return localNames(node, node.from, read, translate).some(local => foldName(local) == name)
}

export function isLambdaArgs(state: EditorState, args: SyntaxNode): boolean {
  return calleeOf(args, ...readScope(state)) == "LAMBDA"
}

function readScope(state: EditorState) {
  return [(from: number, to: number) => state.sliceDoc(from, to), translator(getSpreadsheetDialect(state).config)] as const
}

export function scopeNames(state: EditorState, pos: number): string[] {
  return localNames(formulaTree(state).resolveInner(pos, -1), pos, ...readScope(state))
}

// A name a LET or LAMBDA call defines, or one in its scope.
export function isLocalName(state: EditorState, node: SyntaxNode): boolean {
  if (node.parent && boundNames(node.parent, ...readScope(state)).some(local => local.node.from == node.from))
    return true
  return isInScope(node, ...readScope(state))
}
