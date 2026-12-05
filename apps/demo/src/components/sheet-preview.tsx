import type * as React from "react";

/** The formula bar over the grid, which `mountSheet` fills. */
export function SheetPreview({ ref, modeId, children }: { ref: React.Ref<HTMLDivElement>; modeId?: string; children?: React.ReactNode }) {
  return (
    <div ref={ref} className="flex flex-col gap-4 p-4 sm:p-7">
      <div className="flex items-center rounded-lg border border-border bg-background focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/30">
        <span className="fx" aria-hidden="true">
          fx
        </span>
        <div className="editor min-w-0 flex-1 border-l border-border" />
        <span id={modeId} className="mode" title="Ready, Enter, Point or Edit. F2 switches between entering and editing." />
      </div>
      <div className="sheet-grid overflow-hidden rounded-lg border border-border tabular-nums" />
      {children}
    </div>
  );
}
