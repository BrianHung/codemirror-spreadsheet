import { argumentIndex, formulaTree } from "./tree";
import { EditorSelection, StateEffect, StateField, type EditorState, type Extension } from "@codemirror/state";
import { type Command, EditorView, getTooltip, keymap, showTooltip, type Tooltip, type TooltipView } from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";
import { spreadsheetConfig } from "./config";
import { activeParameters, type FunctionSpec, parameterLabel, withoutFilePrefix } from "./functions";
import { helpLink } from "./help-link";
import { FormulaMode } from "./pointing/modes";
import { getFormulaMode } from "./pointing/state";

/** The function call the caret is in. */
export interface ArgumentHint {
  /** The function name as written. */
  name: string;
  /** The function's spec, or null when it is not in `functions`. */
  spec: FunctionSpec | null;
  /** The index of the argument the caret is in, counted from zero. */
  argument: number;
  /** The indices of the parameters that argument may be. More than one after a repeating group. */
  parameters: readonly number[];
  /** Where the function name starts. */
  from: number;
  /** Where its opening parenthesis is. */
  open: number;
}

function insideArgList(node: SyntaxNode, pos: number): boolean {
  if (pos <= node.from) return false;
  const closed = node.lastChild?.name === ")";
  return !closed || pos < node.to;
}

export function argumentHintAt(state: EditorState, pos: number): ArgumentHint | null {
  let node: SyntaxNode | null = formulaTree(state).resolveInner(pos, -1).enterUnfinishedNodesBefore(pos);
  for (; node; node = node.parent) {
    if (node.name !== "ArgList" || !insideArgList(node, pos)) continue;
    const callee = node.parent?.firstChild;
    if (!callee || !/^(User|Ref)?Function$/.test(callee.name)) continue;
    const separators = node.getChildren("Separator");
    const argument = argumentIndex(node, pos);
    const count = node.lastChild?.name === ")" ? separators.length + 1 : undefined;
    const name = state.sliceDoc(callee.from, callee.to);
    const functions = state.facet(spreadsheetConfig).functionsByName;
    const key = name.toUpperCase();
    const spec = functions.get(key) ?? functions.get(withoutFilePrefix(key)) ?? null;
    return { name, spec, argument, parameters: spec ? activeParameters(spec, argument, count) : [], from: callee.from, open: node.from };
  }
  return null;
}

function argumentSpans(state: EditorState, open: number): { from: number; to: number }[] {
  const list = formulaTree(state).resolveInner(open, 1).parent;
  if (list?.name !== "ArgList") return [];
  const closed = list.lastChild?.name === ")";
  const edges = [
    open + 1,
    ...list.getChildren("Separator").flatMap((separator) => [separator.from, separator.to]),
    closed ? list.to - 1 : list.to,
  ];
  return Array.from({ length: edges.length / 2 }, (_, i) => {
    const text = state.sliceDoc(edges[i * 2], edges[i * 2 + 1]);
    const from = edges[i * 2] + text.length - text.trimStart().length;
    return { from, to: from + text.trim().length };
  });
}

function selectArgument(view: EditorView, index: number): boolean {
  const hint = getArgumentHint(view.state);
  const span = hint && argumentSpans(view.state, hint.open)[index];
  if (!span) return false;
  view.dispatch({ selection: EditorSelection.range(span.from, span.to), userEvent: "select.pointer", scrollIntoView: true });
  view.focus();
  return true;
}

export const setHintFocus = /* @__PURE__ */ StateEffect.define<boolean>();

export const closeArgumentHintEffect = /* @__PURE__ */ StateEffect.define<null>();
const showArgumentHintEffect = /* @__PURE__ */ StateEffect.define<null>();

interface HintState {
  hint: ArgumentHint | null;
  dismissed: number;
  focused: boolean;
  tooltip: Tooltip | null;
}

