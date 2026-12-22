import { acceptCompletion, currentCompletions, selectedCompletionIndex, setSelectedCompletion } from "@codemirror/autocomplete";
import type { EditorView } from "@codemirror/view";
import { useEditorState } from "./use-editor-state";

export function CompletionList({ view }: { view: EditorView }) {
  const options = useEditorState(view, currentCompletions);
  const selected = useEditorState(view, selectedCompletionIndex);
  return (
    <div role="listbox" aria-label="Completions" className="font-mono text-sm" style={{ maxHeight: 160, overflow: "auto" }}>
      {options.map((option, i) => (
        <div
          key={`${option.type}:${option.label}`}
          role="option"
          tabIndex={-1}
          aria-selected={i === selected}
          className="cursor-pointer rounded px-2 aria-selected:bg-accent"
          ref={i === selected ? (row) => row?.scrollIntoView({ block: "nearest" }) : undefined}
          onMouseDown={(event) => {
            event.preventDefault();
            view.dispatch({ effects: setSelectedCompletion(i) });
            acceptCompletion(view);
          }}
        >
          {option.label}
        </div>
      ))}
    </div>
  );
}
