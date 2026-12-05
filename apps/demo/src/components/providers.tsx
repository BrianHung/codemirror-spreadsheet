"use client";

import { CodeLanguages, type LanguageLoader } from "@brianhung/docs-ui";

const languages: Record<string, LanguageLoader> = {
  ts: () => import("@pierre/highlights/langs/typescript"),
  bash: () => import("@pierre/highlights/langs/shellscript"),
};
const load: LanguageLoader = (lang) => languages[lang]?.(lang) ?? Promise.reject(new Error(`No language ${lang}`));

/** Code blocks load the lexer of their language when one is first shown. */
export function Providers({ children }: { children: React.ReactNode }) {
  return <CodeLanguages value={load}>{children}</CodeLanguages>;
}
