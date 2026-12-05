import { autocompletion } from "@codemirror/autocomplete";
import { bracketMatching, HighlightStyle, type MatchResult, LanguageSupport, LRLanguage, syntaxHighlighting } from "@codemirror/language";
import type { EditorState, Extension } from "@codemirror/state";
import { Decoration, EditorView } from "@codemirror/view";
import { tags as t } from "@lezer/highlight";
import type { LRParser } from "@lezer/lr";
import { parserFor } from "lezer-spreadsheet";
import { completionKeys, spreadsheetCompletionSource } from "./complete";
import { resolveConfig, type SpreadsheetConfig, spreadsheetConfig } from "./config";
import { argumentHints } from "./hints";
import { pointingKeymap } from "./pointing";
import { pointing, pointingKeys } from "./pointing/extension";
import { references } from "./references";

const languageOf = (ofParser: LRParser) =>
  LRLanguage.define({
    name: "spreadsheet",
    parser: ofParser,
    languageData: { wordChars: "$._\\" },
  });

const highlighted = ["number", "string", "boolean", "error", "function", "table", "punctuation"] as const;
type HighlightColors = Record<(typeof highlighted)[number], string>;

const colorOf = (name: (typeof highlighted)[number]) => `var(--cm-spreadsheet-${name})`;

const highlightStyle = /* @__PURE__ */ HighlightStyle.define([
  { tag: t.number, color: colorOf("number") },
  { tag: t.string, color: colorOf("string") },
  { tag: t.bool, color: colorOf("boolean") },
  { tag: t.atom, color: colorOf("error") },
  { tag: t.invalid, color: colorOf("error"), textDecoration: "underline wavy" },
  { tag: /* @__PURE__ */ t.function(t.variableName), color: colorOf("function"), fontWeight: "500" },
  { tag: /* @__PURE__ */ t.function(t.special(t.variableName)), color: colorOf("function"), fontStyle: "italic" },
  { tag: [t.typeName, t.propertyName, t.keyword, t.squareBracket], color: colorOf("table") },
  { tag: [t.namespace, t.definitionOperator, t.separator, t.punctuation], color: colorOf("punctuation") },
]);

const variables = (colors: HighlightColors) => Object.fromEntries(highlighted.map((name) => [`--cm-spreadsheet-${name}`, colors[name]]));

const highlightColors = /* @__PURE__ */ EditorView.baseTheme({
  "&light": /* @__PURE__ */ variables({
    number: "#0b7285",
    string: "#2b8a3e",
    boolean: "#ae3ec9",
    error: "#c92a2a",
    function: "#5f3dc4",
    table: "#a61e4d",
    punctuation: "#868e96",
  }),
  "&dark": /* @__PURE__ */ variables({
    number: "#66d9e8",
    string: "#8ce99a",
    boolean: "#e599f7",
    error: "#ff8787",
    function: "#b197fc",
    table: "#faa2c1",
    punctuation: "#adb5bd",
  }),
});

const matchedBracket = /* @__PURE__ */ Decoration.mark({ class: "cm-matchingBracket" });
const unmatchedBracket = /* @__PURE__ */ Decoration.mark({ class: "cm-nonmatchingBracket" });

// An open bracket is still being typed, so only a closer without its opener is an error.
const bracketMarks = (match: MatchResult, state: EditorState) => {
  if (!match.end && "([{".includes(state.sliceDoc(match.start.from, match.start.to))) return [];
  const mark = match.matched ? matchedBracket : unmatchedBracket;
  return [mark.range(match.start.from, match.start.to), ...(match.end ? [mark.range(match.end.from, match.end.to)] : [])];
};

/** The spreadsheet formula language and its editing support. */
export function spreadsheet(config: SpreadsheetConfig = {}): LanguageSupport {
  const resolved = resolveConfig(config);
  const { dialect, formula, referenceStyle } = resolved;
  const language = languageOf(parserFor({ ...dialect, formula, referenceStyle }));
  const support: Extension[] = [
    spreadsheetConfig.of(resolved),
    language.data.of({ autocomplete: spreadsheetCompletionSource }),
    completionKeys,
  ];
  const bindings = config.keymap ?? pointingKeymap;
  // Without pointing, only the keys that need no pointer, such as F4, act.
  support.push(config.pointing ? pointing(config.pointing === true ? {} : config.pointing, bindings) : pointingKeys(bindings));
  // Without the delays, what a key does would depend on how fast it follows the last one.
  const { autocomplete } = config;
  if (autocomplete !== false)
    support.push(
      autocompletion({ filterStrict: true, activateOnTypingDelay: 0, interactionDelay: 0, ...(autocomplete === true ? {} : autocomplete) }),
    );
  support.push(argumentHints());
  support.push(references(config.referenceColors));
  if (config.bracketMatching !== false) support.push(bracketMatching({ renderMatch: bracketMarks }));
  if (config.highlight !== false) support.push(highlightColors, syntaxHighlighting(highlightStyle, { fallback: true }));
  return new LanguageSupport(language, support);
}
