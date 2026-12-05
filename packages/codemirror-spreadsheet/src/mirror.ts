import * as history from "@codemirror/commands";
import { Annotation, type Extension, Transaction } from "@codemirror/state";
import { type Command, EditorView, keymap } from "@codemirror/view";
import { getFormulaMode, setFormulaMode } from "./pointing";

const mirrored = /* @__PURE__ */ Annotation.define<boolean>();

/** Copies this editor's text, selection and mode into the other editor as they change. The pointer is not copied: the other editor reads it back from the text. */
export function mirrorFormula(other: () => EditorView): Extension {
  return EditorView.updateListener.of((update) => {
    for (const tr of update.transactions) {
      if (tr.annotation(mirrored)) continue;
      const mode = getFormulaMode(tr.state);
      const modeChanged = mode && mode !== "point" && mode !== getFormulaMode(tr.startState);
      if (!tr.docChanged && !tr.selection && !modeChanged) continue;
      const target = other();
      const inStep = target.state.doc.eq(tr.startState.doc);
      const userEvent = tr.docChanged ? tr.annotation(Transaction.userEvent) : undefined;
      const replaced = { from: 0, to: target.state.doc.length, insert: tr.state.doc };
      target.dispatch({
        changes: inStep ? tr.changes : target.state.doc.eq(tr.state.doc) ? [] : replaced,
        selection: tr.state.selection,
        effects: modeChanged ? setFormulaMode.of(mode) : [],
        annotations: [
          mirrored.of(true),
          Transaction.addToHistory.of(tr.annotation(Transaction.addToHistory) !== false),
          ...(userEvent ? [Transaction.userEvent.of(userEvent)] : []),
        ],
      });
    }
  });
}

/** The history commands `sharedHistory` runs in the owner. Each defaults to the one from `@codemirror/commands`. */
export interface HistoryCommands {
  undo?: Command | undefined;
  redo?: Command | undefined;
  undoSelection?: Command | undefined;
  redoSelection?: Command | undefined;
}

/** Runs this editor's undo and redo keys and history input events in the owner editor instead. */
export function sharedHistory(owner: () => EditorView, commands: HistoryCommands = {}): Extension {
  const {
    undo = history.undo,
    redo = history.redo,
    undoSelection = history.undoSelection,
    redoSelection = history.redoSelection,
  } = commands;
  const inOwner = (command: Command) => () => {
    command(owner());
    return true;
  };
  const ownCommand = new Map<Command | undefined, Command>([
    [history.undo, undo],
    [history.redo, redo],
    [history.undoSelection, undoSelection],
    [history.redoSelection, redoSelection],
  ]);
  return [
    keymap.of(
      history.historyKeymap.flatMap((binding) => {
        const command = ownCommand.get(binding.run);
        return command ? [{ ...binding, run: inOwner(command) }] : [];
      }),
    ),
    EditorView.domEventHandlers({
      beforeinput(event) {
        const command = event.inputType === "historyUndo" ? undo : event.inputType === "historyRedo" ? redo : null;
        if (!command) return false;
        event.preventDefault();
        return inOwner(command)();
      },
    }),
  ];
}
