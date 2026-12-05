import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import type { SyntaxNode, Tree } from "@lezer/common";

// CodeMirror parses in time slices, which can stop short on a busy machine. A formula is one cell's text, so it is
// always parsed whole: every decision here reads the complete tree.
export function formulaTree(state: EditorState): Tree {
  return ensureSyntaxTree(state, state.doc.length, Infinity) ?? syntaxTree(state);
}

/** Whether the text before pos lies inside a node named `name`. */
export function insideNode(state: EditorState, pos: number, name: string): boolean {
  for (let node: SyntaxNode | null = formulaTree(state).resolveInner(pos, -1); node; node = node.parent)
    if (node.name === name) return true;
  return false;
}

export const argumentIndex = (args: SyntaxNode, pos: number) =>
  args.getChildren("Separator").filter((separator) => separator.to <= pos).length;