function render(dom: HTMLElement, view: EditorView): void {
  const { state } = view;
  const hint = state.field(argumentHintState).hint;
  dom.textContent = "";
  if (!hint?.spec) return;
  const custom = state.facet(spreadsheetConfig).hintRender;
  if (custom) {
    const content = custom(hint, state);
    dom.style.display = content ? "" : "none";
    if (content) dom.append(content);
    return;
  }
  const { spec, parameters } = hint;
  const params = spec.parameters ?? [{ name: "…" }];
  const { argumentSeparator } = state.facet(spreadsheetConfig).dialect;

  const signature = dom.appendChild(document.createElement("div"));
  signature.className = "cm-spreadsheet-hint-signature";
  signature.append(`${spec.name}(`);
  params.forEach((param, i) => {
    const item = signature.appendChild(document.createElement("span"));
    item.className = "cm-spreadsheet-hint-item";
    const label = item.appendChild(document.createElement("button"));
    label.type = "button";
    label.tabIndex = -1;
    label.textContent = parameterLabel(param);
    const active = parameters.includes(i);
    label.className = active ? "cm-spreadsheet-hint-param cm-spreadsheet-hint-active" : "cm-spreadsheet-hint-param";
    if (active) label.setAttribute("aria-current", "true");
    label.onmousedown = (event) => {
      event.preventDefault();
      selectArgument(view, i);
    };
    if (i < params.length - 1) {
      item.append(argumentSeparator);
      signature.append(" ");
    }
  });
  signature.append(")");

  const active = parameters.length === 1 ? params[parameters[0]] : undefined;
  const text = active?.description ? `${active.name}: ${active.description}` : spec.description;
  if (text) {
    const description = dom.appendChild(document.createElement("div"));
    description.className = "cm-spreadsheet-hint-description";
    description.textContent = text;
  }
  if (spec.helpUrl) {
    const link = dom.appendChild(helpLink(spec.helpUrl, state.phrase("Learn more")));
    link.className = "cm-spreadsheet-hint-help";
    link.onmousedown = (event) => event.preventDefault();
  }
}

function createTooltip(view: EditorView): TooltipView {
  const dom = document.createElement("div");
  dom.className =
    view.state.facet(spreadsheetConfig).hintPosition === "above" ? "cm-spreadsheet-hint" : "cm-spreadsheet-hint cm-spreadsheet-hint-below";
  dom.setAttribute("role", "status");
  dom.onmousedown = (event) => event.preventDefault();
  render(dom, view);
  return {
    dom,
    update(update) {
      if (update.startState.field(argumentHintState).hint !== update.state.field(argumentHintState).hint) {
        render(dom, update.view);
      }
    },
  };
}

const notDismissed = -1;

function nextHintState(state: EditorState, previous: HintState | null, dismiss: boolean, focused: boolean): HintState {
  const { anchor, head } = state.selection.main;
  const atHead = argumentHintAt(state, head);
  const hint = atHead && (anchor === head || argumentHintAt(state, anchor)?.open === atHead.open) ? atHead : null;
  const stillDismissed = hint && previous?.dismissed === hint.open;
  const dismissed = hint && (dismiss || stillDismissed) ? hint.open : notDismissed;

  let tooltip: Tooltip | null = null;
  const shows = focused && !state.readOnly && state.facet(spreadsheetConfig).hintTooltip && getFormulaMode(state) !== FormulaMode.Ready;
  if (hint?.spec && dismissed === notDismissed && shows) {
    const above = state.facet(spreadsheetConfig).hintPosition === "above";
    const shown = previous?.tooltip;
    tooltip =
      shown && shown.pos === hint.from && shown.above === above
        ? shown
        : { pos: hint.from, above, strictSide: false, arrow: false, create: createTooltip };
  }
  return { hint, dismissed, focused, tooltip };
}

const sameHint = (a: ArgumentHint | null, b: ArgumentHint | null) =>
  a === b || (!!a && !!b && a.spec === b.spec && a.name === b.name && a.argument === b.argument && a.from === b.from && a.open === b.open);

