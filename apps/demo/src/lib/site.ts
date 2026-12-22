import type { SiteConfig } from "@brianhung/docs-ui";
import { EXAMPLES } from "./source";

export const PACKAGE = "codemirror-spreadsheet";
export const REPO = "https://github.com/BrianHung/codemirror-spreadsheet";

export const site: SiteConfig = {
  name: "CodeMirror Spreadsheet",
  url: "https://codemirror-spreadsheet.brianhung.me",
  nav: [
    { id: "docs", label: "Docs", href: "/" },
    { id: "examples", label: "Examples", href: "/examples/" },
    { id: "reference", label: "Reference", href: "/docs/" },
  ],
  github: REPO,
  npm: PACKAGE,
  icons: { icon: { url: "/favicon.svg?fx-da687d", type: "image/svg+xml" } },
  card: { image: "/card.png" },
  sidebar: EXAMPLES,
  prompt: "Read {url} and help me integrate codemirror-spreadsheet into my app.",
};
