import { formulaMode, setFormulaModeEffect } from "codemirror-spreadsheet";
import { showActiveCell, view } from "./formula-bar";
import { grid } from "./grid";
import { currentDialect } from "./dialect";

export function startEntry(typed?: string, mode: "enter" | "edit" = typed === undefined ? "edit" : "enter") {
  const end = typed?.length ?? view.state.doc.length;
  view.dispatch({
    changes: typed === undefined ? [] : { from: 0, to: view.state.doc.length, insert: typed },
    selection: { anchor: end },
    effects: setFormulaModeEffect.of(mode),
  });
  view.focus();
}

grid.onKeyDown = (event) => {
  if (event.key === "Enter" && !event.ctrlKey && !event.metaKey && !event.altKey && formulaMode(view.state) === "ready") {
    event.preventDefault();
    if (currentDialect().spec.editing === "googleSheets") startEntry();
    else {
      grid.moveActiveCell({ rows: event.shiftKey ? -1 : 1, columns: 0 });
      showActiveCell();
    }
    return;
  }
  const typed = event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey;
  if (!typed && event.key !== "F2") return;
  event.preventDefault();
  startEntry(typed ? event.key : undefined);
};

grid.onCellDoubleClick = () => startEntry(undefined, view.state.doc.length ? "edit" : "enter");
