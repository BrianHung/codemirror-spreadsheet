import "@glideapps/glide-data-grid/dist/index.css";
import {
  CompactSelection,
  DataEditor,
  type DataEditorProps,
  type DataEditorRef,
  type GridCell,
  GridCellKind,
  type GridColumn,
  type GridKeyEventArgs,
  type GridSelection,
  getMiddleCenterBias,
  type Item,
  measureTextCached,
  type Rectangle,
  type Theme,
} from "@glideapps/glide-data-grid";
import type { CellPosition, CellRange } from "codemirror-spreadsheet";
import { columnLetters } from "lezer-spreadsheet";
import { createElement, createRef } from "react";
import { createRoot } from "react-dom/client";
import { CELL_PADDING, gridHeight, HEADER_HEIGHT, MARKER_WIDTH, ROW_HEIGHT } from "./grid-metrics";

export interface GridContent {
  rows: number;
  columns: number;
  maxRows: number;
  maxColumns: number;
  text(row: number, column: number): string;
  active: CellPosition;
  head: Target | null;
  highlights: readonly { range: CellRange; color: string; pointing: boolean }[];
}

interface Target {
  row: number | null;
  column: number | null;
}

export interface GridEvents {
  onSelect(cell: CellPosition): void;
  onActivate(): void;
  onKeyDown(event: GridKeyEventArgs): void;
  onScroll(): void;
}

export interface GridHit extends CellPosition {
  kind?: "columns" | "rows";
}

export interface Grid {
  update(content: GridContent): void;
  focus(): void;
  reveal(cell: CellPosition): void;
  hitTest(x: number, y: number): GridHit | null;
  bounds(cell: CellPosition): Rectangle | undefined;
  selection(): CellRange;
  /** Selects from the active cell to `head`, as Shift-arrow does. */
  extendTo(head: CellPosition): void;
  destroy(): void;
}

const font = { baseFontStyle: "13px", headerFontStyle: "500 12px", markerFontStyle: "12px", cellHorizontalPadding: CELL_PADDING };

const light: Partial<Theme> = {
  ...font,
  accentColor: "#0ea5e9",
  accentFg: "#ffffff",
  accentLight: "rgba(125, 211, 252, 0.15)",
  textDark: "#0a0a0a",
  textMedium: "#737373",
  textLight: "#737373",
  textHeader: "#737373",
  textHeaderSelected: "#ffffff",
  bgCell: "#ffffff",
  bgHeader: "#fafafa",
  bgHeaderHasFocus: "#f0f0f0",
  bgHeaderHovered: "#f5f5f5",
};
const dark: Partial<Theme> = {
  ...font,
  accentColor: "#0284c7",
  accentFg: "#ffffff",
  accentLight: "rgba(125, 211, 252, 0.15)",
  textDark: "#fafafa",
  textMedium: "#a1a1a1",
  textLight: "#a1a1a1",
  textHeader: "#a1a1a1",
  textHeaderSelected: "#ffffff",
  bgCell: "#0a0a0a",
  bgHeader: "#101010",
  bgHeaderHasFocus: "#1f1f1f",
  bgHeaderHovered: "#171717",
};

const isNumber = (text: string) => text !== "" && !Number.isNaN(Number(text.replace(",", ".")));

const selectionAt = ({ row, column }: CellPosition): GridSelection => ({
  current: { cell: [column, row], range: { x: column, y: row, width: 1, height: 1 }, rangeStack: [] },
  columns: CompactSelection.empty(),
  rows: CompactSelection.empty(),
});

const span = (from: number, count: number) => Array.from({ length: count }, (_, i) => from + i);

type Region = NonNullable<DataEditorProps["highlightRegions"]>[number];

const sameRegions = (a: readonly Region[], b: readonly Region[]) =>
  a.length === b.length &&
  a.every(({ color, style, range }, i) => {
    const other = b[i]!;
    return (
      color === other.color &&
      style === other.style &&
      range.x === other.range.x &&
      range.y === other.range.y &&
      range.width === other.range.width &&
      range.height === other.range.height
    );
  });

