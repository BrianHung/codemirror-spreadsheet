import { autocompletion } from "@codemirror/autocomplete";
import { EditorView } from "@codemirror/view";
import { signatureHelp } from "codemirror-parameter-hints";
import { Excel, formulaMode, pointing, SpreadsheetDialect, spreadsheet } from "codemirror-spreadsheet";
import * as React from "react";
import { CompletionList } from "./react-completions";
import { ParameterHint } from "./react-hint";
import { subscribers, useEditorState } from "./use-editor-state";

const dialect = SpreadsheetDialect.define({
  ...Excel.spec,
  functions: [{ name: "SUM", parameters: [{ name: "number", repeating: true }] }],
});

const extensions = [
  spreadsheet({ dialect }),
  pointing(),
  signatureHelp({ delay: 0, tooltip: false }),
  autocompletion({ icons: false, activateOnTypingDelay: 0, interactionDelay: 0 }),
  // Completion keeps its state and keys, and React shows the list.
  EditorView.theme({ ".cm-tooltip-autocomplete": { display: "none" } }),
  subscribers,
];

function ModeBadge({ view }: { view: EditorView }) {
  return <span className="font-mono text-xs text-muted-foreground">{useEditorState(view, formulaMode)}</span>;
}

export function FormulaEditor() {
  const parent = React.useRef<HTMLDivElement>(null);
  const [view, setView] = React.useState<EditorView | null>(null);
  React.useEffect(() => {
    const view = new EditorView({ parent: parent.current!, extensions });
    setView(view);
    return () => view.destroy();
  }, []);
  return (
    <div className="flex flex-col gap-2" style={{ position: "relative" }}>
      <div ref={parent} className="rounded-lg border border-border bg-background" />
      {view && <ParameterHint view={view} />}
      {view && <CompletionList view={view} />}
      {view && <ModeBadge view={view} />}
    </div>
  );
}
