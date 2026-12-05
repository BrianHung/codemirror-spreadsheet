import { type EditorState, Transaction, type TransactionSpec } from "@codemirror/state";
import { EditorView, type ViewUpdate } from "@codemirror/view";

export function stubView(state: EditorState, onDispatch?: (tr: Transaction) => void): EditorView {
  const view = {
    state,
    dispatch(...specs: TransactionSpec[]) {
      const startState = view.state;
      const tr = specs[0] instanceof Transaction ? specs[0] : startState.update(...specs);
      onDispatch?.(tr);
      view.state = tr.state;
      const update = { startState, state: view.state, view, transactions: [tr], docChanged: tr.docChanged, changes: tr.changes };
      for (const listener of view.state.facet(EditorView.updateListener)) listener(update as unknown as ViewUpdate);
    },
    focus() {},
  };
  return view as unknown as EditorView;
}
