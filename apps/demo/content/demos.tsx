import dynamic from "next/dynamic";

// The pages' demos, each loaded by the page that shows it: one route renders every example, and
// a route's client components otherwise all load on each of its pages.
export const FormulaDemo = dynamic(() => import("./demo").then((m) => m.FormulaDemo));
export const EngineDemo = dynamic(() => import("./examples/demo").then((m) => m.EngineDemo));
export const FunctionsDemo = dynamic(() => import("./examples/demo").then((m) => m.FunctionsDemo));
export const ThemeDemo = dynamic(() => import("./examples/demo").then((m) => m.ThemeDemo));
export const ReactDemo = dynamic(() => import("./examples/demo").then((m) => m.ReactDemo));
export const CompletionDemo = dynamic(() => import("./examples/demo").then((m) => m.CompletionDemo));
export const ParameterHintsDemo = dynamic(() => import("./examples/demo").then((m) => m.ParameterHintsDemo));
export const LintDemo = dynamic(() => import("./examples/demo").then((m) => m.LintDemo));
