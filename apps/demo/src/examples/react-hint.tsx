import type { EditorView } from "@codemirror/view";
import { activeParameters, currentSignatureHelp } from "codemirror-parameter-hints";
import type * as React from "react";
import { useEditorState } from "./use-editor-state";

export function ParameterHint({ view }: { view: EditorView }) {
  const help = useEditorState(view, currentSignatureHelp);
  const at = help && view.coordsAtPos(help.from);
  if (!help || !at) return null;
  const box = view.dom.getBoundingClientRect();
  const signature = help.signatures[help.activeSignature ?? 0];
  const active = activeParameters(help);
  const parts: React.ReactNode[] = [];
  let end = 0;
  signature.parameters?.forEach(({ label }, i) => {
    // The spreadsheet's labels are offsets into the signature's.
    const [from, to] = label as readonly [number, number];
    parts.push(
      signature.label.slice(end, from),
      <button
        key={from}
        type="button"
        tabIndex={-1}
        className={active.includes(i) ? "font-bold underline" : "opacity-70"}
        onMouseDown={(event) => {
          event.preventDefault();
          // A repeating parameter takes several arguments, so select the one at the caret.
          const ranges = help.argumentRanges;
          const head = view.state.selection.main.head;
          const argument = active.includes(i) ? ranges?.filter((range) => range.from <= head).pop() : ranges?.[i];
          if (argument) view.dispatch({ selection: { anchor: argument.from, head: argument.to }, userEvent: "select" });
        }}
      >
        {signature.label.slice(from, to)}
      </button>,
    );
    end = to;
  });
  return (
    <div
      role="tooltip"
      className="rounded-md border border-border bg-background px-2 py-1 font-mono text-xs"
      style={{ position: "absolute", left: at.left - box.left, top: at.top - box.top - 12, transform: "translateY(-100%)" }}
    >
      {parts}
      {signature.label.slice(end)}
    </div>
  );
}
