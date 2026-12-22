import type { EditorState } from "@codemirror/state";
import { type EditorView, ViewPlugin } from "@codemirror/view";
import * as React from "react";

// One plugin per view, which calls each subscribed component after every update.
export const subscribers = ViewPlugin.define(() => {
  const listeners = new Set<() => void>();
  return { listeners, update: () => listeners.forEach((listener) => listener()) };
});

/** What `selector` reads from the view's state, read again when the state changes. */
export function useEditorState<T>(view: EditorView, selector: (state: EditorState) => T): T {
  const read = React.useRef<{ state: EditorState; value: T }>(null);
  const subscribe = React.useCallback(
    (listener: () => void) => {
      const { listeners } = view.plugin(subscribers)!;
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    [view],
  );
  // Read once per state, as a selector such as `currentCompletions` may return a new array each call.
  return React.useSyncExternalStore(subscribe, () => {
    if (read.current?.state !== view.state) read.current = { state: view.state, value: selector(view.state) };
    return read.current.value;
  });
}
