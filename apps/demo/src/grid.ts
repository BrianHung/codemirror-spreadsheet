import "@glideapps/glide-data-grid/dist/index.css";
import {
  CompactSelection,
  DataEditor,
  type DataEditorProps,
  type DataEditorRef,
  GridCellKind,
  type GridKeyEventArgs,
  type GridSelection,
  getMiddleCenterBias,
  measureTextCached,
  type Theme,
} from "@glideapps/glide-data-grid";
import type { CellPosition, CellRange, PointerSpan } from "codemirror-spreadsheet";
import { columnLetters } from "lezer-spreadsheet";
import { createElement, createRef } from "react";
import { createRoot } from "react-dom/client";
import { CELL_PADDING, HEADER_HEIGHT, MARKER_WIDTH, ROW_HEIGHT } from "./grid-metrics";

export interface GridContent {
  rows: number;
  columns: number;
  text(row: number, column: number): string;
  active: CellPosition;
  highlights: readonly { range: CellRange; color: string; pointing: boolean }[];
}

export interface GridEvents {
  onSelect(cell: CellPosition): void;
  onActivate(): void;
  onKeyDown(event: GridKeyEventArgs): void;
}

export interface GridHit extends CellPosition {
  span: PointerSpan;
}

export interface Grid {
  update(content: GridContent): void;
  focus(): void;
  hitTest(x: number, y: number): GridHit | null;
  selection(): CellRange;
  destroy(): void;
}

const font = { baseFontStyle: "13px", headerFontStyle: "500 12px", markerFontStyle: "12px", cellHorizontalPadding: CELL_PADDING };

const light: Partial<Theme> = {
  ...font,
  accentColor: "#0a0a0a",
  accentFg: "#ffffff",
  accentLight: "rgba(10, 10, 10, 0.06)",
  textDark: "#0a0a0a",
  textMedium: "#737373",
  textLight: "#737373",
  textHeader: "#737373",
  textHeaderSelected: "#ffffff",
  bgCell: "#ffffff",
  bgHeader: "#fafafa",
  bgHeaderHasFocus: "#f0f0f0",
  bgHeaderHovered: "#f5f5f5",
  borderColor: "#ededed",
};
const dark: Partial<Theme> = {
  ...font,
  accentColor: "#fafafa",
  accentFg: "#0a0a0a",
  accentLight: "rgba(250, 250, 250, 0.08)",
  textDark: "#fafafa",
  textMedium: "#a1a1a1",
  textLight: "#a1a1a1",
  textHeader: "#a1a1a1",
  textHeaderSelected: "#0a0a0a",
  bgCell: "#0a0a0a",
  bgHeader: "#101010",
  bgHeaderHasFocus: "#1f1f1f",
  bgHeaderHovered: "#171717",
  borderColor: "#1e1e1e",
};

const drawHeader: DataEditorProps["drawHeader"] = ({ ctx, theme, rect, column, isSelected }) => {
  ctx.fillStyle = isSelected ? theme.textHeaderSelected : theme.textHeader;
  const width = measureTextCached(column.title, ctx).width;
  ctx.fillText(
    column.title,
    rect.x + (rect.width - width) / 2,
    rect.y + rect.height / 2 + getMiddleCenterBias(ctx, `${theme.headerFontStyle} ${theme.fontFamily}`),
  );
};

const isNumber = (text: string) => text !== "" && !Number.isNaN(Number(text.replace(",", ".")));

const selectionAt = ({ row, column }: CellPosition): GridSelection => ({
  current: { cell: [column, row], range: { x: column, y: row, width: 1, height: 1 }, rangeStack: [] },
  columns: CompactSelection.empty(),
  rows: CompactSelection.empty(),
});

export function createGrid(parent: HTMLElement, events: GridEvents): Grid {
  const root = createRoot(parent);
  const ref = createRef<DataEditorRef>();
  const fontFamily = getComputedStyle(parent).fontFamily;
  let content: GridContent = { rows: 0, columns: 0, text: () => "", active: { row: 0, column: 0 }, highlights: [] };
  let selection = selectionAt(content.active);

  const render = () => {
    const { rows, columns, text, highlights } = content;
    parent.style.height = `${HEADER_HEIGHT + rows * ROW_HEIGHT + 3}px`;
    const props: DataEditorProps & { ref: typeof ref } = {
      ref,
      width: "100%",
      height: "100%",
      rows,
      columns: Array.from({ length: columns }, (_, i) => ({ id: columnLetters(i), title: columnLetters(i), width: 64, grow: 1 })),
      rowHeight: ROW_HEIGHT,
      headerHeight: HEADER_HEIGHT,
      rowMarkers: "number",
      rowMarkerWidth: MARKER_WIDTH,
      getCellContent([column, row]) {
        const value = text(row, column);
        return {
          kind: GridCellKind.Text,
          data: value,
          displayData: value,
          allowOverlay: false,
          contentAlign: isNumber(value) ? "right" : "left",
        };
      },
      gridSelection: selection,
      onGridSelectionChange(next) {
        if (!next.current) return;
        selection = next;
        render();
        const [column, row] = next.current.cell;
        events.onSelect({ row, column });
      },
      highlightRegions: highlights.map(({ range, color, pointing }) => ({
        color: `${color}26`,
        range: {
          x: range.startColumn,
          y: range.startRow,
          width: range.endColumn - range.startColumn + 1,
          height: range.endRow - range.startRow + 1,
        },
        style: pointing ? "dashed" : "solid",
      })),
      onCellActivated: events.onActivate,
      onKeyDown: events.onKeyDown,
      drawHeader,
      rangeSelect: "rect",
      columnSelect: "none",
      rowSelect: "none",
      getCellsForSelection: true,
      theme: { ...(document.documentElement.classList.contains("dark") ? dark : light), fontFamily },
    };
    root.render(createElement(DataEditor, props));
  };

  const themeObserver = new MutationObserver(render);
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });

  return {
    update(next) {
      content = next;
      const cell = selection.current?.cell;
      if (!cell || cell[0] !== next.active.column || cell[1] !== next.active.row) selection = selectionAt(next.active);
      render();
    },
    focus: () => ref.current?.focus(),
    hitTest(x, y) {
      const grid = ref.current;
      const box = parent.getBoundingClientRect();
      if (!grid || x < box.left || x >= box.right || y < box.top || y >= box.bottom) return null;
      let column = -1;
      for (let c = 0; c < content.columns && column < 0; c++) {
        const b = grid.getBounds(c, -1);
        if (b && x >= b.x && x < b.x + b.width) column = c;
      }
      const header = grid.getBounds(0, -1);
      if (header && y < header.y + header.height) return column < 0 ? null : { row: 0, column, span: "columns" };
      let row = -1;
      for (let r = 0; r < content.rows && row < 0; r++) {
        const b = grid.getBounds(0, r);
        if (b && y >= b.y && y < b.y + b.height) row = r;
      }
      if (row < 0) return null;
      if (column < 0) return header && x < header.x ? { row, column: 0, span: "rows" } : null;
      return { row, column, span: "cells" };
    },
    selection() {
      const range = selection.current?.range ?? { x: content.active.column, y: content.active.row, width: 1, height: 1 };
      return { startRow: range.y, startColumn: range.x, endRow: range.y + range.height - 1, endColumn: range.x + range.width - 1 };
    },
    destroy() {
      themeObserver.disconnect();
      root.unmount();
    },
  };
}
