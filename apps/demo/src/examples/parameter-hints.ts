import { signatureFromTree } from "codemirror-parameter-hints";
import { spreadsheetLanguage } from "codemirror-spreadsheet";
import { fetchParameters } from "./grid";

export const workbookSignatures = spreadsheetLanguage.data.of({
  signatureHelp: signatureFromTree({
    argumentList: "ArgList",
    separator: "Separator",
    lookup: async ({ name }) => {
      const parameters = await fetchParameters(name);
      return parameters && [{ label: `${name}(${parameters.join(", ")})`, parameters: parameters.map((label) => ({ label })) }];
    },
  }),
});
