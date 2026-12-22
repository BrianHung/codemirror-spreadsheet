import {
  cursorCharLeft,
  cursorCharRight,
  cursorLineDown,
  cursorLineUp,
  defaultKeymap,
  history,
  historyKeymap,
  selectCharLeft,
  selectCharRight,
  selectLineDown,
  selectLineUp,
} from "@codemirror/commands";
import { autocompletion, closeBrackets, closeBracketsKeymap, closeCompletion, completionStatus } from "@codemirror/autocomplete";
import { bracketMatching, syntaxHighlighting } from "@codemirror/language";
import { linter } from "@codemirror/lint";
import { Compartment, EditorSelection, EditorState, type Extension, Prec } from "@codemirror/state";
import { type Command, EditorView, keymap } from "@codemirror/view";
import { closeSignatureHelp, signatureHelp } from "codemirror-parameter-hints";
import {
  clickCell,
  closedFormula,
  type CommitStep,
  formulaContext,
  needsFormulaRefresh,
  formulaMode,
  currentPointer,
  pointerSheet,
  formulaReferences,
  mirrorFormula,
  pointCue,
  pointing,
  referenceColor,
  referenceHighlighting,
  renderBracketMatch,
  setFormulaModeEffect,
  sharedHistory,
  SpreadsheetDialect,
  type SpreadsheetDialectSpec,
  spreadsheet,
  spreadsheetLinter,
} from "codemirror-spreadsheet";
import { type CellPosition, columnLetters } from "lezer-spreadsheet";
import type { Engine } from "./engines";
import { createGrid } from "./grid";
import { highlight } from "./highlight";

export interface SheetOptions {
  rows: number;
  columns: number;
  /** The sheet's size, where it runs past the rows and columns shown. */
  maxRows?: number;
  maxColumns?: number;
  active: CellPosition;
  sheet?: string;
  /** The formulas' dialect, to which the engine's functions are added. */
  dialect?: SpreadsheetDialectSpec;
  /** Whether the editor points at cells. Defaults to true. */
  pointing?: boolean;
  /** Automatically close typed brackets. Defaults to false. */
  closeBrackets?: boolean;
  /** Whether the parameter hints show above the formula bar, clear of the column headers. Defaults to true. */
  hintsAbove?: boolean;
  context?: Parameters<typeof formulaContext>[0];
  extensions?: Extension;
  /** Effects to share between the formula bar and cell editor. Defaults to none. */
  sharedEffects?: NonNullable<Parameters<typeof mirrorFormula>[1]>["sharedEffects"];
  /** Whether Enter after Tab goes back to the column the entries started in. Defaults to true. */
  tabReturns?: boolean;
  /** Whether a Shift-click extends the reference, rather than adding one. Defaults to true. */
  shiftExtends?: boolean;
  /** Whether an entry ended after a click on another sheet's tab keeps its cell selected. Defaults to false. */
  otherSheetStays?: boolean;
  /** Whether the double-click that opens an entry puts the caret where it clicked, rather than at the end. Defaults to true. */
  caretAtClick?: boolean;
}

export interface Sheet {
  view: EditorView;
  setCloseBrackets(enabled: boolean): void;
  destroy(): void;
}

const scrollKeys = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "PageUp", "PageDown", "Home", "End"]);

