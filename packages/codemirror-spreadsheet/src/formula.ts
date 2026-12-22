import {EditorState} from "@codemirror/state"
import {SyntaxNode} from "@lezer/common"
import {behavior, formulaTree, getSpreadsheetDialect} from "./dialect"
import type {ReferencePrefix} from "./references"
import {closedString, inDeadReference, isOperand, mayFollowOperand, namesParts, opensOperand, operators, rangeStart,
        referencePrefix} from "./syntax"

export interface TextSpan {
  from: number
  to: number
}

// The parser keeps a lone sign as text. During entry, Excel also lets `-`, and
// Excel and Sheets let `+`, start a reference before there is more to parse.
function loneFormulaSign(state: EditorState): boolean {
  if (state.doc.length != 1) return false
  let sign = state.sliceDoc(0, 1), editing = getSpreadsheetDialect(state).spec.editing ?? "excel"
  return editing != "numbers" && (sign == "+" || sign == "-" && editing == "excel")
}

export function isFormula(state: EditorState): boolean {
  if (loneFormulaSign(state)) return true
  let content = formulaTree(state).topNode.firstChild
  return !!content && content.name != "Text"
}

export function isOpenString(state: EditorState, node: SyntaxNode): boolean {
  return node.name == "String" && !closedString.test(state.sliceDoc(node.from, node.to))
}

type Side = -1 | 1

export const sides: readonly Side[] = [-1, 1]

function edgeLeaf(node: SyntaxNode, side: Side): SyntaxNode {
  let edgeChild = (of: SyntaxNode) => side < 0 ? of.lastChild : of.firstChild
  for (let child = edgeChild(node); child; child = edgeChild(node)) node = child
  return node
}

export function tokenAt(state: EditorState, pos: number, side: Side): SyntaxNode | null {
  let touchesPos = (node: SyntaxNode) => (side < 0 ? node.to : node.from) == pos
  let node: SyntaxNode | null = formulaTree(state).resolveInner(pos, side)
  while (node?.type.isError) node = side < 0 ? node.prevSibling ?? node.parent
    : node.nextSibling ?? node.parent
  if (node && !node.firstChild) return touchesPos(node) && !insideError(node) ? node : null
  let child = side < 0 ? node?.childBefore(pos + 1) : node?.childAfter(pos - 1)
  return child && !child.type.isError && touchesPos(child) && !insideError(child)
    ? edgeLeaf(child, side) : null
}

export function tokenNameAt(state: EditorState, pos: number, side: Side): string {
  let token = tokenAt(state, pos, side)
  return token ? token.name : ""
}

function insideError(node: SyntaxNode): boolean {
  for (let parent = node.parent; parent; parent = parent.parent) if (parent.type.isError) return true
  return false
}

// The parser skips nothing but space between tokens.
export function spaceFrom(state: EditorState, pos: number): number {
  let cursor = formulaTree(state).cursor()
  while (cursor.childBefore(pos)) {}
  return cursor.type.isTop ? 0 : Math.min(cursor.to, pos)
}

export function spaceTo(state: EditorState, pos: number): number {
  let cursor = formulaTree(state).cursor()
  while (cursor.childAfter(pos)) {}
  return cursor.type.isTop ? state.doc.length : Math.max(cursor.from, pos)
}

export function followsOperandStart(state: EditorState, pos: number): boolean {
  if (!isFormula(state)) return false
  if (pos == 1 && loneFormulaSign(state)) return true
  let beforeSpace = spaceFrom(state, pos)
  if (recoversBefore(state, beforeSpace)) return false
  let previous = tokenAt(state, beforeSpace, -1)
  if (!previous) return false
  let {referenceOperators} = getSpreadsheetDialect(state).config
  // Where a colon and a space are operators, a colon after a cell starts a range, and a space after
  // an operand intersects.
  let intersects = referenceOperators && beforeSpace < pos && !tokenAt(state, pos, -1) &&
    endsOperand(previous, beforeSpace)
  let parent = previous.parent ? previous.parent.name : ""
  if (namesParts.has(parent)) return intersects
  let dead = inDeadReference(previous)
  if (previous.name == "{") return parent == "ArrayConstant" && !dead
  if (previous.name == ":")
    return referenceOperators && rangeStart.has(tokenNameAt(state, previous.from, -1)) && !dead
  let opens = opensOperand.has(previous.name) ||
    previous.name == "%" && behavior(state).percentOpensOperand
  return intersects || !dead && opens
}

