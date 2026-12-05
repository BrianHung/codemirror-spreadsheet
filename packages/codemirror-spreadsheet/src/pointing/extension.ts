import { type Extension, Prec } from "@codemirror/state";
import { EditorView, type KeyBinding, keymap } from "@codemirror/view";
import { type PointingConfig, pointingConfig } from "./config";
import { pointCue } from "./cue";
import { isAboveCompletion, pointingKeymap } from "./keymap";
import { FormulaMode } from "./modes";
import { getFormulaMode, pointingHistory, pointingState, setTouched, touched } from "./state";

const modeAnnouncements: Partial<Record<FormulaMode, string>> = {
  ready: "Ready",
  enter: "Enter mode: arrow keys choose cells",
  edit: "Edit mode: arrow keys move the caret",
};

const announceMode = /* @__PURE__ */ EditorView.updateListener.of(({ state, startState, view }) => {
  const mode = getFormulaMode(state);
  const before = getFormulaMode(startState);
  const announcement = mode && mode !== before && before !== FormulaMode.Point && modeAnnouncements[mode];
  if (announcement) view.dispatch({ effects: EditorView.announce.of(state.phrase(announcement)) });
});

// Above the default keys, and for the keys that act while completion is open, above completion's.
export const pointingKeys = (bindings: readonly KeyBinding[]): Extension => [
  Prec.high(keymap.of(bindings.filter((binding) => !isAboveCompletion(binding)))),
  Prec.highest(keymap.of(bindings.filter(isAboveCompletion))),
];

export function pointing(config: PointingConfig = {}, bindings: readonly KeyBinding[] = pointingKeymap): Extension {
  return [
    pointingConfig.of(config),
    pointingState,
    pointingHistory,
    touched,
    EditorView.domEventObservers({
      touchend: (_, view) => view.dispatch({ effects: setTouched.of(true) }),
      keydown: (_, view) => view.state.field(touched) && view.dispatch({ effects: setTouched.of(false) }),
    }),
    announceMode,
    config.cue === false ? [] : pointCue,
    pointingKeys(bindings),
    EditorView.contentAttributes.of((view) => ({ "data-formula-mode": getFormulaMode(view.state) ?? "" })),
  ];
}
