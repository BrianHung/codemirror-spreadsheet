/** A parameter of a function, as the argument hint shows it. */
export interface ParameterSpec {
  name: string;
  /** Shown in the hint while the caret is in this argument. */
  description?: string | undefined;
  /** Whether the argument may be left out. The hint writes it as `[name]`. */
  optional?: boolean | undefined;
  /** Whether the argument repeats. Consecutive repeating parameters repeat as a group, written `...name`. */
  repeating?: boolean | undefined;
  /** Values to complete for the argument, in order, each with an optional description. */
  values?: readonly (string | { value: string; description?: string | undefined })[] | undefined;
}

/** A function to complete and show hints for. */
export interface FunctionSpec {
  name: string;
  /** Shown in the completion list and the argument hint. */
  description?: string | undefined;
  /** Where its "Learn more" link goes. */
  helpUrl?: string | undefined;
  /** Its rank in the completion list, as in CodeMirror's `Completion.boost`. Defaults to shorter names first under `completionOrder: "shortest"`. */
  boost?: number | undefined;
  /** Whether the host defines the function rather than the spreadsheet. Its calls then parse as user functions. */
  userDefined?: boolean | undefined;
  /** Its parameters, or undefined when they are unknown. */
  parameters?: readonly ParameterSpec[] | undefined;
}

export function translateFunctions(functions: readonly FunctionSpec[], names: Readonly<Record<string, string>>): FunctionSpec[] {
  const localNames = new Map(Object.entries(names).map(([name, local]) => [name.toUpperCase(), local]));
  return functions.map((fn) => {
    const local = localNames.get(fn.name.toUpperCase());
    return local ? { ...fn, name: local } : fn;
  });
}

/** Function specs for the given names, each taking the matching entry of `docs`, ignoring case. A repeated name keeps its first spelling. */
export function functionsFromNames(names: Iterable<string>, docs: readonly FunctionSpec[] = []): FunctionSpec[] {
  const documented = functionIndex(docs);
  const spelling = new Map<string, string>();
  for (const name of names) if (!spelling.has(name.toUpperCase())) spelling.set(name.toUpperCase(), name);
  return Array.from(spelling, ([key, name]) => ({ name, ...documented.get(key) }));
}

export const withoutFilePrefix = (name: string) => name.replace(/^(?:_xl\w*\.)+/i, "");

export function functionIndex(functions: readonly FunctionSpec[]): Map<string, FunctionSpec> {
  return new Map(functions.map((fn) => [fn.name.toUpperCase(), fn]));
}

export function parameterLabel(param: ParameterSpec): string {
  return param.repeating ? `...${param.name}` : param.optional ? `[${param.name}]` : param.name;
}

/** The function's signature, such as `IF(test, [then], [else])`. The separator defaults to `","`. */
export function formatSignature(fn: FunctionSpec, separator = ","): string {
  return `${fn.name}(${(fn.parameters ?? []).map(parameterLabel).join(`${separator} `)})`;
}

// While the call is open, an argument after a repeating group may start another repeat or be the first parameter after it.
export function activeParameters(fn: FunctionSpec, index: number, count?: number): number[] {
  const params = fn.parameters ?? [];
  const groupFrom = params.findIndex((param) => param.repeating);
  if (groupFrom < 0) return index < params.length ? [index] : [];
  if (index < groupFrom) return [index];
  let groupTo = groupFrom;
  while (params[groupTo]?.repeating) groupTo++;
  const groupSize = groupTo - groupFrom;
  const trailing = params.length - groupTo;
  const asTrailing = (total: number) => {
    const trailingFrom = total - trailing;
    return index >= trailingFrom && trailingFrom >= groupFrom && (trailingFrom - groupFrom) % groupSize === 0
      ? groupTo + index - trailingFrom
      : -1;
  };
  if (count !== undefined) {
    const at = asTrailing(count);
    return [at >= 0 ? at : groupFrom + ((index - groupFrom) % groupSize)];
  }
  const repeat = groupFrom + ((index - groupFrom) % groupSize);
  const last = trailing ? asTrailing(index + 1) : -1;
  return last >= 0 ? [repeat, last] : [repeat];
}