export function mountSheet(root: HTMLElement, engine: Engine, options: SheetOptions): Sheet {
  const {
    rows,
    columns,
    sheet = null,
    maxRows = rows,
    maxColumns = columns,
    tabReturns = true,
    shiftExtends = true,
    caretAtClick = true,
  } = options;
  const gridElement = root.querySelector<HTMLElement>(".sheet-grid")!;
  const tabs = root.querySelector<HTMLElement>(".sheet-tabs")!;
  const badge = root.querySelector<HTMLElement>(".mode")!;
  const cellEditor = root.querySelector<HTMLElement>(".cell-editor")!;
  let active = options.active;
  let bracketsEnabled = options.closeBrackets ?? false;
  const brackets = new Compartment();
  const bracketExtensions = (enabled: boolean): Extension => (enabled ? [closeBrackets(), keymap.of(closeBracketsKeymap)] : []);
  const dialect = SpreadsheetDialect.define({
    ...options.dialect,
    functions: engine.functions,
  });
  const clamp = (cell: CellPosition): CellPosition => ({
    row: Math.max(0, Math.min(maxRows - 1, cell.row)),
    column: Math.max(0, Math.min(maxColumns - 1, cell.column)),
  });
  const editing = () => formulaMode(view.state) !== "ready";
  // The sheet whose tab was clicked during the entry.
  let tabSheet: string | null = null;
  const shownSheet = () => tabSheet ?? pointerSheet(view.state) ?? sheet;
  const activeCells = options.context?.activeCells ?? {};

  let tabbedFrom: number | null = null;

  function select(cell: CellPosition): void {
    tabbedFrom = null;
    tabSheet = null;
    active = clamp(cell);
    const text = engine.input(active.row, active.column);
    const selection = EditorSelection.cursor(text.length);
    // A tooltip may still have a measurement queued at a position in the previous cell.
    for (const editor of [view, cellView]) {
      closeCompletion(editor);
      closeSignatureHelp(editor);
    }
    view.setState(EditorState.create({ doc: text, selection, extensions: barExtensions() }));
    cellView.setState(EditorState.create({ doc: text, selection, extensions: cellExtensions() }));
    draw();
    grid.reveal(active);
  }

  // With `tabReturns`, Enter after Tab goes to the column the entries started in.
  function step(by: CommitStep): void {
    const start = by.key === "Tab" && tabReturns ? (tabbedFrom ?? active.column) : null;
    const column = by.key === "Enter" && tabbedFrom !== null ? tabbedFrom : active.column + by.columns;
    select(by.to ?? { row: active.row + by.rows, column });
    tabbedFrom = start;
    grid.focus();
  }

  function startEntry(typed?: string, mode: "enter" | "edit" = typed === undefined ? "edit" : "enter"): void {
    const end = typed?.length ?? cellView.state.doc.length;
    cellView.dispatch({
      changes: typed === undefined ? [] : { from: 0, to: cellView.state.doc.length, insert: typed },
      selection: { anchor: end },
      effects: setFormulaModeEffect.of(mode),
    });
    cellView.focus();
  }

  const extensions = (own: Extension): Extension => [
    own,
    formulaContext({ ...options.context, origin: active, sheet }),
    referenceHighlighting(),
    spreadsheet({ dialect }),
    options.pointing === false ? [] : [pointing(pointingConfig), pointCue()],
    // Neither the hints nor the list wait, so that what a key does never depends on how fast it
    // follows the last one. Accepting a table lists its columns.
    signatureHelp({ above: options.hintsAbove !== false, delay: 0, needsRefresh: needsFormulaRefresh }),
    autocompletion({
      icons: false,
      activateOnTypingDelay: 0,
      interactionDelay: 0,
      activateOnCompletion: (completion) => completion.type === "class",
    }),
    bracketMatching({ renderMatch: renderBracketMatch }),
    linter(spreadsheetLinter(), { needsRefresh: needsFormulaRefresh }),
    syntaxHighlighting(highlight),
    brackets.of(bracketExtensions(bracketsEnabled)),
    options.extensions ?? [],
    keymap.of(defaultKeymap),
  ];
  const label = (name: string) => EditorView.contentAttributes.of({ "aria-label": name });
  // The formula bar keeps the history for both, and the grid follows it.
  const outsideList =
    (command: Command): Command =>
    (target) =>
      completionStatus(target.state) !== "active" && command(target);
  // Sheets' formula bar is a text field: its arrows only move the caret. Given before `pointing`, at its precedence.
  const caretArrows =
    dialect.spec.editing === "googleSheets"
      ? Prec.highest(
          keymap.of([
            { key: "ArrowUp", run: outsideList(cursorLineUp), shift: selectLineUp },
            { key: "ArrowDown", run: outsideList(cursorLineDown), shift: selectLineDown },
            { key: "ArrowLeft", run: cursorCharLeft, shift: selectCharLeft },
            { key: "ArrowRight", run: cursorCharRight, shift: selectCharRight },
          ]),
        )
      : [];
  const barExtensions = () =>
    extensions([caretArrows, history(), keymap.of(historyKeymap), label("Formula"), EditorView.updateListener.of(() => draw())]);
  const cellExtensions = () => extensions([sharedHistory(() => view), label("Cell")]);

  const pointingConfig: NonNullable<Parameters<typeof pointing>[0]> = {
    maxRows,
    maxColumns,
    filled: (_state, { row, column }, { sheet }) => engine.value(row, column, sheet) !== "",
    commit(view, direction) {
      engine.set(active.row, active.column, closedFormula(view.state));
      const stays = options.otherSheetStays && tabSheet !== null && tabSheet !== sheet;
      if (direction.extend) {
        // As Excel, which keeps the active cell and extends the selection.
        select(active);
        grid.extendTo(clamp({ row: active.row + direction.rows, column: active.column + direction.columns }));
        grid.focus();
      } else step(stays ? { rows: 0, columns: 0 } : direction);
      return true;
    },
    navigate: (_, direction) => {
      if (direction.key === "Enter" && dialect.spec.editing === "googleSheets") startEntry();
      else step(direction);
      return true;
    },
    cancel() {
      select(active);
      grid.focus();
      return true;
    },
  };
  const view: EditorView = new EditorView({
    parent: root.querySelector<HTMLElement>(".editor")!,
    dispatchTransactions: mirrorFormula(() => cellView, { sharedEffects: options.sharedEffects }),
  });
  const cellView: EditorView = new EditorView({
    parent: cellEditor,
    dispatchTransactions: mirrorFormula(() => view, { sharedEffects: options.sharedEffects }),
  });
  // The editor an entry is typed in, which keeps the focus through clicks on the grid.
  let typingIn = cellView;

  const grid = createGrid(gridElement, {
    onSelect: (cell) => select(cell),
    onActivate: () => startEntry(undefined, !cellView.state.doc.length && (dialect.spec.editing ?? "excel") === "excel" ? "enter" : "edit"),
    onKeyDown(event) {
      if (event.key === "Enter" && !event.ctrlKey && !event.metaKey && !event.altKey && !editing()) {
        event.cancel();
        event.preventDefault();
        if (dialect.spec.editing === "googleSheets") startEntry();
        else step({ rows: event.shiftKey ? -1 : 1, columns: 0, key: "Enter" });
        return;
      }
      if (scrollKeys.has(event.key)) event.preventDefault();
      const printable = event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey;
      const clear = event.key === "Delete" || event.key === "Backspace";
      if (event.key !== "F2" && !clear && !printable) return;
      event.cancel();
      event.preventDefault();
      // The grid takes the focus a frame after a click, so keys typed sooner can land here after the
      // first started an entry. They go on with it rather than start another.
      if (editing()) {
        if (printable) typingIn.dispatch(typingIn.state.replaceSelection(event.key), { userEvent: "input.type" });
        typingIn.focus();
      } else if (clear) {
        engine.clear(grid.selection());
        select(active);
      } else {
        startEntry(printable ? event.key : undefined);
      }
    },
    onScroll: () => placeCellEditor(),
  });

  function placeCellEditor(): void {
    const cell = shownSheet() === sheet ? grid.bounds(active) : undefined;
    const origin = root.getBoundingClientRect();
    if (cell)
      Object.assign(cellEditor.style, {
        left: `${cell.x - origin.x}px`,
        top: `${cell.y - origin.y}px`,
        minWidth: `${cell.width}px`,
        height: `${cell.height}px`,
      });
    cellEditor.classList.toggle("elsewhere", !cell);
  }

  function draw(): void {
    const { state } = view;
    const mode = formulaMode(state) ?? "ready";
    badge.textContent = mode;
    badge.dataset.mode = mode;
    const pointer = currentPointer(state);
    gridElement.dataset.pointer = pointer?.text ?? "";
    gridElement.dataset.active = columnLetters(active.column) + (active.row + 1);
    const shown = shownSheet();
    const own = shown === sheet;
    const seen = new Set<string>();
    const highlights = [];
    for (const ref of formulaReferences(state)) {
      const elsewhere = ref.file !== null || (ref.sheet ?? sheet) !== shown;
      if (!ref.range || elsewhere || seen.has(ref.key) || ref.range.startRow >= maxRows || ref.range.startColumn >= maxColumns) continue;
      seen.add(ref.key);
      const range = {
        ...ref.range,
        endRow: Math.min(ref.range.endRow, maxRows - 1),
        endColumn: Math.min(ref.range.endColumn, maxColumns - 1),
      };
      highlights.push({ range, color: referenceColor(state, ref.colorIndex), pointing: pointer?.from === ref.from });
    }
    const shownActive = own ? active : (activeCells[shown ?? ""] ?? { row: 0, column: 0 });
    const head = pointer && { row: pointer.head.row?.index ?? null, column: pointer.head.column?.index ?? null };
    grid.update({
      rows,
      columns,
      maxRows,
      maxColumns,
      active: shownActive,
      head,
      highlights,
      text: (row, column) => engine.value(row, column, shown),
    });
    placeCellEditor();
    cellEditor.classList.toggle("ready", mode === "ready");
    for (const tab of tabButtons) tab.ariaSelected = String(tab.textContent === shown);
  }

  const listeners = new AbortController();
  for (const editor of [view, cellView])
    editor.contentDOM.addEventListener("focus", () => (typingIn = editor), { signal: listeners.signal });
  // Glide focuses its canvas after a click or the double-click that opened our editor.
  gridElement.addEventListener(
    "focusin",
    () => {
      if (editing()) typingIn.focus();
    },
    { signal: listeners.signal },
  );
  let dragging = false;
  let pressed = false;
  let pressedInReady = false;
  // A double-click's second press can land on the editor it opened.
  const opensEntry = (event: MouseEvent) => [gridElement, cellEditor].some((part) => part.contains(event.target as Node));
  window.addEventListener(
    "mousedown",
    (event) => {
      if (event.detail === 1) pressedInReady = opensEntry(event) && !editing();
      // Kept from the editor, which would move the caret from the end where the entry started it.
      else if (event.detail === 2 && pressedInReady && !caretAtClick && opensEntry(event)) {
        event.preventDefault();
        event.stopPropagation();
      }
    },
    { capture: true, signal: listeners.signal },
  );
  gridElement.addEventListener(
    "mousedown",
    (event) => {
      const hit = editing() ? grid.hitTest(event.clientX, event.clientY) : null;
      if (!hit) return;
      event.preventDefault();
      event.stopPropagation();
      pressed = true;
      const add = event.ctrlKey || event.metaKey;
      const extend = event.shiftKey && shiftExtends;
      const options = { extend, add, kind: extend ? undefined : hit.kind, sheet: shownSheet() };
      clickCell({ row: hit.row, column: hit.column }, options)(view);
      dragging = currentPointer(view.state) !== null;
    },
    { capture: true, signal: listeners.signal },
  );
  window.addEventListener(
    "mousemove",
    (event) => {
      const hit = dragging && event.buttons === 1 ? grid.hitTest(event.clientX, event.clientY) : null;
      if (hit) clickCell(hit, { extend: true, sheet: shownSheet() })(view);
    },
    { signal: listeners.signal },
  );
  // The double-click that opens the entry puts the caret where it clicked.
  window.addEventListener(
    "dblclick",
    (event) => {
      const at =
        caretAtClick && pressedInReady && editing() && opensEntry(event)
          ? cellView.posAtCoords({ x: event.clientX, y: event.clientY })
          : null;
      if (at !== null) cellView.dispatch({ selection: { anchor: at } });
    },
    { signal: listeners.signal },
  );
  for (const type of ["mouseup", "click"] as const) {
    window.addEventListener(
      type,
      (event) => {
        if (!pressed) return;
        event.stopPropagation();
        dragging = false;
        setTimeout(() => {
          pressed = false;
        });
      },
      { capture: true, signal: listeners.signal },
    );
  }

  const tabButtons = tabs.querySelectorAll("button");
  for (const tab of tabButtons) {
    // Keeps the focus in the entry, as a click on the grid does.
    tab.addEventListener("mousedown", (event) => event.preventDefault(), { signal: listeners.signal });
    tab.addEventListener(
      "click",
      () => {
        if (!editing()) return;
        tabSheet = tab.textContent;
        draw();
      },
      { signal: listeners.signal },
    );
  }

  select(active);
  return {
    view,
    setCloseBrackets(enabled) {
      bracketsEnabled = enabled;
      for (const editor of [view, cellView]) editor.dispatch({ effects: brackets.reconfigure(bracketExtensions(enabled)) });
    },
    destroy() {
      listeners.abort();
      grid.destroy();
      view.destroy();
      cellView.destroy();
      engine.destroy();
    },
  };
}
