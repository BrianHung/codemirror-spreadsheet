import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { tags } from "@lezer/highlight";
import { referenceHighlighting } from "codemirror-spreadsheet";

export const theme = [
  referenceHighlighting({ colors: { light: ["#0b57d0", "#b3261e", "#146c2e"], dark: ["#a8c7fa", "#f2b8b5", "#6dd58c"] } }),
  syntaxHighlighting(HighlightStyle.define([{ tag: tags.function(tags.variableName), color: "#7c3aed" }])),
];
