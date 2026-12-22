import type * as React from "react";
import { CELL_PADDING, gridHeight, MARKER_WIDTH } from "@/grid-metrics";

/** Reserve the editor's dimensions before CodeMirror and the grid mount. */
export function SheetPreview({
  ref,
  rows,
  sheets,
  formula,
  preview,
  modeId,
  children,
}: {
  ref: React.Ref<HTMLDivElement>;
  rows: number;
  sheets?: readonly string[];
  formula?: string;
  preview?: React.ReactNode;
  modeId?: string;
  children?: React.ReactNode;
}) {
  return (
    <div
      ref={ref}
      className="relative flex flex-col gap-4 p-4 sm:p-7"
      style={{ "--marker-width": `${MARKER_WIDTH}px`, "--cell-padding": `${CELL_PADDING}px` } as React.CSSProperties}
    >
      <div className="formula-bar flex items-center rounded-lg border border-border bg-background">
        <span className="fx" aria-hidden="true">
          fx
        </span>
        <div data-formula={formula} className="editor min-w-0 flex-1 border-l border-border" />
        <span id={modeId} className="mode" title="Ready, Enter, Point or Edit. F2 switches between entering and editing." />
      </div>
      <div className="relative">
        <div className="sheet-grid overflow-hidden rounded-lg border border-border tabular-nums" style={{ height: gridHeight(rows) }} />
        {preview}
      </div>
      <div className="sheet-tabs" role="tablist" aria-label="Sheets">
        {sheets?.map((name, i) => (
          <button key={name} type="button" role="tab" aria-selected={i === 0}>
            {name}
          </button>
        ))}
      </div>
      <div className="cell-editor" />
      {children}
    </div>
  );
}
