import {NodeType, NodeWeakMap, SyntaxNode, Tree} from "@lezer/common"
import type {ReferencePrefix} from "./references"

// The nodes that write one end of a reference.
export const cellNodes: ReadonlySet<string> = new Set(["Cell", "Column", "Row"])

export const lineRanges: ReadonlySet<string> = new Set(["ColumnRange", "RowRange"])

// Whether a `QualifiedReference` node's sheet was deleted, as in `#REF!A1`.
function deletedSheet(qualified: SyntaxNode): boolean {
  return qualified.lastChild?.prevSibling?.name == "RefError"
}

// What the prefix of a `QualifiedReference` node names, or null for a deleted sheet.
export function referencePrefix(qualified: SyntaxNode,
                                read: (from: number, to: number) => string): ReferencePrefix | null {
  if (deletedSheet(qualified)) return null
  let text = (node: SyntaxNode | null) => node ? read(node.from, node.to).replace(/''/g, "'") : null
  let sheets = (qualified.getChild("SheetRange") ?? qualified).getChildren("SheetName")
  return {
    file: text(qualified.getChild("File"))?.replace(/\[([^\]]*)\]$/, "$1") ?? null,
    sheet: text(sheets[0]),
    sheetTo: text(sheets[1]),
    table: text(qualified.getChild("TableName"))
  }
}

// The first end of a range of columns or rows is no `Reference`, but reads as one where the range is
// cut short.
export function isReference(type: NodeType): boolean {
  return type.is("Reference") || cellNodes.has(type.name)
}

const deadWithAnEnd = new Set(["RangeReference", "SpillReference", "ParenthesizedReference"])

// All the cells in a chain ask about the same enclosing range.
const deadReferences = new NodeWeakMap<boolean>()

function isDeadReference(node: SyntaxNode): boolean {
  if (node.name == "QualifiedReference") return deletedSheet(node)
  if (!deadWithAnEnd.has(node.name)) return false
  let dead = deadReferences.get(node)
  if (dead != null) return dead
  dead = false
  for (let end = node.firstChild; end && !dead; end = end.nextSibling) dead = isDeadReference(end)
  deadReferences.set(node, dead)
  return dead
}

/// Whether a reference node names a deleted sheet, as `#REF!A1`
/// does, or is in a range or spill with an end on one, but not in a
/// call's arguments, as `B2` is in `=#REF!A1:F(B2)`.
/// @hide
export function inDeadReference(node: SyntaxNode): boolean {
  // Of nested ranges, spills and parentheses only the outermost is searched, since it holds the others.
  for (let n: SyntaxNode | null = node; n && n.name != "ArgList"; n = n.parent)
    if (!(deadWithAnEnd.has(n.name) && n.parent && deadWithAnEnd.has(n.parent.name)) && isDeadReference(n))
      return true
  return false
}

export function isOperand(type: NodeType): boolean {
  return isReference(type) || type.is("Expression")
}

// A cell or a call can start a range; a row, a column or a number cannot take a cell after its colon.
export const rangeStart = new Set(["Cell", ")"])

const infixOperators = ["ArithOp", "CompareOp", "ConcatOp"]

export const operators = new Set([...infixOperators, "@"])

export const opensOperand = new Set(["=", "(", ":", "Separator", "RowSeparator", ...operators])

export const mayFollowOperand = new Set([")", "}", "%", "Separator", "RowSeparator", ...infixOperators])

export const callees = ["Function", "UserFunction", "RefFunction"]

// A call of a named function, as `callAt` and `signatureFromTree` find it.
export const calls = {argumentList: "ArgList", separator: "Separator", callees}

export const namesParts = new Set(["StructuredReference", "ColumnNameRange", "SheetRange", "FieldAccess"])

export const wordTokens = new Set(["Name", "Boolean", "ReservedName", ...callees, "TableName", ...cellNodes])

export const errorTokens = new Set(["Error", "RefError"])

export const notCompletable = new Set(["String", "Number", "File", "FieldName"])

const closers: Readonly<Record<string, string>> = {"(": ")", "{": "}", "[": "]", "'": "'"}
const closingBrackets = new Set([")", "}", "]"])
export const closedString = /^"(?:[^"]|"")*"$/

// The brackets and sheet quotes a formula leaves open, innermost last, the string it leaves open,
// and whether a bracket closes another kind.
export function openSyntax(tree: Tree, text: string): {open: SyntaxNode[], string: SyntaxNode | null, mismatched: boolean} {
  let open: SyntaxNode[] = [], string: SyntaxNode | null = null, mismatched = false
  tree.iterate({
    enter: ({name, node}) => {
      if (name == closers[open[open.length - 1]?.name]) open.pop()
      else if (closers[name]) open.push(node)
      else if (closingBrackets.has(name)) mismatched = true
      else if (name == "String" && !closedString.test(text.slice(node.from, node.to))) string = node
    }
  })
  return {open, string, mismatched}
}

// The text that closes what `open` lists.
export function closersOf(open: readonly SyntaxNode[]): string {
  return open.map(node => closers[node.name]).reverse().join("")
}
