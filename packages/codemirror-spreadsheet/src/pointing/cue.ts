import type { Extension } from "@codemirror/state";
import { Decoration, EditorView, WidgetType } from "@codemirror/view";
import { canStartOperand } from "../operand";
import { FormulaMode } from "./modes";
import { pointingState } from "./state";

class CueWidget extends WidgetType {
  toDOM(): HTMLElement {
    const span = document.createElement("span");
    span.className = "cm-spreadsheet-point-cue";
    span.setAttribute("aria-hidden", "true");
    return span;
  }
  ignoreEvent(): boolean {
    return false;
  }
}

const cueMark = /* @__PURE__ */ Decoration.widget({ widget: new CueWidget(), side: 1 });

export const pointCue: Extension = [
  /* @__PURE__ */ EditorView.decorations.compute([pointingState, "selection", "doc"], (state) => {
    const caret = state.selection.main;
    const canStartReference =
      state.field(pointingState).mode === FormulaMode.Enter && !state.readOnly && caret.empty && canStartOperand(state, caret.head);
    return canStartReference ? Decoration.set([cueMark.range(caret.head)]) : Decoration.none;
  }),
  /* @__PURE__ */ EditorView.baseTheme({
    ".cm-spreadsheet-point-cue": {
      display: "inline-block",
      width: "0.6em",
      height: "0.35em",
      marginLeft: "1px",
      border: "1px solid currentColor",
      borderTop: "none",
      opacity: "0.45",
      verticalAlign: "baseline",
    },
  }),
];
