import type { SiteConfig } from "@brianhung/docs-ui";

export const PACKAGE = "codemirror-spreadsheet";
export const REPO = "https://github.com/BrianHung/codemirror-spreadsheet";

export const site: SiteConfig = {
  name: "CodeMirror Spreadsheet",
  url: "https://codemirror-spreadsheet.brianhung.me",
  nav: [
    { id: "docs", label: "Docs", href: "/" },
    { id: "examples", label: "Examples", href: "/examples/" },
  ],
  github: REPO,
  npm: PACKAGE,
  sidebar: [],
  readingOrder: [],
  prompt: "Read {url} and help me integrate codemirror-spreadsheet into my app.",
  themeKey: "theme",
};
