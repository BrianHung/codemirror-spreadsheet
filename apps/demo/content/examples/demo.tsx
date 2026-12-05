"use client";

import * as React from "react";
import { SheetPreview } from "@/components/sheet-preview";
import { hyperformula, ironcalc, type Workbook } from "@/engines";
import { mountSheet } from "@/sheet";

const workbook: Workbook = {
  sheets: {
    Sheet1: [
      ["Item", "Sales", "Cost", "Units", "Profit"],
      ["Tea", 120, 80, 12, "=B2-C2"],
      ["Coffee", 340, 210, 30, "=B3-C3"],
      ["Cocoa", 95, 60, 8, "=B4-C4"],
      ["Total", "=SUM(B2:B4)", "=SUM(C2:C4)", "=SUM(D2:D4)", "=SUM(E2:E4)"],
    ],
  },
};

const engines = { hyperformula, ironcalc };

export function EngineDemo({ engine }: { engine: keyof typeof engines }) {
  const preview = React.useRef<HTMLDivElement>(null);
  const [status, setStatus] = React.useState<string | null>("Loading the engine.");

  React.useEffect(() => {
    let current = true;
    let destroy = () => {};
    engines[engine](workbook).then(
      (loaded) => {
        if (!current) return;
        destroy = mountSheet(preview.current!, loaded, { rows: 8, columns: 6, active: { row: 1, column: 5 } }).destroy;
        setStatus(null);
      },
      (error) => current && setStatus(`The engine did not load: ${error}`),
    );
    return () => {
      current = false;
      destroy();
    };
  }, [engine]);

  return (
    <section id={`${engine}-demo`} aria-label="Live example" className="overflow-hidden rounded-xl border border-border">
      <SheetPreview ref={preview}>{status ? <p className="m-0 font-mono text-xs">{status}</p> : null}</SheetPreview>
    </section>
  );
}
