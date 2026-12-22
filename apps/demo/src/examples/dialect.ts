import { Compartment } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { formulaMode, type SpreadsheetDialect, spreadsheet } from "codemirror-spreadsheet";
import { dialect as functionsDialect } from "./functions";

// Imports nothing from the app, so the grid can read `currentDialect` without an import cycle.
const language = new Compartment();
let dialect = functionsDialect;

export const currentDialect = () => dialect;

// Each new state starts in the current dialect.
export const dialectLanguage = () => language.of(spreadsheet({ dialect }));

export function setDialect(views: readonly EditorView[], next: SpreadsheetDialect, showActiveCell: () => void) {
  dialect = next;
  if (formulaMode(views[0].state) === "ready") showActiveCell();
  else for (const view of views) view.dispatch({ effects: language.reconfigure(spreadsheet({ dialect })) });
}
