import { HighlightStyle } from "@codemirror/language";
import { tags as t } from "@lezer/highlight";

export const highlight = HighlightStyle.define([
  { tag: t.number, class: "tok-number" },
  { tag: t.string, class: "tok-string" },
  { tag: t.bool, class: "tok-bool" },
  { tag: [t.atom, t.invalid], class: "tok-error" },
  { tag: t.function(t.variableName), class: "tok-function" },
  { tag: t.function(t.special(t.variableName)), class: "tok-function tok-user-function" },
  { tag: t.namespace, class: "tok-sheet" },
  { tag: [t.typeName, t.propertyName], class: "tok-table" },
  { tag: t.operator, class: "tok-operator" },
  { tag: [t.separator, t.punctuation, t.definitionOperator, t.paren, t.brace], class: "tok-punct" },
]);
