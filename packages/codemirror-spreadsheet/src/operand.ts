import { formulaTree, insideNode } from "./tree";
import type { EditorState } from "@codemirror/state";
import type { SyntaxNode } from "@lezer/common";
import { spreadsheetConfig } from "./config";
import { isFormula } from "./formula";

const operators = new Set(["ArithOp", "CompareOp", "ConcatOp"]);
const opensOperand = new Set(["=", "(", ":", "@", "Separator", ...operators]);
const mayFollowOperand = new Set([")", "}", "Separator"]);
// A cell or a call can start a range; a row, a column or a number cannot take a cell after its colon.
const rangeStart = new Set(["Cell", ")"]);
const namesParts = new Set(["StructuredReference", "ColumnNameRange", "SheetRange", "FieldAccess"]);
const whitespace = /\s/;
// What the grammar accepts on either side of an intersection.
const referenceOperands = new Set([
  "Cell",
  "ColumnRange",
  "RowRange",
  "Name",
  "RefError",
  "QualifiedReference",
  "RangeReference",
  "IntersectionReference",
  "UnionReference",
  "SpillReference",
  "ParenthesizedReference",
  "RefFunctionCall",
  "StructuredReference",
  "FunctionCall",
]);

type Side = -1 | 1;

function edgeLeaf(node: SyntaxNode, side: Side): SyntaxNode {
  const edgeChild = (of: SyntaxNode) => (side < 0 ? of.lastChild : of.firstChild);
  for (let child = edgeChild(node); child; child = edgeChild(node)) node = child;
  return node;
}

function tokenAt(state: EditorState, pos: number, side: Side): SyntaxNode | null {
  const touchesPos = (node: SyntaxNode) => (side < 0 ? node.to : node.from) === pos;
  let node: SyntaxNode | null = formulaTree(state).resolveInner(pos, side);
  while (node?.type.isError) node = side < 0 ? (node.prevSibling ?? node.parent) : (node.nextSibling ?? node.parent);
  if (node && !node.firstChild) return touchesPos(node) && !insideError(node) ? node : null;
  const child = side < 0 ? node?.childBefore(pos + 1) : node?.childAfter(pos - 1);
  return child && !child.type.isError && touchesPos(child) && !insideError(child) ? edgeLeaf(child, side) : null;
}

function insideError(node: SyntaxNode): boolean {
  for (let parent = node.parent; parent; parent = parent.parent) if (parent.type.isError) return true;
  return false;
}

// Array separators are anonymous tokens, so the tree only shows them as a gap in an array row.
function separatesArrayItems(state: EditorState, pos: number): boolean {
  const { arrayRowSeparator, arrayColumnSeparator } = state.facet(spreadsheetConfig).dialect;
  const separator = state.sliceDoc(pos - 1, pos);
  const inArray = /^Array(Row|Constant)$/.test(formulaTree(state).resolveInner(pos, -1).name);
  return inArray && (separator === arrayRowSeparator || separator === arrayColumnSeparator);
}

export function followsOperandStart(state: EditorState, pos: number): boolean {
  if (!isFormula(state)) return false;
  let beforeSpace = pos;
  while (beforeSpace > 0 && whitespace.test(state.sliceDoc(beforeSpace - 1, beforeSpace))) beforeSpace--;
  if (skipsTextBefore(state, beforeSpace)) return false;
  const previous = tokenAt(state, beforeSpace, -1);
  if (!previous) return separatesArrayItems(state, beforeSpace);
  const parent = previous.parent?.name ?? "";
  if (namesParts.has(parent)) return false;
  if (previous.name === "{") return parent === "ArrayConstant";
  const { referenceOperators } = state.facet(spreadsheetConfig).dialect;
  // Where a colon and a space are operators, a colon after a cell starts a range and a space after an operand intersects.
  if (previous.name === ":") return referenceOperators && rangeStart.has(tokenAt(state, previous.from, -1)?.name ?? "");
  const intersects = referenceOperators && beforeSpace < pos && !tokenAt(state, pos, -1) && endsReference(previous, beforeSpace);
  return intersects || operators.has(parent) || opensOperand.has(previous.name);
}

// The parser's recovery from text it could not read may read what comes before differently once more is written after
// it, so an operand goes only where nothing before it was skipped. A missing operand, an empty error, is no such text.
function skipsTextBefore(state: EditorState, pos: number): boolean {
  let skips = false;
  formulaTree(state).iterate({
    to: pos,
    enter: (node) => {
      if (node.type.isError && node.from < pos && node.to > node.from) skips = true;
      return !skips;
    },
  });
  return skips;
}

function endsReference(token: SyntaxNode, pos: number): boolean {
  for (let node: SyntaxNode | null = token; node && node.to === pos; node = node.parent) if (referenceOperands.has(node.name)) return true;
  return false;
}

// Whether what follows pos can come after an operand, so one inserted there stands on its own.
export function operandMayEndAt(state: EditorState, pos: number): boolean {
  let afterSpace = pos;
  while (afterSpace < state.doc.length && whitespace.test(state.sliceDoc(afterSpace, afterSpace + 1))) afterSpace++;
  if (afterSpace === state.doc.length) return true;
  const next = tokenAt(state, afterSpace, 1);
  if (next) return mayFollowOperand.has(next.name);
  const { arrayRowSeparator, arrayColumnSeparator } = state.facet(spreadsheetConfig).dialect;
  const char = state.sliceDoc(afterSpace, afterSpace + 1);
  return (char === arrayRowSeparator || char === arrayColumnSeparator) && insideNode(state, afterSpace, "ArrayConstant");
}

export function canStartOperand(state: EditorState, pos: number): boolean {
  return followsOperandStart(state, pos) && operandMayEndAt(state, pos);
}