// Recovery may read what comes before differently once more is written after it. A missing operand
// is no such recovery.
function recoversBefore(state: EditorState, pos: number): boolean {
  let recovers = false
  formulaTree(state).iterate({
    to: pos,
    enter: node => {
      if (node.type.isError && node.from < pos && (node.to > node.from || !emptyOperandAt(state, node.from)))
        recovers = true
      return !recovers
    }
  })
  return recovers
}

function emptyOperandAt(state: EditorState, pos: number): boolean {
  return opensOperand.has(tokenNameAt(state, spaceFrom(state, pos), -1)) && operandMayEndAt(state, pos)
}

// A token in a reference's prefix ends no operand, even where nothing follows the prefix.
function endsOperand(token: SyntaxNode, pos: number): boolean {
  for (let node: SyntaxNode | null = token; node && node.to == pos; node = node.parent)
    if (isOperand(node.type) && node.parent?.name != "QualifiedReference") return true
  return false
}

export function operandMayEndAt(state: EditorState, pos: number): boolean {
  let afterSpace = spaceTo(state, pos)
  if (afterSpace == state.doc.length) return true
  return mayFollowOperand.has(tokenNameAt(state, afterSpace, 1))
}

// Whether the dialect's Enter leaves the entry open, as after an operator or a bare prefix.
export function refusedOnEnter(state: EditorState): boolean {
  let {refusesIncomplete} = behavior(state), end = state.doc.length
  if (!refusesIncomplete || !isFormula(state)) return false
  if (refusesIncomplete == "prefix") return !!typedPrefixAt(state, end)
  let last = tokenNameAt(state, spaceFrom(state, end), -1)
  return last == "=" || operators.has(last)
}

export function canStartOperand(state: EditorState, pos: number): boolean {
  return followsOperandStart(state, pos) && operandMayEndAt(state, pos)
}

export function prefixOf(state: EditorState, node: SyntaxNode): ReferencePrefix | null {
  return referencePrefix(node, (from, to) => state.sliceDoc(from, to))
}

interface TypedSheet extends TextSpan {
  sheet: string
}

export function enclosing(state: EditorState, pos: number, name: string): SyntaxNode | null {
  for (let node: SyntaxNode | null = formulaTree(state).resolveInner(pos, -1); node; node = node.parent)
    if (node.name == name) return node
  return null
}

// A prefix typed with no reference after it yet, as `Sheet1!` or `Sheet 2::Table 1::`, and its last
// token.
export function typedPrefixAt(state: EditorState, pos: number): {node: SyntaxNode, end: SyntaxNode} | null {
  let node = enclosing(state, pos, "QualifiedReference")
  let end = node?.lastChild?.type.isError ? node.lastChild.prevSibling : null
  return node && end?.to == pos && followsOperandStart(state, node.from) ? {node, end} : null
}

export function typedSheetAt(state: EditorState, pos: number): TypedSheet | null {
  let typed = typedPrefixAt(state, pos)
  if (!typed || typed.end.name != "!" || !behavior(state).typedSheetStart || !operandMayEndAt(state, pos))
    return null
  let {node} = typed, prefix = prefixOf(state, node)
  return prefix?.sheet && !prefix.sheetTo && !prefix.file && !prefix.table
    ? {from: node.from, to: pos, sheet: prefix.sheet} : null
}
