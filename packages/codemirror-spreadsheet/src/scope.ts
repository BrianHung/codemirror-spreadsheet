import { argumentIndex, formulaTree } from "./tree";
import type { EditorState } from "@codemirror/state";
import type { SyntaxNode } from "@lezer/common";
import { withoutFilePrefix } from "./functions";

const nameOf = (state: EditorState, node: SyntaxNode) =>
  node.name === "OptionalParameter" ? state.sliceDoc(node.from + 1, node.to - 1) : state.sliceDoc(node.from, node.to);

const calleeOf = (state: EditorState, args: SyntaxNode) => {
  const callee = args.prevSibling;
  return callee ? withoutFilePrefix(state.sliceDoc(callee.from, callee.to)).toUpperCase() : "";
};

export const isLambdaArgs = (state: EditorState, args: SyntaxNode): boolean =>
  args.name === "ArgList" && calleeOf(state, args) === "LAMBDA";

interface Definition {
  node: SyntaxNode;
  argument: number;
}

function definitions(state: EditorState, args: SyntaxNode): Definition[] {
  const fn = calleeOf(state, args);
  if (fn !== "LET" && fn !== "LAMBDA") return [];
  const last = args.getChildren("Separator").length;
  const defined: Definition[] = [];
  let argument = 0;
  for (let child = args.firstChild; child; child = child.nextSibling) {
    if (child.name === "Separator") argument++;
    else if ((child.name === "Name" || child.name === "OptionalParameter") && argument < last && (fn === "LAMBDA" || argument % 2 === 0))
      defined.push({ node: child, argument });
  }
  return defined;
}

// A LET name is in scope after its value, a LAMBDA parameter after its own argument.
export function localNames(state: EditorState, pos: number): Set<string> {
  const names = new Set<string>();
  for (let node: SyntaxNode | null = formulaTree(state).resolveInner(pos, -1); node; node = node.parent) {
    if (node.name !== "ArgList") continue;
    const at = argumentIndex(node, pos);
    const lambda = calleeOf(state, node) === "LAMBDA";
    for (const { node: name, argument } of definitions(state, node))
      if (lambda ? argument < at : argument + 1 < at) names.add(nameOf(state, name));
  }
  return names;
}

export function isLocalName(state: EditorState, node: SyntaxNode): boolean {
  if (node.parent?.name === "ArgList" && definitions(state, node.parent).some((name) => name.node.from === node.from)) return true;
  const name = nameOf(state, node).toUpperCase();
  return [...localNames(state, node.from)].some((local) => local.toUpperCase() === name);
}
