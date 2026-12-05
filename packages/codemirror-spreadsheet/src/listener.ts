import type { EditorState, Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

export function onChange<T>(
  read: (state: EditorState) => T,
  callback: (value: T, view: EditorView) => void,
  same: (a: T, b: T) => boolean = Object.is,
): Extension {
  return EditorView.updateListener.of((update) => {
    const value = read(update.state);
    if (!same(value, read(update.startState))) callback(value, update.view);
  });
}
