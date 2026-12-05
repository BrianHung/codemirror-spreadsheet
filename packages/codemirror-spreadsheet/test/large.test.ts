import { EditorState } from "@codemirror/state";
import { expect, it } from "vitest";
import { excel, getReferences, pointingKeymap, spreadsheet } from "../src/index";
import { functions } from "./functions";
import { stubView } from "./stub-view";

const down = pointingKeymap.find((binding) => binding.key === "ArrowDown")!.run!;

// Typing and pointing at the end of a formula of mostly references, fastest of five tries.
function stepCost(length: number): number {
  let doc = "=SUM(";
  for (let row = 1; doc.length < length; row++) doc += `A${row}*$B$${row}+Sheet2!C${row},`;
  const view = stubView(
    EditorState.create({ doc, selection: { anchor: doc.length }, extensions: spreadsheet({ ...excel, functions, pointing: true }) }),
  );
  let fastest = Infinity;
  for (let attempt = 0; attempt < 5; attempt++) {
    const start = performance.now();
    for (let step = 0; step < 10; step++) {
      const end = view.state.doc.length;
      view.dispatch({ changes: { from: end, insert: "+" }, selection: { anchor: end + 1 }, userEvent: "input.type" });
      down(view);
      getReferences(view.state);
    }
    fastest = Math.min(fastest, performance.now() - start);
  }
  return fastest;
}

// Up to Excel's longest formula, a keystroke costs in proportion to its length: eight times as long is about eight times
// the cost, where cost growing with the square of the length would be sixty-four.
it("a formula eight times longer costs about eight times as much per keystroke, not more", () => {
  const short = stepCost(1000);
  expect(stepCost(8150) / short).toBeLessThan(32);
});
