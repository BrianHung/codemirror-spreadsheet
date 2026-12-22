import { clickCell, formulaReferences, moveReference } from "codemirror-spreadsheet";
import { view } from "./formula-bar";
import { grid } from "./grid";

grid.onOutlineDrag = (held, range) => {
  const reference = formulaReferences(view.state).find((r) => r.from === held.from);
  const spec = reference && moveReference(view.state, reference, range);
  if (spec) view.dispatch(spec);
};

grid.onColumnHeaderMouseDown = (event, column) => {
  if (clickCell({ row: 0, column }, { sheet: grid.shownSheet, kind: "columns", extend: event.shiftKey })(view)) event.preventDefault();
};
