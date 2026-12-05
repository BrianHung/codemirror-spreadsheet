import { formulaTree } from "./tree";
import type { EditorState } from "@codemirror/state";

/** Whether the text parses as a formula rather than plain text. */
export function isFormula(state: EditorState): boolean {
  const content = formulaTree(state).topNode.firstChild;
  return !!content && content.name !== "Text";
}

const closers: Readonly<Record<string, string>> = { "(": ")", "{": "}", "[": "]" };
const closing = new Set(Object.values(closers));
const closedString = /^"(?:[^"]|"")*"$/;

// What closes the brackets and the string the text leaves open, or null when a closer does not match its opener or an
// array is left open, which no spreadsheet closes.
function missingClosers(state: EditorState): string | null {
  const text = state.doc.toString();
  const open: { closer: string; array: boolean }[] = [];
  let openString = false;
  let mismatched = false;
  formulaTree(state).iterate({
    enter({ name, from, to, node }) {
      if (closers[name]) open.push({ closer: closers[name], array: node.parent?.name === "ArrayConstant" });
      else if (name === open[open.length - 1]?.closer) open.pop();
      else if (closing.has(name)) mismatched = true;
      else if (name === "String") openString = !closedString.test(text.slice(from, to));
    },
  });
  if (mismatched || open.some(({ array }) => array)) return null;
  return (
    (openString ? '"' : "") +
    open
      .map(({ closer }) => closer)
      .reverse()
      .join("")
  );
}

/** The text with the brackets and string it leaves open closed, as a spreadsheet does on Enter, or the text as it is when that would not close it. */
export function closedFormula(state: EditorState): string {
  const text = state.doc.toString();
  const closers = isFormula(state) ? missingClosers(state) : null;
  if (!closers) return text;
  const closed = state.update({ changes: { from: text.length, insert: closers } }).state;
  return missingClosers(closed) === "" ? closed.doc.toString() : text;
}