export const argumentHintState: StateField<HintState> = /* @__PURE__ */ StateField.define<HintState>({
  create: (state) => nextHintState(state, null, false, false),
  update(value, tr) {
    const dismiss = tr.effects.some((effect) => effect.is(closeArgumentHintEffect));
    const shownAgain = tr.effects.some((effect) => effect.is(showArgumentHintEffect));
    const previous =
      value.dismissed === notDismissed || shownAgain
        ? { ...value, dismissed: notDismissed }
        : { ...value, dismissed: tr.changes.mapPos(value.dismissed) };
    const focus = tr.effects.find((effect) => effect.is(setHintFocus));
    const next = nextHintState(tr.state, previous, dismiss, focus ? focus.value : value.focused);
    if (!sameHint(value.hint, next.hint)) return next;
    const unchanged = next.dismissed === value.dismissed && next.focused === value.focused && next.tooltip === value.tooltip;
    return unchanged ? value : { ...next, hint: value.hint };
  },
  provide: (field) => showTooltip.from(field, (value) => value.tooltip),
});

/** The call the selection is in, or null. It is reported whether or not the tooltip shows. */
export function getArgumentHint(state: EditorState): ArgumentHint | null {
  return state.field(argumentHintState, false)?.hint ?? null;
}

/** Closes the argument hint, or shows it again if it was closed. Bound to Shift-F1. */
export const toggleArgumentHint: Command = (view) => {
  const field = view.state.field(argumentHintState, false);
  if (!field?.hint || view.state.readOnly) return false;
  if (field.dismissed === notDismissed) return closeArgumentHint(view);
  view.dispatch({ effects: showArgumentHintEffect.of(null) });
  return true;
};

/** Closes the argument hint while it shows. Bound to Escape. */
export const closeArgumentHint: Command = (view) => {
  const tooltip = view.state.field(argumentHintState, false)?.tooltip;
  if (!tooltip || getTooltip(view, tooltip)?.dom.style.display === "none") return false;
  view.dispatch({ effects: closeArgumentHintEffect.of(null) });
  return true;
};

const hintTheme = /* @__PURE__ */ EditorView.baseTheme({
  ".cm-tooltip.cm-spreadsheet-hint": {
    padding: "4px 8px",
    width: "max-content",
    maxWidth: "min(480px, 90vw)",
    fontSize: "12px",
    lineHeight: "1.5",
  },
  ".cm-tooltip.cm-spreadsheet-hint-below:has(~ .cm-tooltip-autocomplete)": { display: "none" },
  ".cm-tooltip-autocomplete ~ .cm-tooltip.cm-spreadsheet-hint-below": { display: "none" },
  ".cm-spreadsheet-hint-item": { whiteSpace: "nowrap" },
  ".cm-spreadsheet-hint-signature": { fontFamily: "monospace", whiteSpace: "pre-wrap" },
  ".cm-spreadsheet-hint-param": {
    opacity: "0.7",
    cursor: "pointer",
    font: "inherit",
    color: "inherit",
    background: "none",
    border: "none",
    padding: "0",
  },
  ".cm-spreadsheet-hint-active": { opacity: "1", fontWeight: "bold", textDecoration: "underline" },
  ".cm-spreadsheet-hint-description": { opacity: "0.8", marginTop: "2px" },
  ".cm-spreadsheet-hint-help": { display: "inline-block", marginTop: "2px", color: "inherit", opacity: "0.8" },
});

export function argumentHints(): Extension {
  return [
    argumentHintState,
    // `focusChangeEffect` is dropped when the focus comes with a change, as a click in the text does.
    EditorView.updateListener.of(({ focusChanged, state, view }) => {
      if (focusChanged || state.field(argumentHintState).focused !== view.hasFocus)
        view.dispatch({ effects: setHintFocus.of(view.hasFocus) });
    }),
    hintTheme,
    keymap.of([
      { key: "Escape", run: closeArgumentHint, stopPropagation: true },
      { key: "Shift-F1", run: toggleArgumentHint, stopPropagation: true },
    ]),
  ];
}