export function createGrid(parent: HTMLElement, events: GridEvents): Grid {
  const root = createRoot(parent);
  const ref = createRef<DataEditorRef>();
  const fontFamily = getComputedStyle(parent).fontFamily;
  const themed = () => ({
    ...(document.documentElement.classList.contains("dark") ? dark : light),
    fontFamily,
    borderColor: getComputedStyle(parent).getPropertyValue("--grid-border").trim(),
  });
  let content: GridContent = {
    rows: 0,
    columns: 0,
    maxRows: 0,
    maxColumns: 0,
    text: () => "",
    active: { row: 0, column: 0 },
    head: null,
    highlights: [],
  };
  let selection = selectionAt(content.active);
  let theme = themed();
  // Row numbers on the header color, as spreadsheets draw them.
  const markersFor = (t: typeof theme) => ({ kind: "number" as const, width: MARKER_WIDTH, theme: { bgCell: t.bgHeader } });
  let rowMarkers = markersFor(theme);
  let columns: GridColumn[] = [];
  let visible: Rectangle = { x: 0, y: 0, width: 0, height: 0 };
  // What each cell showed when last drawn, to tell which an update changes.
  const painted = new Map<number, string>();
  const key = (row: number, column: number) => row * content.maxColumns + column;
  let highlightRegions: Region[] = [];
  let head = content.head;

  const sizeColumns = () => {
    const width = Math.max(64, Math.floor((parent.clientWidth - MARKER_WIDTH) / content.columns));
    columns = Array.from({ length: content.maxColumns }, (_, i) => ({ id: columnLetters(i), title: columnLetters(i), width, grow: 1 }));
  };
  // Glide measures cells where it last rendered them, so after a scroll the next waits for the grid
  // to render it, lest both scroll by the same distance.
  let target: Target | null = null;
  let scrolling = false;
  const reveal = (cell = target) => {
    target = cell;
    const grid = ref.current;
    if (!grid || !target || scrolling) return;
    const column = target.column ?? visible.x;
    const row = target.row ?? visible.y;
    const area = grid.getBounds();
    grid.scrollTo(column, row, target.column === null ? "vertical" : target.row === null ? "horizontal" : "both");
    const scrolled = grid.getBounds();
    if (area?.x === scrolled?.x && area?.y === scrolled?.y) {
      target = null;
      return;
    }
    scrolling = true;
    const stale = grid.getBounds(column, row);
    const rendered = () => {
      const now = ref.current?.getBounds(column, row);
      if (now && now.x === stale?.x && now.y === stale.y) return void requestAnimationFrame(rendered);
      scrolling = false;
      reveal();
    };
    requestAnimationFrame(rendered);
  };

  // The same function on every render, so that Glide repaints only the cells `updateCells` names
  // rather than the whole grid.
  const getCellContent = ([column, row]: Item): GridCell => {
    const value = content.text(row, column);
    painted.set(key(row, column), value);
    return {
      kind: GridCellKind.Text,
      data: value,
      displayData: value,
      allowOverlay: false,
      contentAlign: isNumber(value) ? "right" : "left",
    };
  };
  const onGridSelectionChange = (next: GridSelection) => {
    if (!next.current) return;
    selection = next;
    render();
    const [column, row] = next.current.cell;
    events.onSelect({ row, column });
  };
  const onVisibleRegionChanged = (region: Rectangle, _tx: number, ty: number) => {
    parent.dataset.firstRow = String(region.y);
    parent.dataset.rowOffset = String(ty);
    visible = region;
    events.onScroll();
  };

  let drawn = false;
  const drawHeader: DataEditorProps["drawHeader"] = ({ ctx, theme, rect, column, isSelected }) => {
    // Glide reports the visible region before it paints the canvas.
    if (!drawn) {
      drawn = true;
      parent.dataset.drawn = "";
    }
    ctx.fillStyle = isSelected ? theme.textHeaderSelected : theme.textHeader;
    const width = measureTextCached(column.title, ctx).width;
    ctx.fillText(
      column.title,
      rect.x + (rect.width - width) / 2,
      rect.y + rect.height / 2 + getMiddleCenterBias(ctx, `${theme.headerFontStyle} ${theme.fontFamily}`),
    );
  };

  const render = () => {
    const props: DataEditorProps & { ref: typeof ref } = {
      ref,
      width: "100%",
      height: "100%",
      rows: content.maxRows,
      columns,
      rowHeight: ROW_HEIGHT,
      headerHeight: HEADER_HEIGHT,
      rowMarkers,
      getCellContent,
      gridSelection: selection,
      onGridSelectionChange,
      highlightRegions,
      onVisibleRegionChanged,
      smoothScrollX: true,
      smoothScrollY: true,
      fixedShadowX: false,
      fixedShadowY: false,
      cellActivationBehavior: "double-click",
      onCellActivated: events.onActivate,
      onKeyDown: events.onKeyDown,
      drawHeader,
      rangeSelect: "rect",
      columnSelect: "none",
      rowSelect: "none",
      getCellsForSelection: true,
      theme,
    };
    root.render(createElement(DataEditor, props));
  };

  const themeObserver = new MutationObserver(() => {
    theme = themed();
    rowMarkers = markersFor(theme);
    render();
  });
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  const resizeObserver = new ResizeObserver(() => {
    if (!content.columns) return;
    sizeColumns();
    render();
  });
  resizeObserver.observe(parent);

  return {
    update(next) {
      const resized =
        next.rows !== content.rows ||
        next.columns !== content.columns ||
        next.maxRows !== content.maxRows ||
        next.maxColumns !== content.maxColumns;
      const changed = resized
        ? []
        : span(visible.y, visible.height).flatMap((row) =>
            span(visible.x, visible.width).flatMap((column) =>
              next.text(row, column) === painted.get(key(row, column)) ? [] : [{ cell: [column, row] as const }],
            ),
          );
      const regions: Region[] = next.highlights.map(({ range, color, pointing }) => ({
        color: `${color}26`,
        range: {
          x: range.startColumn,
          y: range.startRow,
          width: range.endColumn - range.startColumn + 1,
          height: range.endRow - range.startRow + 1,
        },
        style: pointing ? "dashed" : "solid",
      }));
      const outlined = !sameRegions(regions, highlightRegions);
      if (outlined) highlightRegions = regions;
      const cell = selection.current?.cell;
      const moved = !cell || cell[0] !== next.active.column || cell[1] !== next.active.row;
      if (moved) selection = selectionAt(next.active);
      content = next;
      if (resized) {
        parent.style.height = `${gridHeight(next.rows)}px`;
        painted.clear();
        sizeColumns();
      }
      if (resized || outlined || moved) render();
      if (changed.length) ref.current?.updateCells(changed);
      if (next.head && (next.head.row !== head?.row || next.head.column !== head.column)) reveal(next.head);
      head = next.head;
    },
    focus: () => ref.current?.focus(),
    reveal,
    hitTest(x, y) {
      const grid = ref.current;
      const box = parent.getBoundingClientRect();
      if (!grid || x < box.left || x >= box.right || y < box.top || y >= box.bottom) return null;
      // Column -1 holds the row numbers, which cover the column scrolled under them.
      const column = [-1, ...span(visible.x, visible.width)].find((c) => {
        const b = grid.getBounds(c, -1);
        return b && x >= b.x && x < b.x + b.width;
      });
      const header = grid.getBounds(-1, -1);
      if (header && y < header.y + header.height) return column === undefined || column < 0 ? null : { row: 0, column, kind: "columns" };
      const row = span(visible.y, visible.height).find((r) => {
        const b = grid.getBounds(-1, r);
        return b && y >= b.y && y < b.y + b.height;
      });
      if (row === undefined || column === undefined) return null;
      return column < 0 ? { row, column: 0, kind: "rows" } : { row, column };
    },
    bounds: ({ row, column }) =>
      row >= visible.y && row < visible.y + visible.height && column >= visible.x && column < visible.x + visible.width
        ? ref.current?.getBounds(column, row)
        : undefined,
    selection() {
      const range = selection.current?.range ?? { x: content.active.column, y: content.active.row, width: 1, height: 1 };
      return { startRow: range.y, startColumn: range.x, endRow: range.y + range.height - 1, endColumn: range.x + range.width - 1 };
    },
    extendTo(head) {
      const { row, column } = content.active;
      const x = Math.min(column, head.column),
        y = Math.min(row, head.row);
      const range = { x, y, width: Math.abs(head.column - column) + 1, height: Math.abs(head.row - row) + 1 };
      selection = { ...selectionAt(content.active), current: { cell: [column, row], range, rangeStack: [] } };
      render();
      reveal(head);
    },
    destroy() {
      themeObserver.disconnect();
      resizeObserver.disconnect();
      root.unmount();
    },
  };
}
