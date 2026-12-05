import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { syntaxHighlighting } from "@codemirror/language";
import { EditorSelection, EditorState, type Extension } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import {
  type CellPosition,
  canPoint,
  closedFormula,
  commitFormula,
  getFormulaMode,
  getPointer,
  getReferences,
  type GridStep,
  type PointerSpan,
  pointAt,
  setFormulaMode,
  type SpreadsheetConfig,
  spreadsheet,
} from "codemirror-spreadsheet";
import type { Engine } from "./engines";
import { createGrid } from "./grid";
import { CELL_PADDING, MARKER_WIDTH } from "./grid-metrics";
import { highlight } from "./highlight";

export interface SheetOptions {
  rows: number;
  columns: number;
  active: CellPosition;
  sheet?: string;
  config?: SpreadsheetConfig;
  extensions?: Extension;
}

export interface Sheet {
  view: EditorView;
  value(row: number, column: number): string;
  destroy(): void;
}

const scrollKeys = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "PageUp", "PageDown", "Home", "End"]);

export function mountSheet(root: HTMLElement, engine: Engine, options: SheetOptions): Sheet {
  const { rows, columns, sheet = null } = options;
  const gridElement = root.querySelector<HTMLElement>(".sheet-grid")!;
  const badge = root.querySelector<HTMLElement>(".mode")!;
  let active = options.active;
  root.style.setProperty("--marker-width", `${MARKER_WIDTH}px`);
  root.style.setProperty("--cell-padding", `${CELL_PADDING}px`);

  const clamp = (cell: CellPosition): CellPosition => ({
    row: Math.max(0, Math.min(rows - 1, cell.row)),
    column: Math.max(0, Math.min(columns - 1, cell.column)),
  });
  const editing = () => getFormulaMode(view.state) !== "ready";

  let tabbedFrom: number | null = null;

  function select(cell: CellPosition): void {
    tabbedFrom = null;
    active = clamp(cell);
    const text = engine.input(active.row, active.column);
    view.setState(EditorState.create({ doc: text, selection: EditorSelection.cursor(text.length), extensions }));
    draw();
  }

  // After Tab, Enter goes to the column the entries started in.
  function step(by: GridStep): void {
    const start = by.key === "tab" ? (tabbedFrom ?? active.column) : null;
    const column = by.key === "enter" && tabbedFrom !== null ? tabbedFrom : active.column + by.columns;
    select({ row: active.row + by.rows, column });
    tabbedFrom = start;
    grid.focus();
  }

  function edit(text?: string): void {
    view.focus();
    if (text === undefined) view.dispatch({ selection: EditorSelection.cursor(view.state.doc.length), effects: setFormulaMode.of("edit") });
    else
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: text },
        selection: EditorSelection.cursor(text.length),
        userEvent: "input.type",
      });
  }

  const extensions: Extension = [
    history(),
    spreadsheet({
      functions: engine.functions,
      highlight: false,
      ...options.config,
      origin: () => active,
      sheet,
      pointing: {
        mode: "ready",
        rows,
        columns,
        move(from, by) {
          let cell = { row: from.row + by.rows, column: from.column + by.columns };
          if (!by.jump) return cell;
          const filled = (c: CellPosition) =>
            c.row >= 0 && c.row < rows && c.column >= 0 && c.column < columns && engine.value(c.row, c.column) !== "";
          for (
            let next = cell;
            next.row >= 0 && next.row < rows && next.column >= 0 && next.column < columns;
            next = { row: next.row + by.rows, column: next.column + by.columns }
          ) {
            cell = next;
            if (filled(next) && !filled({ row: next.row + by.rows, column: next.column + by.columns })) break;
          }
          return cell;
        },
        commit(view, direction) {
          engine.set(active.row, active.column, closedFormula(view.state));
          step(direction);
          return true;
        },
        navigate: (_, direction) => {
          step(direction);
          return true;
        },
        cancel() {
          select(active);
          grid.focus();
          return true;
        },
      },
    }),
    syntaxHighlighting(highlight),
    keymap.of([...defaultKeymap, ...historyKeymap]),
    EditorView.contentAttributes.of({ "aria-label": "Formula" }),
    EditorView.updateListener.of(() => draw()),
    options.extensions ?? [],
  ];
  const view = new EditorView({ parent: root.querySelector<HTMLElement>(".editor")!, extensions });

  const grid = createGrid(gridElement, {
    onSelect: (cell) => select(cell),
    onActivate: () => edit(),
    onKeyDown(event) {
      if (scrollKeys.has(event.key)) event.preventDefault();
      const printable = event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey;
      const clear = event.key === "Delete" || event.key === "Backspace";
      if (event.key !== "F2" && !clear && !printable) return;
      event.cancel();
      event.preventDefault();
      if (clear) {
        const { startRow, startColumn, endRow, endColumn } = grid.selection();
        for (let row = startRow; row <= endRow; row++)
          for (let column = startColumn; column <= endColumn; column++) engine.set(row, column, "");
        select(active);
      } else {
        edit(printable ? event.key : undefined);
      }
    },
  });

  function draw(): void {
    const { state } = view;
    const mode = getFormulaMode(state) ?? "ready";
    badge.textContent = mode;
    badge.dataset.mode = mode;
    const pointer = getPointer(state);
    gridElement.dataset.pointer = pointer?.text ?? "";
    const seen = new Set<string>();
    const highlights = [];
    for (const ref of getReferences(state)) {
      const elsewhere = ref.file !== null || (ref.sheet !== null && ref.sheet !== sheet);
      if (!ref.range || elsewhere || seen.has(ref.key) || ref.range.startRow >= rows || ref.range.startColumn >= columns) continue;
      seen.add(ref.key);
      const range = { ...ref.range, endRow: Math.min(ref.range.endRow, rows - 1), endColumn: Math.min(ref.range.endColumn, columns - 1) };
      highlights.push({ range, color: ref.color, pointing: pointer?.from === ref.from });
    }
    const entry = mode === "ready" ? null : state.doc.toString();
    grid.update({
      rows,
      columns,
      active,
      highlights,
      text: (row, column) => (entry !== null && row === active.row && column === active.column ? entry : engine.value(row, column)),
    });
  }

  const listeners = new AbortController();
  let dragging: PointerSpan | null = null;
  let pressed = false;
  gridElement.addEventListener(
    "mousedown",
    (event) => {
      const hit = editing() ? grid.hitTest(event.clientX, event.clientY) : null;
      if (!hit) return;
      event.preventDefault();
      event.stopPropagation();
      pressed = true;
      if (canPoint(view.state)) {
        const pointed = pointAt(view, hit, {
          extend: event.shiftKey,
          add: event.ctrlKey || event.metaKey,
          span: event.shiftKey ? undefined : hit.span,
          sheet,
        });
        dragging = pointed ? (getPointer(view.state)?.span ?? null) : null;
      } else {
        commitFormula()(view);
        if (!editing()) select(hit);
      }
    },
    { capture: true, signal: listeners.signal },
  );
  window.addEventListener(
    "mousemove",
    (event) => {
      const hit = dragging && event.buttons === 1 ? grid.hitTest(event.clientX, event.clientY) : null;
      if (hit) pointAt(view, hit, { extend: true, span: dragging!, sheet });
    },
    { signal: listeners.signal },
  );
  for (const type of ["mouseup", "click"] as const) {
    window.addEventListener(
      type,
      (event) => {
        if (!pressed) return;
        event.stopPropagation();
        dragging = null;
        setTimeout(() => {
          pressed = false;
        });
      },
      { capture: true, signal: listeners.signal },
    );
  }

  select(active);
  return {
    view,
    value: (row, column) => engine.value(row, column),
    destroy() {
      listeners.abort();
      grid.destroy();
      view.destroy();
    },
  };
}
