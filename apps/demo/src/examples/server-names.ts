import { ifOperand, spreadsheetLanguage } from "codemirror-spreadsheet";
import { fetchNames } from "./grid";

export const serverNames = spreadsheetLanguage.data.of({
  autocomplete: ifOperand(async (context) => {
    const word = context.matchBefore(/[\w.]*/)!;
    const controller = new AbortController();
    context.addEventListener("abort", () => controller.abort());
    const names = await fetchNames(word.text, controller.signal);
    return { from: word.from, options: names.map((label) => ({ label, type: "variable" })) };
  }),
});
